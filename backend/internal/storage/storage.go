package storage

import (
	"context"
	"database/sql"
	"embed"
	"fmt"

	"account-hub/pkg/sqlite"
)

type DBTX = sqlite.DBTX

//go:embed migrations/*.sql
var migrationFiles embed.FS

func Open(ctx context.Context, path string) (*sql.DB, error) {
	db, err := sqlite.Open(ctx, path)
	if err != nil {
		return nil, err
	}
	if err := sqlite.Migrate(ctx, db, migrationFiles, "migrations"); err != nil {
		db.Close()
		return nil, err
	}
	if err := scrubImportHistory(ctx, db); err != nil {
		db.Close()
		return nil, fmt.Errorf("remove historical import payloads: %w", err)
	}
	// Remove encrypted copies from the earlier, unreleased API Key schema.
	// Existing hashes and audit identities continue to work without a key file.
	var legacySecrets bool
	if err := db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM pragma_table_info('api_keys') WHERE name='secret_ciphertext')`).Scan(&legacySecrets); err != nil {
		db.Close()
		return nil, fmt.Errorf("check legacy API Key storage: %w", err)
	}
	if legacySecrets {
		if _, err := db.ExecContext(ctx, `ALTER TABLE api_keys DROP COLUMN secret_ciphertext`); err != nil {
			db.Close()
			return nil, fmt.Errorf("remove legacy API Key secrets: %w", err)
		}
	}
	return db, nil
}
