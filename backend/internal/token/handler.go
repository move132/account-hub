package token

import (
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
	"account-hub/pkg/principal"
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
	filter := ListFilter{
		Page: accounthttp.IntQuery(r, "page", 1), PageSize: accounthttp.IntQuery(r, "page_size", 20),
		Search: strings.TrimSpace(r.URL.Query().Get("search")), Status: r.URL.Query().Get("status"),
		CheckState: r.URL.Query().Get("check_state"),
		Sort:       r.URL.Query().Get("sort"), Order: r.URL.Query().Get("order"),
	}
	items, total, err := h.service.List(r.Context(), filter)
	if err != nil {
		httpserver.Error(w, r, http.StatusInternalServerError, "TOKEN_LIST_FAILED", "查询 GPT账号失败", nil)
		return
	}
	totalPages := 0
	if filter.PageSize < 1 || filter.PageSize > 500 {
		filter.PageSize = 20
	}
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
		handleError(w, r, err, "创建 GPT账号失败")
		return
	}
	h.logDetail(r, "token_create", item.ID, tokenAuditLabel(item), tokenAuditSummary("创建 GPT账号", item), tokenAuditDetails(item, nil))
	httpserver.Write(w, http.StatusCreated, map[string]any{"token": item}, "创建成功")
}

// create is the HTTP application command. The repository receives a transaction
// callback and remains independent of response envelopes and idempotency records.
func (h *Handler) create(ctx context.Context, input CreateInput) (View, error) {
	if _, ok := idempotency.RecordFromContext(ctx); !ok {
		return h.service.Create(ctx, input)
	}
	return h.service.createWithCommit(ctx, input, func(ctx context.Context, tx *sql.Tx, view View) error {
		body, err := json.Marshal(httpserver.Response{Code: http.StatusCreated, Success: true, Data: map[string]any{"token": view}, Msg: "创建成功", TS: h.service.now().UTC().UnixMilli()})
		if err != nil {
			return err
		}
		return idempotency.CompleteResultTx(ctx, tx, idempotency.Result{
			Status: http.StatusCreated, Body: string(body) + "\n", Headers: http.Header{"Content-Type": []string{"application/json; charset=utf-8"}},
			ResourceType: "token", ResourceID: view.ID,
		})
	})
}

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	item, err := h.service.Get(r.Context(), r.PathValue("id"))
	if err != nil {
		handleError(w, r, err, "查询 GPT账号失败")
		return
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"token": item}, "查询成功")
}

func (h *Handler) GetByEmail(w http.ResponseWriter, r *http.Request) {
	item, err := h.service.GetByEmail(r.Context(), r.URL.Query().Get("email"))
	if err != nil {
		handleError(w, r, err, "查询 GPT账号失败")
		return
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"token": item}, "查询成功")
}

func (h *Handler) GetForEdit(w http.ResponseWriter, r *http.Request) {
	item, err := h.service.GetForEdit(r.Context(), r.PathValue("id"))
	if err != nil {
		handleError(w, r, err, "查询 GPT账号失败")
		return
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"token": item}, "查询成功")
}

func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	var input UpdateInput
	if !httpserver.DecodeJSON(w, r, &input) {
		return
	}
	item, err := h.service.Update(r.Context(), r.PathValue("id"), input)
	if err != nil {
		handleError(w, r, err, "更新 GPT账号失败")
		return
	}
	h.logDetail(r, "token_update", item.ID, tokenAuditLabel(item), tokenAuditSummary("更新 GPT账号", item), tokenAuditDetails(item, map[string]any{"updated_fields": updatedTokenFields(input)}))
	httpserver.Write(w, http.StatusOK, map[string]any{"token": UpdateView{
		ID:              item.ID,
		Name:            item.Name,
		Email:           item.Email,
		HasSessionToken: item.HasSessionToken,
		Status:          item.Status,
		CheckState:      item.CheckState,
		Note:            item.Note,
		UpdatedAt:       item.UpdatedAt,
	}}, "更新成功")
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	deleted, err := h.service.DeleteReturning(r.Context(), id)
	if err != nil {
		handleError(w, r, err, "删除 GPT账号失败")
		return
	}
	h.logDetail(r, "token_delete", deleted.ID, tokenAuditLabel(deleted), tokenAuditSummary("删除 GPT账号", deleted), tokenAuditDetails(deleted, nil))
	httpserver.Write(w, http.StatusOK, nil, "删除成功")
}

