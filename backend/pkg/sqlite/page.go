package sqlite

import (
	"context"
	"database/sql"
)

type Scanner interface{ Scan(...any) error }

// Columns, From (including WHERE), and Order are SQL fragments supplied by
// repositories. Bind user values in Args and whitelist sort expressions.
type PageQuery struct {
	Columns, From, Order string
	Args                 []any
	Page, Size           int
	Clamp                bool
}

func ReadPage[T any](ctx context.Context, db *sql.DB, q PageQuery, scan func(Scanner) (T, error)) ([]T, int, int, error) {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, 0, max(1, q.Page), err
	}
	defer tx.Rollback()
	return ReadPageTx(ctx, tx, q, scan)
}

// Count and rows share a snapshot. History clamps past the end, whereas
// lists return an empty page and let the client update its URL.
func ReadPageTx[T any](ctx context.Context, tx *sql.Tx, q PageQuery, scan func(Scanner) (T, error)) ([]T, int, int, error) {
	page, size := max(1, q.Page), q.Size
	if size < 1 || size > 500 {
		size = 20
	}
	var total int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*)"+q.From, q.Args...).Scan(&total); err != nil {
		return nil, 0, page, err
	}
	if total == 0 {
		return []T{}, 0, page, nil
	}
	// Check before multiplying: a huge page number must never wrap to page 1.
	if last := 1 + (total-1)/size; page > last {
		if !q.Clamp {
			return []T{}, total, page, nil
		}
		page = last
	}
	query := "SELECT " + q.Columns + q.From + " ORDER BY " + q.Order + " LIMIT ? OFFSET ?"
	rows, err := tx.QueryContext(ctx, query, append(q.Args, size, (page-1)*size)...)
	if err != nil {
		return nil, 0, page, err
	}
	defer rows.Close()
	items := make([]T, 0, size)
	for rows.Next() {
		item, err := scan(rows)
		if err != nil {
			return nil, 0, page, err
		}
		items = append(items, item)
	}
	return items, total, page, rows.Err()
}
