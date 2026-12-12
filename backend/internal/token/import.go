package token

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"strings"

	"account-hub/internal/accountimport"
	"account-hub/pkg/apperror"
	"account-hub/pkg/security"
)

const maxImportRows = accountimport.MaxRows

type importRow = accountimport.Row[CreateInput]

// parseImport follows sora2-video's Token import formats:
//   - one Access Token per line
//   - name,access_token,session_token,note(optional)
func parseImport(reader io.Reader) ([]importRow, error) {
	csvReader := accountimport.NewCSVReader(reader)
	rows := make([]importRow, 0)
	seen := make(map[string]int)
	for {
		record, err := csvReader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		line, values, valueAt := record.Line, record.Values, record.Value
		input := CreateInput{Status: "enabled", Note: "批量导入"}
		if len(values) == 1 {
			input.Name = fmt.Sprintf("Token_%d", line)
			input.AccessToken = valueAt(0)
		} else {
			input.Name = valueAt(0)
			if input.Name == "" {
				input.Name = fmt.Sprintf("Token_%d", line)
			}
			input.AccessToken = valueAt(1)
			input.SessionToken = valueAt(2)
			if note := valueAt(3); note != "" {
				input.Note = note
			}
		}
		input.AccessToken = strings.TrimSpace(strings.TrimPrefix(input.AccessToken, "Bearer "))
		row := importRow{Line: line, Input: input, Errors: []string{}}
		if len(values) > 4 {
			row.Errors = append(row.Errors, "每行格式：名称,Access Token,Session Token,描述(可选)；字段包含逗号时请用双引号包裹")
		}
		if input.AccessToken == "" {
			row.Errors = append(row.Errors, "Access Token 不能为空")
		}
		if err := validateLengths(input.Name, "", input.AccessToken, input.SessionToken, input.Note); err != nil {
			row.Errors = append(row.Errors, err.Error())
		}
		if len(row.Errors) == 0 {
			if first, found := seen[input.AccessToken]; found {
				row.Duplicate = true
				row.DuplicateReason = fmt.Sprintf("与第 %d 行 Access Token 重复", first)
			} else {
				seen[input.AccessToken] = line
			}
		}
		rows = append(rows, row)
		if len(rows) > maxImportRows {
			return nil, fmt.Errorf("每次最多允许导入 %d 行", maxImportRows)
		}
	}
	if len(rows) == 0 {
		return nil, errors.New("请粘贴 Access Token 或上传包含 Token 的 TXT/CSV 文件")
	}
	return rows, nil
}

func (s *Service) markImportConflicts(ctx context.Context, rows []importRow) error {
	tokens := make([]string, 0, len(rows))
	sessions := make([]string, 0, len(rows))
	for _, row := range rows {
		if len(row.Errors) == 0 && !row.Duplicate {
			tokens = append(tokens, row.Input.AccessToken)
			if row.Input.SessionToken != "" {
				sessions = append(sessions, row.Input.SessionToken)
			}
		}
	}
	existingAccess, existingSessions, err := s.repository.existingImportTokens(ctx, tokens, sessions)
	if err != nil {
		return err
	}
	seenSessions := make(map[string]int)
	for index := range rows {
		row := &rows[index]
		if _, found := existingAccess[row.Input.AccessToken]; found && !row.Duplicate {
			row.Duplicate = true
			row.DuplicateReason = "Access Token 已存在"
		}
		session := row.Input.SessionToken
		if len(row.Errors) != 0 || row.Duplicate || session == "" {
			continue
		}
		if _, found := existingSessions[session]; found {
			row.Errors = append(row.Errors, "Session Token 已被其他 GPT账号使用")
		} else if first, found := seenSessions[session]; found {
			row.Errors = append(row.Errors, fmt.Sprintf("与第 %d 行 Session Token 冲突", first))
		} else {
			seenSessions[session] = row.Line
		}
	}
	return nil
}

func importPreviewFields(input CreateInput) map[string]any {
	return map[string]any{
		"name": input.Name, "note": input.Note,
		"access_token_masked":  security.MaskSecret(input.AccessToken),
		"session_token_masked": security.MaskSecret(input.SessionToken),
	}
}

func (s *Service) Import(ctx context.Context, input CreateInput) error {
	return accountimport.Commit(ctx, s.repository.db, "token", operationKey(ctx), func(tx *sql.Tx) (string, error) {
		normalized, err := normalizeCreate(input)
		if err != nil {
			return "", err
		}
		record, err := s.repository.createRecord(ctx, tx, normalized)
		if !IsUniqueError(err) {
			return record.ID, err
		}
		return accountimport.ExistingID(tx.QueryRowContext(ctx,
			"SELECT id FROM tokens WHERE access_token=?", normalized.AccessToken), err)
	})
}

type ImportJobCreator = accountimport.JobCreator
type ImportPlan = accountimport.Plan[CreateInput]
type ImportSubmission = accountimport.Submission

type ImportUseCase struct {
	service *Service
	jobs    ImportJobCreator
}

func NewImportUseCase(service *Service, jobs ImportJobCreator) *ImportUseCase {
	return &ImportUseCase{service: service, jobs: jobs}
}

func (u *ImportUseCase) Preview(ctx context.Context, reader io.Reader) (ImportPlan, error) {
	rows, err := parseImport(reader)
	if err != nil {
		return ImportPlan{}, apperror.Wrap(apperror.Validation, err.Error(), err)
	}
	if err := u.service.markImportConflicts(ctx, rows); err != nil {
		return ImportPlan{}, err
	}
	return accountimport.NewPlan(rows, importPreviewFields), nil
}

func (u *ImportUseCase) Submit(ctx context.Context, plan ImportPlan, actorID, route string) (ImportSubmission, error) {
	return plan.Submit(ctx, u.jobs, "token", actorID, route, func(input CreateInput) string { return input.Name })
}
