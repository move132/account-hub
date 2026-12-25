package token

import (
	"context"
	"errors"
	"strings"
	"time"

	"account-hub/pkg/apperror"
	"account-hub/pkg/refreshpolicy"
	"account-hub/pkg/upstream"
)

const (
	refreshStageSession = "session_refresh"
	refreshStageProfile = "profile_check"
)

type refreshError struct {
	stage                string
	credentialsPersisted bool
	cause                error
}

func (e *refreshError) Error() string {
	message := "使用 Session Token 获取 Access Token 失败"
	if e.stage == refreshStageProfile {
		message = "已获取新 Access Token，但账号校验失败"
	}
	return message + ": " + e.cause.Error()
}

func (e *refreshError) Unwrap() error { return e.cause }

func (s *Service) Refresh(ctx context.Context, id string) (View, error) {
	record, err := s.repository.Get(ctx, id)
	if err != nil {
		return View{}, err
	}
	attempt, found, err := s.repository.recordedOperation(ctx, id, "refresh")
	if err != nil {
		return viewForError(record, err), err
	}
	resuming := found && attempt.resumeCredentialVersion != 0
	if found && !resuming {
		if attempt.Status == "succeeded" {
			return ToView(record), nil
		}
		return ToView(record), recordedOperationError(attempt)
	}
	if resuming && attempt.resumeCredentialVersion != record.CredentialVersion {
		return ToView(record), ErrCredentialConflict
	}
	if !resuming && refreshpolicy.IsScheduled(ctx) {
		policy, err := s.settings.Snapshot(ctx)
		if err != nil {
			return ToView(record), err
		}
		if err := refreshpolicy.CheckEligibility(policy.Token.Enabled, record.Status, record.NextRefreshAt, s.now()); err != nil {
			return ToView(record), err
		}
		if record.SessionToken == "" {
			return ToView(record), refreshpolicy.SkipReason("账号已无 Session Token")
		}
	}
	if record.SessionToken == "" {
		return ToView(record), apperror.New(apperror.Validation, "该记录没有 session_token")
	}
	return s.runRefresh(ctx, record, attempt, resuming)
}

func (s *Service) runRefresh(ctx context.Context, record Record, attempt Attempt, resuming bool) (View, error) {
	var result RefreshResult
	var operationErr error
	if resuming {
		result = RefreshResult{AccessToken: record.AccessToken, SessionToken: record.SessionToken, Expires: record.AccessExpiresAt}
		attempt.resumeCredentialVersion = 0
		attempt.ErrorCode, attempt.ErrorMessage = "", ""
	} else {
		var err error
		attempt, err = s.newAttempt(ctx, record, "refresh")
		if err != nil {
			return viewForError(record, err), err
		}
		result, operationErr = s.client.Refresh(ctx, record.SessionToken)
		if operationErr != nil && ctx.Err() != nil && errors.Is(operationErr, context.Canceled) {
			return ToView(record), operationErr
		}
	}
	var profile Profile
	var profileInterrupted bool
	if operationErr != nil {
		operationErr = &refreshError{stage: refreshStageSession, cause: operationErr}
	} else {
		profile, operationErr = s.client.Check(ctx, result.AccessToken)
		profile.Email = strings.ToLower(strings.TrimSpace(profile.Email))
		if operationErr != nil {
			profileInterrupted = ctx.Err() != nil && errors.Is(operationErr, context.Canceled)
			operationErr = &refreshError{stage: refreshStageProfile, credentialsPersisted: resuming, cause: operationErr}
		}
	}
	if resuming && profileInterrupted {
		return ToView(record), operationErr
	}
	if profile.Email != "" {
		attempt.TargetLabel = profile.Email
	}
	outcome := decideRefresh(record, result, profile, operationErr)
	s.finishAttempt(&attempt, operationErr)
	if operationErr != nil && (resuming || outcome.savesCredentials || refreshpolicy.ReplayScheduledFailure(ctx, operationErr)) {
		attempt.OperationKey = operationKey(ctx)
		if profileInterrupted && outcome.savesCredentials && attempt.OperationKey != "" {
			// Resume profile validation at the version committed with this attempt.
			attempt.resumeCredentialVersion = record.CredentialVersion + 1
		}
	}
	writeCtx, cancel := completionContext(ctx)
	defer cancel()
	interval := s.refreshInterval(writeCtx)
	next := refreshpolicy.NextDeadline(ctx, record.NextRefreshAt, record.RefreshFailures, s.now().UTC(), interval, operationErr)
	updated, err := s.repository.completeRefresh(writeCtx, record, outcome, next, attempt)
	if err != nil {
		if IsUniqueError(err) {
			return s.recordRefreshDuplicate(writeCtx, ctx, record, attempt, interval, err)
		}
		s.logger.Error("令牌刷新结果未能写入", "token_id", record.ID, "trigger", refreshTrigger(ctx), "error", err, "upstream_succeeded", operationErr == nil)
		return viewForError(record, err), err
	}
	if operationErr != nil {
		var rErr *refreshError
		if errors.As(operationErr, &rErr) {
			rErr.credentialsPersisted = resuming || outcome.savesCredentials
		}
		if !profileInterrupted {
			s.notifyFailure(updated, attempt, operationErr)
		}
		return ToView(updated), operationErr
	}
	s.logger.Info("令牌刷新成功", "token_id", record.ID, "trigger", refreshTrigger(ctx), "next_refresh_at", next)
	return ToView(updated), nil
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

func (s *Service) recordRefreshDuplicate(writeCtx, callCtx context.Context, record Record, attempt Attempt, interval time.Duration, cause error) (View, error) {
	dupErr := apperror.Wrap(apperror.Conflict, "刷新得到的 Access Token 或 Session Token 已被其他账号使用", cause)
	completed := s.now().UTC().UnixMilli()
	attempt.CompletedAt = &completed
	attempt.Status = "failed"
	attempt.ErrorCode = "TOKEN_DUPLICATE"
	attempt.ErrorMessage = dupErr.Error()
	attempt.OperationKey = operationKey(callCtx)
	attempt.resumeCredentialVersion = 0
	backoff := refreshpolicy.NextDeadline(writeCtx, record.NextRefreshAt, record.RefreshFailures, s.now().UTC(), interval, dupErr)
	updated, fallbackErr := s.repository.RecordRefreshFailure(writeCtx, record, backoff, attempt)
	if fallbackErr != nil {
		s.logger.Error("令牌刷新唯一键冲突退避写入失败", "token_id", record.ID, "trigger", refreshTrigger(callCtx), "error", fallbackErr, "cause", cause)
		return viewForError(record, fallbackErr), dupErr
	}
	s.notifyFailure(updated, attempt, dupErr)
	return ToView(updated), dupErr
}

func (s *Service) refreshInterval(ctx context.Context) time.Duration {
	snapshot, err := s.settings.Snapshot(ctx)
	if err != nil {
		s.logger.Warn("read refresh policy", "error", err)
		return 7 * 24 * time.Hour
	}
	return snapshot.Token.Interval
}
