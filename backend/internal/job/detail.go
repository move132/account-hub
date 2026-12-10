package job

import (
	"context"
	"database/sql"
)

type DetailPage struct {
	Job        Job `json:"job"`
	Page       int `json:"page"`
	PageSize   int `json:"page_size"`
	TotalPages int `json:"total_pages"`
}

func (m *Manager) GetPage(ctx context.Context, id string, page, pageSize int) (DetailPage, error) {
	if pageSize < 1 || pageSize > 500 {
		pageSize = 20
	}
	return m.readDetail(ctx, id, page, pageSize)
}

// A full detail request uses pageSize zero. Read counters and items in one snapshot.
func (m *Manager) readDetail(ctx context.Context, id string, page, pageSize int) (DetailPage, error) {
	tx, err := m.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return DetailPage{}, err
	}
	defer tx.Rollback()
	job, err := scanJob(tx.QueryRowContext(ctx, "SELECT "+jobColumns+" FROM jobs WHERE id=?", id))
	if err != nil {
		return DetailPage{}, err
	}
	limit, offset, pages := -1, 0, 0
	if pageSize > 0 {
		if job.Total > 0 {
			pages = 1 + (job.Total-1)/pageSize
		}
		page = min(max(1, page), max(1, pages))
		limit, offset = pageSize, (page-1)*pageSize
	}
	job.Items, err = readItems(ctx, tx, id, job.TargetKind, limit, offset)
	if err != nil {
		return DetailPage{}, err
	}
	if job.Total == 1 && len(job.Items) == 1 {
		item := job.Items[0]
		job.TargetID, job.TargetLabel = item.TargetID, item.TargetLabel
		if hasAPIKeyPayload(item.PayloadJSON) {
			job.Trigger = "api"
		}
	}
	return DetailPage{Job: job, Page: page, PageSize: pageSize, TotalPages: pages}, tx.Commit()
}
