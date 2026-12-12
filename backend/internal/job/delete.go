package job

import (
	"context"
	"database/sql"
	"errors"
)

func (m *Manager) Delete(ctx context.Context, id string) error {
	_, err := m.DeleteMany(ctx, []string{id})
	return err
}

func (m *Manager) DeleteMany(ctx context.Context, ids []string) (int, error) {
	unique := make([]string, 0, len(ids))
	seen := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		if id == "" {
			continue
		}
		if _, exists := seen[id]; exists {
			continue
		}
		seen[id] = struct{}{}
		unique = append(unique, id)
	}
	if len(unique) == 0 {
		return 0, ErrNoSelection
	}
	tx, err := m.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	for _, id := range unique {
		var state string
		var running int
		if err := tx.QueryRowContext(ctx, "SELECT state, running FROM jobs WHERE id = ?", id).Scan(&state, &running); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return 0, ErrNotFound
			}
			return 0, err
		}
		if state == "queued" || state == "running" || running > 0 {
			return 0, ErrActive
		}
	}
	for _, id := range unique {
		result, err := tx.ExecContext(ctx, "DELETE FROM jobs WHERE id = ?", id)
		if err != nil {
			return 0, err
		}
		changed, err := result.RowsAffected()
		if err != nil {
			return 0, err
		}
		if changed == 0 {
			return 0, ErrNotFound
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return len(unique), nil
}
