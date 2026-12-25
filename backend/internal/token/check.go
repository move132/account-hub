package token

import (
	"context"
	"errors"
	"strings"

	"account-hub/pkg/upstream"
)

func (s *Service) Check(ctx context.Context, id string) (View, error) {
	record, err := s.repository.Get(ctx, id)
	if err != nil {
		return View{}, err
	}
	if completed, err := s.repository.operationCompleted(ctx, id, "check"); err != nil {
		return viewForError(record, err), err
	} else if completed {
		return ToView(record), nil
	}
	attempt, err := s.newAttempt(ctx, record, "check")
	if err != nil {
		return viewForError(record, err), err
	}
	profile, operationErr := s.client.Check(ctx, record.AccessToken)
	if operationErr != nil && ctx.Err() != nil && errors.Is(operationErr, context.Canceled) {
		return ToView(record), operationErr
	}
	profile.Email = strings.ToLower(strings.TrimSpace(profile.Email))
	if profile.Email != "" {
		attempt.TargetLabel = profile.Email
	}
	s.finishAttempt(&attempt, operationErr)
	state := checkState(operationErr)
	writeCtx, cancel := completionContext(ctx)
	defer cancel()
	updated, err := s.repository.CompleteCheck(writeCtx, record, state, profile.Email, attempt.ErrorCode, attempt.ErrorMessage, attempt)
	if err != nil {
		s.logger.Error("token check outcome could not be committed", "token_id", id, "error", err)
		return viewForError(record, err), err
	}
	if operationErr != nil {
		s.notifyFailure(updated, attempt, operationErr)
		return ToView(updated), operationErr
	}
	return ToView(updated), nil
}

func checkState(err error) string {
	if err == nil {
		return "valid"
	}
	if upstream.Code(err) == upstream.InvalidCredentials {
		return "invalid"
	}
	return "error"
}
