package token

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"account-hub/pkg/sqlite"
	"account-hub/pkg/upstream"
)

// completeOperation commits the account outcome and its history together. Network
// calls finish before this transaction begins. CredentialVersion fences stale
// responses without rejecting concurrent edits to names and notes.
func (r *Repository) completeOperation(ctx context.Context, record Record, attempt Attempt, assignments string, args ...any) (Record, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return Record{}, err
	}
	defer tx.Rollback()
	args = append(args, record.ID, record.CredentialVersion)
	result, err := tx.ExecContext(ctx, "UPDATE tokens SET "+assignments+" WHERE id = ? AND credential_version = ?", args...)
	if err != nil {
		return Record{}, err
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return Record{}, err
	}
	if changed == 0 {
		var exists int
		if err := tx.QueryRowContext(ctx, "SELECT 1 FROM tokens WHERE id = ?", record.ID).Scan(&exists); err != nil {
			return Record{}, err
		}
		return Record{}, ErrCredentialConflict
	}
	result, err = tx.ExecContext(ctx, `INSERT INTO token_refresh_attempts
 (id, token_id, target_label, operation, status, error_code, error_message, started_at, completed_at, operation_key, resume_credential_version)
 VALUES (?, ?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''), ?, ?, ?, ?)
 ON CONFLICT(id) DO UPDATE SET target_label = excluded.target_label, status = excluded.status,
 error_code = excluded.error_code, error_message = excluded.error_message, completed_at = excluded.completed_at,
 resume_credential_version = excluded.resume_credential_version
 WHERE token_refresh_attempts.resume_credential_version = ? AND token_refresh_attempts.operation_key = excluded.operation_key`,
		attempt.ID, record.ID, attempt.TargetLabel, attempt.Operation, attempt.Status, attempt.ErrorCode, attempt.ErrorMessage,
		attempt.StartedAt, attempt.CompletedAt, attempt.OperationKey, attempt.resumeCredentialVersion, record.CredentialVersion)
	if err != nil {
		return Record{}, err
	}
	changed, err = result.RowsAffected()
	if err != nil {
		return Record{}, err
	}
	if changed == 0 {
		return Record{}, ErrCredentialConflict
	}
	updated, err := scanRecord(tx.QueryRowContext(ctx, "SELECT "+tokenColumns+" FROM tokens WHERE id = ?", record.ID))
	if err != nil {
		return Record{}, err
	}
	if err := tx.Commit(); err != nil {
		return Record{}, err
	}
	return updated, nil
}

func (r *Repository) CompleteCheck(ctx context.Context, record Record, state, value, code, message string, attempt Attempt) (Record, error) {
	now := *attempt.CompletedAt
	return r.completeOperation(ctx, record, attempt, `check_state = ?,
 email = CASE WHEN ? <> '' THEN ? ELSE email END,
 last_checked_at = ?, last_error_code = NULLIF(?, ''), last_error_message = NULLIF(?, ''),
 updated_at = ?`, state, value, value, now, code, message, now)
}

func (r *Repository) RecordRefreshFailure(ctx context.Context, record Record, next int64, attempt Attempt) (Record, error) {
	now := *attempt.CompletedAt
	return r.completeOperation(ctx, record, attempt, `next_refresh_at = ?, last_error_code = NULLIF(?, ''),
  last_error_message = NULLIF(?, ''), refresh_failures = refresh_failures + 1, updated_at = ?`,
		next, attempt.ErrorCode, attempt.ErrorMessage, now)
}