func (h *Handler) Check(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	release, err := h.beginJob(r.Context(), "check", id)
	if err != nil {
		handleError(w, r, err, "检查失败")
		return
	}
	defer release()
	startedAt := h.service.now().UTC().UnixMilli()
	item, err := h.service.Check(r.Context(), id)
	if isRequestCanceled(r.Context(), err) {
		httpserver.Error(w, r, 499, "REQUEST_CANCELED", "请求已取消", nil)
		return
	}
	h.recordJob(r, "check", item, startedAt, err)
	if err != nil {
		if item.ID != "" {
			h.logDetail(r, "token_check", id, tokenAuditLabel(item), fmt.Sprintf("%s（%s）", tokenAuditSummary("检查 GPT账号失败", item), ErrorCode(err)),
				tokenAuditDetails(item, map[string]any{"error_code": ErrorCode(err), "error_message": err.Error()}))
		}
		handleUpstreamError(w, r, err, "检查失败")
		return
	}
	h.logDetail(r, "token_check", id, tokenAuditLabel(item), tokenAuditSummary("检查 GPT账号", item), tokenAuditDetails(item, nil))
	httpserver.Write(w, http.StatusOK, map[string]any{"token": item}, "检查成功")
}

func (h *Handler) Refresh(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	release, err := h.beginJob(r.Context(), "refresh", id)
	if err != nil {
		handleError(w, r, err, "刷新失败")
		return
	}
	defer release()
	startedAt := h.service.now().UTC().UnixMilli()
	item, err := h.service.Refresh(r.Context(), id)
	var refreshErr *refreshError
	persisted := errors.As(err, &refreshErr) && refreshErr.credentialsPersisted
	if !persisted && isRequestCanceled(r.Context(), err) {
		httpserver.Error(w, r, 499, "REQUEST_CANCELED", "请求已取消", nil)
		return
	}
	h.recordJob(r, "refresh", item, startedAt, err)
	if err != nil {
		if isRequestCanceled(r.Context(), err) {
			httpserver.Error(w, r, 499, "REQUEST_CANCELED", "请求已取消", nil)
			return
		}
		switch {
		case persisted:
			h.log(r, "token_refresh", id, fmt.Sprintf("刷新 GPT账号（已保存新凭据，但资料校验失败：%s）", ErrorCode(err)))
		case item.ID != "":
			h.logDetail(r, "token_refresh", id, tokenAuditLabel(item), fmt.Sprintf("%s（%s）", tokenAuditSummary("刷新 GPT账号失败", item), ErrorCode(err)),
				tokenAuditDetails(item, map[string]any{"error_code": ErrorCode(err), "error_message": err.Error()}))
		}
		handleUpstreamError(w, r, err, "刷新失败")
		return
	}
	h.logDetail(r, "token_refresh", id, tokenAuditLabel(item), tokenAuditSummary("刷新 GPT账号", item), tokenAuditDetails(item, nil))
	httpserver.Write(w, http.StatusOK, map[string]any{"token": item}, "刷新成功")
}

func isRequestCanceled(ctx context.Context, err error) bool {
	return err != nil && ctx.Err() != nil && errors.Is(err, context.Canceled)
}

func (h *Handler) Attempts(w http.ResponseWriter, r *http.Request) {
	accounthttp.Attempts(w, r, h.service.Attempts, handleError)
}

func (h *Handler) Import(w http.ResponseWriter, r *http.Request) {
	accountimport.Serve(w, r, h.imports, accountimport.HTTPOptions{
		AllSkipped: "所有 GPT账号均已存在，已跳过", AuditAction: "token_import",
		Log: h.log, Detail: h.jobs.Get,
	})
}

