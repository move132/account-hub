package accountimport

import (
	"context"
	"database/sql"
	"errors"
)

// Commit stores the result of a queued import in the account transaction.
// A crash after this commit but before job acknowledgement may cause another
// attempt. Never infer its outcome from an email or the current credentials.
func Commit(ctx context.Context, db *sql.DB, kind, itemID string, apply func(*sql.Tx) (string, error)) (err error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback()
		// database/sql may finish its automatic rollback before our last
		// statement or Commit. Let the worker recognize that interruption.
		if errors.Is(err, sql.ErrTxDone) && ctx.Err() != nil {
			err = ctx.Err()
		}
	}()

	if itemID != "" {
		var done bool
		var state string
		err := tx.QueryRowContext(ctx, `SELECT i.import_account_id IS NOT NULL, i.state
			FROM job_items i JOIN jobs j ON j.id=i.job_id
			WHERE i.id=? AND j.action='import' AND j.target_kind=?`, itemID, kind).Scan(&done, &state)
		if err != nil || done {
			return err
		}
		if state != "running" {
			return errors.New("import item is not running")
		}
	}

	id, err := apply(tx)
	if err != nil {
		return err
	}
	if itemID != "" {
		result, err := tx.ExecContext(ctx, `UPDATE job_items SET import_account_id=?
			WHERE id=? AND state='running' AND import_account_id IS NULL`, id, itemID)
		if err != nil {
			return err
		}
		if changed, err := result.RowsAffected(); err != nil {
			return err
		} else if changed != 1 {
			return errors.New("could not persist import result")
		}
	}
	return tx.Commit()
}

// ExistingID accepts a post-preview conflict only on the account's import
// identity. An unrelated unique violation remains a failed import.
func ExistingID(row *sql.Row, conflict error) (string, error) {
	var id string
	err := row.Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", conflict
	}
	return id, err
}
