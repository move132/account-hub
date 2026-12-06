package overview

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"account-hub/internal/storage"
)

func TestJobStatsBucketingAndWindow(t *testing.T) {
	ctx := context.Background()
	db, err := storage.Open(ctx, filepath.Join(t.TempDir(), "overview.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	loc := time.FixedZone("Asia/Shanghai", 8*3600)
	now := time.Date(2026, 6, 30, 12, 0, 0, 0, loc)
	insert := func(id, kind, action, state string, pending, running, succeeded, failed, cancelled int, at time.Time) {
		t.Helper()
		total := pending + running + succeeded + failed + cancelled
		_, err := db.ExecContext(ctx,
			`INSERT INTO jobs(id, target_kind, action, state, total, pending, running, succeeded, failed, cancelled, created_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			id, kind, action, state, total, pending, running, succeeded, failed, cancelled, at.UTC().UnixMilli())
		if err != nil {
			t.Fatalf("insert job %s: %v", id, err)
		}
	}

	// Out of window (31st day ago & tomorrow) should be excluded.
	insert("old", "token", "check", "succeeded", 0, 0, 5, 0, 0, time.Date(2026, 5, 31, 23, 59, 59, 0, loc))
	insert("future", "token", "check", "succeeded", 0, 0, 9, 0, 0, time.Date(2026, 7, 1, 0, 0, 0, 0, loc))
	// First day in window (2026-06-01 00:00:00 +08:00).
	insert("first", "dreamina", "import", "succeeded", 0, 0, 3, 1, 0, time.Date(2026, 6, 1, 0, 0, 0, 0, loc))
	// Yesterday 23:59:59 vs Today 00:00:00 in Asia/Shanghai.
	insert("yday", "token", "refresh", "partially_succeeded", 0, 0, 4, 2, 1, time.Date(2026, 6, 29, 23, 59, 59, 0, loc))
	insert("today1", "token", "refresh", "running", 5, 1, 2, 0, 0, time.Date(2026, 6, 30, 0, 0, 0, 0, loc))
	insert("today2", "token", "refresh", "queued", 3, 0, 0, 0, 0, time.Date(2026, 6, 30, 10, 0, 0, 0, loc))

	handler := &Handler{db: db, now: func() time.Time { return now }}
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/v1/overview/job-stats", nil)
	handler.JobStats(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Data struct {
			Days []dayStats `json:"days"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(resp.Data.Days) != 30 {
		t.Fatalf("days len = %d, want 30", len(resp.Data.Days))
	}
	if got := resp.Data.Days[0].Groups; len(got) != 1 || got[0].Action != "import" || got[0].Succeeded != 3 || got[0].Failed != 1 {
		t.Fatalf("first day groups = %+v", got)
	}
	if got := resp.Data.Days[28].Groups; len(got) != 1 || got[0].Succeeded != 4 || got[0].Failed != 2 || got[0].Cancelled != 1 {
		t.Fatalf("yesterday groups = %+v", got)
	}
	if got := resp.Data.Days[29].Groups; len(got) != 1 || got[0].Jobs != 2 || got[0].Succeeded != 2 || got[0].InProgress != 9 {
		t.Fatalf("today groups = %+v", got)
	}
}
