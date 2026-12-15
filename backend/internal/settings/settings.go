package settings

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"account-hub/internal/audit"
	"account-hub/internal/notify"
	"account-hub/pkg/apperror"
	"account-hub/pkg/netconfig"
	"account-hub/pkg/sqlite"
)

type Change struct {
	After Snapshot
	Keys  map[string]bool
}

// ChangeEffect joins configuration changes in the same transaction. It must use tx, not a separate DB connection.
type ChangeEffect func(ctx context.Context, tx sqlite.DBTX, change Change) error

type Repository struct {
	db       *sql.DB
	writes   sync.Mutex
	snapshot atomic.Pointer[Snapshot]
}

type Service struct {
	repository *Repository
	effects    []ChangeEffect
	audit      *audit.Repository
}

func NewRepository(db *sql.DB) *Repository { return &Repository{db: db} }

func NewService(repository *Repository, effects ...ChangeEffect) *Service {
	return &Service{repository: repository, effects: append([]ChangeEffect(nil), effects...)}
}

func (r *Repository) EnsureDefaults(ctx context.Context) error {
	now := time.Now().UTC().UnixMilli()
	initialMode, initialWebhookURL, clearLegacyURL, err := r.prepareWeComDefaults(ctx)
	if err != nil {
		return err
	}
	for _, definition := range definitions {
		defaultValue := definition.DefaultValue
		switch definition.Key {
		case "wecom_notify_mode":
			defaultValue = string(initialMode)
		case "wecom_webhook_url":
			defaultValue = initialWebhookURL
		}
		value, _ := encode(definition.Kind, defaultValue)
		if _, err := r.db.ExecContext(ctx, `INSERT OR IGNORE INTO settings(key, value, value_type, updated_at)
            VALUES(?, ?, ?, ?)`, definition.Key, value, definition.Kind, now); err != nil {
			return fmt.Errorf("seed setting %s: %w", definition.Key, err)
		}
	}
	if clearLegacyURL {
		if _, err := r.db.ExecContext(ctx, `UPDATE settings SET value = '', updated_at = ? WHERE key = 'wecom_notify_url'`, now); err != nil {
			return fmt.Errorf("clear migrated wecom_notify_url: %w", err)
		}
	}
	if err := r.migrateLegacyProxyURL(ctx, now); err != nil {
		return fmt.Errorf("migrate proxy_url: %w", err)
	}
	_, err = r.Snapshot(ctx)
	return err
}

func (r *Repository) migrateLegacyProxyURL(ctx context.Context, now int64) error {
	raw, _, err := r.settingValue(ctx, "proxy_url")
	if err != nil || raw == "" {
		return err
	}
	legacy, err := url.Parse(raw)
	if err != nil || legacy.Host == "" {
		return nil
	}
	// Both legacy transports ignored paths, queries and fragments. Only
	// replace the stored value if its original endpoint passes validation.
	endpoint := url.URL{Scheme: legacy.Scheme, User: legacy.User, Host: legacy.Host}
	normalized := endpoint.String()
	if normalized == raw {
		return nil
	}
	if _, err := netconfig.ParseProxyURL(normalized); err != nil {
		return nil
	}
	_, err = r.db.ExecContext(ctx, `UPDATE settings SET value = ?, updated_at = ? WHERE key = 'proxy_url'`, normalized, now)
	return err
}

