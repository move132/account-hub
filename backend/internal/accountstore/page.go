// Package accountstore implements the SQLite queries shared by account providers.
package accountstore

import (
	"context"
	"database/sql"
	"strings"

	"account-hub/pkg/sqlite"
)

type Provider int

const (
	Token Provider = iota
	Dreamina
)

type ListFilter struct {
	Page, PageSize                          int
	Search, Status, CheckState, Sort, Order string
}

type Scanner = sqlite.Scanner

func escapeLike(value string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(value)
}

func List[T any](ctx context.Context, db *sql.DB, provider Provider, columns string, f ListFilter, scan func(Scanner) (T, error)) ([]T, int, error) {
	where := " FROM " + provider.table() + " WHERE 1=1"
	var args []any
	if f.Search != "" {
		like := "%" + escapeLike(f.Search) + "%"
		where += ` AND (email LIKE ? ESCAPE '\' OR note LIKE ? ESCAPE '\'`
		args = append(args, like, like)
		if provider == Token {
			where += ` OR name LIKE ? ESCAPE '\'`
			args = append(args, like)
		}
		where += ")"
	}
	if f.Status == "enabled" || f.Status == "disabled" {
		where += " AND status=?"
		args = append(args, f.Status)
	}
	switch f.CheckState {
	case "unchecked", "valid", "invalid", "error":
		where += " AND check_state=?"
		args = append(args, f.CheckState)
	}
	sort := "created_at"
	switch f.Sort {
	case "email", "status", "updated_at":
		sort = f.Sort
	case "name":
		if provider == Token {
			sort = "name"
		}
	}
	order := " DESC"
	if strings.EqualFold(f.Order, "asc") {
		order = " ASC"
	}
	items, total, _, err := sqlite.ReadPage(ctx, db, sqlite.PageQuery{
		Columns: columns, From: where, Order: sort + order + ",id" + order,
		Args: args, Page: f.Page, Size: f.PageSize,
	}, scan)
	return items, total, err
}

func Attempts[T any](ctx context.Context, db *sql.DB, provider Provider, id string, page, size int, scan func(Scanner) (T, error)) ([]T, int, int, error) {
	table, key := "dreamina_refresh_attempts", "account_id"
	if provider == Token {
		table, key = "token_refresh_attempts", "token_id"
	}
	if size < 1 || size > 500 {
		size = 10
	}
	columns := "id," + key + `,target_label,operation,status,COALESCE(error_code,''),COALESCE(error_message,''),started_at,completed_at`
	where := " FROM " + table + " WHERE " + key + "=?"
	return sqlite.ReadPage(ctx, db, sqlite.PageQuery{
		Columns: columns, From: where, Order: "started_at DESC,id DESC",
		Args: []any{id}, Page: page, Size: size, Clamp: true,
	}, scan)
}
