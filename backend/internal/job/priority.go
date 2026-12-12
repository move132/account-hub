package job

import (
	"context"
	"database/sql"
)

func (m *Manager) ActiveAutoItems(ctx context.Context, targetKind, action string) (int, error) {
	var count int
	err := m.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM job_items i JOIN jobs j ON j.id = i.job_id
        WHERE j.target_kind = ? AND j.action = ? AND j.created_by IS NULL
        AND i.state IN ('queued', 'running') AND j.state IN ('queued', 'running')`, targetKind, action).Scan(&count)
	return count, err
}

func preemptAutoQueuedTx(ctx context.Context, tx *sql.Tx, targetID, targetKind, action string, now int64, affected map[string]struct{}) error {
	rows, err := tx.QueryContext(ctx, `SELECT i.id, i.job_id FROM job_items i JOIN jobs j ON j.id = i.job_id
        WHERE i.target_id = ? AND j.target_kind = ? AND j.action = ?
        AND j.created_by IS NULL AND i.state = 'queued' AND i.attempts = 0 AND j.state IN ('queued', 'running')`, targetID, targetKind, action)
	if err != nil {
		return err
	}
	type queuedRef struct{ itemID, jobID string }
	var refs []queuedRef
	for rows.Next() {
		var ref queuedRef
		if err := rows.Scan(&ref.itemID, &ref.jobID); err != nil {
			rows.Close()
			return err
		}
		refs = append(refs, ref)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	for _, ref := range refs {
		if _, err := tx.ExecContext(ctx, `UPDATE job_items SET state = 'cancelled', completed_at = ? WHERE id = ? AND state = 'queued' AND attempts = 0`, now, ref.itemID); err != nil {
			return err
		}
		affected[ref.jobID] = struct{}{}
	}
	return nil
}

// A manual request can replace a queued automatic item only before its first
// attempt. Recovery clears started_at, but preserves attempts and the item ID.
func targetBlockedTx(ctx context.Context, tx *sql.Tx, targetID, kind, action string, manual bool) (bool, error) {
	var blocked bool
	err := tx.QueryRowContext(ctx, `SELECT EXISTS(
		SELECT 1 FROM job_items i JOIN jobs j ON j.id=i.job_id
		WHERE i.target_id=? AND j.target_kind=? AND j.action=?
		AND j.state IN ('queued','running') AND i.state IN ('queued','running')
		AND (NOT ? OR i.state='running' OR j.created_by IS NOT NULL OR i.attempts>0)
	)`, targetID, kind, action, manual).Scan(&blocked)
	return blocked, err
}
