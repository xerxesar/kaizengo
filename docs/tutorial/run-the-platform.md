# Run the platform

You need a running host before you can see an app in the shell.

## Install dependencies

From the repository root:

```bash
cd apps/core/spa && npm install && cd -
```

## Start Postgres

Event-sourced apps (including the one you will build) store events and read models in Postgres:

```bash
make db-up
```

That starts Postgres on port **6432** and copies `.env.example` to `.env` if needed. `make dev` loads `KaizenGo_POSTGRES_DSN` from `.env`. On first boot the server seeds `.kaizengo/databases.json` from that DSN so the platform starts with that database selected.

## Database manager

Odoo-style manager (create / import / select / duplicate / drop / backup / restore):

| URL | Role |
|-----|------|
| http://localhost:8080/web/database/manager | Manager UI (also linked from the login page) |
| http://localhost:8080/web/database/manager#server | Server load, memory, and Postgres |

After the master password unlocks the manager, a sidebar switches between database management and server management. The database page includes a load summary. The server page shows host load, memory, the Go process, loaded platforms, and Postgres sizes (`GET /web/database/server`, session required).

The catalog (database names, selection, master password hash) lives in `.kaizengo/databases.json` (override with `KaizenGo_DATABASES_CONFIG`). Server connection settings stay in `KaizenGo_POSTGRES_DSN` — they are not stored in the catalog. To set the master password without the UI, put plaintext in `NEW_PASSWORD` and restart once — it is hashed and cleared automatically.

Each request uses the database named by the `kg_db` cookie (the catalog default when the cookie is missing). That database gets its own platform inside this process: its own domain tips, migration history, and operation handlers. A second database does not reuse the first database's queries. The binary is still shared. Moving one database onto a new binary, and leaving the others on the old one, is a per-database release accept — [Databases and releases](../architecture.md#databases-and-releases).

Backup/restore run entirely in the Go server over `KaizenGo_POSTGRES_DSN` (SQL export/import via pgx — no `pg_dump`/`pg_restore` binaries).

## Dev server

```bash
make dev
```

| URL | Role |
|-----|------|
| http://localhost:5173/app/core/home | Shell Home (hot reload; bare `/app/` redirects here) |
| http://localhost:8080/ | Same screen via Go redirect |
| http://localhost:8080 | API, GraphQL, production SPA |

Sign in with:

- Email: `admin@kaizengo.local`
- Password: `changeme`

Open **Apps** in the shell and click around. **HelloSpec** is the reference spec-driven app; **Identity** is a larger one with several views.

!!! tip "Default password"
    The server logs a warning when the default admin password is used. Change it in production with `KaizenGo_ADMIN_PASSWORD`.

## What just started

```text
Browser  →  core SPA (login, apps menu, view host)
                │
                ├─ GET /auth/me          auth app
                ├─ GET /api/apps         nav catalog
                └─ POST /graphql         engine CRUD + app fields
                       │
Postgres ←─────────────┴── per-app schema (model tables)
```

Apps register in `init()` via a blank import in `apps/apps.go`. `module.Load` runs **Setup** (services, GraphQL, nav) then **Mount** (HTTP routes). You will tap that same lifecycle when you add Todo.

## Useful commands

| Command | Use |
|---------|-----|
| `make dev` | Go API + Vite HMR |
| `make generate` | Regenerate `apps/*/__types__` and `locale/template.pot` |
| `make spa-build` | Production shell bundle |
| `make db-logs` | Follow Postgres |

Go changes (new `module.go`) need a restart of `make dev`. React files under `apps/*/views/` hot-reload.

When the shell loads and you can open HelloSpec, continue to [app anatomy](app-anatomy.md).
