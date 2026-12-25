# Workflow

Day-to-day commands, ports, and environment for local development.

Part of [Development](index.md). For architecture and boot flow, see [Internals](../internals/index.md).

## Ports

| Process | URL | Role |
|---------|-----|------|
| Go server | http://localhost:8080 | API, GraphQL. In `make dev`, `/app/` is proxied to Vite so you always get live UI. |
| Vite (dev) | http://localhost:5173/app/ | Central SPA HMR; proxies API |

## Standard workflow

```bash
cd internal/spa && npm install && cd -
make dev
```

Open **http://localhost:5173/app/home/home** (or **http://localhost:8080/**) → sign in → use the Apps menu or Home.

| What you edit | What happens |
|---------------|--------------|
| `internal/spa/src/` (shell, login, K*) | Vite HMR — instant, view stays mounted |
| `apps/*/views/*.page.tsx` (app views) | Vite HMR — instant, Fast Refresh updates the view |
| `apps/**/*.yaml` / `*.yml` (specs, pageComponents, workflows) | `make dev` watches YAML saves: regenerates types, restarts the API, and refreshes the active view in place without remounting it. New saves cancel an in-flight reload and apply the latest spec. |
| Go code (`apps/*/module.go`, services) | Restart `make dev` (or run Go in a separate terminal) |

### Commands

```bash
make dev              # Go + central Vite SPA (also runs make generate)
# App YAML saves auto-reload: gen-types + API restart + in-place view refresh.
# Disable it: make dev SPEC_AUTO_RELOAD=0 (manual r/R keys still work).
# While make dev is running (interactive terminal): r refreshes spec/API now,
#   R full restart (API + Vite, like quitting and re-running make dev), q quit
#   (spec errors print as [dev] generate failed: … and the old API stays up).
# Optional: make dev DEV_AUTO_RELOAD=1 — refresh the active view when the API restarts on its own
make dev-server       # Go API only
make dev-apps         # Vite shell only
make generate         # Regenerate apps/*/__types__ and locale/template.pot
make spa-build        # production SPA build
make run              # production build + Go (no HMR)
make debug            # Delve (:2345) + Vite shell (:5173)
make debug SPA=false  # Delve + API only (no Vite)
make run DEBUG=1      # go run without optimizations (breakpoints)
```

All app views (`apps/*/views/*.page.tsx`) compile into the **single** central SPA via the view registry — there is no per-app Vite bundle or `make dev APP=…` flag.

Default login: `admin@kaizengo.local` / `changeme`

### Split terminals (optional)

Easier log separation than one `make dev`:

```bash
# Terminal 1
make dev-server

# Terminal 2
make dev-apps
# or: cd internal/spa && npm run dev
```

## Debugging

### Go API (Cursor / VS Code)

**Easiest:** Run and Debug → **Debug Server** (starts the API under Delve with HMR off). Set breakpoints, then F5.

**With Vite:** Terminal 1: `make debug` (Delve + shell). Run and Debug → **Attach to Server (make debug)** → set breakpoints → **Continue** (F5). Do not use `make debug CONTINUE=true` unless you attach before startup code runs.

