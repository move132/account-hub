package accountstore

import (
	"context"
	"database/sql"

	"account-hub/pkg/sqlite"
)

func (p Provider) table() string {
	if p == Token {
		return "tokens"
	}
	return "dreamina_accounts"
}

// DueIDs uses the same deadline expression as the scheduler indexes.
// A refresh already in progress must not consume another batch slot.
func (p Provider) DueIDs(ctx context.Context, db *sql.DB, now int64, limit int) ([]string, error) {
	kind, condition := "dreamina", ""
	if p == Token {
		kind, condition = "token", " AND a.session_token <> ''"
	}
	rows, err := db.QueryContext(ctx, "SELECT a.id FROM "+p.table()+" a WHERE a.status='enabled'"+condition+`
		AND COALESCE(a.next_refresh_at,0)<=?
		AND NOT EXISTS (
			SELECT 1 FROM job_items i JOIN jobs j ON j.id=i.job_id
			WHERE i.target_id=a.id AND j.target_kind=? AND j.action='refresh'
			AND i.state IN ('queued','running') AND j.state IN ('queued','running')
		)
		ORDER BY COALESCE(a.next_refresh_at,0),a.created_at LIMIT ?`, now, kind, limit)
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

// CreateWithCommit stores the account and optional command receipt together.
func CreateWithCommit[I, R any](ctx context.Context, db *sql.DB, input I,
	create func(context.Context, sqlite.DBTX, I) (R, error),
	after func(context.Context, *sql.Tx, R) error,
) (R, error) {
	var zero R
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return zero, err
	}
	defer tx.Rollback()
	record, err := create(ctx, tx, input)
	if err == nil && after != nil {
		err = after(ctx, tx, record)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		return zero, err
	}
	return record, nil
}
