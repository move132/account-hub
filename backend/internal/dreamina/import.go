package dreamina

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

type importRow = accountimport.Row[CreateInput]

func parseImport(reader io.Reader) ([]importRow, error) {
	csvReader := accountimport.NewCSVReader(reader)
	rows, seen := make([]importRow, 0), map[string]int{}
	var indexes map[string]int
	firstRecord := true
	for {
		record, err := csvReader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		line, values, valueAt := record.Line, record.Values, record.Value
		if firstRecord {
			firstRecord = false
			header := make(map[string]int, len(values))
			for index, column := range values {
				header[strings.ToLower(strings.TrimSpace(column))] = index
			}
			if _, found := header["email"]; found {
				for _, column := range []string{"email", "password", "session_id"} {
					if _, found := header[column]; !found {
						return nil, fmt.Errorf("CSV 缺少列: %s", column)
					}
				}
				indexes = header
				continue
			}
		}
		input := CreateInput{}
		if indexes == nil {
			input.Email, input.Password, input.SessionID, input.Note = valueAt(0), valueAt(1), valueAt(2), valueAt(3)
		} else {
			value := func(column string) string {
				if index, found := indexes[column]; found {
					return valueAt(index)
				}
				return ""
			}
			input = CreateInput{Email: value("email"), Password: value("password"), SessionID: value("session_id"), SessionExpiresAt: value("session_expires_at"), Status: value("status"), Note: value("note")}
		}
		input.Email = strings.ToLower(input.Email)
		if input.Status == "" {
			input.Status = "enabled"
		}
		if input.Note == "" {
			input.Note = "批量导入"
		}
		row := importRow{Line: line, Input: input, Errors: []string{}}
		if indexes == nil && (len(values) < 3 || len(values) > 4) {
			row.Errors = append(row.Errors, "每行格式：账户邮箱,账户密码,Session ID,描述(可选)；字段包含逗号时请用双引号包裹")
		} else if indexes != nil && len(values) > len(indexes) {
			row.Errors = append(row.Errors, "字段数量超出 CSV 表头")
		}
		if input.Email == "" || input.Password == "" {
			row.Errors = append(row.Errors, "账户邮箱和账户密码不能为空")
		}
		if indexes == nil && input.SessionID == "" {
			row.Errors = append(row.Errors, "Session ID 不能为空")
		}
		if input.Status != "enabled" && input.Status != "disabled" {
			row.Errors = append(row.Errors, "status 只能是 enabled 或 disabled")
		}
		if err := validateLengths(input.Email, input.Password, input.SessionID, input.Note); err != nil {
			row.Errors = append(row.Errors, err.Error())
		}
		if len(row.Errors) == 0 && input.SessionID != "" {
			if first, exists := seen[input.SessionID]; exists {
				row.Duplicate = true
				row.DuplicateReason = fmt.Sprintf("与第 %d 行 Session ID 重复", first)
			} else {
				seen[input.SessionID] = line
			}
		}
		rows = append(rows, row)
		if len(rows) > accountimport.MaxRows {
			return nil, fmt.Errorf("每次最多允许导入 %d 行", accountimport.MaxRows)
		}
	}
	if len(rows) == 0 {
		return nil, errors.New("请粘贴 Session 内容或上传包含 Session 的 TXT/CSV 文件")
	}
	return rows, nil
}

func (s *Service) markImportDuplicates(ctx context.Context, rows []importRow) error {
	ids := make([]string, 0, len(rows))
	for _, row := range rows {
		if len(row.Errors) == 0 && !row.Duplicate && row.Input.SessionID != "" {
			ids = append(ids, row.Input.SessionID)
		}
	}
	existing, err := s.repository.ExistingSessionIDs(ctx, ids)
	if err != nil {
		return err
	}
	for index := range rows {
		if _, found := existing[rows[index].Input.SessionID]; found && !rows[index].Duplicate {
			rows[index].Duplicate = true
			rows[index].DuplicateReason = "Session ID 已存在"
		}
	}
	return nil
}

func importPreviewFields(input CreateInput) map[string]any {
	return map[string]any{
		"email": input.Email, "status": input.Status, "note": input.Note,
		"password_masked": security.MaskSecret(input.Password), "session_id_masked": security.MaskSecret(input.SessionID),
	}
}

func (s *Service) Import(ctx context.Context, input CreateInput) error {
	return accountimport.Commit(ctx, s.repository.db, "dreamina", operationKey(ctx), func(tx *sql.Tx) (string, error) {
		normalized, err := normalizeCreate(input)
		if err != nil {
			return "", err
		}
		record, err := s.repository.createRecord(ctx, tx, normalized)
		if !IsUniqueError(err) || normalized.SessionID == "" {
			return record.ID, err
		}
		return accountimport.ExistingID(tx.QueryRowContext(ctx,
			"SELECT id FROM dreamina_accounts WHERE session_id=? AND session_id<>''", normalized.SessionID), err)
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
	if err := u.service.markImportDuplicates(ctx, rows); err != nil {
		return ImportPlan{}, err
	}
	return accountimport.NewPlan(rows, importPreviewFields), nil
}

func (u *ImportUseCase) Submit(ctx context.Context, plan ImportPlan, actorID, route string) (ImportSubmission, error) {
	return plan.Submit(ctx, u.jobs, "dreamina", actorID, route, func(input CreateInput) string { return input.Email })
}
