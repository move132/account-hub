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
	var pending, running, succeeded, failed, cancelled, total int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*),COALESCE(SUM(state='queued'),0),COALESCE(SUM(state='running'),0),
        COALESCE(SUM(state='succeeded'),0),COALESCE(SUM(state='failed'),0),COALESCE(SUM(state='cancelled'),0)
        FROM job_items WHERE job_id=?`, id).Scan(&total, &pending, &running, &succeeded, &failed, &cancelled); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE jobs SET total=?,pending=?,running=?,succeeded=?,failed=?,cancelled=? WHERE id=?`, total, pending, running, succeeded, failed, cancelled, id); err != nil {
		return err
	}
	return settleJob(ctx, tx, id, now)
}

func settleJob(ctx context.Context, tx *sql.Tx, id string, now int64) error {
	var pending, running, succeeded, failed, cancelled, total int
	var cancelRequested bool
	if err := tx.QueryRowContext(ctx, `SELECT total,pending,running,succeeded,failed,cancelled,cancel_requested FROM jobs WHERE id=?`, id).
		Scan(&total, &pending, &running, &succeeded, &failed, &cancelled, &cancelRequested); err != nil {
		return err
	}
	state := "queued"
	var completed any
	if running > 0 {
		state = "running"
	} else if pending == 0 {
		completed = now
		switch {
		case cancelRequested || cancelled == total:
			state = "cancelled"
		case succeeded == 0 && failed > 0:
			state = "failed"
		case failed > 0 || cancelled > 0:
			state = "partially_succeeded"
		default:
			state = "succeeded"
		}
	}
	_, err := tx.ExecContext(ctx, `UPDATE jobs SET state=?,completed_at=? WHERE id=?`, state, completed, id)
	return err
}
