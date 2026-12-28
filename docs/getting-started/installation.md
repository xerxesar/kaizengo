# Installation

Get a local KaizenGo checkout built and running.

## Prerequisites

| Tool | Version | Notes |
|------|---------|--------|
| Go | 1.26+ (see `go.mod`) | [go.dev/dl](https://go.dev/dl/) |
| Node.js | 20+ | for the core React SPA |
| npm | comes with Node | |
| Docker | optional | local Postgres via `make db-up` |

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

The runtime CLI (`kaizen`) is built with `make kaizen` or `go build -o bin/kaizen ./cmd/kaizen`.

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

`/api/apps` and `/graphql` require a session. See [Auth](../guides/auth.md).

## Next steps

- [Run the platform](run-the-platform.md) — Postgres, database manager, dev server
- [Development workflow](dev-workflow.md) — hot reload, debugging, editor tooling
- [Release bundle](../operations/release.md) — standalone tarball and Docker Compose
- [Environment reference](../reference/environment.md) — every env var and default
- [Apps system](../guides/apps-system.md#enable-disable-install) — `KaizenGo_APPS` and installed/auto-install apps
