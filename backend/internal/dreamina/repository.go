package dreamina

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"account-hub/internal/accountstore"
	"account-hub/pkg/apperror"
	"account-hub/pkg/security"
	"account-hub/pkg/sqlite"
)

var ErrNotFound = apperror.Wrap(apperror.NotFound, "账号不存在", sql.ErrNoRows)

var ErrCredentialConflict = apperror.New(apperror.Conflict, "凭据已被其他操作更新，请重试")

type Repository struct{ db *sql.DB }

func NewRepository(db *sql.DB) *Repository { return &Repository{db: db} }

const accountColumns = `id, email, password, session_id, COALESCE(session_expires_at, ''), status,
    check_state, credit_balance, note, next_refresh_at, last_checked_at, last_refreshed_at,
    COALESCE(last_error_code, ''), COALESCE(last_error_message, ''), created_at, updated_at, credential_version, refresh_failures`

func scanRecord(row accountstore.Scanner) (Record, error) {
	var record Record
	err := row.Scan(&record.ID, &record.Email, &record.Password, &record.SessionID, &record.SessionExpiresAt,
		&record.Status, &record.CheckState, &record.CreditBalance, &record.Note, &record.NextRefreshAt, &record.LastCheckedAt, &record.LastRefreshedAt,
		&record.LastErrorCode, &record.LastErrorMessage, &record.CreatedAt, &record.UpdatedAt, &record.CredentialVersion, &record.RefreshFailures)
	if errors.Is(err, sql.ErrNoRows) {
		return Record{}, ErrNotFound
	}
	return record, err
}

func (r *Repository) Create(ctx context.Context, input CreateInput) (Record, error) {
	return r.createRecord(ctx, r.db, input)
}

func (r *Repository) CreateWithCommit(ctx context.Context, input CreateInput, after func(context.Context, *sql.Tx, Record) error) (Record, error) {
	return accountstore.CreateWithCommit(ctx, r.db, input, r.createRecord, after)
}

func (r *Repository) createRecord(ctx context.Context, db sqlite.DBTX, input CreateInput) (Record, error) {
	id, err := security.RandomID("dream")
	if err != nil {
		return Record{}, err
	}
	now := time.Now().UTC().UnixMilli()
	status := input.Status
	if status == "" {
		status = "enabled"
	}
	return scanRecord(db.QueryRowContext(ctx, `INSERT INTO dreamina_accounts
        (id, email, password, session_id, session_expires_at, status, note, created_at, updated_at)
        VALUES(?, ?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?) RETURNING `+accountColumns, id, input.Email, input.Password, input.SessionID,
		input.SessionExpiresAt, status, input.Note, now, now))
}

func (r *Repository) Get(ctx context.Context, id string) (Record, error) {
	return scanRecord(r.db.QueryRowContext(ctx, "SELECT "+accountColumns+" FROM dreamina_accounts WHERE id = ?", id))
}

func (r *Repository) ExistingSessionIDs(ctx context.Context, ids []string) (map[string]struct{}, error) {
	return sqlite.StringSet(ctx, r.db,
		"SELECT session_id FROM dreamina_accounts WHERE session_id <> '' AND session_id IN", ids)
}

func (r *Repository) ActiveSessionIDs(ctx context.Context) ([]string, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT session_id FROM dreamina_accounts
        WHERE status = 'enabled' AND session_id <> '' ORDER BY created_at ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := make([]string, 0)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (r *Repository) TargetLabels(ctx context.Context, ids []string) (map[string]string, error) {
	return sqlite.StringMap(ctx, r.db,
		"SELECT id, COALESCE(NULLIF(email,''),id) FROM dreamina_accounts WHERE id IN", ids)
}

func (r *Repository) List(ctx context.Context, filter ListFilter) ([]Record, int, error) {
	return accountstore.List(ctx, r.db, accountstore.Dreamina, accountColumns, filter, scanRecord)
}

func (r *Repository) Update(ctx context.Context, id string, input UpdateInput) (Record, error) {
	return accountstore.Update(ctx, r.db, accountstore.Dreamina, accountColumns, id,
		input.ExpectedCredentialVersion, ErrCredentialConflict, scanRecord, func(old Record, c *accountstore.Changes) int {
			c.Credential("email", input.Email, old.Email)
			c.Credential("password", input.Password, old.Password)
			c.Credential("session_id", input.SessionID, old.SessionID)
			c.Expiry("session_expires_at", input.SessionExpiresAt, old.SessionExpiresAt)
			c.Set("status", input.Status)
			c.Set("note", input.Note)
			return old.CredentialVersion
		})
}

func (r *Repository) Delete(ctx context.Context, id string) error {
	_, err := r.DeleteReturning(ctx, id)
	return err
}

func (r *Repository) DeleteReturning(ctx context.Context, id string) (Record, error) {
	return scanRecord(r.db.QueryRowContext(ctx, "DELETE FROM dreamina_accounts WHERE id = ? RETURNING "+accountColumns, id))
}

func (r *Repository) Attempts(ctx context.Context, accountID string, page, pageSize int) ([]Attempt, int, int, error) {
	return accountstore.Attempts(ctx, r.db, accountstore.Dreamina, accountID, page, pageSize, func(row accountstore.Scanner) (Attempt, error) {
		var item Attempt
		err := row.Scan(&item.ID, &item.AccountID, &item.TargetLabel, &item.Operation, &item.Status,
			&item.ErrorCode, &item.ErrorMessage, &item.StartedAt, &item.CompletedAt)
		return item, err
	})
}

func (r *Repository) DueIDs(ctx context.Context, now int64, limit int) ([]string, error) {
	return accountstore.Dreamina.DueIDs(ctx, r.db, now, limit)
}

func (r *Repository) SetStatus(ctx context.Context, id, status string) error {
	if status != "enabled" && status != "disabled" {
		return apperror.New(apperror.Validation, "invalid status")
	}
	result, err := r.db.ExecContext(ctx, "UPDATE dreamina_accounts SET status = ?, updated_at = ? WHERE id = ?", status, time.Now().UTC().UnixMilli(), id)
	if err != nil {
		return err
	}
	changed, _ := result.RowsAffected()
	if changed == 0 {
		return ErrNotFound
	}
	return nil
}

func IsUniqueError(err error) bool {
	var driverErr interface{ Code() int }
	return errors.As(err, &driverErr) && (driverErr.Code() == 2067 || driverErr.Code() == 1555)
}
