package audit

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"account-hub/pkg/principal"
	"account-hub/pkg/security"
	"account-hub/pkg/sqlite"
)

type Entry struct {
	ID         string `json:"id"`
	AdminID    string `json:"admin_id,omitempty"`
	APIKeyID   string `json:"api_key_id,omitempty"`
	Action     string `json:"action"`
	TargetKind string `json:"target_kind"`
	TargetID   string `json:"target_id,omitempty"`
	Summary    string `json:"summary"`
	RequestID  string `json:"request_id"`
	RemoteAddr string `json:"remote_addr"`
	CreatedAt  int64  `json:"created_at"`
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
	_, err = db.ExecContext(ctx, `INSERT INTO audit_logs
        (id, admin_id, action, target_kind, target_id, summary, request_id, remote_addr, created_at, api_key_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULLIF(?,''))`,
		entry.ID, adminID, entry.Action, entry.TargetKind, targetID, entry.Summary, entry.RequestID, entry.RemoteAddr, entry.CreatedAt, entry.APIKeyID)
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
	page, pageSize := filter.Page, filter.PageSize
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 500 {
		pageSize = 20
	}
	where := []string{"1=1"}
	args := make([]any, 0, 10)
	if search := strings.TrimSpace(filter.Search); search != "" {
		pattern := "%" + escapeLike(search) + "%"
		where = append(where, `(summary LIKE ? ESCAPE '\' OR COALESCE(target_id, '') LIKE ? ESCAPE '\' OR request_id LIKE ? ESCAPE '\' OR remote_addr LIKE ? ESCAPE '\' OR COALESCE(api_key_id, '') LIKE ? ESCAPE '\' OR action LIKE ? ESCAPE '\')`)
		args = append(args, pattern, pattern, pattern, pattern, pattern, pattern)
	}
	if targetKind := strings.TrimSpace(filter.TargetKind); targetKind != "" && targetKind != "all" {
		where = append(where, "target_kind = ?")
		args = append(args, targetKind)
	}
	if action := strings.TrimSpace(filter.Action); action != "" && action != "all" {
		where = append(where, "action = ?")
		args = append(args, action)
	}
	if filter.From != nil {
		where = append(where, "created_at >= ?")
		args = append(args, *filter.From)
	}
	if filter.To != nil {
		where = append(where, "created_at <= ?")
		args = append(args, *filter.To)
	}
	whereClause := strings.Join(where, " AND ")
	var total int
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM audit_logs WHERE "+whereClause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	queryArgs := append(append(make([]any, 0, len(args)+2), args...), pageSize, (page-1)*pageSize)
	rows, err := r.db.QueryContext(ctx, `SELECT id, COALESCE(admin_id, ''), action, target_kind,
        COALESCE(target_id, ''), summary, request_id, remote_addr, created_at, COALESCE(api_key_id, '')
        FROM audit_logs WHERE `+whereClause+` ORDER BY created_at DESC LIMIT ? OFFSET ?`, queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	entries := make([]Entry, 0, pageSize)
	for rows.Next() {
		var entry Entry
		if err := rows.Scan(&entry.ID, &entry.AdminID, &entry.Action, &entry.TargetKind, &entry.TargetID, &entry.Summary, &entry.RequestID, &entry.RemoteAddr, &entry.CreatedAt, &entry.APIKeyID); err != nil {
			return nil, 0, fmt.Errorf("scan audit entry: %w", err)
		}
		entries = append(entries, entry)
	}
	return entries, total, rows.Err()
}
