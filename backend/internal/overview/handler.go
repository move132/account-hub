package overview

import (
	"database/sql"
	"net/http"
	"time"

	"account-hub/pkg/httpserver"
)

type counts struct {
	Total    int `json:"total"`
	Enabled  int `json:"enabled"`
	Disabled int `json:"disabled"`
	Valid    int `json:"valid"`
	Invalid  int `json:"invalid"`
}

type Handler struct {
	db  *sql.DB
	now func() time.Time
}

func NewHandler(db *sql.DB) *Handler { return &Handler{db: db, now: time.Now} }

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	now := h.now().UTC().UnixMilli()
	// Both provider summaries share one read snapshot and one clock value.
	tx, err := h.db.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		httpserver.ReportError(w, r, err, "OVERVIEW_FAILED", "读取账号总览失败")
		return
	}
	defer tx.Rollback()
	var tokens, dreamina counts
	for _, source := range []struct {
		table  string
		result *counts
	}{{"tokens", &tokens}, {"dreamina_accounts", &dreamina}} {
		query := "SELECT COUNT(*), COALESCE(SUM(status = 'enabled'), 0), COALESCE(SUM(status = 'disabled'), 0), " +
			"COALESCE(SUM(check_state = 'valid'), 0), COALESCE(SUM(check_state = 'invalid'), 0) FROM " + source.table
		if err := tx.QueryRowContext(r.Context(), query).Scan(&source.result.Total, &source.result.Enabled, &source.result.Disabled, &source.result.Valid, &source.result.Invalid); err != nil {
			httpserver.ReportError(w, r, err, "OVERVIEW_FAILED", "读取账号总览失败")
			return
		}
	}
	if err := tx.Commit(); err != nil {
		httpserver.ReportError(w, r, err, "OVERVIEW_FAILED", "读取账号总览失败")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	httpserver.Write(w, http.StatusOK, map[string]any{"tokens": tokens, "dreamina": dreamina, "as_of": now}, "查询成功")
}

const (
	hourMillis = 3_600_000
	dayMillis  = 86_400_000
	// Asia/Shanghai is fixed UTC+8 without DST, so hour/day bucketing is plain arithmetic.
	shanghaiOffset = 8 * hourMillis
)

type statsRangeSpec struct {
	name         string
	granularity  string
	bucketMillis int64
	buckets      int
}

func resolveStatsRange(raw string) (statsRangeSpec, bool) {
	switch raw {
	case "24h":
		return statsRangeSpec{name: "24h", granularity: "hour", bucketMillis: hourMillis, buckets: 24}, true
	case "7d":
		return statsRangeSpec{name: "7d", granularity: "day", bucketMillis: dayMillis, buckets: 7}, true
	case "", "30d":
		return statsRangeSpec{name: "30d", granularity: "day", bucketMillis: dayMillis, buckets: 30}, true
	default:
		return statsRangeSpec{}, false
	}
}

type groupStats struct {
	TargetKind string `json:"target_kind"`
	Action     string `json:"action"`
	Jobs       int    `json:"jobs"`
	Succeeded  int    `json:"succeeded"`
	Failed     int    `json:"failed"`
	Cancelled  int    `json:"cancelled"`
	InProgress int    `json:"in_progress"`
}

type dayStats struct {
	Day    int64        `json:"day"`
	Groups []groupStats `json:"groups"`
}

func (h *Handler) JobStats(w http.ResponseWriter, r *http.Request) {
	spec, ok := resolveStatsRange(r.URL.Query().Get("range"))
	if !ok {
		httpserver.Error(w, r, http.StatusBadRequest, "INVALID_RANGE", "统计时间范围仅支持 24h、7d 或 30d", nil)
		return
	}
	now := h.now().UTC().UnixMilli()
	current := (now + shanghaiOffset) / spec.bucketMillis
	first := current - int64(spec.buckets) + 1
	startMillis := first*spec.bucketMillis - shanghaiOffset
	endMillis := (current+1)*spec.bucketMillis - shanghaiOffset
	rows, err := h.db.QueryContext(r.Context(),
		"SELECT (created_at + ?) / ? AS bucket, target_kind, action, COUNT(*), "+
			"COALESCE(SUM(succeeded), 0), COALESCE(SUM(failed), 0), COALESCE(SUM(cancelled), 0), "+
			"COALESCE(SUM(pending + running), 0) "+
			"FROM jobs WHERE created_at >= ? AND created_at < ? "+
			"GROUP BY bucket, target_kind, action ORDER BY bucket, target_kind, action",
		shanghaiOffset, spec.bucketMillis, startMillis, endMillis)
	if err != nil {
		httpserver.ReportError(w, r, err, "JOB_STATS_FAILED", "读取任务统计失败")
		return
	}
	defer rows.Close()
	byBucket := make(map[int64][]groupStats, spec.buckets)
	for rows.Next() {
		var bucket int64
		var item groupStats
		if err := rows.Scan(&bucket, &item.TargetKind, &item.Action, &item.Jobs, &item.Succeeded, &item.Failed, &item.Cancelled, &item.InProgress); err != nil {
			httpserver.ReportError(w, r, err, "JOB_STATS_FAILED", "读取任务统计失败")
			return
		}
		byBucket[bucket] = append(byBucket[bucket], item)
	}
	if err := rows.Err(); err != nil {
		httpserver.ReportError(w, r, err, "JOB_STATS_FAILED", "读取任务统计失败")
		return
	}
	series := make([]dayStats, 0, spec.buckets)
	for bucket := first; bucket <= current; bucket++ {
		groups := byBucket[bucket]
		if groups == nil {
			groups = []groupStats{}
		}
		series = append(series, dayStats{Day: bucket*spec.bucketMillis - shanghaiOffset, Groups: groups})
	}
	w.Header().Set("Cache-Control", "no-store")
	httpserver.Write(w, http.StatusOK, map[string]any{
		"range":       spec.name,
		"granularity": spec.granularity,
		"days":        series,
	}, "查询成功")
}
