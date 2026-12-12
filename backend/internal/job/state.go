package job

import (
	"context"
	"database/sql"
	"errors"
)

func itemResult(executeErr error, interrupted, cancelRequested bool) (state, code, message string) {
	if interrupted {
		if cancelRequested {
			return "cancelled", "", ""
		}
		return "queued", "", ""
	}
	if executeErr == nil {
		return "succeeded", "", ""
	}
	var skipped Skipped
	if errors.As(executeErr, &skipped) {
		return "cancelled", "SKIPPED", skipped.Error()
	}
	code, message = "EXECUTION_FAILED", executeErr.Error()
	var coded interface{ ErrorCode() string }
	if errors.As(executeErr, &coded) && coded.ErrorCode() != "" {
		code = coded.ErrorCode()
	}
	if code == "INTERNAL_ERROR" {
		message = "任务执行失败，请稍后重试"
	}
	return "failed", code, message
}

// The caller owns the transaction that acknowledged this running item.
func settleItem(ctx context.Context, tx *sql.Tx, jobID, state string, now int64) error {
	_, err := tx.ExecContext(ctx, `UPDATE jobs SET running=running-1, pending=pending+?,
        succeeded=succeeded+?, failed=failed+?, cancelled=cancelled+? WHERE id=?`,
		state == "queued", state == "succeeded", state == "failed", state == "cancelled", jobID)
	if err != nil {
		return err
	}
	return settleJob(ctx, tx, jobID, now)
}

// Full aggregation is limited to recovery/cancellation, not every item finish.
func reconcileJob(ctx context.Context, tx *sql.Tx, id string, now int64) error {
	_, err := tx.ExecContext(ctx, `UPDATE jobs SET (total,pending,running,succeeded,failed,cancelled) = (
        SELECT COUNT(*),COUNT(*) FILTER (WHERE state='queued'),COUNT(*) FILTER (WHERE state='running'),
            COUNT(*) FILTER (WHERE state='succeeded'),COUNT(*) FILTER (WHERE state='failed'),COUNT(*) FILTER (WHERE state='cancelled')
        FROM job_items WHERE job_id=jobs.id
    ) WHERE id=?`, id)
	if err != nil {
		return err
	}
	return settleJob(ctx, tx, id, now)
}

func settleJob(ctx context.Context, tx *sql.Tx, id string, now int64) error {
	result, err := tx.ExecContext(ctx, `UPDATE jobs SET
        state=CASE
            WHEN running>0 THEN 'running'
            WHEN pending>0 THEN 'queued'
            WHEN cancel_requested=1 OR cancelled=total THEN 'cancelled'
            WHEN succeeded=0 AND failed>0 THEN 'failed'
            WHEN failed>0 OR cancelled>0 THEN 'partially_succeeded'
            ELSE 'succeeded' END,
        completed_at=CASE WHEN pending=0 AND running=0 THEN ? END
        WHERE id=?`, now, id)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return sql.ErrNoRows
	}
	return nil
}
