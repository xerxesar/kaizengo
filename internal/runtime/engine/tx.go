package engine

import (
	"context"

	"kaizengo/internal/platform/postgres"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Querier is the database surface shared by the pool and a pgx transaction.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// WithTx binds a pgx transaction to ctx so model services, command handlers,
// and app hooks using postgres.DB helpers share the same transaction.
func WithTx(ctx context.Context, tx pgx.Tx) context.Context {
	return postgres.WithTx(ctx, tx)
}

// TxFromContext returns the transaction bound by WithTx, if any.
func TxFromContext(ctx context.Context) pgx.Tx {
	return postgres.TxFromContext(ctx)
}

func (s *modelService) db(ctx context.Context) Querier {
	if tx := TxFromContext(ctx); tx != nil {
		return tx
	}
	return s.pool
}
