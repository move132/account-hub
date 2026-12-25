package storage

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

// Scrub legacy input in bounded transactions before workers start. A failed
// upgrade is resumable: record the data migration only after the last batch.
func scrubImportHistory(ctx context.Context, db *sql.DB) error {
	const version = "008_import_payload_cleanup"
	var applied bool
	if err := db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version=?)", version).Scan(&applied); err != nil || applied {
		return err
	}

	// Walk the rowid range in order. The state index would force a scan and
	// temporary sort of all terminal items for every batch.
	const finished = ` FROM job_items i NOT INDEXED JOIN jobs j ON j.id=i.job_id
		WHERE j.action='import' AND i.state IN ('succeeded','failed','cancelled') AND i.payload_json<>'{}'`
	var remaining int
	var cursor int64
	if err := db.QueryRowContext(ctx, "SELECT COUNT(*), COALESCE(MIN(i.rowid),0)"+finished).Scan(&remaining, &cursor); err != nil {
		return err
	}
	for remaining > 0 {
		rows, err := db.QueryContext(ctx, `UPDATE job_items SET payload_json='{}'
			WHERE rowid IN (SELECT i.rowid`+finished+`
				AND i.rowid>=? ORDER BY i.rowid LIMIT 256) RETURNING rowid`, cursor)
		if err != nil {
			return err
		}
		changed := 0
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				_ = rows.Close()
				return err
			}
			cursor = max(cursor, id+1)
			changed++
		}
		err = rows.Err()
		_ = rows.Close()
		if err != nil {
			return err
		}
		if changed == 0 || changed > remaining {
			return fmt.Errorf("unexpected row count %d with %d pending", changed, remaining)
		}
		remaining -= changed
	}

	_, err := db.ExecContext(ctx, "INSERT INTO schema_migrations(version,applied_at) VALUES(?,?)", version, time.Now().UnixMilli())
	return err
}
