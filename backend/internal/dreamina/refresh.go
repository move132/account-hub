package dreamina

import (
	"context"
	"errors"
	"time"

	"account-hub/pkg/apperror"
	"account-hub/pkg/refreshpolicy"
	"account-hub/pkg/upstream"
)

func (s *Service) Refresh(ctx context.Context, id string) (View, error) {
	record, err := s.repository.Get(ctx, id)
	if err != nil {
		return View{}, err
	}
	if prev, found, err := s.repository.recordedOperation(ctx, id, "refresh"); err != nil {
		return viewForError(record, err), err
	} else if found {
		if prev.Status == "succeeded" {
			return ToView(record), nil
		}
		return ToView(record), recordedOperationError(prev)
	}
	if refreshpolicy.IsScheduled(ctx) {
		policy, err := s.settings.Snapshot(ctx)
		if err != nil {
			return ToView(record), err
		}
		if err := refreshpolicy.CheckEligibility(policy.Dreamina.Enabled, record.Status, record.NextRefreshAt, s.now()); err != nil {
			return ToView(record), err
		}
	}
	attempt, err := s.newAttempt(ctx, record, "refresh")
	if err != nil {
		return viewForError(record, err), err
	}
	login, operationErr := s.client.Login(ctx, record.Email, record.Password)
	if operationErr != nil && ctx.Err() != nil && errors.Is(operationErr, context.Canceled) {
		return ToView(record), operationErr
	}
	s.finishAttempt(&attempt, operationErr)
	if refreshpolicy.ReplayScheduledFailure(ctx, operationErr) {
		attempt.OperationKey = operationKey(ctx)
	}
	writeCtx, cancel := completionContext(ctx)
	defer cancel()
	interval := s.refreshInterval(writeCtx)
	next := refreshpolicy.NextDeadline(ctx, record.NextRefreshAt, record.RefreshFailures, s.now().UTC(), interval, operationErr)
	updated, err := s.repository.CompleteRefresh(writeCtx, record, login, next, attempt)
	if err != nil {
		if IsUniqueError(err) {
			return s.recordRefreshDuplicate(writeCtx, ctx, record, attempt, interval, err)
		}
		s.logger.Error("dreamina refresh outcome could not be committed", "account_id", id, "error", err, "upstream_succeeded", operationErr == nil)
		return viewForError(record, err), err
	}
	s.notifyFailure(updated, attempt, operationErr)
	return ToView(updated), operationErr
}

func (s *Service) recordRefreshDuplicate(writeCtx, callCtx context.Context, record Record, attempt Attempt, interval time.Duration, cause error) (View, error) {
	dupErr := apperror.Wrap(apperror.Conflict, "刷新得到的 Session ID 已被其他账号使用", cause)
	completed := s.now().UTC().UnixMilli()
	attempt.CompletedAt = &completed
	attempt.Status = "failed"
	attempt.ErrorCode = "DREAMINA_DUPLICATE"
	attempt.ErrorMessage = dupErr.Error()
	attempt.OperationKey = operationKey(callCtx)
	backoff := refreshpolicy.NextDeadline(writeCtx, record.NextRefreshAt, record.RefreshFailures, s.now().UTC(), interval, dupErr)
	updated, fallbackErr := s.repository.RecordRefreshFailure(writeCtx, record, backoff, attempt)
	if fallbackErr != nil {
		s.logger.Error("dreamina refresh unique conflict backoff failed", "account_id", record.ID, "error", fallbackErr, "cause", cause)
		return viewForError(record, fallbackErr), dupErr
	}
	s.notifyFailure(updated, attempt, dupErr)
	return ToView(updated), dupErr
}

func recordedOperationError(prev Attempt) error {
	code := prev.ErrorCode
	if code == "" {
		code = upstream.Unknown
	}
	message := prev.ErrorMessage
	if message == "" {
		message = code
	}
	return &upstream.Error{Code: code, Message: message}
}

func (s *Service) refreshInterval(ctx context.Context) time.Duration {
	snapshot, err := s.settings.Snapshot(ctx)
	if err != nil {
		s.logger.Warn("read refresh policy", "error", err)
		return 7 * 24 * time.Hour
	}
	return snapshot.Dreamina.Interval
}
