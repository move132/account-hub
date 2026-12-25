package sqlite

import (
	"context"
	"database/sql"
	"slices"
	"strings"
)

// QueryIn appends a bound parameter list to a fixed query ending in IN.
// Consume and close each batch before querying the single connection again.
func QueryIn(ctx context.Context, db DBTX, query string, keys []string, scan func(*sql.Rows) error) error {
	for batch := range slices.Chunk(keys, 400) {
		args := make([]any, len(batch))
		for i, key := range batch {
			args[i] = key
		}
		rows, err := db.QueryContext(ctx, query+" (?"+strings.Repeat(",?", len(batch)-1)+")", args...)
		if err != nil {
			return err
		}
		for rows.Next() {
			if err := scan(rows); err != nil {
				_ = rows.Close()
				return err
			}
		}
		err = rows.Err()
		_ = rows.Close()
		if err != nil {
			return err
		}
	}
	return nil
}

func StringMap(ctx context.Context, db DBTX, query string, keys []string) (map[string]string, error) {
	result := make(map[string]string, len(keys))
	err := QueryIn(ctx, db, query, keys, func(rows *sql.Rows) error {
		var key, value string
		if err := rows.Scan(&key, &value); err != nil {
			return err
		}
		result[key] = value
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func StringSet(ctx context.Context, db DBTX, query string, keys []string) (map[string]struct{}, error) {
	result := make(map[string]struct{})
	err := QueryIn(ctx, db, query, keys, func(rows *sql.Rows) error {
		var key string
		if err := rows.Scan(&key); err != nil {
			return err
		}
		result[key] = struct{}{}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}
