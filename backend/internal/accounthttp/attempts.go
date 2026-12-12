package accounthttp

import (
	"context"
	"net/http"
	"strconv"

	"account-hub/pkg/httpserver"
)

func IntQuery(r *http.Request, name string, fallback int) int {
	value, err := strconv.Atoi(r.URL.Query().Get(name))
	if err != nil {
		return fallback
	}
	return value
}

// Attempts keeps the original limit fallback for clients predating page_size.
func Attempts[T any](w http.ResponseWriter, r *http.Request,
	load func(context.Context, string, int, int) ([]T, int, int, error),
	onError func(http.ResponseWriter, *http.Request, error, string),
) {
	page := max(IntQuery(r, "page", 1), 1)
	defaultSize := 10
	if r.URL.Query().Get("page_size") == "" && r.URL.Query().Get("limit") != "" {
		defaultSize = IntQuery(r, "limit", 50)
		if defaultSize < 1 || defaultSize > 100 {
			defaultSize = 50
		}
	}
	pageSize := IntQuery(r, "page_size", defaultSize)
	if pageSize < 1 || pageSize > 500 {
		pageSize = 10
	}
	items, total, page, err := load(r.Context(), r.PathValue("id"), page, pageSize)
	if err != nil {
		onError(w, r, err, "查询执行记录失败")
		return
	}
	totalPages := 0
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}
	httpserver.Write(w, http.StatusOK, map[string]any{"items": items, "page": page, "page_size": pageSize, "total": total, "total_pages": totalPages}, "查询成功")
}
