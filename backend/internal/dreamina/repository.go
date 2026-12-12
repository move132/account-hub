package dreamina

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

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

type scanner interface{ Scan(...any) error }

func scanRecord(row scanner) (Record, error) {
	var record Record
	var next, checked, refreshed sql.NullInt64
	err := row.Scan(&record.ID, &record.Email, &record.Password, &record.SessionID, &record.SessionExpiresAt,
		&record.Status, &record.CheckState, &record.CreditBalance, &record.Note, &next, &checked, &refreshed,
		&record.LastErrorCode, &record.LastErrorMessage, &record.CreatedAt, &record.UpdatedAt, &record.CredentialVersion, &record.RefreshFailures)
	if next.Valid {
		record.NextRefreshAt = &next.Int64
	}
	if checked.Valid {
		record.LastCheckedAt = &checked.Int64
	}
	if refreshed.Valid {
		record.LastRefreshedAt = &refreshed.Int64
	}
	if errors.Is(err, sql.ErrNoRows) {
		return Record{}, ErrNotFound
	}
	return record, err
}

func (r *Repository) Create(ctx context.Context, input CreateInput) (Record, error) {
	return r.createRecord(ctx, r.db, input)
}

func (r *Repository) CreateWithCommit(ctx context.Context, input CreateInput, after func(context.Context, *sql.Tx, Record) error) (Record, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return Record{}, err
	}
	defer tx.Rollback()
	record, err := r.createRecord(ctx, tx, input)
	if err != nil {
		return Record{}, err
	}
	if after != nil {
		if err := after(ctx, tx, record); err != nil {
			return Record{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return Record{}, err
	}
	return record, nil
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
	_, err = db.ExecContext(ctx, `INSERT INTO dreamina_accounts
        (id, email, password, session_id, session_expires_at, status, note, created_at, updated_at)
        VALUES(?, ?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?)`, id, input.Email, input.Password, input.SessionID,
		input.SessionExpiresAt, status, input.Note, now, now)
	if err != nil {
		return Record{}, err
	}
	return scanRecord(db.QueryRowContext(ctx, "SELECT "+accountColumns+" FROM dreamina_accounts WHERE id = ?", id))
}

func (r *Repository) Get(ctx context.Context, id string) (Record, error) {
	return scanRecord(r.db.QueryRowContext(ctx, "SELECT "+accountColumns+" FROM dreamina_accounts WHERE id = ?", id))
}

func (r *Repository) ExistingSessionIDs(ctx context.Context, ids []string) (map[string]struct{}, error) {
	existing := make(map[string]struct{})
	for start := 0; start < len(ids); start += 400 {
		batch := ids[start:min(start+400, len(ids))]
		args := make([]any, len(batch))
		for index, id := range batch {
			args[index] = id
		}
		placeholders := strings.TrimSuffix(strings.Repeat("?,", len(batch)), ",")
		rows, err := r.db.QueryContext(ctx, "SELECT session_id FROM dreamina_accounts WHERE session_id <> '' AND session_id IN ("+placeholders+")", args...)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return nil, err
			}
			existing[id] = struct{}{}
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
	}
	return existing, nil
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
	labels := make(map[string]string, len(ids))
	for start := 0; start < len(ids); start += 400 {
		batch := ids[start:min(start+400, len(ids))]
		args := make([]any, len(batch))
		for i, id := range batch {
			args[i] = id
		}
		placeholders := strings.TrimSuffix(strings.Repeat("?,", len(batch)), ",")
		rows, err := r.db.QueryContext(ctx, "SELECT id, CASE WHEN email <> '' THEN email ELSE id END FROM dreamina_accounts WHERE id IN ("+placeholders+")", args...)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var id, label string
			if err := rows.Scan(&id, &label); err != nil {
				rows.Close()
				return nil, err
			}
			labels[id] = label
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
	}
	return labels, nil
}

func (r *Repository) List(ctx context.Context, filter ListFilter) ([]Record, int, error) {
	if filter.Page < 1 {
		filter.Page = 1
	}
	if filter.PageSize < 1 || filter.PageSize > 500 {
		filter.PageSize = 20
	}
	where := []string{"1=1"}
	args := []any{}
	if filter.Search != "" {
		where = append(where, "(email LIKE ? OR note LIKE ?)")
		search := "%" + filter.Search + "%"
		args = append(args, search, search)
	}
	if filter.Status == "enabled" || filter.Status == "disabled" {
		where = append(where, "status = ?")
		args = append(args, filter.Status)
	}
	switch filter.CheckState {
	case "unchecked", "valid", "invalid", "error":
		where = append(where, "check_state = ?")
		args = append(args, filter.CheckState)
	}
	clause := strings.Join(where, " AND ")
	// Count and page must share a snapshot even if rows change while paging.
	tx, err := r.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, 0, err
	}
	defer tx.Rollback()
	var total int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(1) FROM dreamina_accounts WHERE "+clause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	sortColumn := map[string]string{"email": "email", "status": "status", "updated_at": "updated_at", "created_at": "created_at"}[filter.Sort]
	if sortColumn == "" {
		sortColumn = "created_at"
	}
	order := "DESC"
	if strings.EqualFold(filter.Order, "asc") {
		order = "ASC"
	}
	queryArgs := append(append([]any{}, args...), filter.PageSize, (filter.Page-1)*filter.PageSize)
	rows, err := tx.QueryContext(ctx, "SELECT "+accountColumns+" FROM dreamina_accounts WHERE "+clause+" ORDER BY "+sortColumn+" "+order+", id "+order+" LIMIT ? OFFSET ?", queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	items := make([]Record, 0, filter.PageSize)
	for rows.Next() {
		item, err := scanRecord(rows)
		if err != nil {
			return nil, 0, err
		}
		items = append(items, item)
	}
	return items, total, rows.Err()
}

