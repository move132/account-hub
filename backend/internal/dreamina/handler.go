package dreamina

import (
	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"account-hub/internal/accounthttp"
	"account-hub/internal/accountimport"
	"account-hub/internal/audit"
	"account-hub/internal/auth"
	"account-hub/internal/idempotency"
	"account-hub/internal/job"
	"account-hub/pkg/httpserver"
	"account-hub/pkg/security"
	"account-hub/pkg/upstream"
)

type Handler struct {
	service *Service
	audit   *audit.Repository
	jobs    *job.Manager
	imports *ImportUseCase
}

func NewHandler(service *Service, auditRepository *audit.Repository, jobs *job.Manager) *Handler {
	return &Handler{service: service, audit: auditRepository, jobs: jobs, imports: NewImportUseCase(service, jobs)}
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	filter := ListFilter{Page: accounthttp.IntQuery(r, "page", 1), PageSize: accounthttp.IntQuery(r, "page_size", 20), Search: strings.TrimSpace(r.URL.Query().Get("search")), Status: r.URL.Query().Get("status"), CheckState: r.URL.Query().Get("check_state"), Sort: r.URL.Query().Get("sort"), Order: r.URL.Query().Get("order")}
	items, total, err := h.service.List(r.Context(), filter)
	if err != nil {
		httpserver.Error(w, r, http.StatusInternalServerError, "DREAMINA_LIST_FAILED", "查询即梦账号失败", nil)
		return
	}
	if filter.PageSize < 1 || filter.PageSize > 500 {
		filter.PageSize = 20
	}
	totalPages := 0
	if total > 0 {
		totalPages = (total + filter.PageSize - 1) / filter.PageSize
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"items": items, "page": max(filter.Page, 1), "page_size": filter.PageSize, "total": total, "total_pages": totalPages}, "查询成功")
}

func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	var input CreateInput
	if !httpserver.DecodeJSON(w, r, &input) {
		return
	}
	item, err := h.create(r.Context(), input)
	if err != nil {
		handleError(w, r, err, "创建即梦账号失败")
		return
	}
	h.logDetail(r, "dreamina_create", item.ID, dreaminaAuditLabel(item), dreaminaAuditSummary("创建即梦账号", item), dreaminaAuditDetails(item, nil))
	httpserver.Write(w, http.StatusCreated, map[string]any{"account": item}, "创建成功")
}

// create is the HTTP application command. The repository receives a transaction
// callback and remains independent of response envelopes and idempotency records.
func (h *Handler) create(ctx context.Context, input CreateInput) (View, error) {
	if _, ok := idempotency.RecordFromContext(ctx); !ok {
		return h.service.Create(ctx, input)
	}
	return h.service.createWithCommit(ctx, input, func(ctx context.Context, tx *sql.Tx, view View) error {
		body, err := json.Marshal(httpserver.Response{Code: http.StatusCreated, Success: true, Data: map[string]any{"account": view}, Msg: "创建成功", TS: h.service.now().UTC().UnixMilli()})
		if err != nil {
			return err
		}
		return idempotency.CompleteResultTx(ctx, tx, idempotency.Result{
			Status: http.StatusCreated, Body: string(body) + "\n", Headers: http.Header{"Content-Type": []string{"application/json; charset=utf-8"}},
			ResourceType: "dreamina", ResourceID: view.ID,
		})
	})
}

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	item, err := h.service.Get(r.Context(), r.PathValue("id"))
	if err != nil {
		handleError(w, r, err, "查询即梦账号失败")
		return
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"account": item}, "查询成功")
}

func (h *Handler) GetForEdit(w http.ResponseWriter, r *http.Request) {
	item, err := h.service.GetForEdit(r.Context(), r.PathValue("id"))
	if err != nil {
		handleError(w, r, err, "查询即梦账号失败")
		return
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"account": item}, "查询成功")
}

