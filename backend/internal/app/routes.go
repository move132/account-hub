package app

import (
	"context"
	"net/http"

	"account-hub/internal/apikey"
	"account-hub/internal/audit"
	"account-hub/internal/auth"
	"account-hub/internal/dreamina"
	"account-hub/internal/idempotency"
	"account-hub/internal/job"
	"account-hub/internal/overview"
	"account-hub/internal/runtimelog"
	"account-hub/internal/settings"
	"account-hub/internal/token"
	"account-hub/internal/web"
	"account-hub/pkg/httpserver"
)

type routeHandlers struct {
	auth         *auth.Handler
	apiKeys      *apikey.Middleware
	idempotency  *idempotency.Middleware
	tokens       *token.Handler
	tokenContent *token.ContentHandler
	dreamina     *dreamina.Handler
	jobs         *job.Handler
	overview     *overview.Handler
	settings     *settings.Handler
	audit        *audit.Handler
	runtimeLogs  *runtimelog.Handler
}

func (h routeHandlers) mux(ready func(context.Context) error) *http.ServeMux {
	mux := http.NewServeMux()
	h.registerAuthRoutes(mux)
	h.registerTokenRoutes(mux)
	h.registerDreaminaRoutes(mux)
	h.registerManagementRoutes(mux)
	registerSiteRoutes(mux, ready)
	return mux
}

func (h routeHandlers) cookieCommand(handler http.Handler) http.Handler {
	return h.auth.RequireMutation(h.idempotency.Wrap(handler))
}

func (h routeHandlers) registerAuthRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/v1/auth/login", h.auth.Login)
	mux.Handle("POST /api/v1/auth/logout", h.auth.RequireMutation(http.HandlerFunc(h.auth.Logout)))
	mux.Handle("GET /api/v1/auth/session", h.auth.Require(http.HandlerFunc(h.auth.CurrentSession)))
	mux.Handle("POST /api/v1/auth/password", h.auth.RequireMutation(http.HandlerFunc(h.auth.ChangePassword)))
}

func (h routeHandlers) registerTokenRoutes(mux *http.ServeMux) {
	tokenRead := func(handler http.Handler) http.Handler {
		return h.apiKeys.Allow(handler, h.auth.Require(handler))
	}
	tokenMutation := func(handler http.Handler) http.Handler {
		return h.apiKeys.Allow(handler, h.auth.RequireMutation(handler))
	}
	tokenCommand := func(handler http.Handler) http.Handler {
		return tokenMutation(h.idempotency.Wrap(handler))
	}

	mux.Handle("GET /api/v1/tokens", tokenRead(http.HandlerFunc(h.tokens.List)))
	mux.Handle("POST /api/v1/tokens", tokenCommand(http.HandlerFunc(h.tokens.Create)))
	mux.Handle("GET /api/v1/tokens/by-email", tokenRead(http.HandlerFunc(h.tokens.GetByEmail)))
	mux.Handle("GET /api/v1/tokens/{id}", tokenRead(http.HandlerFunc(h.tokens.Get)))
	mux.Handle("GET /api/v1/tokens/{id}/edit", h.auth.Require(http.HandlerFunc(h.tokens.GetForEdit)))
	mux.Handle("POST /api/v1/tokens/{id}", tokenMutation(http.HandlerFunc(h.tokens.Update)))
	mux.Handle("DELETE /api/v1/tokens/{id}", tokenMutation(http.HandlerFunc(h.tokens.Delete)))
	mux.Handle("POST /api/v1/tokens/{id}/checks", tokenCommand(http.HandlerFunc(h.tokens.Check)))
	mux.Handle("POST /api/v1/tokens/{id}/refreshes", tokenCommand(http.HandlerFunc(h.tokens.Refresh)))
	mux.Handle("GET /api/v1/tokens/{id}/attempts", h.auth.Require(http.HandlerFunc(h.tokens.Attempts)))
	mux.Handle("GET /api/v1/tokens/{id}/storage", h.auth.Require(http.HandlerFunc(h.tokenContent.Storage)))
	mux.Handle("GET /api/v1/tokens/{id}/library/files", h.auth.Require(http.HandlerFunc(h.tokenContent.Files)))
	mux.Handle("POST /api/v1/tokens/{id}/library/deletions", h.cookieCommand(http.HandlerFunc(h.tokenContent.DeleteFiles)))
	mux.Handle("GET /api/v1/tokens/{id}/conversations", h.auth.Require(http.HandlerFunc(h.tokenContent.Conversations)))
	mux.Handle("GET /api/v1/tokens/{id}/conversations/{conversation_id}", h.auth.Require(http.HandlerFunc(h.tokenContent.Conversation)))
	mux.Handle("GET /api/v1/tokens/{id}/files/{file_id}/image", h.auth.Require(http.HandlerFunc(h.tokenContent.Image)))
	mux.Handle("POST /api/v1/token-imports", h.cookieCommand(http.HandlerFunc(h.tokens.Import)))
	mux.Handle("POST /api/v1/token-exports", h.auth.RequireMutation(http.HandlerFunc(h.tokens.Export)))
	mux.Handle("POST /api/v1/token-batch-jobs", h.auth.RequireMutation(h.jobs.Create("token")))
}

