package token

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"log/slog"
	"strings"
	"time"

	"account-hub/internal/settings"
	"account-hub/pkg/apperror"
	"account-hub/pkg/refreshpolicy"
	"account-hub/pkg/security"
	"account-hub/pkg/upstream"
)

type SettingsReader interface {
	Snapshot(context.Context) (settings.Snapshot, error)
}

type OperationFailure struct {
	Operation    string
	TargetID     string
	TargetLabel  string
	ErrorCode    string
	ErrorMessage string
	CompletedAt  time.Time
}

type Service struct {
	repository *Repository
	client     UpstreamClient
	settings   SettingsReader
	now        func() time.Time
	logger     *slog.Logger
	onFailure  func(OperationFailure)
}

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

func NewService(repository *Repository, client UpstreamClient, settingsRepository SettingsReader) *Service {
	return &Service{repository: repository, client: client, settings: settingsRepository, now: time.Now, logger: slog.New(slog.NewTextHandler(io.Discard, nil))}
}

func (s *Service) WithLogger(logger *slog.Logger) *Service {
	if logger != nil {
		s.logger = logger
	}
	return s
}

func (s *Service) WithFailureHook(fn func(OperationFailure)) *Service {
	s.onFailure = fn
	return s
}

func ToView(record Record) View {
	return View{
		ID: record.ID, Name: record.Name, Email: record.Email,
		AccessTokenMasked: security.MaskSecret(record.AccessToken), SessionTokenMasked: security.MaskSecret(record.SessionToken),
		HasSessionToken: record.SessionToken != "", AccessExpiresAt: record.AccessExpiresAt,
		Status: record.Status, CheckState: record.CheckState,
		Note: record.Note, NextRefreshAt: record.NextRefreshAt,
		LastCheckedAt: record.LastCheckedAt, LastRefreshedAt: record.LastRefreshedAt,
		LastErrorCode: record.LastErrorCode, LastErrorMessage: record.LastErrorMessage,
		CreatedAt: record.CreatedAt, UpdatedAt: record.UpdatedAt,
	}
}

func ToEditView(record Record) EditView {
	return EditView{View: ToView(record), AccessToken: record.AccessToken, SessionToken: record.SessionToken}
}

func normalizeCreate(input CreateInput) (CreateInput, error) {
	input.Name = strings.TrimSpace(input.Name)
	input.Email = strings.ToLower(strings.TrimSpace(input.Email))
	input.AccessToken = strings.TrimSpace(strings.TrimPrefix(input.AccessToken, "Bearer "))
	input.SessionToken = strings.TrimSpace(input.SessionToken)
	input.Note = strings.TrimSpace(input.Note)
	if input.AccessToken == "" {
		return CreateInput{}, apperror.New(apperror.Validation, "access_token 不能为空")
	}
	if err := validateLengths(input.Name, input.Email, input.AccessToken, input.SessionToken, input.Note); err != nil {
		return CreateInput{}, err
	}
	if input.Status != "" && input.Status != "enabled" && input.Status != "disabled" {
		return CreateInput{}, apperror.New(apperror.Validation, "status 只能是 enabled 或 disabled")
	}

	return input, nil
}

func (s *Service) Create(ctx context.Context, input CreateInput) (View, error) {
	normalized, err := normalizeCreate(input)
	if err != nil {
		return View{}, err
	}
	record, err := s.repository.Create(ctx, normalized)
	return ToView(record), err
}

func (s *Service) createWithCommit(ctx context.Context, input CreateInput, after func(context.Context, *sql.Tx, View) error) (View, error) {
	normalized, err := normalizeCreate(input)
	if err != nil {
		return View{}, err
	}
	record, err := s.repository.CreateWithCommit(ctx, normalized, func(ctx context.Context, tx *sql.Tx, record Record) error { return after(ctx, tx, ToView(record)) })
	return ToView(record), err
}

func (s *Service) Get(ctx context.Context, id string) (View, error) {
	record, err := s.repository.Get(ctx, id)
	return ToView(record), err
}

func (s *Service) GetByEmail(ctx context.Context, email string) (View, error) {
	normalized := strings.ToLower(strings.TrimSpace(email))
	if normalized == "" {
		return View{}, apperror.New(apperror.Validation, "email 不能为空")
	}
	if len([]rune(normalized)) > 320 {
		return View{}, apperror.New(apperror.Validation, "email 不能超过 320 个字符")
	}
	record, err := s.repository.GetByEmail(ctx, normalized)
	return ToView(record), err
}