func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	var input UpdateInput
	if !httpserver.DecodeJSON(w, r, &input) {
		return
	}
	item, err := h.service.Update(r.Context(), r.PathValue("id"), input)
	if err != nil {
		handleError(w, r, err, "更新即梦账号失败")
		return
	}
	h.logDetail(r, "dreamina_update", item.ID, dreaminaAuditLabel(item), dreaminaAuditSummary("更新即梦账号", item), dreaminaAuditDetails(item, map[string]any{"updated_fields": updatedDreaminaFields(input)}))
	httpserver.Write(w, http.StatusOK, map[string]any{"account": item}, "更新成功")
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	deleted, err := h.service.DeleteReturning(r.Context(), id)
	if err != nil {
		handleError(w, r, err, "删除即梦账号失败")
		return
	}
	h.logDetail(r, "dreamina_delete", deleted.ID, dreaminaAuditLabel(deleted), dreaminaAuditSummary("删除即梦账号", deleted), dreaminaAuditDetails(deleted, nil))
	httpserver.Write(w, http.StatusOK, nil, "删除成功")
}

func (h *Handler) Check(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	release, err := h.beginJob(r.Context(), "check", id)
	if err != nil {
		handleError(w, r, err, "即梦账号检查失败")
		return
	}
	defer release()
	startedAt := h.service.now().UTC().UnixMilli()
	item, credit, err := h.service.Check(r.Context(), id)
	if isRequestCanceled(r.Context(), err) {
		httpserver.Error(w, r, 499, "REQUEST_CANCELED", "请求已取消", nil)
		return
	}
	h.recordJob(r, "check", item, startedAt, err)
	if err != nil {
		if item.ID != "" {
			h.logDetail(r, "dreamina_check", id, dreaminaAuditLabel(item), fmt.Sprintf("%s（%s）", dreaminaAuditSummary("检查即梦账号失败", item), ErrorCode(err)),
				dreaminaAuditDetails(item, map[string]any{"error_code": ErrorCode(err), "error_message": err.Error()}))
		}
		handleUpstreamError(w, r, err, "即梦账号检查失败")
		return
	}
	h.logDetail(r, "dreamina_check", id, dreaminaAuditLabel(item), dreaminaAuditSummary("检查即梦账号", item), dreaminaAuditDetails(item, nil))
	httpserver.Write(w, http.StatusOK, map[string]any{"account": item, "credit": security.Redact(credit.Raw)}, "检查成功")
}

func (h *Handler) Refresh(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	release, err := h.beginJob(r.Context(), "refresh", id)
	if err != nil {
		handleError(w, r, err, "刷新即梦 Session 失败")
		return
	}
	defer release()
	startedAt := h.service.now().UTC().UnixMilli()
	item, err := h.service.Refresh(r.Context(), id)
	if isRequestCanceled(r.Context(), err) {
		httpserver.Error(w, r, 499, "REQUEST_CANCELED", "请求已取消", nil)
		return
	}
	h.recordJob(r, "refresh", item, startedAt, err)
	if err != nil {
		if item.ID != "" {
			h.logDetail(r, "dreamina_refresh", id, dreaminaAuditLabel(item), fmt.Sprintf("%s（%s）", dreaminaAuditSummary("刷新即梦 Session 失败", item), ErrorCode(err)),
				dreaminaAuditDetails(item, map[string]any{"error_code": ErrorCode(err), "error_message": err.Error()}))
		}
		handleUpstreamError(w, r, err, "刷新即梦 Session 失败")
		return
	}
	h.logDetail(r, "dreamina_refresh", id, dreaminaAuditLabel(item), dreaminaAuditSummary("刷新即梦 Session", item), dreaminaAuditDetails(item, nil))
	httpserver.Write(w, http.StatusOK, map[string]any{"account": item}, "刷新成功")
}

