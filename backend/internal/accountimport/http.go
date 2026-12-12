package accountimport

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"account-hub/internal/auth"
	"account-hub/internal/idempotency"
	"account-hub/internal/job"
	"account-hub/pkg/apperror"
	"account-hub/pkg/httpserver"
)

const acceptedMessage = "导入任务已创建"

// Store the same counts even when the process stops before writing its response.
func (result Submission) saveReceipt(ctx context.Context, tx *sql.Tx, created job.Job) error {
	if _, ok := idempotency.RecordFromContext(ctx); !ok {
		return nil
	}
	result.Job, result.Replay = &created, true
	body, err := json.Marshal(httpserver.Response{
		Code: http.StatusAccepted, Success: true, Data: result, Msg: acceptedMessage, TS: created.CreatedAt,
	})
	if err != nil {
		return err
	}
	return idempotency.AttachResourceTx(ctx, tx, "job", created.ID, string(body))
}

type Importer[Input any] interface {
	Preview(context.Context, io.Reader) (Plan[Input], error)
	Submit(context.Context, Plan[Input], string, string) (Submission, error)
}

type HTTPOptions struct {
	AllSkipped  string
	AuditAction string
	Log         func(*http.Request, string, string, string)
	Detail      func(context.Context, string) (job.Job, error)
}

func Serve[Input any](w http.ResponseWriter, r *http.Request, imports Importer[Input], options HTTPOptions) {
	const maxImportBytes = 8 << 20
	r.Body = http.MaxBytesReader(w, r.Body, maxImportBytes)
	if err := r.ParseMultipartForm(maxImportBytes); err != nil {
		httpserver.Error(w, r, http.StatusBadRequest, "IMPORT_INVALID", "无法解析导入内容", nil)
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}
	reader, closeReader, err := importReader(r)
	if err != nil {
		httpserver.Error(w, r, http.StatusBadRequest, "IMPORT_INVALID", err.Error(), nil)
		return
	}
	defer closeReader()
	plan, err := imports.Preview(r.Context(), reader)
	if err != nil {
		if apperror.KindOf(err) == apperror.Validation {
			httpserver.Error(w, r, http.StatusBadRequest, "IMPORT_INVALID", err.Error(), nil)
		} else {
			httpserver.ReportError(w, r, err, "IMPORT_CHECK_FAILED", "检查重复内容失败，请重试")
		}
		return
	}
	if r.URL.Query().Get("dry_run") == "true" {
		httpserver.Write(w, http.StatusOK, plan.Report, "预览完成")
		return
	}
	if plan.Report.Invalid > 0 {
		httpserver.Error(w, r, http.StatusBadRequest, "IMPORT_HAS_ERRORS", "导入内容存在错误，请先修正", map[string]any{"rows": plan.Report.Rows, "invalid": plan.Report.Invalid})
		return
	}
	session, _ := auth.SessionFromContext(r.Context())
	result, err := imports.Submit(r.Context(), plan, session.AdminID, r.URL.Path)
	if err != nil {
		httpserver.ReportError(w, r, err, "IMPORT_JOB_FAILED", "创建导入任务失败")
		return
	}
	if result.Job == nil {
		httpserver.Write(w, http.StatusOK, result, options.AllSkipped)
		return
	}
	options.Log(r, options.AuditAction, result.Job.ID, fmt.Sprintf("创建 %d 条导入任务，跳过 %d 条重复记录", result.Accepted, result.Skipped))
	// Preserve the legacy response for clients that read the full job inline.
	// A reload failure after commit should still return the accepted receipt.
	if r.URL.Query().Get("compact") != "1" {
		detail, err := options.Detail(r.Context(), result.Job.ID)
		if err == nil {
			result.Job = &detail
		}
	}
	httpserver.Write(w, http.StatusAccepted, result, acceptedMessage)
}

// importReader belongs to the HTTP adapter; the import use case only sees io.Reader.
func importReader(r *http.Request) (io.Reader, func(), error) {
	file, _, err := r.FormFile("file")
	if err == nil {
		return file, func() { _ = file.Close() }, nil
	}
	if !errors.Is(err, http.ErrMissingFile) {
		return nil, func() {}, errors.New("无法读取上传文件")
	}
	return strings.NewReader(r.FormValue("content")), func() {}, nil
}
