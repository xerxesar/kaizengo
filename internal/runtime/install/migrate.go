package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
)

// ApplyMigrationsFromDir loads apps/<appName>/migrations/*.sql in sorted order
// and applies any that have not been recorded in schema_migrations.
func ApplyMigrationsFromDir(ctx context.Context, store *SchemaStore, appName, schema string) error {
	files, err := readMigrationFiles(appName)
	if err != nil {
		return err
	}
	if len(files) == 0 {
		// Schema-only apps: the caller already bootstrapped the schema.
		return nil
	}
	migrations := make(map[string]string, len(files))
	sums := make(map[string]string, len(files))
	for ver, raw := range files {
		migrations[ver] = withSearchPath(schema, raw)
		sums[ver] = Checksum(raw)
	}
	return store.ApplyMigrationsChecksums(ctx, migrations, sums)
}

// ApplyMigrationsFromFS applies embedded SQL files from migrations/*.sql.
// versionPrefix is prepended to each filename stem for schema_migrations.version
// (e.g. "identity_" → "identity_001_init").
func ApplyMigrationsFromFS(ctx context.Context, store *SchemaStore, migrations fs.FS, schema, versionPrefix string) error {
	entries, err := fs.ReadDir(migrations, "migrations")
	if err != nil {
		return fmt.Errorf("read migrations dir: %w", err)
	}
	var names []string
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".sql") {
			continue
		}
		names = append(names, e.Name())
	}
	sort.Strings(names)
	if len(names) == 0 {
		return fmt.Errorf("no .sql migrations found")
	}
	files := make(map[string]string, len(names))
	sums := make(map[string]string, len(names))
	for _, name := range names {
		b, err := fs.ReadFile(migrations, filepath.Join("migrations", name))
		if err != nil {
			return fmt.Errorf("read migration %s: %w", name, err)
		}
		ver := versionPrefix + strings.TrimSuffix(name, ".sql")
		raw := string(b)
		files[ver] = withSearchPath(schema, raw)
		sums[ver] = Checksum(raw)
	}
	return store.ApplyMigrationsChecksums(ctx, files, sums)
}

// Migrate applies pending SQL files for an app without registering GraphQL or nav.
func Migrate(host *module.Host, appName string) error {
	spec, err := appspec.LoadApp(appName)
	if err != nil {
		return err
	}
	schema := Env("KaizenGo_"+strings.ToUpper(appName)+"_SCHEMA", spec.Schema)
	ctx := context.Background()
	store, err := SchemaStoreFromHost(ctx, host, schema)
	if err != nil {
		return fmt.Errorf("%s: %w", appName, err)
	}
	return ApplyMigrationsFromDir(ctx, store, appName, schema)
}

// Checksum is the hex SHA-256 of a migration file's bytes.
func Checksum(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

// DriftVersions lists applied migrations whose stored checksum differs from current.
// Empty stored checksums are baselines, not conflicts. Removed files are ignored.
func DriftVersions(applied map[string]string, current map[string]string) []string {
	var out []string
	for ver, sum := range applied {
		if sum == "" {
			continue
		}
		next, ok := current[ver]
		if !ok || next == sum {
			continue
		}
		out = append(out, ver)
	}
	sort.Strings(out)
	return out
}

// PendingVersions lists file versions that are not in the applied set.
func PendingVersions(files []string, applied map[string]string) []string {
	var out []string
	for _, ver := range files {
		if _, ok := applied[ver]; ok {
			continue
		}
		out = append(out, ver)
	}
	sort.Strings(out)
	return out
}

// MigrationState is the upgrade view of one app's SQL migrations.
type MigrationState struct {
	Pending []string
	Drift   []string
}

// InspectMigrations reads apps/<app>/migrations and schema_migrations.
// A missing migrations directory is an empty state, not an error.
func InspectMigrations(ctx context.Context, host *module.Host, appName string) (MigrationState, error) {
	files, err := readMigrationFiles(appName)
	if err != nil {
		return MigrationState{}, err
	}
	spec, err := appspec.LoadApp(appName)
	if err != nil {
		return MigrationState{}, err
	}
	schema := Env("KaizenGo_"+strings.ToUpper(appName)+"_SCHEMA", spec.Schema)
	store, err := SchemaStoreFromHost(ctx, host, schema)
	if err != nil {
		return MigrationState{}, err
	}
	applied, err := store.AppliedChecksums(ctx)
	if err != nil {
		return MigrationState{}, err
	}
	names := make([]string, 0, len(files))
	current := make(map[string]string, len(files))
	for ver, raw := range files {
		names = append(names, ver)
		current[ver] = Checksum(raw)
	}
	return MigrationState{
		Pending: PendingVersions(names, applied),
		Drift:   DriftVersions(applied, current),
	}, nil
}

// AcceptMigrationDrift sets stored checksums to the current file bytes.
// The SQL is not executed again.
func AcceptMigrationDrift(ctx context.Context, host *module.Host, appName string) error {
	files, err := readMigrationFiles(appName)
	if err != nil {
		return err
	}
	spec, err := appspec.LoadApp(appName)
	if err != nil {
		return err
	}
	schema := Env("KaizenGo_"+strings.ToUpper(appName)+"_SCHEMA", spec.Schema)
	store, err := SchemaStoreFromHost(ctx, host, schema)
	if err != nil {
		return err
	}
	applied, err := store.AppliedChecksums(ctx)
	if err != nil {
		return err
	}
	current := make(map[string]string, len(files))
	for ver, raw := range files {
		current[ver] = Checksum(raw)
	}
	for _, ver := range DriftVersions(applied, current) {
		if err := store.SetChecksum(ctx, ver, current[ver]); err != nil {
			return err
		}
	}
	return nil
}

func readMigrationFiles(appName string) (map[string]string, error) {
	dir := filepath.Join("apps", appName, "migrations")
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return map[string]string{}, nil
		}
		return nil, err
	}
	out := map[string]string{}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".sql") {
			continue
		}
		b, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			return nil, fmt.Errorf("read migration %s: %w", e.Name(), err)
		}
		out[strings.TrimSuffix(e.Name(), ".sql")] = string(b)
	}
	return out, nil
}

func withSearchPath(schema, sql string) string {
	return fmt.Sprintf("SET LOCAL search_path TO %s, public;\n%s", quoteIdent(schema), sql)
}

func quoteIdent(s string) string {
	return `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
}
