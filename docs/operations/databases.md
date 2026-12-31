# Databases and persistence

KaizenGo runs multiple databases inside one server binary. Each database gets its own platform (domain tips, migrations, installed apps, and operation handlers), selected per request by the `kg_db` cookie.

## Database manager

Odoo-style manager (create / import / select / duplicate / drop / backup / restore):

| URL | Role |
|---|---|
| `http://localhost:8080/web/database/manager` | Manager UI (also linked from the login page) |
| `http://localhost:8080/web/database/manager#server` | Server load, memory, and Postgres |

After the master password unlocks the manager, a sidebar switches between database management and server management. The database page includes a load summary. The server page shows host load, memory, the Go process, loaded platforms, and Postgres sizes (`GET /web/database/server`, session required).

**Create database wizard.** Clicking **Create** opens a 3-step wizard: database name + whether to use it in this browser, initial contents (empty or **Fill with demo data**), and a review before creating. Choosing demo data lets you pick `small` (1x), `medium` (2x, default/recommended for AI benchmarks), or `large` (5x); the server creates the database, builds its platform, and runs the deterministic per-app `demo seed` before returning a per-app summary. If seeding fails, the half-created database is removed and the wizard shows the error. The API endpoint is `POST /web/database/create` with `{name, select, demo, demo_scale}` (session required).

## Catalog and master password

The catalog (database names, selection, master password hash) lives in `.kaizengo/databases.json` (override with `KaizenGo_DATABASES_CONFIG`). Server connection settings stay in `KaizenGo_POSTGRES_DSN` — they are not stored in the catalog.

To set the master password without the UI, put plaintext in `NEW_PASSWORD` and restart once — it is hashed and cleared automatically.

## Per-request database selection

Each request uses the database named by the `kg_db` cookie (the catalog default when the cookie is missing). Platforms are built lazily and kept in a per-process pool, so two browsers can use two databases on the same server. A request with no cookie is assigned the catalog `default` database and the cookie is set. An unknown name is redirected to the database manager, where the user can pick another database. A database that fails to start returns 503 for that request only.

Queries, commands, workflow listeners, and plugin bindings are stored on that platform's host; a second database does not reuse the first database's handlers. See [Architecture — databases and releases](../guides/architecture.md#databases-and-releases) for how a database accepts a new binary while others stay on the old process.

## Backup and restore

Backup/restore run entirely in the Go server over `KaizenGo_POSTGRES_DSN` (SQL export/import via pgx — no `pg_dump`/`pg_restore` binaries). Use the manager UI actions, or the same HTTP endpoints behind them, to create/restore database snapshots.

## App schemas and migrations

Data persists in the database. App schemas are created when an app is **installed** (App Manager), and pending SQL in `apps/<name>/migrations/*.sql` runs again on boot for already-installed apps. A clean boot stamps the binary's app label; conflicts, migration-file drift, or a data-migrate gate leave the label until an admin resolves them (`upgradeApp` on the app page in App Manager). See [Apps system](../guides/apps-system.md#enable-disable-install).

Each database also has its own domain revisions and install state. Per-database release acceptance, rollback, and plugin pinning are described in [Architecture — databases and releases](../guides/architecture.md#databases-and-releases).

## Local development Postgres

```bash
make db-up          # starts Postgres on :6432 and creates .env if missing
make db-down        # stop container
make db-logs        # follow logs
```

Docker maps Postgres to host port **6432** (not 5432) so it does not clash with a system PostgreSQL install. Data persists in the `kaizengo_pgdata` Docker volume. See [Development workflow](../getting-started/dev-workflow.md#postgresql).

`FATAL: sorry, too many clients already` means Postgres reached `max_connections`. Each loaded application database gets one bounded pool (default 8 connections, `KaizenGo_POSTGRES_POOL_MAX_CONNS`); database manager and backup operations use 1–2 connections. Size Postgres above `loaded databases × pool max + admin headroom`, or lower the pool max. Platform builds are detached from request cancellation and clean up their pool and background workers on failure or panic, so retries cannot accumulate connections. See [Environment reference — PostgreSQL connection pool](../reference/environment.md#postgresql-connection-pool).

Inspect current clients with:

```sql
SELECT datname, usename, application_name, state, count(*)
FROM pg_stat_activity
GROUP BY 1, 2, 3, 4
ORDER BY 5 DESC;
```

## Related

- [Run the platform](../getting-started/run-the-platform.md)
- [Release bundle](release.md)
- [Architecture](../guides/architecture.md#databases-and-releases)
- [Environment reference](../reference/environment.md)