func (h *Handler) Export(w http.ResponseWriter, r *http.Request) {
	var request struct {
		IDs []string `json:"ids"`
	}
	if !httpserver.DecodeJSON(w, r, &request) {
		return
	}
	if len(request.IDs) == 0 {
		httpserver.Error(w, r, http.StatusBadRequest, "EXPORT_TARGET_REQUIRED", "请先选择要导出的 GPT账号", nil)
		return
	}
	if len(request.IDs) > maxImportRows {
		httpserver.Error(w, r, http.StatusBadRequest, "EXPORT_TOO_MANY_TARGETS", fmt.Sprintf("每次最多导出 %d 个 GPT账号", maxImportRows), nil)
		return
	}
	ids := make([]string, 0, len(request.IDs))
	seen := make(map[string]struct{}, len(request.IDs))
	for _, id := range request.IDs {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		if _, found := seen[id]; !found {
			seen[id] = struct{}{}
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		httpserver.Error(w, r, http.StatusBadRequest, "EXPORT_TARGET_REQUIRED", "请先选择要导出的 GPT账号", nil)
		return
	}
	tokensByID, err := h.service.AccessTokensByIDs(r.Context(), ids)
	if err != nil {
		httpserver.Error(w, r, http.StatusInternalServerError, "TOKEN_EXPORT_FAILED", "导出失败", nil)
		return
	}
	tokens := make([]string, 0, len(ids))
	for _, id := range ids {
		if token, found := tokensByID[id]; found {
			tokens = append(tokens, token)
		}
	}
	if len(tokens) != len(ids) {
		httpserver.Error(w, r, http.StatusNotFound, "TOKEN_NOT_FOUND", "部分选中的 GPT账号已不存在，请刷新后重试", nil)
		return
	}
	labelsByID, _ := h.service.TargetLabels(r.Context(), ids)
	content := []byte(strings.Join(tokens, "\r\n"))
	filename := fmt.Sprintf("access_tokens_%s.txt", time.Now().Format("20060102_150405"))
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
	w.Header().Set("Content-Length", strconv.Itoa(len(content)))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(content)
	const maxExportAuditTargets = 200
	limit := min(len(ids), maxExportAuditTargets)
	targets := make([]map[string]string, 0, limit)
	for i := 0; i < limit; i++ {
		label := labelsByID[ids[i]]
		if label == "" {
			label = ids[i]
		}
		targets = append(targets, map[string]string{"id": ids[i], "label": label})
	}
	targetLabel := ""
	if len(targets) == 1 {
		targetLabel = targets[0]["label"]
	} else if len(targets) > 1 {
		targetLabel = fmt.Sprintf("%s 等 %d 个", targets[0]["label"], len(ids))
	}
	h.logDetail(r, "token_export", "", targetLabel, fmt.Sprintf("导出 %d 个选中 GPT账号的 Access Token", len(tokens)), map[string]any{
		"total": len(ids), "targets": targets, "truncated": len(ids) > maxExportAuditTargets,
	})
}

func handleError(w http.ResponseWriter, r *http.Request, err error, message string) {
	switch {
	case IsNotFound(err):
		httpserver.Error(w, r, http.StatusNotFound, "TOKEN_NOT_FOUND", "GPT账号不存在", nil)
	case errors.Is(err, ErrCredentialConflict):
		httpserver.Error(w, r, http.StatusConflict, "CREDENTIAL_CONFLICT", "凭据已被其他操作更新，请重试", nil)
	case errors.Is(err, ErrEmailConflict):
		httpserver.Error(w, r, http.StatusConflict, "TOKEN_EMAIL_CONFLICT", "该邮箱存在多个 GPT账号，请使用列表或按 ID 查询", nil)
	case IsUniqueError(err):
		httpserver.Error(w, r, http.StatusConflict, "TOKEN_DUPLICATE", "Access Token 或 Session Token 已存在", nil)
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
	details := map[string]any{}
	var upstreamErr *upstream.Error
	if errors.As(err, &upstreamErr) && upstreamErr.HTTPStatus > 0 {
		details["upstream_status"] = upstreamErr.HTTPStatus
	}
	var refreshErr *refreshError
	if errors.As(err, &refreshErr) {
		details["stage"] = refreshErr.stage
		details["remote_completed"] = refreshErr.stage == refreshStageProfile
		details["credentials_persisted"] = refreshErr.credentialsPersisted
	}
	httpserver.Error(w, r, status, code, message+": "+err.Error(), details)
}

func (h *Handler) log(r *http.Request, action, targetID, summary string) {
	h.logDetail(r, action, targetID, "", summary, nil)
}

func (h *Handler) beginJob(ctx context.Context, action, targetID string) (func(), error) {
	if h.jobs == nil {
		return func() {}, nil
	}
	return h.jobs.BeginSingle(ctx, "token", action, targetID)
}

func (h *Handler) recordJob(r *http.Request, action string, item View, startedAt int64, operationErr error) {
	if h.jobs == nil || item.ID == "" {
		return
	}
	session, _ := auth.SessionFromContext(r.Context())
	apiKeyID := ""
	if session.AdminID == "" {
		if caller, ok := principal.FromContext(r.Context()); ok && caller.Kind == principal.APIKey {
			apiKeyID = caller.ID
		}
	}
	targetLabel := item.Email
	if targetLabel == "" {
		targetLabel = item.Name
	}
	if targetLabel == "" {
		targetLabel = item.ID
	}
	code, message := "", ""
	if operationErr != nil {
		code, message = ErrorCode(operationErr), operationErr.Error()
	}
	if err := h.jobs.RecordCompleted(r.Context(), job.CompletedRecord{
		TargetKind: "token", Action: action, AdminID: session.AdminID, APIKeyID: apiKeyID,
		TargetID: item.ID, TargetLabel: targetLabel, ErrorCode: code, ErrorMessage: message,
		StartedAt: startedAt, CompletedAt: h.service.now().UTC().UnixMilli(),
	}); err != nil {
		httpserver.Logger(r.Context()).Error("record single token job", "action", action, "target_id", item.ID, "error", err)
	}
}