func (h *Handler) Credit(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	release, err := h.beginJob(r.Context(), "check", id)
	if err != nil {
		handleError(w, r, err, "查询积分失败")
		return
	}
	defer release()
	startedAt := h.service.now().UTC().UnixMilli()
	item, credit, err := h.service.Check(r.Context(), id)
	if isRequestCanceled(r.Context(), err) {
		httpserver.Error(w, r, 499, "REQUEST_CANCELED", "请求已取消", nil)
		return
	}
	h.recordJob(r, "check", item, startedAt, err)
	if err != nil {
		if item.ID != "" {
			h.logDetail(r, "dreamina_credit", id, dreaminaAuditLabel(item), fmt.Sprintf("%s（%s）", dreaminaAuditSummary("查询即梦积分失败", item), ErrorCode(err)),
				dreaminaAuditDetails(item, map[string]any{"error_code": ErrorCode(err), "error_message": err.Error()}))
		}
		handleUpstreamError(w, r, err, "查询积分失败")
		return
	}
	h.logDetail(r, "dreamina_credit", id, dreaminaAuditLabel(item), dreaminaAuditSummary("查询即梦积分", item), dreaminaAuditDetails(item, nil))
	httpserver.Write(w, http.StatusOK, map[string]any{"balance": credit.Balance, "upstream": security.Redact(credit.Raw)}, "查询成功")
}

func isRequestCanceled(ctx context.Context, err error) bool {
	return err != nil && ctx.Err() != nil && errors.Is(err, context.Canceled)
}

func (h *Handler) ClaimCredit(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	release, err := h.beginJob(r.Context(), "claim", id)
	if err != nil {
		handleError(w, r, err, "领取积分失败")
		return
	}
	defer release()
	result, err := h.service.ClaimCredit(r.Context(), id)
	if err != nil && result.RemoteCompleted {
		switch result.Status {
		case ClaimRejected:
			httpserver.Error(w, r, http.StatusUnprocessableEntity, "CLAIM_REJECTED", result.outcomeMessage(), map[string]any{"operation": result})
			return
		case ClaimUnconfirmed:
			httpserver.Error(w, r, http.StatusBadGateway, "CLAIM_OUTCOME_UNCONFIRMED", result.outcomeMessage(), map[string]any{"operation": result})
			return
		}
	}
	if err != nil {
		handleUpstreamError(w, r, err, "领取积分失败")
		return
	}
	h.log(r, "dreamina_credit_claim", id, "领取即梦积分")
	message := result.outcomeMessage()
	if result.Warning != nil {
		message = result.Warning.Message
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"upstream": security.Redact(result.Upstream), "operation": result}, message)
}

func (h *Handler) Assets(w http.ResponseWriter, r *http.Request) {
	data, err := h.service.Assets(r.Context(), r.PathValue("id"), accounthttp.IntQuery(r, "offset", 0), accounthttp.IntQuery(r, "count", 50))
	if err != nil {
		handleUpstreamError(w, r, err, "查询历史作品失败")
		return
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"assets": security.Redact(data.Legacy), "page": data}, "查询成功")
}

func (h *Handler) Attempts(w http.ResponseWriter, r *http.Request) {
	accounthttp.Attempts(w, r, h.service.Attempts, handleError)
}

func (h *Handler) Import(w http.ResponseWriter, r *http.Request) {
	accountimport.Serve(w, r, h.imports, accountimport.HTTPOptions{
		AllSkipped: "所有 Session均已存在，已跳过", AuditAction: "dreamina_import",
		Log: h.log, Detail: h.jobs.Get,
	})
}