func (h routeHandlers) registerDreaminaRoutes(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/dreamina/accounts", h.auth.Require(http.HandlerFunc(h.dreamina.List)))
	mux.Handle("POST /api/v1/dreamina/accounts", h.cookieCommand(http.HandlerFunc(h.dreamina.Create)))
	mux.Handle("GET /api/v1/dreamina/accounts/{id}", h.auth.Require(http.HandlerFunc(h.dreamina.Get)))
	mux.Handle("GET /api/v1/dreamina/accounts/{id}/edit", h.auth.Require(http.HandlerFunc(h.dreamina.GetForEdit)))
	mux.Handle("POST /api/v1/dreamina/accounts/{id}", h.auth.RequireMutation(http.HandlerFunc(h.dreamina.Update)))
	mux.Handle("DELETE /api/v1/dreamina/accounts/{id}", h.auth.RequireMutation(http.HandlerFunc(h.dreamina.Delete)))
	mux.Handle("POST /api/v1/dreamina/accounts/{id}/checks", h.cookieCommand(http.HandlerFunc(h.dreamina.Check)))
	mux.Handle("POST /api/v1/dreamina/accounts/{id}/refreshes", h.cookieCommand(http.HandlerFunc(h.dreamina.Refresh)))
	mux.Handle("GET /api/v1/dreamina/accounts/{id}/attempts", h.auth.Require(http.HandlerFunc(h.dreamina.Attempts)))
	mux.Handle("GET /api/v1/dreamina/accounts/{id}/credit", h.auth.Require(http.HandlerFunc(h.dreamina.Credit)))
	mux.Handle("POST /api/v1/dreamina/accounts/{id}/credit-claims", h.cookieCommand(http.HandlerFunc(h.dreamina.ClaimCredit)))
	mux.Handle("GET /api/v1/dreamina/accounts/{id}/assets", h.auth.Require(http.HandlerFunc(h.dreamina.Assets)))
	mux.Handle("POST /api/v1/dreamina-imports", h.cookieCommand(http.HandlerFunc(h.dreamina.Import)))
	mux.Handle("POST /api/v1/dreamina-exports", h.auth.RequireMutation(http.HandlerFunc(h.dreamina.Export)))
	mux.Handle("POST /api/v1/dreamina-batch-jobs", h.auth.RequireMutation(h.jobs.Create("dreamina")))
}

func (h routeHandlers) registerManagementRoutes(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/overview", h.auth.Require(http.HandlerFunc(h.overview.Get)))
	mux.Handle("GET /api/v1/overview/job-stats", h.auth.Require(http.HandlerFunc(h.overview.JobStats)))
	mux.Handle("GET /api/v1/jobs", h.auth.Require(http.HandlerFunc(h.jobs.List)))
	mux.Handle("DELETE /api/v1/jobs", h.auth.RequireMutation(http.HandlerFunc(h.jobs.DeleteBatch)))
	mux.Handle("GET /api/v1/jobs/{id}", h.auth.Require(http.HandlerFunc(h.jobs.Get)))
	mux.Handle("DELETE /api/v1/jobs/{id}", h.auth.RequireMutation(http.HandlerFunc(h.jobs.Delete)))
	mux.Handle("POST /api/v1/jobs/{id}/cancellations", h.auth.RequireMutation(http.HandlerFunc(h.jobs.Cancel)))
	mux.Handle("GET /api/v1/settings", h.auth.Require(http.HandlerFunc(h.settings.Get)))
	mux.Handle("POST /api/v1/settings", h.auth.RequireMutation(http.HandlerFunc(h.settings.Patch)))
	mux.Handle("POST /api/v1/settings/wecom-test", h.auth.RequireMutation(http.HandlerFunc(h.settings.TestWeCom)))
	mux.Handle("POST /api/v1/settings/proxy-test", h.auth.RequireMutation(http.HandlerFunc(h.settings.TestProxy)))
	mux.Handle("POST /api/v1/history-log-cleanups", h.auth.RequireMutation(http.HandlerFunc(h.settings.CleanupHistory)))
	mux.Handle("GET /api/v1/audit-logs", h.auth.Require(http.HandlerFunc(h.audit.List)))
	mux.Handle("GET /api/v1/audit-logs/{id}", h.auth.Require(http.HandlerFunc(h.audit.Get)))
	mux.Handle("GET /api/v1/runtime-logs/stream", h.auth.Require(http.HandlerFunc(h.runtimeLogs.Stream)))
}

func registerSiteRoutes(mux *http.ServeMux, ready func(context.Context) error) {
	mux.HandleFunc("GET /health/live", func(w http.ResponseWriter, r *http.Request) {
		httpserver.Write(w, http.StatusOK, map[string]any{"status": "live"}, "服务正常")
	})
	mux.HandleFunc("GET /health/ready", func(w http.ResponseWriter, r *http.Request) {
		if err := ready(r.Context()); err != nil {
			httpserver.Error(w, r, http.StatusServiceUnavailable, "SERVICE_NOT_READY", "服务尚未就绪", nil)
			return
		}
		httpserver.Write(w, http.StatusOK, map[string]any{"status": "ready"}, "服务就绪")
	})
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		httpserver.Error(w, r, http.StatusNotFound, "ROUTE_NOT_FOUND", "接口不存在", nil)
	})
	mux.Handle("/", web.Handler())
}