func (r *Repository) CompleteRefresh(ctx context.Context, record Record, result RefreshResult, profile Profile, next int64, attempt Attempt) (Record, error) {
	now := *attempt.CompletedAt
	if attempt.Status == "failed" {
		if result.AccessToken != "" {
			if attempt.ErrorCode == upstream.InvalidCredentials {
				sessionToken := record.SessionToken
				if result.SessionToken != "" {
					sessionToken = result.SessionToken
				}
				storedTokenRejected := result.AccessToken == record.AccessToken
				return r.completeOperation(ctx, record, attempt, `session_token = ?, next_refresh_at = ?,
 check_state = CASE WHEN ? THEN 'invalid' ELSE check_state END,
 last_checked_at = CASE WHEN ? THEN ? ELSE last_checked_at END,
 last_error_code = NULLIF(?, ''), last_error_message = NULLIF(?, ''),
 refresh_failures = refresh_failures + 1, credential_version = credential_version + CASE WHEN session_token <> ? THEN 1 ELSE 0 END,
 updated_at = ?`, sessionToken, next, storedTokenRejected, storedTokenRejected, now,
					attempt.ErrorCode, attempt.ErrorMessage, sessionToken, now)
			}
			return r.completeOperation(ctx, record, attempt, `access_token = ?,
 session_token = CASE WHEN ? <> '' THEN ? ELSE session_token END,
 access_expires_at = NULLIF(?, ''), check_state = 'error', last_checked_at = ?, next_refresh_at = ?,
 last_error_code = NULLIF(?, ''), last_error_message = NULLIF(?, ''),
 refresh_failures = refresh_failures + 1, credential_version = credential_version + 1, updated_at = ?`,
				result.AccessToken, result.SessionToken, result.SessionToken, result.Expires, now, next, attempt.ErrorCode, attempt.ErrorMessage, now)
		}
		return r.RecordRefreshFailure(ctx, record, next, attempt)
	}
	return r.completeOperation(ctx, record, attempt, `access_token = ?, session_token = ?,
 access_expires_at = NULLIF(?, ''), email = CASE WHEN ? <> '' THEN ? ELSE email END,
 check_state = 'valid', last_refreshed_at = ?, last_checked_at = ?, next_refresh_at = ?,
 last_error_code = NULL, last_error_message = NULL, refresh_failures = 0, credential_version = credential_version + 1,
 updated_at = ?`,
		result.AccessToken, result.SessionToken, result.Expires, profile.Email, profile.Email, now, now, next, now)
}

// Reschedule participates in the settings transaction without transferring table
// ownership to the settings package.
func (r *Repository) Reschedule(ctx context.Context, db sqlite.DBTX, intervalMillis int64) error {
	_, err := db.ExecContext(ctx, `UPDATE tokens SET next_refresh_at = CASE
 WHEN last_refreshed_at IS NULL THEN 0 ELSE last_refreshed_at + ? END WHERE status = 'enabled'`, intervalMillis)
	return err
}

// Once an upstream operation has finished, client disconnection must not prevent
// its local outcome from being recorded. The detached write is strictly bounded.
func completionContext(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
}

// WithOperationKey associates a stable application command ID with its committed
// outcome. This is deliberately independent of the job transport.
type operationKeyContext struct{}

func WithOperationKey(ctx context.Context, key string) context.Context {
	return context.WithValue(ctx, operationKeyContext{}, key)
}

func operationKey(ctx context.Context) string {
	key, _ := ctx.Value(operationKeyContext{}).(string)
	return key
}

type autoRefreshContext struct{}

func WithAutoRefresh(ctx context.Context) context.Context {
	return context.WithValue(ctx, autoRefreshContext{}, true)
}

func refreshTrigger(ctx context.Context) string {
	if auto, _ := ctx.Value(autoRefreshContext{}).(bool); auto {
		return "自动"
	}
	return "手动"
}

func (r *Repository) recordedOperation(ctx context.Context, id, operation string) (Attempt, bool, error) {
	key := operationKey(ctx)
	if key == "" {
		return Attempt{}, false, nil
	}
	var item Attempt
	var completed sql.NullInt64
	err := r.db.QueryRowContext(ctx, `SELECT id, COALESCE(token_id, ''), target_label, operation, status,
 COALESCE(error_code, ''), COALESCE(error_message, ''), started_at, completed_at, resume_credential_version
 FROM token_refresh_attempts WHERE operation_key = ? AND token_id = ? AND operation = ? LIMIT 1`, key, id, operation).
		Scan(&item.ID, &item.TokenID, &item.TargetLabel, &item.Operation, &item.Status,
			&item.ErrorCode, &item.ErrorMessage, &item.StartedAt, &completed, &item.resumeCredentialVersion)
	if errors.Is(err, sql.ErrNoRows) {
		return Attempt{}, false, nil
	}
	if err != nil {
		return Attempt{}, false, err
	}
	if completed.Valid {
		item.CompletedAt = &completed.Int64
	}
	item.OperationKey = key
	return item, true, nil
}

func (r *Repository) operationCompleted(ctx context.Context, id, operation string) (bool, error) {
	item, found, err := r.recordedOperation(ctx, id, operation)
	return found && item.Status == "succeeded", err
}
