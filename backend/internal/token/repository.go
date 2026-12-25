package token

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

var ErrEmailConflict = apperror.New(apperror.Conflict, "该邮箱存在多个 GPT账号，请使用列表或按 ID 查询")

type Repository struct{ db *sql.DB }

func NewRepository(db *sql.DB) *Repository { return &Repository{db: db} }

const tokenColumns = `id, name, email, access_token, session_token, COALESCE(access_expires_at, ''),
    status, check_state, note, next_refresh_at, last_checked_at,
    last_refreshed_at, COALESCE(last_error_code, ''), COALESCE(last_error_message, ''),
    created_at, updated_at, credential_version, refresh_failures`

func scanRecord(row accountstore.Scanner) (Record, error) {
	var record Record
	err := row.Scan(&record.ID, &record.Name, &record.Email, &record.AccessToken, &record.SessionToken,
		&record.AccessExpiresAt, &record.Status, &record.CheckState,
		&record.Note, &record.NextRefreshAt, &record.LastCheckedAt, &record.LastRefreshedAt, &record.LastErrorCode,
		&record.LastErrorMessage, &record.CreatedAt, &record.UpdatedAt, &record.CredentialVersion, &record.RefreshFailures)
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
	id, err := security.RandomID("tok")
	if err != nil {
		return Record{}, err
	}
	now := time.Now().UTC().UnixMilli()
	status := input.Status
	if status == "" {
		status = "enabled"
	}
	return scanRecord(db.QueryRowContext(ctx, `INSERT INTO tokens
        (id, name, email, access_token, session_token, access_expires_at, status, note, created_at, updated_at)
        VALUES(?, ?, ?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?) RETURNING `+tokenColumns, id, input.Name, input.Email, input.AccessToken,
		input.SessionToken, input.AccessExpiresAt, status, input.Note, now, now))
}

func (r *Repository) Get(ctx context.Context, id string) (Record, error) {
	return scanRecord(r.db.QueryRowContext(ctx, "SELECT "+tokenColumns+" FROM tokens WHERE id = ?", id))
}

func (r *Repository) GetByEmail(ctx context.Context, email string) (Record, error) {
	rows, err := r.db.QueryContext(ctx, "SELECT "+tokenColumns+" FROM tokens WHERE email = ? LIMIT 2", email)
	if err != nil {
		return Record{}, err
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return Record{}, err
		}
		return Record{}, ErrNotFound
	}
	record, err := scanRecord(rows)
	if err != nil {
		return Record{}, err
	}
	if rows.Next() {
		return Record{}, ErrEmailConflict
	}
	if err := rows.Err(); err != nil {
		return Record{}, err
	}
	return record, nil
}

func (r *Repository) TargetLabels(ctx context.Context, ids []string) (map[string]string, error) {
	return sqlite.StringMap(ctx, r.db,
		"SELECT id, COALESCE(NULLIF(email,''),NULLIF(name,''),id) FROM tokens WHERE id IN", ids)
}

func (r *Repository) List(ctx context.Context, filter ListFilter) ([]Record, int, error) {
	return accountstore.List(ctx, r.db, accountstore.Token, tokenColumns, filter, scanRecord)
}

const accessTokenLookup = "SELECT access_token FROM tokens WHERE access_token IN"

func (r *Repository) existingImportTokens(ctx context.Context, access, sessions []string) (map[string]struct{}, map[string]struct{}, error) {
	if len(access) == 0 {
		return nil, nil, nil
	}
	// Both lookups use one snapshot so a concurrent import cannot change a skip into a conflict.
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback()
	existingAccess, err := sqlite.StringSet(ctx, tx, accessTokenLookup, access)
	if err != nil {
		return nil, nil, err
	}
	existingSessions, err := sqlite.StringSet(ctx, tx, "SELECT session_token FROM tokens WHERE session_token <> '' AND session_token IN", sessions)
	return existingAccess, existingSessions, err
}

func (r *Repository) AccessTokensByIDs(ctx context.Context, ids []string) (map[string]string, error) {
	return sqlite.StringMap(ctx, r.db, "SELECT id, access_token FROM tokens WHERE id IN", ids)
}

func (r *Repository) Update(ctx context.Context, id string, input UpdateInput) (Record, error) {
	return accountstore.Update(ctx, r.db, accountstore.Token, tokenColumns, id,
		input.ExpectedCredentialVersion, ErrCredentialConflict, scanRecord, func(old Record, c *accountstore.Changes) int {
			c.Set("name", input.Name)
			c.Set("email", input.Email)
			c.Credential("access_token", input.AccessToken, old.AccessToken)
			c.Credential("session_token", input.SessionToken, old.SessionToken)
			c.Expiry("access_expires_at", input.AccessExpiresAt, old.AccessExpiresAt)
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
	return scanRecord(r.db.QueryRowContext(ctx, "DELETE FROM tokens WHERE id = ? RETURNING "+tokenColumns, id))
}

func (r *Repository) Attempts(ctx context.Context, tokenID string, page, pageSize int) ([]Attempt, int, int, error) {
	return accountstore.Attempts(ctx, r.db, accountstore.Token, tokenID, page, pageSize, func(row accountstore.Scanner) (Attempt, error) {
		var item Attempt
		err := row.Scan(&item.ID, &item.TokenID, &item.TargetLabel, &item.Operation, &item.Status,
			&item.ErrorCode, &item.ErrorMessage, &item.StartedAt, &item.CompletedAt)
		return item, err
	})
}

func (r *Repository) DueIDs(ctx context.Context, now int64, limit int) ([]string, error) {
	return accountstore.Token.DueIDs(ctx, r.db, now, limit)
}

func (r *Repository) SetStatus(ctx context.Context, id, status string) error {
	if status != "enabled" && status != "disabled" {
		return apperror.New(apperror.Validation, "invalid status")
	}
	result, err := r.db.ExecContext(ctx, "UPDATE tokens SET status = ?, updated_at = ? WHERE id = ?", status, time.Now().UTC().UnixMilli(), id)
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
