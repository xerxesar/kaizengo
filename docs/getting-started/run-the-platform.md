# Run the platform

You need a running host before you can see an app in the shell. This page covers local dependencies, Postgres, and the dev server. Production deployment is in [Operations](../operations/release.md).

## Install dependencies

From the repository root:

```bash
cd internal/spa && npm install && cd -
```

## Start Postgres

Model-backed apps (including the one you will build) store their records in per-app Postgres tables. There is no event store:

```bash
make db-up
```

That starts Postgres on port **6432** and copies `.env.example` to `.env` if needed. `make dev` loads `KaizenGo_POSTGRES_DSN` from `.env`. On first boot the server seeds `.kaizengo/databases.json` from that DSN so the platform starts with that database selected.

## Database manager

KaizenGo includes an Odoo-style database manager (create / import / select / duplicate / drop / backup / restore) at `http://localhost:8080/web/database/manager`. It is also linked from the login page; `#server` shows server load, memory, Go process, loaded platforms, and Postgres sizes.

The database catalog, master password, per-database switching (`kg_db` cookie), backup/restore, and release acceptance are covered in **[Operations — Databases](../operations/databases.md)**.

## Dev server

```bash
make dev
```

| URL | Role |
|-----|------|
| http://localhost:5173/app/home/home | Shell Home (hot reload; bare `/app/` redirects here) |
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

Apps register in `init()` via a blank import in `apps/apps.go`. `module.Load` runs **Setup** (services, GraphQL, nav) then **Mount** (HTTP routes). You will tap that same lifecycle when you add Todo. See [Apps system](../guides/apps-system.md).

## Useful commands

| Command | Use |
|---------|-----|
| `make dev` | Go API + Vite HMR |
| `make generate` | Regenerate `apps/*/__types__` and `locale/template.pot` |
| `make spa-build` | Production shell bundle |
| `make db-logs` | Follow Postgres |

Go changes (new `module.go`) need a restart of `make dev`. React files under `apps/*/views/` hot-reload. Full dev/day-to-day commands: [Development workflow](dev-workflow.md).

When the shell loads and you can open HelloSpec, continue to [app anatomy](../tutorial/app-anatomy.md).