func (s *Service) GetForEdit(ctx context.Context, id string) (EditView, error) {
	record, err := s.repository.Get(ctx, id)
	return ToEditView(record), err
}

// TargetLabels reads only non-secret display fields in bounded batches.
func (s *Service) TargetLabels(ctx context.Context, ids []string) (map[string]string, error) {
	return s.repository.TargetLabels(ctx, ids)
}

func (s *Service) List(ctx context.Context, filter ListFilter) ([]View, int, error) {
	records, total, err := s.repository.List(ctx, filter)
	if err != nil {
		return nil, 0, err
	}
	views := make([]View, 0, len(records))
	for _, record := range records {
		views = append(views, ToView(record))
	}
	return views, total, nil
}

func (s *Service) AccessTokensByIDs(ctx context.Context, ids []string) (map[string]string, error) {
	return s.repository.AccessTokensByIDs(ctx, ids)
}

func (s *Service) Update(ctx context.Context, id string, input UpdateInput) (View, error) {
	if input.AccessToken != nil {
		trimmed := strings.TrimSpace(strings.TrimPrefix(*input.AccessToken, "Bearer "))
		if trimmed == "" {
			return View{}, apperror.New(apperror.Validation, "access_token 不能为空")
		}
		input.AccessToken = &trimmed
	}
	if input.Email != nil {
		normalized := strings.ToLower(strings.TrimSpace(*input.Email))
		input.Email = &normalized
	}
	if input.Status != nil && *input.Status != "enabled" && *input.Status != "disabled" {
		return View{}, apperror.New(apperror.Validation, "status 只能是 enabled 或 disabled")
	}
	if err := validateOptionalLengths(input); err != nil {
		return View{}, err
	}
	record, err := s.repository.Update(ctx, id, input)
	return ToView(record), err
}

func validateLengths(name, email, accessToken, sessionToken, note string) error {
	switch {
	case len([]rune(name)) > 200:
		return apperror.New(apperror.Validation, "name 不能超过 200 个字符")
	case len([]rune(email)) > 320:
		return apperror.New(apperror.Validation, "email 不能超过 320 个字符")
	case len(accessToken) > 256*1024:
		return apperror.New(apperror.Validation, "access_token 不能超过 256 KB")
	case len(sessionToken) > 256*1024:
		return apperror.New(apperror.Validation, "session_token 不能超过 256 KB")
	case len([]rune(note)) > 2000:
		return apperror.New(apperror.Validation, "note 不能超过 2000 个字符")
	}
	return nil
}

func validateOptionalLengths(input UpdateInput) error {
	values := struct{ name, email, access, session, note string }{}
	if input.Name != nil {
		values.name = *input.Name
	}
	if input.Email != nil {
		values.email = *input.Email
	}
	if input.AccessToken != nil {
		values.access = *input.AccessToken
	}
	if input.SessionToken != nil {
		values.session = *input.SessionToken
	}
	if input.Note != nil {
		values.note = *input.Note
	}
	return validateLengths(values.name, values.email, values.access, values.session, values.note)
}

func (s *Service) Delete(ctx context.Context, id string) error { return s.repository.Delete(ctx, id) }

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
	profile.Email = strings.ToLower(strings.TrimSpace(profile.Email))
	if profile.Email != "" {
		attempt.TargetLabel = profile.Email
	}
	s.finishAttempt(&attempt, operationErr)
	state := "valid"
	if operationErr != nil {
		state = "error"
		if upstream.Code(operationErr) == upstream.InvalidCredentials {
			state = "invalid"
		}
	}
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
	var result RefreshResult
	var operationErr error
	if resuming {
		result = RefreshResult{AccessToken: record.AccessToken, SessionToken: record.SessionToken, Expires: record.AccessExpiresAt}
		attempt.resumeCredentialVersion = 0
		attempt.ErrorCode, attempt.ErrorMessage = "", ""
	} else {
		attempt, err = s.newAttempt(ctx, record, "refresh")
		if err != nil {
			return viewForError(record, err), err
		}
		result, operationErr = s.client.Refresh(ctx, record.SessionToken)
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
		s.logger.Error("令牌刷新结果未能写入", "token_id", id, "trigger", refreshTrigger(ctx), "error", err, "upstream_succeeded", operationErr == nil)
		return viewForError(record, err), err
	}
	if operationErr != nil {
		var rErr *refreshError
		if errors.As(operationErr, &rErr) {
			rErr.credentialsPersisted = resuming || outcome.savesCredentials
		}
		s.notifyFailure(updated, attempt, operationErr)
		return ToView(updated), operationErr
	}
	s.logger.Info("令牌刷新成功", "token_id", id, "trigger", refreshTrigger(ctx), "next_refresh_at", next)
	return ToView(updated), nil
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

