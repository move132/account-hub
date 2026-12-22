package audit_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"account-hub/internal/audit"
	"account-hub/internal/job"
	"account-hub/internal/storage"
	"account-hub/internal/token"
)

func TestTokenDeleteAuditRecordsAccountAndDetail(t *testing.T) {
	ctx := context.Background()
	db, err := storage.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	auditRepo := audit.NewRepository(db)
	tokenService := token.NewService(token.NewRepository(db), nil, nil)
	tokenHandler := token.NewHandler(tokenService, auditRepo, nil)

	created, err := tokenService.Create(ctx, token.CreateInput{
		Name:         "Team Alpha",
		Email:        "alpha@example.com",
		AccessToken:  "secret-access-token-raw-value-123456",
		SessionToken: "secret-session-token-raw-value-987654",
		Note:         "主账号",
	})
	if err != nil {
		t.Fatalf("create token: %v", err)
	}

	req := httptest.NewRequest(http.MethodDelete, "/api/v1/tokens/"+created.ID, nil)
	req.SetPathValue("id", created.ID)
	rec := httptest.NewRecorder()
	tokenHandler.Delete(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	entries, total, err := auditRepo.List(ctx, audit.ListFilter{Page: 1, PageSize: 20, Search: "alpha@example.com"})
	if err != nil || total != 1 || len(entries) != 1 {
		t.Fatalf("expected 1 matching entry, got total=%d len=%d err=%v", total, len(entries), err)
	}
	entry := entries[0]
	if entry.Action != "token_delete" || entry.TargetLabel != "alpha@example.com" || !strings.Contains(entry.Summary, "alpha@example.com") || !entry.HasDetails {
		t.Fatalf("unexpected list entry: %+v", entry)
	}

	detail, err := auditRepo.Get(ctx, entry.ID)
	if err != nil {
		t.Fatalf("get detail: %v", err)
	}
	if detail.TargetExists == nil || *detail.TargetExists {
		t.Fatalf("expected target_exists=false, got %v", detail.TargetExists)
	}
	raw := string(detail.Details)
	if strings.Contains(raw, "secret-access-token-raw-value") || strings.Contains(raw, "secret-session-token-raw-value") {
		t.Fatalf("raw secret leaked into audit details: %s", raw)
	}
	var payload struct {
		Account struct {
			ID    string `json:"id"`
			Email string `json:"email"`
			Name  string `json:"name"`
			Note  string `json:"note"`
		} `json:"account"`
	}
	if err := json.Unmarshal(detail.Details, &payload); err != nil {
		t.Fatalf("unmarshal details: %v", err)
	}
	if payload.Account.ID != created.ID || payload.Account.Email != "alpha@example.com" || payload.Account.Name != "Team Alpha" || payload.Account.Note != "主账号" {
		t.Fatalf("unexpected account snapshot: %+v", payload.Account)
	}
}

func TestBatchDeleteAuditRecordsTargetAccounts(t *testing.T) {
	ctx := context.Background()
	db, err := storage.Open(ctx, filepath.Join(t.TempDir(), "batch.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	auditRepo := audit.NewRepository(db)
	tokenService := token.NewService(token.NewRepository(db), nil, nil)
	first, err := tokenService.Create(ctx, token.CreateInput{Email: "first@example.com", AccessToken: "tok-1"})
	if err != nil {
		t.Fatalf("create first: %v", err)
	}
	second, err := tokenService.Create(ctx, token.CreateInput{Email: "second@example.com", AccessToken: "tok-2"})
	if err != nil {
		t.Fatalf("create second: %v", err)
	}
	// Simulate a legacy job audit entry without details_json and verify fallback resolution.
	_, err = db.ExecContext(ctx, `INSERT INTO jobs(id, target_kind, action, state, total, succeeded, created_at) VALUES('job_legacy', 'token', 'delete', 'succeeded', 2, 2, 1000)`)
	if err != nil {
		t.Fatalf("insert job: %v", err)
	}
	_, err = db.ExecContext(ctx, `INSERT INTO job_items(id, job_id, target_id, target_label, state) VALUES('ji_1', 'job_legacy', ?, 'first@example.com', 'succeeded'), ('ji_2', 'job_legacy', ?, 'second@example.com', 'succeeded')`, first.ID, second.ID)
	if err != nil {
		t.Fatalf("insert job items: %v", err)
	}
	if err := auditRepo.Log(ctx, audit.Entry{
		Action: "token_batch_delete", TargetKind: "job", TargetID: "job_legacy",
		Summary: "创建批量任务", RequestID: "req_1", RemoteAddr: "127.0.0.1",
	}); err != nil {
		t.Fatalf("log legacy audit: %v", err)
	}
	entries, _, err := auditRepo.List(ctx, audit.ListFilter{Page: 1, PageSize: 20})
	if err != nil || len(entries) != 1 {
		t.Fatalf("list legacy audit: err=%v len=%d", err, len(entries))
	}
	if entries[0].TargetLabel != "first@example.com 等 2 个" {
		t.Fatalf("expected resolved batch target label, got %q", entries[0].TargetLabel)
	}
	detail, err := auditRepo.Get(ctx, entries[0].ID)
	if err != nil {
		t.Fatalf("get legacy detail: %v", err)
	}
	if !strings.Contains(string(detail.Details), "first@example.com") || !strings.Contains(string(detail.Details), "second@example.com") {
		t.Fatalf("expected legacy job targets in detail: %s", string(detail.Details))
	}
}

func TestJobHandlerBatchDeleteAndImportAudit(t *testing.T) {
	ctx := context.Background()
	db, err := storage.Open(ctx, filepath.Join(t.TempDir(), "job_handler.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	auditRepo := audit.NewRepository(db)
	tokenService := token.NewService(token.NewRepository(db), nil, nil)
	first, err := tokenService.Create(ctx, token.CreateInput{Email: "a@example.com", AccessToken: "tok-a"})
	if err != nil {
		t.Fatalf("create first: %v", err)
	}
	second, err := tokenService.Create(ctx, token.CreateInput{Email: "b@example.com", AccessToken: "tok-b"})
	if err != nil {
		t.Fatalf("create second: %v", err)
	}

	manager := job.NewManager(db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	manager.Register("token", "delete", func(context.Context, string, json.RawMessage) error { return nil }, nil)
	jobHandler := job.NewHandler(manager, auditRepo).WithTargetResolver("token", func(ctx context.Context, ids []string) ([]job.Target, error) {
		labels, err := tokenService.TargetLabels(ctx, ids)
		if err != nil {
			return nil, err
		}
		out := make([]job.Target, 0, len(ids))
		for _, id := range ids {
			out = append(out, job.Target{ID: id, Label: labels[id]})
		}
		return out, nil
	})

	body, _ := json.Marshal(map[string]any{"action": "delete", "ids": []string{first.ID, second.ID}})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/token-batch-jobs", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	jobHandler.Create("token").ServeHTTP(rec, req)
	if rec.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", rec.Code, rec.Body.String())
	}

	entries, _, err := auditRepo.List(ctx, audit.ListFilter{Page: 1, PageSize: 20, Action: "token_batch_delete"})
	if err != nil || len(entries) != 1 {
		t.Fatalf("expected 1 batch audit entry, got len=%d err=%v", len(entries), err)
	}
	if entries[0].TargetLabel != "a@example.com 等 2 个" || !strings.Contains(entries[0].Summary, "a@example.com、b@example.com") {
		t.Fatalf("unexpected batch audit entry: %+v", entries[0])
	}

	// Verify token_import audit entry (target_kind="token", target_id="job_...") resolves as a job target.
	if err := auditRepo.Log(ctx, audit.Entry{
		Action: "token_import", TargetKind: "token", TargetID: entries[0].TargetID,
		Summary: "创建 2 条导入任务，跳过 0 条重复记录", RequestID: "req_imp", RemoteAddr: "127.0.0.1",
	}); err != nil {
		t.Fatalf("log import audit: %v", err)
	}
	imports, _, err := auditRepo.List(ctx, audit.ListFilter{Page: 1, PageSize: 20, Action: "token_import"})
	if err != nil || len(imports) != 1 {
		t.Fatalf("expected 1 import audit entry, got len=%d err=%v", len(imports), err)
	}
	if imports[0].TargetLabel != "a@example.com 等 2 个" {
		t.Fatalf("expected resolved import target label, got %q", imports[0].TargetLabel)
	}
	impDetail, err := auditRepo.Get(ctx, imports[0].ID)
	if err != nil {
		t.Fatalf("get import detail: %v", err)
	}
	if impDetail.TargetExists == nil || !*impDetail.TargetExists {
		t.Fatalf("expected import job target_exists=true, got %v", impDetail.TargetExists)
	}
	if !strings.Contains(string(impDetail.Details), "a@example.com") || !strings.Contains(string(impDetail.Details), "b@example.com") {
		t.Fatalf("expected import job items in detail: %s", string(impDetail.Details))
	}
}
