package job

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

const jobColumns = `id, target_kind, action, state, total, pending, running,
    succeeded, failed, cancelled, created_by, created_at, started_at, completed_at, cancel_requested, trigger_kind`

type rowScanner interface{ Scan(...any) error }

func scanJob(row rowScanner) (Job, error) {
	var result Job
	var createdBy sql.NullString
	var started, completed sql.NullInt64
	err := row.Scan(&result.ID, &result.TargetKind, &result.Action, &result.State, &result.Total, &result.Pending, &result.Running,
		&result.Succeeded, &result.Failed, &result.Cancelled, &createdBy, &result.CreatedAt, &started, &completed, &result.CancelRequested, &result.Trigger)
	if errors.Is(err, sql.ErrNoRows) {
		return Job{}, ErrNotFound
	}
	if err != nil {
		return Job{}, err
	}
	result.CreatedBy = createdBy.String
	if started.Valid {
		result.StartedAt = &started.Int64
	}
	if completed.Valid {
		result.CompletedAt = &completed.Int64
	}
	return result, nil
}

func (m *Manager) GetSummary(ctx context.Context, id string) (Job, error) {
	return scanJob(m.db.QueryRowContext(ctx, "SELECT "+jobColumns+" FROM jobs WHERE id=?", id))
}

func (m *Manager) Get(ctx context.Context, id string) (Job, error) {
	detail, err := m.readDetail(ctx, id, 1, 0)
	return detail.Job, err
}

type ListFilter struct {
	Page       int
	PageSize   int
	Search     string
	TargetKind string
	Action     string
	State      string
}

func escapeLike(value string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(value)
}

