package accountstore

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

// Column names are repository constants. A nil input means leave it alone.
type Changes struct {
	sets               []string
	args               []any
	writesCredentials  bool
	credentialsChanged bool
	expiryChanged      bool
}

func (c *Changes) Set(column string, value *string) {
	if value != nil {
		c.sets = append(c.sets, column+"=?")
		c.args = append(c.args, *value)
	}
}

func (c *Changes) Credential(column string, value *string, old string) {
	if value != nil {
		c.Set(column, value)
		c.writesCredentials = true
		c.credentialsChanged = c.credentialsChanged || *value != old
	}
}

func (c *Changes) Expiry(column string, value *string, old string) {
	if value != nil {
		c.sets = append(c.sets, column+"=NULLIF(?,'')")
		c.args = append(c.args, *value)
		c.writesCredentials = true
		c.expiryChanged = *value != old
	}
}

// Read and compare against the same snapshot used for the update. The
// provider declares which fields are credentials and returns the version.
func Update[T any](ctx context.Context, db *sql.DB, provider Provider, columns, id string,
	expected *int, conflict error, scan func(Scanner) (T, error), build func(T, *Changes) int,
) (T, error) {
	var zero T
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return zero, err
	}
	defer tx.Rollback()
	current, err := scan(tx.QueryRowContext(ctx, "SELECT "+columns+" FROM "+provider.table()+" WHERE id=?", id))
	if err != nil {
		return zero, err
	}
	var c Changes
	version := build(current, &c)
	if len(c.sets) == 0 {
		return current, nil
	}
	if c.writesCredentials && expected != nil && *expected != version {
		return zero, conflict
	}
	if c.credentialsChanged || c.expiryChanged {
		c.sets = append(c.sets, "credential_version=credential_version+1")
	}
	if c.credentialsChanged {
		c.sets = append(c.sets, "refresh_failures=0", "check_state='unchecked'", "last_checked_at=NULL", "last_error_code=NULL", "last_error_message=NULL")
	}

	query := "UPDATE " + provider.table() + " SET " + strings.Join(c.sets, ",") +
		",updated_at=? WHERE id=? AND credential_version=? RETURNING " + columns
	updated, err := scan(tx.QueryRowContext(ctx, query, append(c.args, time.Now().UnixMilli(), id, version)...))
	if errors.Is(err, sql.ErrNoRows) {
		return zero, conflict
	}
	if err != nil {
		return zero, err
	}
	if err := tx.Commit(); err != nil {
		return zero, err
	}
	return updated, nil
}
