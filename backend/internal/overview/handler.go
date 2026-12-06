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
	dayMillis = 86_400_000
	// Asia/Shanghai is fixed UTC+8 without DST, so day bucketing is plain arithmetic.
	shanghaiOffset = 8 * 3_600_000
)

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
	const days = 30
	now := h.now().UTC().UnixMilli()
	today := (now + shanghaiOffset) / dayMillis
	first := today - int64(days) + 1
	startMillis := first*dayMillis - shanghaiOffset
	endMillis := (today+1)*dayMillis - shanghaiOffset
	rows, err := h.db.QueryContext(r.Context(),
		"SELECT (created_at + ?) / ? AS bucket, target_kind, action, COUNT(*), "+
			"COALESCE(SUM(succeeded), 0), COALESCE(SUM(failed), 0), COALESCE(SUM(cancelled), 0), "+
			"COALESCE(SUM(pending + running), 0) "+
			"FROM jobs WHERE created_at >= ? AND created_at < ? "+
			"GROUP BY bucket, target_kind, action ORDER BY bucket, target_kind, action",
		shanghaiOffset, dayMillis, startMillis, endMillis)
	if err != nil {
		httpserver.ReportError(w, r, err, "JOB_STATS_FAILED", "读取批量任务统计失败")
		return
	}
	defer rows.Close()
	byDay := make(map[int64][]groupStats, days)
	for rows.Next() {
		var bucket int64
		var item groupStats
		if err := rows.Scan(&bucket, &item.TargetKind, &item.Action, &item.Jobs, &item.Succeeded, &item.Failed, &item.Cancelled, &item.InProgress); err != nil {
			httpserver.ReportError(w, r, err, "JOB_STATS_FAILED", "读取批量任务统计失败")
			return
		}
		byDay[bucket] = append(byDay[bucket], item)
	}
	if err := rows.Err(); err != nil {
		httpserver.ReportError(w, r, err, "JOB_STATS_FAILED", "读取批量任务统计失败")
		return
	}
	series := make([]dayStats, 0, days)
	for bucket := first; bucket <= today; bucket++ {
		groups := byDay[bucket]
		if groups == nil {
			groups = []groupStats{}
		}
		series = append(series, dayStats{Day: bucket*dayMillis - shanghaiOffset, Groups: groups})
	}
	w.Header().Set("Cache-Control", "no-store")
	httpserver.Write(w, http.StatusOK, map[string]any{"days": series}, "查询成功")
}