func (m *Manager) List(ctx context.Context, filter ListFilter) ([]Job, int, error) {
	if filter.Page < 1 {
		filter.Page = 1
	}
	if filter.PageSize < 1 || filter.PageSize > 500 {
		filter.PageSize = 20
	}
	where := []string{"1=1"}
	args := make([]any, 0, 9)
	if search := strings.TrimSpace(filter.Search); search != "" {
		pattern := "%" + escapeLike(search) + "%"
		where = append(where, `(jobs.id LIKE ? ESCAPE '\' OR EXISTS (
			SELECT 1 FROM job_items i
			LEFT JOIN tokens t ON jobs.target_kind = 'token' AND t.id = i.target_id
			LEFT JOIN dreamina_accounts d ON jobs.target_kind = 'dreamina' AND d.id = i.target_id
			WHERE i.job_id = jobs.id AND (
				i.target_label LIKE ? ESCAPE '\'
				OR COALESCE(i.target_id, '') LIKE ? ESCAPE '\'
				OR COALESCE(t.email, '') LIKE ? ESCAPE '\'
				OR COALESCE(t.name, '') LIKE ? ESCAPE '\'
				OR COALESCE(d.email, '') LIKE ? ESCAPE '\'
			)
		))`)
		args = append(args, pattern, pattern, pattern, pattern, pattern, pattern)
	}
	switch filter.TargetKind {
	case "token", "dreamina":
		where = append(where, "jobs.target_kind = ?")
		args = append(args, filter.TargetKind)
	}
	switch filter.Action {
	case "import", "check", "refresh", "enable", "disable", "delete":
		where = append(where, "jobs.action = ?")
		args = append(args, filter.Action)
	}
	switch filter.State {
	case "queued", "running", "succeeded", "partially_succeeded", "failed", "cancelled":
		where = append(where, "jobs.state = ?")
		args = append(args, filter.State)
	}
	clause := strings.Join(where, " AND ")
	tx, err := m.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, 0, err
	}
	defer tx.Rollback()
	var total int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(1) FROM jobs WHERE "+clause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	queryArgs := append(append([]any{}, args...), filter.PageSize, (filter.Page-1)*filter.PageSize)
	rows, err := tx.QueryContext(ctx, "SELECT "+jobColumns+" FROM jobs WHERE "+clause+" ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?", queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	result := make([]Job, 0, filter.PageSize)
	for rows.Next() {
		item, err := scanJob(rows)
		if err != nil {
			return nil, 0, err
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	if err := fillSingleTargets(ctx, tx, result); err != nil {
		return nil, 0, err
	}
	return result, total, tx.Commit()
}

func itemTargetSource(targetKind string) (idExpr, labelExpr, joinClause string) {
	switch targetKind {
	case "token":
		return "COALESCE(t.id, '')",
			"CASE WHEN COALESCE(t.email, '') <> '' THEN t.email WHEN COALESCE(t.name, '') <> '' THEN t.name ELSE i.target_label END",
			"LEFT JOIN tokens t ON t.id = i.target_id"
	case "dreamina":
		return "COALESCE(d.id, '')",
			"CASE WHEN COALESCE(d.email, '') <> '' THEN d.email ELSE i.target_label END",
			"LEFT JOIN dreamina_accounts d ON d.id = i.target_id"
	}
	return "COALESCE(i.target_id, '')", "i.target_label", ""
}

func readItems(ctx context.Context, tx *sql.Tx, jobID, targetKind string, limit, offset int) ([]Item, error) {
	idExpr, labelExpr, joinClause := itemTargetSource(targetKind)
	query := `SELECT i.id, i.job_id, ` + idExpr + `, ` + labelExpr + `,
        i.state, i.attempts, COALESCE(i.error_code, ''), COALESCE(i.error_message, ''), i.started_at, i.completed_at
        FROM job_items i ` + joinClause + ` WHERE i.job_id = ? ORDER BY i.rowid LIMIT ? OFFSET ?`
	rows, err := tx.QueryContext(ctx, query, jobID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []Item
	for rows.Next() {
		var item Item
		var started, completed sql.NullInt64
		if err := rows.Scan(&item.ID, &item.JobID, &item.TargetID, &item.TargetLabel,
			&item.State, &item.Attempts, &item.ErrorCode, &item.ErrorMessage, &started, &completed); err != nil {
			return nil, err
		}
		if started.Valid {
			item.StartedAt = &started.Int64
		}
		if completed.Valid {
			item.CompletedAt = &completed.Int64
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func fillSingleTargets(ctx context.Context, tx *sql.Tx, jobs []Job) error {
	type targetSummary struct {
		id, label string
	}
	byKind := make(map[string][]int)
	for index := range jobs {
		if jobs[index].Total == 1 {
			byKind[jobs[index].TargetKind] = append(byKind[jobs[index].TargetKind], index)
		}
	}
	for kind, indexes := range byKind {
		idExpr, labelExpr, joinClause := itemTargetSource(kind)
		targets := make(map[string]targetSummary, len(indexes))
		for start := 0; start < len(indexes); start += 400 {
			batch := indexes[start:min(start+400, len(indexes))]
			args := make([]any, len(batch))
			for i, index := range batch {
				args[i] = jobs[index].ID
			}
			placeholders := strings.TrimSuffix(strings.Repeat("?,", len(args)), ",")
			rows, err := tx.QueryContext(ctx, `SELECT i.job_id, `+idExpr+`, `+labelExpr+` FROM job_items i `+joinClause+
				` WHERE i.job_id IN (`+placeholders+`) ORDER BY i.rowid`, args...)
			if err != nil {
				return err
			}
			for rows.Next() {
				var jobID string
				var summary targetSummary
				if err := rows.Scan(&jobID, &summary.id, &summary.label); err != nil {
					rows.Close()
					return err
				}
				if _, exists := targets[jobID]; !exists {
					targets[jobID] = summary
				}
			}
			err = rows.Err()
			rows.Close()
			if err != nil {
				return err
			}
		}
		for _, index := range indexes {
			summary := targets[jobs[index].ID]
			jobs[index].TargetID = summary.id
			jobs[index].TargetLabel = summary.label
		}
	}
	return nil
}
