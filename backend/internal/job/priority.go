package job

import (
	"context"
	"database/sql"
)

func (m *Manager) ActiveAutoItems(ctx context.Context, targetKind, action string) (int, error) {
	var count int
	err := m.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(pending+running),0) FROM jobs
        WHERE target_kind=? AND action=? AND trigger_kind='auto'
        AND state IN ('queued','running')`, targetKind, action).Scan(&count)
	return count, err
}

func preemptAutoQueuedTx(ctx context.Context, tx *sql.Tx, targetID, targetKind, action string, now int64, affected map[string]struct{}) error {
	rows, err := tx.QueryContext(ctx, `UPDATE job_items SET state='cancelled',completed_at=?
        WHERE target_id=? AND state='queued' AND attempts=0 AND EXISTS (
            SELECT 1 FROM jobs j WHERE j.id=job_items.job_id AND j.target_kind=? AND j.action=?
            AND j.trigger_kind='auto' AND j.state IN ('queued','running')
        ) RETURNING job_id`, now, targetID, targetKind, action)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return err
		}
		affected[id] = struct{}{}
	}
	return rows.Err()
}

// A manual request can replace a queued automatic item only before its first
// attempt. Recovery clears started_at, but preserves attempts and the item ID.
func targetBlockedTx(ctx context.Context, tx *sql.Tx, targetID, kind, action string, manual bool) (bool, error) {
	var blocked bool
	err := tx.QueryRowContext(ctx, `SELECT EXISTS(
		SELECT 1 FROM job_items i JOIN jobs j ON j.id=i.job_id
		WHERE i.target_id=? AND j.target_kind=? AND j.action=?
		AND j.state IN ('queued','running') AND i.state IN ('queued','running')
		AND (NOT ? OR i.state='running' OR j.trigger_kind<>'auto' OR i.attempts>0)
	)`, targetID, kind, action, manual).Scan(&blocked)
	return blocked, err
}
