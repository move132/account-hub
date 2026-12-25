package dreamina

import (
	"context"
	"errors"

	"account-hub/pkg/apperror"
	"account-hub/pkg/upstream"
)

func (s *Service) Check(ctx context.Context, id string) (View, CreditResult, error) {
	record, err := s.repository.Get(ctx, id)
	if err != nil {
		return View{}, CreditResult{}, err
	}
	if completed, err := s.repository.operationCompleted(ctx, id, "check"); err != nil {
		return viewForError(record, err), CreditResult{}, err
	} else if completed {
		return ToView(record), CreditResult{Balance: record.CreditBalance}, nil
	}
	if record.SessionID == "" {
		return ToView(record), CreditResult{}, apperror.New(apperror.Validation, "该账号没有 session_id")
	}
	attempt, err := s.newAttempt(ctx, record, "check")
	if err != nil {
		return viewForError(record, err), CreditResult{}, err
	}
	credit, operationErr := s.client.Check(ctx, record.SessionID)
	if operationErr != nil && ctx.Err() != nil && errors.Is(operationErr, context.Canceled) {
		return ToView(record), CreditResult{}, operationErr
	}
	s.finishAttempt(&attempt, operationErr)
	writeCtx, cancel := completionContext(ctx)
	defer cancel()
	updated, err := s.repository.CompleteCheck(writeCtx, record, checkState(operationErr), credit.Balance, attempt.ErrorCode, attempt.ErrorMessage, attempt)
	if err != nil {
		return viewForError(record, err), CreditResult{}, err
	}
	s.notifyFailure(updated, attempt, operationErr)
	return ToView(updated), credit, operationErr
}

func (s *Service) Credit(ctx context.Context, id string) (CreditResult, error) {
	_, credit, err := s.Check(ctx, id)
	return credit, err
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