Requires the [Go extension](https://marketplace.visualstudio.com/items?itemName=golang.go) and `dlv` (`go install github.com/go-delve/delve/cmd/dlv@latest`).

| Layer | Where to look |
|-------|----------------|
| Shell UI | Browser DevTools on `:5173/app/` |
| App views | Vite HMR in the `dev-apps` terminal; views resolve via `internal/spa/src/lib/views/registry.ts` |
| GraphQL | http://localhost:8080/playground |
| Go API | Terminal running `go run ./cmd/server` |
| Auth | Network tab → `/auth/me`, `/auth/login` |

## PostgreSQL

Apps with models need PostgreSQL. Start a local instance with Docker:

```bash
make db-up          # starts Postgres and creates .env if missing
make dev            # loads DSN from .env automatically
```

| Command | Action |
|---------|--------|
| `make db-up` | Start Postgres on `:6432` and create `.env` from `.env.example` |
| `make db-down` | Stop container |
| `make db-logs` | Follow Postgres logs |

Copy `.env.example` → `.env` if you prefer manual setup. `make dev` and `make run` load `.env` automatically.

If you set `KaizenGo_POSTGRES_DSN` manually in fish, use:

```fish
set -x KaizenGo_POSTGRES_DSN 'postgres://kaizengo:kaizengo@localhost:6432/kaizengo?sslmode=disable'
```

Each request is served by the platform for the database named in the `kg_db` cookie. Platforms are built lazily and kept in a per-process pool, so two browsers can use two databases on the same server. Queries, commands, and workflow listeners are stored on that platform's host. A request with no cookie is assigned the catalog `default` database and the cookie is set. An unknown name is redirected to the [database manager](../tutorial/run-the-platform.md#database-manager), where the user can pick another database. A database that fails to start returns 503 for that request only. How a database accepts a new binary without taking the others with it: [Databases and releases](../architecture.md#databases-and-releases).

Data persists in the `kaizengo_pgdata` Docker volume. App schemas are created when an app is **installed** (App Manager), and pending SQL runs again on boot for already-installed apps. A clean boot stamps the binary's app label. Conflicts and migration drift leave the label until an admin resolves them; `upgradeApp` is that resolution step.

Docker maps Postgres to host port **6432** (not 5432) so it does not clash with a system PostgreSQL install.

## Environment

| Variable | Meaning |
|----------|---------|
| `ADDR` | Listen address (default `:8080`) |
| `KaizenGo_APPS` | Comma-separated app names to load (overrides the install table; default: installed + `autoInstall`) |
| `KaizenGo_POSTGRES_DSN` | Postgres server connection; also seeds the initial DB name into `.kaizengo/databases.json` when the catalog is missing. Selected DB name replaces the DSN path at runtime. |
| `KaizenGo_DATABASES_CONFIG` | Path to the DB catalog JSON (default `.kaizengo/databases.json`) |
| `KaizenGo_IDENTITY_SCHEMA` | Identity schema (default `identity`) |
| `KaizenGo_AUTH_SCHEMA` | Auth schema (default `auth`) |
| `KaizenGo_PERMISSIONS_SCHEMA` | Permissions schema (default `permissions`) |
| `KaizenGo_MONGO_URI` | Optional Mongo URI for projection sinks |
| `KaizenGo_ADMIN_EMAIL` | Seed admin email (default `admin@kaizengo.local`) |
| `KaizenGo_ADMIN_PASSWORD` | Seed admin password (default `changeme`) |

Auth details: [auth.md](../auth.md).

## Project layout (summary)

```text
cmd/          server + CLI
apps/         loadable products
packages/     sdk-go contracts (appspec, acl, i18n, plugin)
internal/     host kernel (engine, module, platform, …)
```

Full tree and ownership rules: [Internals → project tree](../internals/index.md#project-tree).

## VS Code / Cursor extension

`packages/vscode-kaizengo` adds Go to Definition in `app.yaml` and `models/*/spec.yaml` (pages, models, views, `depends` / `uses`, locales, handlers), completes model names, fields, queries, commands, and view layout values, and opens a **Vis** panel from the `app.yaml` editor title to inspect and retarget view layouts.

```bash
make vscode-ext          # compile
make vscode-ext-test     # parse/resolve tests against this repo
```

Then run **Run KaizenGo Extension** from the debug view (F5). See `packages/vscode-kaizengo/README.md`.

## Adding an app

1. `./bin/kaizengo new-app foo`
2. Ensure `apps/apps.go` blank-imports the new package (CLI usually does this)
3. `make generate` then restart `make dev`
4. Add or edit `apps/foo/views/*.page.tsx` — they hot-reload in the core SPA

`--type` defaults to `react`. See [CLI](../cli.md).