func (r *Repository) settingValue(ctx context.Context, key string) (string, bool, error) {
	var value string
	err := r.db.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = ?`, key).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	return strings.TrimSpace(value), true, nil
}

func (r *Repository) prepareWeComDefaults(ctx context.Context) (mode notify.WeComMode, webhookURL string, clearLegacyURL bool, err error) {
	mode = notify.WeComModeWebhook
	_, hasMode, err := r.settingValue(ctx, "wecom_notify_mode")
	if err != nil {
		return mode, "", false, err
	}
	_, hasWebhookURL, err := r.settingValue(ctx, "wecom_webhook_url")
	if err != nil {
		return mode, "", false, err
	}
	if hasMode && hasWebhookURL {
		return mode, "", false, nil
	}
	existingURL, _, err := r.settingValue(ctx, "wecom_notify_url")
	if err != nil {
		return mode, "", false, err
	}
	existingChatID, _, err := r.settingValue(ctx, "wecom_notify_chat_id")
	if err != nil {
		return mode, "", false, err
	}
	isLegacyWebhook := false
	if existingURL != "" {
		_, parseErr := notify.ParseWeComWebhookEndpoint(existingURL)
		isLegacyWebhook = parseErr == nil
	}
	if !hasWebhookURL && isLegacyWebhook {
		webhookURL = existingURL
		clearLegacyURL = true
	}
	if !hasMode && !isLegacyWebhook && (existingURL != "" || existingChatID != "") {
		mode = notify.WeComModeMCP
	}
	return mode, webhookURL, clearLegacyURL, nil
}

func (r *Repository) List(ctx context.Context) ([]Item, error) {
	return list(ctx, r.db)
}

func list(ctx context.Context, db sqlite.DBTX) ([]Item, error) {
	rows, err := db.QueryContext(ctx, "SELECT key, value, value_type FROM settings ORDER BY key")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	values := make(map[string]any, len(definitions))
	for rows.Next() {
		var key, raw, kind string
		if err := rows.Scan(&key, &raw, &kind); err != nil {
			return nil, err
		}
		definition, ok := definitionFor(key)
		if !ok || string(definition.Kind) != kind {
			continue
		}
		value, err := decode(definition.Kind, raw)
		if err != nil {
			return nil, fmt.Errorf("decode setting %s: %w", key, err)
		}
		values[key] = value
	}
	items := make([]Item, 0, len(definitions))
	for _, definition := range definitions {
		value, found := values[definition.Key]
		if !found {
			value = definition.DefaultValue
		}
		items = append(items, Item{Definition: definition, Value: value})
	}
	return items, rows.Err()
}

func (s *Service) List(ctx context.Context) ([]Item, error)        { return s.repository.List(ctx) }
func (s *Service) WithAudit(repository *audit.Repository) *Service { s.audit = repository; return s }

func (s *Service) Update(ctx context.Context, updates map[string]any) ([]Item, error) {
	effects := s.effects
	if s.audit != nil {
		effects = append(append([]ChangeEffect(nil), effects...), func(ctx context.Context, tx sqlite.DBTX, _ Change) error {
			entry, ok := audit.EntryFromContext(ctx)
			if !ok {
				entry = audit.Entry{Action: "settings_update", TargetKind: "settings", Summary: "更新系统设置"}
			}
			return s.audit.LogTx(ctx, tx, entry)
		})
	}
	return s.repository.update(ctx, updates, effects)
}

func (r *Repository) update(ctx context.Context, updates map[string]any, effects []ChangeEffect) ([]Item, error) {
	if len(updates) == 0 {
		return nil, apperror.New(apperror.Validation, "至少提供一个设置")
	}
	// Serialize commit and snapshot publication, so a later commit cannot publish an older snapshot.
	r.writes.Lock()
	defer r.writes.Unlock()
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	items, err := list(ctx, tx)
	if err != nil {
		return nil, err
	}
	current := itemValues(items)
	change, err := applyUpdates(current, updates)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC().UnixMilli()
	for key := range change.Keys {
		definition, _ := definitionFor(key)
		encoded, err := encode(definition.Kind, current[key])
		if err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO settings(key, value, value_type, updated_at) VALUES(?, ?, ?, ?)
   ON CONFLICT(key) DO UPDATE SET value = excluded.value, value_type = excluded.value_type, updated_at = excluded.updated_at`, key, encoded, definition.Kind, now); err != nil {
			return nil, err
		}
	}
	for _, effect := range effects {
		if err := effect(ctx, tx, change); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	r.snapshot.Store(&change.After)
	for i := range items {
		items[i].Value = current[items[i].Key]
	}
	return items, nil
}

func itemValues(items []Item) map[string]any {
	values := make(map[string]any, len(items))
	for _, item := range items {
		values[item.Key] = item.Value
	}
	return values
}

func encode(kind Kind, value any) (string, error) {
	switch kind {
	case Boolean:
		return strconv.FormatBool(value.(bool)), nil
	case Integer:
		switch typed := value.(type) {
		case int:
			return strconv.Itoa(typed), nil
		case float64:
			return strconv.Itoa(int(typed)), nil
		}
	case String:
		return value.(string), nil
	}
	encoded, err := json.Marshal(value)
	return string(encoded), err
}

func decode(kind Kind, value string) (any, error) {
	switch kind {
	case Boolean:
		return strconv.ParseBool(value)
	case Integer:
		return strconv.Atoi(value)
	case String:
		return value, nil
	default:
		return nil, errors.New("unsupported kind")
	}
}
