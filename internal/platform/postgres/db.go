package postgres

import (
	"context"
	"fmt"
	"net/http"

	"kaizengo/internal/host/module"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ServiceName is the host bag key for the shared Postgres connector.
const ServiceName = "platform.postgres"

type ctxKey struct{}

// DB is the platform-wide Postgres connector (one pool, many app schemas).
type DB struct {
	pool *pgxpool.Pool
}

// Connect opens a shared connection pool from dsn using ParsePoolConfig.
func Connect(ctx context.Context, dsn string) (*DB, error) {
	cfg, err := ParsePoolConfig(dsn)
	if err != nil {
		return nil, err
	}
	return ConnectConfig(ctx, cfg)
}

// ConnectConfig opens a shared connection pool with an already parsed config.
func ConnectConfig(ctx context.Context, cfg *pgxpool.Config) (*DB, error) {
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return &DB{pool: pool}, nil
}

// OpenPool opens a configured pool capped at maxConns when positive. It is used
// for short-lived maintenance/admin operations that must not claim a full
// application pool's connection budget.
func OpenPool(ctx context.Context, dsn string, maxConns int32) (*pgxpool.Pool, error) {
	cfg, err := ParsePoolConfig(dsn)
	if err != nil {
		return nil, err
	}
	if maxConns > 0 && cfg.MaxConns > maxConns {
		cfg.MaxConns = maxConns
	}
	if cfg.MinConns > cfg.MaxConns {
		cfg.MinConns = 0
	}
	return pgxpool.NewWithConfig(ctx, cfg)
}

// Pool returns the underlying pgx pool.
func (db *DB) Pool() *pgxpool.Pool {
	if db == nil {
		return nil
	}
	return db.pool
}

type txCtxKey struct{}

// WithTx binds a pgx transaction to ctx so helpers that accept a context
// (including app hooks) run inside the active transaction instead of opening a
// second connection that can deadlock on the transaction's own locks.
func WithTx(ctx context.Context, tx pgx.Tx) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	return context.WithValue(ctx, txCtxKey{}, tx)
}

// TxFromContext returns the transaction bound with WithTx, if any.
func TxFromContext(ctx context.Context) pgx.Tx {
	if ctx == nil {
		return nil
	}
	tx, _ := ctx.Value(txCtxKey{}).(pgx.Tx)
	return tx
}

// Querier is the query surface shared by a pool and a transaction.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Querier returns the active transaction from ctx or the shared pool.
func (db *DB) Querier(ctx context.Context) Querier {
	if tx := TxFromContext(ctx); tx != nil {
		return tx
	}
	return db.pool
}

// Exec runs a statement inside the context transaction when present.
func (db *DB) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	if db == nil || db.pool == nil {
		return pgconn.CommandTag{}, fmt.Errorf("postgres not connected")
	}
	return db.Querier(ctx).Exec(ctx, sql, args...)
}

// Query runs a query inside the context transaction when present.
func (db *DB) Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error) {
	if db == nil || db.pool == nil {
		return nil, fmt.Errorf("postgres not connected")
	}
	return db.Querier(ctx).Query(ctx, sql, args...)
}

// QueryRow runs a single-row query inside the context transaction when present.
func (db *DB) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	if tx := TxFromContext(ctx); tx != nil {
		return tx.QueryRow(ctx, sql, args...)
	}
	return db.pool.QueryRow(ctx, sql, args...)
}

// Stats returns a snapshot of the shared pool's connection usage.
func (db *DB) Stats() *pgxpool.Stat {
	if db == nil || db.pool == nil {
		return nil
	}
	return db.pool.Stat()
}

// Ping checks connectivity.
func (db *DB) Ping(ctx context.Context) error {
	if db == nil || db.pool == nil {
		return fmt.Errorf("postgres not connected")
	}
	return db.pool.Ping(ctx)
}

// Close closes the shared pool.
func (db *DB) Close() {
	if db != nil && db.pool != nil {
		db.pool.Close()
	}
}

// Attach registers db on the host bag and closes it on shutdown.
func Attach(host *module.Host, db *DB) {
	host.Provide(ServiceName, db)
	host.OnStop(func(context.Context) error {
		db.Close()
		return nil
	})
}

// FromHost returns the shared Postgres connector from the host bag.
func FromHost(host *module.Host) (*DB, error) {
	if host == nil {
		return nil, fmt.Errorf("host is nil")
	}
	raw, ok := host.Lookup(ServiceName)
	if !ok {
		return nil, fmt.Errorf("%s not registered (server must connect Postgres before loading apps)", ServiceName)
	}
	db, ok := raw.(*DB)
	if !ok || db == nil {
		return nil, fmt.Errorf("%s has unexpected type %T", ServiceName, raw)
	}
	return db, nil
}

// WithContext stores db in ctx for request handlers.
func WithContext(ctx context.Context, db *DB) context.Context {
	return context.WithValue(ctx, ctxKey{}, db)
}

// FromContext returns the Postgres connector injected by Middleware.
func FromContext(ctx context.Context) (*DB, bool) {
	db, ok := ctx.Value(ctxKey{}).(*DB)
	return db, ok && db != nil
}

// Middleware injects the shared DB into every request context.
func Middleware(db *DB) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			next.ServeHTTP(w, r.WithContext(WithContext(r.Context(), db)))
		})
	}
}