func (r *Repository) Update(ctx context.Context, id string, input UpdateInput) (Record, error) {
	sets, args := []string{}, []any{}
	add := func(column string, value any) { sets, args = append(sets, column+" = ?"), append(args, value) }
	if input.Email != nil {
		add("email", *input.Email)
	}
	if input.Password != nil {
		add("password", *input.Password)
	}
	if input.SessionID != nil {
		add("session_id", *input.SessionID)
	}
	if input.SessionExpiresAt != nil {
		sets, args = append(sets, "session_expires_at = NULLIF(?, '')"), append(args, *input.SessionExpiresAt)
	}
	if input.Status != nil {
		add("status", *input.Status)
	}
	if input.Note != nil {
		add("note", *input.Note)
	}
	if len(sets) == 0 {
		return r.Get(ctx, id)
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return Record{}, err
	}
	defer tx.Rollback()
	current, err := scanRecord(tx.QueryRowContext(ctx, "SELECT "+accountColumns+" FROM dreamina_accounts WHERE id = ?", id))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return Record{}, ErrNotFound
		}
		return Record{}, err
	}
	// Older clients omit the version. Metadata-only edits never overwrite a refresh.
	writesCredentials := input.Email != nil || input.Password != nil || input.SessionID != nil || input.SessionExpiresAt != nil
	if writesCredentials && input.ExpectedCredentialVersion != nil && *input.ExpectedCredentialVersion != current.CredentialVersion {
		return Record{}, ErrCredentialConflict
	}
	credentialsChanged := (input.Email != nil && *input.Email != current.Email) ||
		(input.Password != nil && *input.Password != current.Password) ||
		(input.SessionID != nil && *input.SessionID != current.SessionID)
	expiryChanged := input.SessionExpiresAt != nil && *input.SessionExpiresAt != current.SessionExpiresAt
	if credentialsChanged || expiryChanged {
		sets = append(sets, "credential_version = credential_version + 1")
	}
	if credentialsChanged {
		sets = append(sets, "refresh_failures = 0", "check_state = 'unchecked'", "last_checked_at = NULL", "last_error_code = NULL", "last_error_message = NULL")
	}
	sets = append(sets, "updated_at = ?")
	args = append(args, time.Now().UTC().UnixMilli(), id, current.CredentialVersion)
	result, err := tx.ExecContext(ctx, "UPDATE dreamina_accounts SET "+strings.Join(sets, ", ")+" WHERE id = ? AND credential_version = ?", args...)
	if err != nil {
		return Record{}, err
	}
	changed, _ := result.RowsAffected()
	if changed == 0 {
		return Record{}, ErrCredentialConflict
	}
	updated, err := scanRecord(tx.QueryRowContext(ctx, "SELECT "+accountColumns+" FROM dreamina_accounts WHERE id = ?", id))
	if err != nil {
		return Record{}, err
	}
	if err := tx.Commit(); err != nil {
		return Record{}, err
	}
	return updated, nil
}

func (r *Repository) Delete(ctx context.Context, id string) error {
	result, err := r.db.ExecContext(ctx, "DELETE FROM dreamina_accounts WHERE id = ?", id)
	if err != nil {
		return err
	}
	changed, _ := result.RowsAffected()
	if changed == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) Attempts(ctx context.Context, accountID string, page, pageSize int) ([]Attempt, int, int, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 500 {
		pageSize = 10
	}
	// The count and the page must read the same snapshot, otherwise rows inserted
	// by the scheduler in between shift the offset and skip or repeat history.
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, 0, page, err
	}
	defer tx.Rollback()
	var total int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(1) FROM dreamina_refresh_attempts WHERE account_id = ?", accountID).Scan(&total); err != nil {
		return nil, 0, page, err
	}
	if totalPages := (total + pageSize - 1) / pageSize; totalPages > 0 && page > totalPages {
		page = totalPages
	}
	rows, err := tx.QueryContext(ctx, `SELECT id, COALESCE(account_id, ''), target_label, operation, status,
        COALESCE(error_code, ''), COALESCE(error_message, ''), started_at, completed_at
        FROM dreamina_refresh_attempts WHERE account_id = ? ORDER BY started_at DESC, id DESC LIMIT ? OFFSET ?`, accountID, pageSize, (page-1)*pageSize)
	if err != nil {
		return nil, 0, page, err
	}
	defer rows.Close()
	items := make([]Attempt, 0, pageSize)
	for rows.Next() {
		var item Attempt
		var completed sql.NullInt64
		if err := rows.Scan(&item.ID, &item.AccountID, &item.TargetLabel, &item.Operation, &item.Status,
			&item.ErrorCode, &item.ErrorMessage, &item.StartedAt, &completed); err != nil {
			return nil, 0, page, err
		}
		if completed.Valid {
			item.CompletedAt = &completed.Int64
		}
		items = append(items, item)
	}
	return items, total, page, rows.Err()
}

func (r *Repository) DueIDs(ctx context.Context, now int64, limit int) ([]string, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT id FROM dreamina_accounts WHERE status = 'enabled'
        AND COALESCE(next_refresh_at, 0) <= ?
        AND NOT EXISTS (
            SELECT 1 FROM job_items i JOIN jobs j ON j.id = i.job_id
            WHERE i.target_id = dreamina_accounts.id AND j.target_kind = 'dreamina' AND j.action = 'refresh'
            AND i.state IN ('queued', 'running') AND j.state IN ('queued', 'running')
        )
        ORDER BY COALESCE(next_refresh_at, 0), created_at LIMIT ?`, now, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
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
