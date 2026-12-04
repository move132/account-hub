package sqlite

import (
	"context"
	"path/filepath"
	"testing"
	"testing/fstest"
)

func TestOpenAndMigrateIdempotent(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "nested", "generic.db")
	db, err := Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer db.Close()

	var foreignKeys int
	if err := db.QueryRowContext(ctx, "PRAGMA foreign_keys").Scan(&foreignKeys); err != nil {
		t.Fatalf("read foreign_keys pragma: %v", err)
	}
	if foreignKeys != 1 {
		t.Fatalf("foreign_keys=%d, want 1", foreignKeys)
	}

	migrations := fstest.MapFS{
		"migrations/002_seed.sql": &fstest.MapFile{
			Data: []byte(`INSERT INTO items (id, name) VALUES ('item-1', 'first');`),
		},
		"migrations/001_create.sql": &fstest.MapFile{
			Data: []byte(`CREATE TABLE items (id TEXT PRIMARY KEY, name TEXT NOT NULL);`),
		},
		"migrations/README.txt": &fstest.MapFile{
			Data: []byte(`ignored non-sql file`),
		},
	}

	if err := Migrate(ctx, db, migrations, "migrations"); err != nil {
		t.Fatalf("first Migrate: %v", err)
	}
	if err := Migrate(ctx, db, migrations, "migrations"); err != nil {
		t.Fatalf("second Migrate (idempotent): %v", err)
	}

	var name string
	if err := db.QueryRowContext(ctx, "SELECT name FROM items WHERE id = 'item-1'").Scan(&name); err != nil || name != "first" {
		t.Fatalf("query migrated row: name=%q err=%v", name, err)
	}

	var count int
	if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM schema_migrations").Scan(&count); err != nil || count != 2 {
		t.Fatalf("schema_migrations count=%d err=%v, want 2", count, err)
	}
}
