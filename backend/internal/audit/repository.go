package audit

import (
	"context"
	"database/sql"
	"encoding/json"
	"log/slog"
	"strings"
	"time"

	"account-hub/pkg/apperror"
	"account-hub/pkg/principal"
	"account-hub/pkg/security"
	"account-hub/pkg/sqlite"
)

var ErrNotFound = apperror.Wrap(apperror.NotFound, "审计日志不存在", sql.ErrNoRows)

type Entry struct {
	ID            string          `json:"id"`
	AdminID       string          `json:"admin_id,omitempty"`
	AdminUsername string          `json:"admin_username,omitempty"`
	APIKeyID      string          `json:"api_key_id,omitempty"`
	APIKeyName    string          `json:"api_key_name,omitempty"`
	Action        string          `json:"action"`
	TargetKind    string          `json:"target_kind"`
	TargetID      string          `json:"target_id,omitempty"`
	TargetLabel   string          `json:"target_label,omitempty"`
	Summary       string          `json:"summary"`
	HasDetails    bool            `json:"has_details,omitempty"`
	Details       json.RawMessage `json:"details,omitempty"`
	TargetExists  *bool           `json:"target_exists,omitempty"`
	RequestID     string          `json:"request_id"`
	RemoteAddr    string          `json:"remote_addr"`
	CreatedAt     int64           `json:"created_at"`
}

func MarshalDetails(value any) json.RawMessage {
	if value == nil {
		return nil
	}
	encoded, err := json.Marshal(value)
	if err != nil || len(encoded) == 0 || string(encoded) == "null" {
		return nil
	}
	return encoded
}

type entryKey struct{}

// WithEntry carries trusted actor/request metadata from an adapter to an audited application command.
func WithEntry(ctx context.Context, entry Entry) context.Context {
	return context.WithValue(ctx, entryKey{}, entry)
}
func EntryFromContext(ctx context.Context) (Entry, bool) {
	entry, ok := ctx.Value(entryKey{}).(Entry)
	return entry, ok
}

type Repository struct {
	db     *sql.DB
	logger *slog.Logger
}

func NewRepository(db *sql.DB) *Repository { return &Repository{db: db, logger: slog.Default()} }

func (r *Repository) WithLogger(logger *slog.Logger) *Repository {
	if logger != nil {
		r.logger = logger
	}
	return r
}

func (r *Repository) Log(ctx context.Context, entry Entry) error { return r.LogTx(ctx, r.db, entry) }

// LogTx can join the same transaction as the audited local change.
func (r *Repository) LogTx(ctx context.Context, db sqlite.DBTX, entry Entry) (err error) {
	if caller, ok := principal.FromContext(ctx); ok {
		switch caller.Kind {
		case principal.APIKey:
			entry.AdminID, entry.APIKeyID = "", caller.ID
		case principal.Admin:
			if entry.AdminID == "" {
				entry.AdminID = caller.ID
			}
		}
	}
	defer func() {
		if err != nil {
			r.logger.Error("audit record failed", "action", entry.Action, "target_kind", entry.TargetKind, "target_id", entry.TargetID, "request_id", entry.RequestID, "error", err)
		}
	}()
	if entry.ID == "" {
		id, err := security.RandomID("audit")
		if err != nil {
			return err
		}
		entry.ID = id
	}
	if entry.CreatedAt == 0 {
		entry.CreatedAt = time.Now().UTC().UnixMilli()
	}
	var adminID any
	if entry.AdminID != "" {
		adminID = entry.AdminID
	}
	var targetID any
	if entry.TargetID != "" {
		targetID = entry.TargetID
	}
	detailsJSON := ""
	if trimmed := strings.TrimSpace(string(entry.Details)); trimmed != "" && json.Valid([]byte(trimmed)) {
		detailsJSON = trimmed
	}
	_, err = db.ExecContext(ctx, `INSERT INTO audit_logs
        (id, admin_id, action, target_kind, target_id, target_label, summary, details_json, request_id, remote_addr, created_at, api_key_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULLIF(?,''))`,
		entry.ID, adminID, entry.Action, entry.TargetKind, targetID, strings.TrimSpace(entry.TargetLabel), entry.Summary, detailsJSON, entry.RequestID, entry.RemoteAddr, entry.CreatedAt, entry.APIKeyID)
	return err
}

type ListFilter struct {
	Page       int
	PageSize   int
	Search     string
	TargetKind string
	Action     string
	From       *int64
	To         *int64
}

func escapeLike(value string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(value)
}

func (r *Repository) List(ctx context.Context, filter ListFilter) ([]Entry, int, error) {
	where := []string{"1=1"}
	args := make([]any, 0, 12)
	if search := strings.TrimSpace(filter.Search); search != "" {
		pattern := "%" + escapeLike(search) + "%"
		where = append(where, `(a.summary LIKE ? ESCAPE '\' OR a.target_label LIKE ? ESCAPE '\' OR a.details_json LIKE ? ESCAPE '\' OR COALESCE(a.target_id, '') LIKE ? ESCAPE '\' OR a.request_id LIKE ? ESCAPE '\' OR a.remote_addr LIKE ? ESCAPE '\' OR COALESCE(a.api_key_id, '') LIKE ? ESCAPE '\' OR a.action LIKE ? ESCAPE '\')`)
		args = append(args, pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern)
	}
	if targetKind := strings.TrimSpace(filter.TargetKind); targetKind != "" && targetKind != "all" {
		where = append(where, "a.target_kind = ?")
		args = append(args, targetKind)
	}
	if action := strings.TrimSpace(filter.Action); action != "" && action != "all" {
		where = append(where, "a.action = ?")
		args = append(args, action)
	}
	if filter.From != nil {
		where = append(where, "a.created_at >= ?")
		args = append(args, *filter.From)
	}
	if filter.To != nil {
		where = append(where, "a.created_at <= ?")
		args = append(args, *filter.To)
	}
	entries, total, _, err := sqlite.ReadPage(ctx, r.db, sqlite.PageQuery{
		Columns: auditListColumns,
		From:    " FROM audit_logs a WHERE " + strings.Join(where, " AND "), Order: "a.created_at DESC,a.id DESC",
		Args: args, Page: filter.Page, Size: filter.PageSize,
	}, scanListEntry)
	return entries, total, err
}
