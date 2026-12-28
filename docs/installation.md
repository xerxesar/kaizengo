# Installation

## Prerequisites

| Tool | Version | Notes |
|------|---------|--------|
| Go | 1.22+ (repo uses 1.26) | [go.dev/dl](https://go.dev/dl/) |
| Node.js | 20+ | for the core React SPA |
| npm | comes with Node | |

## Get the code

```bash
git clone <your-repo-url> kaizengo
cd kaizengo
```

## Install JS deps (core shell)

```bash
cd internal/spa
npm install
cd -
```

All app views compile into that single bundle; there are no separate per-app npm projects.

## Build the server + SPA

```bash
make build
```

This:

1. Runs `kaizengo gen-types` (`make generate`) for `apps/*/__types__` and `locale/template.pot`
2. Builds `internal/spa` → `internal/spa/dist` (shell + every `apps/*/views/*.page.tsx`)
3. Compiles `./cmd/server` → `bin/server`

## Install the CLI

```bash
make cli
# binary: bin/kaizengo
# optional: export PATH="$PWD/bin:$PATH"
```

Or:

```bash
go build -o bin/kaizengo ./cmd/kaizengo
```

## Verify

```bash
./bin/server
# open http://localhost:8080/  (redirects to /app/home/home)
# sign in: admin@kaizengo.local / changeme
```

```bash
curl -s http://localhost:8080/health
# ok

curl -c cookies.txt -s http://localhost:8080/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@kaizengo.local","password":"changeme"}'

curl -b cookies.txt -s http://localhost:8080/api/apps
```

`/api/apps` and `/graphql` require a session. See [auth.md](auth.md).

## Standalone deploy bundle

`make release` builds the server and SPA, then stages a relocatable directory and tarball under `bin/release/`:

```text
bin/release/current/
  server
  run.sh               # loads .env (or .env.example) and execs ./server
  .env.example         # template keys + comments; copy to .env and edit
  .kaizengo-example/   # ai.json template; copy to .kaizengo/ai.json if needed
  internal/spa/dist/   # React shell + all compiled app views
  static/              # icons, CSS
  apps/*/              # app.yaml, fragments, locale/*.po, migrations/*.sql, views/*.page.tsx
```

```bash
make release
tar -xzf bin/release/kaizengo-*.tar.gz -C /opt
cd /opt/kaizengo-<version>-<os>_<arch>
cp .env.example .env       # optional: customize deployment config
./run.sh
```

`run.sh` changes to the bundle directory, sources `.env` when present (falling back to `.env.example`), and execs `./server`. The binary reads the SPA, static assets, and `apps/` specs relative to CWD, and writes `.kaizengo/databases.json` there (override with `KaizenGo_DATABASES_CONFIG`). `.kaizengo-example/ai.json` is a template whose empty fields fall back to `KaizenGo_AI_*` in `.env`; copy it to `.kaizengo/ai.json` if you prefer a file template. `databases.json` and `search.json` are created/updated by the running server. Set `ADDR` for the listen address and `KaizenGo_APPS` to limit loaded apps. External gRPC plugins are separate binaries configured via `KaizenGo_PLUGINS`.

To run the bundle via Docker Compose (Postgres + Typesense + server):

```bash
make release
docker compose --profile release up -d --build
# http://localhost:8080/
```

The `kaizengo` service is behind the `release` profile, so plain `docker compose up -d postgres` / `make db-up` is unchanged. It mounts a named volume for `/app/.kaizengo` so the database catalog persists across container restarts.

## Select which apps load

```bash
KaizenGo_APPS=home,identity,auth,permissions,appman ./bin/server
# empty = installed apps + autoInstall (home, identity, auth, permissions, appman, settings, automation, …)
```

For a usable shell with login, always include at least `home`, `identity`, and `auth` (add `permissions` for RBAC-gated fields).