func (s *Service) newAttempt(ctx context.Context, record Record, operation string) (Attempt, error) {
	id, err := security.RandomID("ta")
	if err != nil {
		return Attempt{}, err
	}
	return Attempt{ID: id, OperationKey: operationKey(ctx), TargetLabel: label(record), Operation: operation, StartedAt: s.now().UTC().UnixMilli()}, nil
}

func (s *Service) finishAttempt(attempt *Attempt, operationErr error) {
	completed := s.now().UTC().UnixMilli()
	attempt.CompletedAt, attempt.Status = &completed, "succeeded"
	if operationErr != nil {
		attempt.OperationKey = ""
		attempt.Status, attempt.ErrorCode, attempt.ErrorMessage = "failed", upstream.Code(operationErr), operationErr.Error()
	}
}

func (s *Service) notifyFailure(record Record, attempt Attempt, operationErr error) {
	if s.onFailure == nil || operationErr == nil || errors.Is(operationErr, context.Canceled) {
		return
	}
	completedAt := s.now().UTC()
	if attempt.CompletedAt != nil {
		completedAt = time.UnixMilli(*attempt.CompletedAt).UTC()
	}
	s.onFailure(OperationFailure{
		Operation:    attempt.Operation,
		TargetID:     record.ID,
		TargetLabel:  attempt.TargetLabel,
		ErrorCode:    attempt.ErrorCode,
		ErrorMessage: attempt.ErrorMessage,
		CompletedAt:  completedAt,
	})
}

func (s *Service) Attempts(ctx context.Context, id string, page, pageSize int) ([]Attempt, int, int, error) {
	if _, err := s.repository.Get(ctx, id); err != nil {
		return nil, 0, page, err
	}
	return s.repository.Attempts(ctx, id, page, pageSize)
}

func (s *Service) SetStatus(ctx context.Context, id, status string) error {
	return s.repository.SetStatus(ctx, id, status)
}

func (s *Service) DueIDs(ctx context.Context, limit int) ([]string, error) {
	return s.repository.DueIDs(ctx, s.now().UTC().UnixMilli(), limit)
}

func (s *Service) refreshInterval(ctx context.Context) time.Duration {
	snapshot, err := s.settings.Snapshot(ctx)
	if err != nil {
		s.logger.Warn("read refresh policy", "error", err)
		return 7 * 24 * time.Hour
	}
	return snapshot.Token.Interval
}

func label(record Record) string {
	if record.Email != "" {
		return record.Email
	}
	if record.Name != "" {
		return record.Name
	}
	return record.ID
}

func viewForError(record Record, err error) View {
	if IsNotFound(err) {
		return View{}
	}
	return ToView(record)
}

func IsNotFound(err error) bool { return errors.Is(err, ErrNotFound) || errors.Is(err, sql.ErrNoRows) }
func ErrorCode(err error) string {
	if errors.Is(err, ErrCredentialConflict) {
		return "CREDENTIAL_CONFLICT"
	}
	if errors.Is(err, ErrEmailConflict) {
		return "TOKEN_EMAIL_CONFLICT"
	}
	if IsUniqueError(err) {
		return "TOKEN_DUPLICATE"
	}
	if IsNotFound(err) {
		return "TOKEN_NOT_FOUND"
	}
	var providerErr *upstream.Error
	if errors.As(err, &providerErr) {
		return providerErr.Code
	}
	switch apperror.KindOf(err) {
	case apperror.Validation:
		return "VALIDATION_FAILED"
	case apperror.Conflict:
		return "CONFLICT"
	default:
		return "INTERNAL_ERROR"
	}
}
