package app

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// SchemaStore owns schema bootstrap and versioned SQL migrations for one
// Postgres schema. It does not store domain events.
type SchemaStore struct {
	pool     *pgxpool.Pool
	schema   string
	ownsPool bool
}

// SchemaStoreConfig configures a schema-scoped migrator.
type SchemaStoreConfig struct {
	Schema string
}

// NewSchemaStoreFromPool builds a schema-scoped store on a shared platform pool.
// Close does not close the pool — the platform connector owns it.
func NewSchemaStoreFromPool(ctx context.Context, pool *pgxpool.Pool, cfg SchemaStoreConfig) (*SchemaStore, error) {
	if pool == nil {
		return nil, fmt.Errorf("postgres pool is nil")
	}
	if strings.TrimSpace(cfg.Schema) == "" {
		cfg.Schema = "public"
	}
	s := &SchemaStore{pool: pool, schema: cfg.Schema, ownsPool: false}
	if err := s.EnsureBootstrap(ctx); err != nil {
		return nil, err
	}
	return s, nil
}

// Close closes the pool only when this store created it.
func (s *SchemaStore) Close() {
	if s != nil && s.ownsPool && s.pool != nil {
		s.pool.Close()
	}
}

// EnsureBootstrap creates the app schema and schema_migrations tracking table.
func (s *SchemaStore) EnsureBootstrap(ctx context.Context) error {
	stmts := []string{
		fmt.Sprintf(`CREATE SCHEMA IF NOT EXISTS %s`, quoteIdent(s.schema)),
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s (
			version TEXT PRIMARY KEY,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
			checksum TEXT NOT NULL DEFAULT ''
		)`, s.t("schema_migrations")),
		fmt.Sprintf(`ALTER TABLE %s ADD COLUMN IF NOT EXISTS checksum TEXT NOT NULL DEFAULT ''`, s.t("schema_migrations")),
	}
	for _, stmt := range stmts {
		if _, err := s.pool.Exec(ctx, stmt); err != nil {
			return err
		}
	}
	return nil
}

// ApplyMigrations applies pending SQL files keyed by version string.
// checksums maps a version to the hash of the source file. An empty checksum
// on an already-applied row is filled in so a later edit can be detected.
// A checksum that no longer matches the file is left unchanged; the file is
// not run again.
func (s *SchemaStore) ApplyMigrations(ctx context.Context, migrationSQL map[string]string) error {
	return s.ApplyMigrationsChecksums(ctx, migrationSQL, nil)
}

// ApplyMigrationsChecksums is ApplyMigrations with caller-supplied file hashes.
// Missing hashes are computed from migrationSQL.
func (s *SchemaStore) ApplyMigrationsChecksums(ctx context.Context, migrationSQL, checksums map[string]string) error {
	keys := make([]string, 0, len(migrationSQL))
	for k := range migrationSQL {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, ver := range keys {
		sum := ""
		if checksums != nil {
			sum = checksums[ver]
		}
		if sum == "" {
			sum = Checksum(migrationSQL[ver])
		}
		var stored string
		err := s.pool.QueryRow(ctx, fmt.Sprintf(`SELECT checksum FROM %s WHERE version = $1`, s.t("schema_migrations")), ver).Scan(&stored)
		if errors.Is(err, pgx.ErrNoRows) {
			tx, txErr := s.pool.BeginTx(ctx, pgx.TxOptions{})
			if txErr != nil {
				return txErr
			}
			if _, txErr = tx.Exec(ctx, migrationSQL[ver]); txErr != nil {
				_ = tx.Rollback(ctx)
				return txErr
			}
			if _, txErr = tx.Exec(ctx, fmt.Sprintf(`INSERT INTO %s(version, checksum) VALUES($1, $2)`, s.t("schema_migrations")), ver, sum); txErr != nil {
				_ = tx.Rollback(ctx)
				return txErr
			}
			if txErr = tx.Commit(ctx); txErr != nil {
				return txErr
			}
			continue
		}
		if err != nil {
			return err
		}
		if stored == "" && sum != "" {
			if _, err := s.pool.Exec(ctx, fmt.Sprintf(`UPDATE %s SET checksum = $2 WHERE version = $1 AND checksum = ''`, s.t("schema_migrations")), ver, sum); err != nil {
				return err
			}
		}
	}
	return nil
}

// AppliedChecksums returns schema_migrations.version → checksum.
func (s *SchemaStore) AppliedChecksums(ctx context.Context) (map[string]string, error) {
	rows, err := s.pool.Query(ctx, fmt.Sprintf(`SELECT version, checksum FROM %s`, s.t("schema_migrations")))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var ver, sum string
		if err := rows.Scan(&ver, &sum); err != nil {
			return nil, err
		}
		out[ver] = sum
	}
	return out, rows.Err()
}

// SetChecksum records the current file hash for one applied migration.
func (s *SchemaStore) SetChecksum(ctx context.Context, version, checksum string) error {
	tag, err := s.pool.Exec(ctx, fmt.Sprintf(`UPDATE %s SET checksum = $2 WHERE version = $1`, s.t("schema_migrations")), version, checksum)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("migration %s is not applied", version)
	}
	return nil
}

// Pool returns the underlying connection pool.
func (s *SchemaStore) Pool() *pgxpool.Pool { return s.pool }

// Schema returns the Postgres schema name.
func (s *SchemaStore) Schema() string { return s.schema }

func (s *SchemaStore) t(name string) string {
	return quoteIdent(s.schema) + "." + quoteIdent(name)
}
