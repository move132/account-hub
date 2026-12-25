package audit

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"account-hub/pkg/sqlite"
)

const resolvedTargetLabelExpr = `COALESCE(
	NULLIF(a.target_label, ''),
	CASE
		WHEN a.target_kind = 'job' OR COALESCE(a.target_id, '') LIKE 'job_%' THEN COALESCE(
			(SELECT CASE
				WHEN COUNT(*) = 0 THEN ''
				WHEN COUNT(*) = 1 THEN MIN(ji.target_label)
				ELSE MIN(ji.target_label) || ' 等 ' || COUNT(*) || ' 个'
			 END FROM job_items ji WHERE ji.job_id = a.target_id AND ji.target_label <> ''),
			''
		)
		WHEN a.target_kind = 'token' THEN COALESCE(
			(SELECT COALESCE(NULLIF(t.email, ''), NULLIF(t.name, '')) FROM tokens t WHERE t.id = a.target_id),
			(SELECT NULLIF(ji.target_label, '') FROM job_items ji WHERE ji.target_id = a.target_id AND ji.target_label <> '' ORDER BY ji.rowid DESC LIMIT 1),
			''
		)
		WHEN a.target_kind = 'dreamina' THEN COALESCE(
			(SELECT NULLIF(d.email, '') FROM dreamina_accounts d WHERE d.id = a.target_id),
			(SELECT NULLIF(ji.target_label, '') FROM job_items ji WHERE ji.target_id = a.target_id AND ji.target_label <> '' ORDER BY ji.rowid DESC LIMIT 1),
			''
		)
		WHEN a.target_kind = 'api_key' THEN COALESCE(
			(SELECT NULLIF(k.name, '') FROM api_keys k WHERE k.id = a.target_id),
			''
		)
		ELSE ''
	END
)`

const auditBaseColumns = `a.id, COALESCE(a.admin_id, ''), COALESCE((SELECT u.username FROM admins u WHERE u.id = a.admin_id), ''),
	a.action, a.target_kind, COALESCE(a.target_id, ''), ` + resolvedTargetLabelExpr + `,
	a.summary, a.request_id, a.remote_addr, a.created_at,
	COALESCE(a.api_key_id, ''), COALESCE((SELECT k.name FROM api_keys k WHERE k.id = a.api_key_id), '')`

const auditListColumns = auditBaseColumns + `, a.details_json <> ''`
const auditDetailColumns = auditBaseColumns + `, a.details_json`

func scanListEntry(row sqlite.Scanner) (Entry, error) {
	var e Entry
	err := row.Scan(
		&e.ID, &e.AdminID, &e.AdminUsername, &e.Action, &e.TargetKind, &e.TargetID, &e.TargetLabel,
		&e.Summary, &e.RequestID, &e.RemoteAddr, &e.CreatedAt, &e.APIKeyID, &e.APIKeyName, &e.HasDetails,
	)
	return e, err
}

func (r *Repository) Get(ctx context.Context, id string) (Entry, error) {
	var e Entry
	var rawDetails string
	err := r.db.QueryRowContext(ctx, "SELECT "+auditDetailColumns+" FROM audit_logs a WHERE a.id = ?", id).Scan(
		&e.ID, &e.AdminID, &e.AdminUsername, &e.Action, &e.TargetKind, &e.TargetID, &e.TargetLabel,
		&e.Summary, &e.RequestID, &e.RemoteAddr, &e.CreatedAt, &e.APIKeyID, &e.APIKeyName, &rawDetails,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return Entry{}, ErrNotFound
	}
	if err != nil {
		return Entry{}, err
	}
	if trimmed := strings.TrimSpace(rawDetails); trimmed != "" && json.Valid([]byte(trimmed)) {
		e.Details = json.RawMessage(trimmed)
		e.HasDetails = true
	}
	if exists, ok := r.targetExists(ctx, e.TargetKind, e.TargetID); ok {
		e.TargetExists = &exists
	}
	if len(e.Details) == 0 && isJobTarget(e.TargetKind, e.TargetID) {
		if fallback := r.legacyJobDetails(ctx, e.TargetID); len(fallback) > 0 {
			e.Details = fallback
			e.HasDetails = true
		}
	}
	return e, nil
}

func isJobTarget(kind, id string) bool {
	return id != "" && (kind == "job" || strings.HasPrefix(id, "job_"))
}

func (r *Repository) targetExists(ctx context.Context, kind, id string) (bool, bool) {
	if id == "" {
		return false, false
	}
	var query string
	switch {
	case isJobTarget(kind, id):
		query = "SELECT EXISTS(SELECT 1 FROM jobs WHERE id = ?)"
	case kind == "token":
		query = "SELECT EXISTS(SELECT 1 FROM tokens WHERE id = ?)"
	case kind == "dreamina":
		query = "SELECT EXISTS(SELECT 1 FROM dreamina_accounts WHERE id = ?)"
	default:
		return false, false
	}
	var exists bool
	if err := r.db.QueryRowContext(ctx, query, id).Scan(&exists); err != nil {
		return false, false
	}
	return exists, true
}

func (r *Repository) legacyJobDetails(ctx context.Context, jobID string) json.RawMessage {
	var targetKind, action, state string
	var total, succeeded, failed int
	err := r.db.QueryRowContext(ctx, `SELECT target_kind, action, state, total, succeeded, failed FROM jobs WHERE id = ?`, jobID).
		Scan(&targetKind, &action, &state, &total, &succeeded, &failed)
	if err != nil {
		return nil
	}
	const maxItems = 200
	rows, err := r.db.QueryContext(ctx, `SELECT COALESCE(target_id, ''), target_label, state, COALESCE(error_message, '')
		FROM job_items WHERE job_id = ? ORDER BY rowid ASC LIMIT ?`, jobID, maxItems+1)
	if err != nil {
		return nil
	}
	defer rows.Close()
	type itemTarget struct {
		ID           string `json:"id,omitempty"`
		Label        string `json:"label"`
		State        string `json:"state,omitempty"`
		ErrorMessage string `json:"error_message,omitempty"`
	}
	targets := make([]itemTarget, 0)
	truncated := false
	for rows.Next() {
		var item itemTarget
		if err := rows.Scan(&item.ID, &item.Label, &item.State, &item.ErrorMessage); err != nil {
			return nil
		}
		if len(targets) >= maxItems {
			truncated = true
			break
		}
		targets = append(targets, item)
	}
	if err := rows.Err(); err != nil {
		return nil
	}
	return MarshalDetails(map[string]any{
		"job_id": jobID, "target_kind": targetKind, "action": action, "state": state,
		"total": total, "succeeded": succeeded, "failed": failed,
		"targets": targets, "truncated": truncated,
	})
}