func (h *Handler) Export(w http.ResponseWriter, r *http.Request) {
	sessionIDs, err := h.service.ActiveSessionIDs(r.Context())
	if err != nil {
		httpserver.Error(w, r, http.StatusInternalServerError, "DREAMINA_EXPORT_FAILED", "导出失败", nil)
		return
	}
	if len(sessionIDs) == 0 {
		httpserver.Error(w, r, http.StatusNotFound, "DREAMINA_EXPORT_EMPTY", "没有找到启用的 Session", nil)
		return
	}

	var buffer bytes.Buffer
	archive := zip.NewWriter(&buffer)
	const batchSize = 300
	for start := 0; start < len(sessionIDs); start += batchSize {
		end := min(start+batchSize, len(sessionIDs))
		entry, createErr := archive.Create(fmt.Sprintf("%d-%d.txt", start+1, end))
		if createErr != nil {
			_ = archive.Close()
			httpserver.Error(w, r, http.StatusInternalServerError, "DREAMINA_EXPORT_FAILED", "创建导出文件失败", nil)
			return
		}
		if _, writeErr := entry.Write([]byte(strings.Join(sessionIDs[start:end], "|"))); writeErr != nil {
			_ = archive.Close()
			httpserver.Error(w, r, http.StatusInternalServerError, "DREAMINA_EXPORT_FAILED", "写入导出文件失败", nil)
			return
		}
	}
	allEntry, err := archive.Create("session-all.txt")
	if err == nil {
		_, err = allEntry.Write([]byte(strings.Join(sessionIDs, "|")))
	}
	if closeErr := archive.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		httpserver.Error(w, r, http.StatusInternalServerError, "DREAMINA_EXPORT_FAILED", "创建导出文件失败", nil)
		return
	}

	filename := fmt.Sprintf("dreamina_sessions_export_%s.zip", time.Now().Format("2006-01-02_15-04-05"))
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
	w.Header().Set("Content-Length", strconv.Itoa(buffer.Len()))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buffer.Bytes())
	h.log(r, "dreamina_export", "", fmt.Sprintf("导出 %d 个启用的即梦 Session", len(sessionIDs)))
}

func handleError(w http.ResponseWriter, r *http.Request, err error, message string) {
	switch {
	case IsNotFound(err):
		httpserver.Error(w, r, http.StatusNotFound, "DREAMINA_NOT_FOUND", "即梦账号不存在", nil)
	case errors.Is(err, ErrCredentialConflict):
		httpserver.Error(w, r, http.StatusConflict, "CREDENTIAL_CONFLICT", "凭据已被其他操作更新，请重试", nil)
	case IsUniqueError(err):
		httpserver.Error(w, r, http.StatusConflict, "DREAMINA_DUPLICATE", "Session ID 已存在", nil)
	default:
		httpserver.ReportError(w, r, err, ErrorCode(err), message)
	}
}

func handleUpstreamError(w http.ResponseWriter, r *http.Request, err error, message string) {
	var providerError *upstream.Error
	if !errors.As(err, &providerError) {
		handleError(w, r, err, message)
		return
	}
	code := ErrorCode(err)
	status := http.StatusBadGateway
	switch code {
	case upstream.InvalidCredentials:
		status = http.StatusUnprocessableEntity
	case upstream.RateLimited:
		status = http.StatusTooManyRequests
	case upstream.Timeout:
		status = http.StatusGatewayTimeout
	case upstream.Unknown:
		status = http.StatusBadRequest
	}
	httpserver.Error(w, r, status, code, message+": "+err.Error(), nil)
}

func (h *Handler) log(r *http.Request, action, targetID, summary string) {
	h.logDetail(r, action, targetID, "", summary, nil)
}

func (h *Handler) beginJob(ctx context.Context, action, targetID string) (func(), error) {
	if h.jobs == nil {
		return func() {}, nil
	}
	return h.jobs.BeginSingle(ctx, "dreamina", action, targetID)
}

func (h *Handler) recordJob(r *http.Request, action string, item View, startedAt int64, operationErr error) {
	if h.jobs == nil || item.ID == "" {
		return
	}
	session, _ := auth.SessionFromContext(r.Context())
	targetLabel := item.Email
	if targetLabel == "" {
		targetLabel = item.ID
	}
	code, message := "", ""
	if operationErr != nil {
		code, message = ErrorCode(operationErr), operationErr.Error()
	}
	if err := h.jobs.RecordCompleted(r.Context(), job.CompletedRecord{
		TargetKind: "dreamina", Action: action, AdminID: session.AdminID,
		TargetID: item.ID, TargetLabel: targetLabel, ErrorCode: code, ErrorMessage: message,
		StartedAt: startedAt, CompletedAt: h.service.now().UTC().UnixMilli(),
	}); err != nil {
		httpserver.Logger(r.Context()).Error("record single dreamina job", "action", action, "target_id", item.ID, "error", err)
	}
}
