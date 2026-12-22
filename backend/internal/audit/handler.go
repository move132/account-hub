package audit

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"account-hub/pkg/httpserver"
)

type Handler struct{ repository *Repository }

func NewHandler(repository *Repository) *Handler { return &Handler{repository: repository} }

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	entry, err := h.repository.Get(r.Context(), r.PathValue("id"))
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpserver.Error(w, r, http.StatusNotFound, "AUDIT_NOT_FOUND", "审计日志不存在", nil)
			return
		}
		httpserver.Error(w, r, http.StatusInternalServerError, "AUDIT_GET_FAILED", "查询审计日志详情失败", nil)
		return
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"entry": entry}, "查询成功")
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	page := parseInt(query.Get("page"), 1)
	pageSize := parseInt(query.Get("page_size"), 20)
	items, total, err := h.repository.List(r.Context(), ListFilter{
		Page:       page,
		PageSize:   pageSize,
		Search:     strings.TrimSpace(query.Get("search")),
		TargetKind: strings.TrimSpace(query.Get("target_kind")),
		Action:     strings.TrimSpace(query.Get("action")),
		From:       parseOptionalInt64(query.Get("from")),
		To:         parseOptionalInt64(query.Get("to")),
	})
	if err != nil {
		httpserver.Error(w, r, http.StatusInternalServerError, "AUDIT_LIST_FAILED", "查询审计日志失败", nil)
		return
	}
	if pageSize < 1 || pageSize > 500 {
		pageSize = 20
	}
	totalPages := 0
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"items": items, "page": max(page, 1), "page_size": pageSize, "total": total, "total_pages": totalPages}, "查询成功")
}

func parseInt(value string, fallback int) int {
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return fallback
	}
	return parsed
}

func parseOptionalInt64(value string) *int64 {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil
	}
	parsed, err := strconv.ParseInt(trimmed, 10, 64)
	if err != nil {
		return nil
	}
	return &parsed
}
