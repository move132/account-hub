package token

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"account-hub/internal/settings"
	"account-hub/internal/storage"
	"account-hub/pkg/chatgpt"
	"account-hub/pkg/httpserver"
	"account-hub/pkg/upstream"
)

func contentHandlerFixture(t *testing.T, handler http.HandlerFunc) (*ContentHandler, Record) {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	ctx := context.Background()
	db, err := storage.Open(ctx, filepath.Join(t.TempDir(), "content.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	settingRepository := settings.NewRepository(db)
	if err := settingRepository.EnsureDefaults(ctx); err != nil {
		t.Fatal(err)
	}
	upstreamClient := upstream.NewBrowserClient(settingRepository, 2*time.Second, 2)
	t.Cleanup(upstreamClient.CloseIdleConnections)
	client := chatgpt.NewClientWithBase(upstreamClient, server.URL)
	repository := NewRepository(db)
	record, err := repository.Create(ctx, CreateInput{AccessToken: "private-access", SessionToken: "private-session"})
	if err != nil {
		t.Fatal(err)
	}
	return NewContentHandlerWithService(NewContentService(repository, client), nil), record
}

func TestContentHandlerStorageResponseRedactsSecrets(t *testing.T) {
	handler, record := contentHandlerFixture(t, func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(` {"used_bytes":2048,"allowed_bytes":1024,"breakdown_by_file_type":[{"file_type":"image","count":2,"used_bytes":2048}],"access_token":"private-access","session_token":"private-session"} `)
	})
	request := httptest.NewRequest(http.MethodGet, "/api/v1/tokens/"+record.ID+"/storage", nil)
	request.SetPathValue("id", record.ID)
	response := httptest.NewRecorder()
	httpserver.Middleware(slog.New(slog.NewTextHandler(io.Discard, nil)), http.HandlerFunc(handler.Storage)).ServeHTTP(response, request)
	if response.Code != 200 || strings.Contains(response.Body.String(), "private-") || !strings.Contains(response.Body.String(), `"used_bytes":2048`) {
		t.Fatalf("unsafe or invalid storage response: %s", response.Body.String())
	}
}

func TestContentHandlerValidationAndErrors(t *testing.T) {
	var calls atomic.Int32
	handler, record := contentHandlerFixture(t, func(w http.ResponseWriter, _ *http.Request) { calls.Add(1); w.WriteHeader(http.StatusForbidden) })
	for _, query := range []string{"offset=-1", "offset=nope", "limit=101"} {
		request := httptest.NewRequest(http.MethodGet, "/api/v1/tokens/"+record.ID+"/conversations?"+query, nil)
		request.SetPathValue("id", record.ID)
		response := httptest.NewRecorder()
		handler.Conversations(response, request)
		if response.Code != 400 {
			t.Fatalf("query=%s status=%d", query, response.Code)
		}
	}
	if calls.Load() != 0 {
		t.Fatal("invalid query called upstream")
	}
	request := httptest.NewRequest(http.MethodGet, "/storage", nil)
	request.SetPathValue("id", record.ID)
	response := httptest.NewRecorder()
	handler.Storage(response, request)
	if response.Code != 502 || !strings.Contains(response.Body.String(), "upstream_forbidden") {
		t.Fatalf("error mapping: %s", response.Body.String())
	}
	request.SetPathValue("id", "missing")
	response = httptest.NewRecorder()
	handler.Storage(response, request)
	if response.Code != 404 {
		t.Fatalf("missing record status=%d", response.Code)
	}
}
