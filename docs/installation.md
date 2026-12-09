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

## Select which apps load

```bash
KaizenGo_APPS=home,identity,auth,permissions,appman ./bin/server
# empty = installed apps + autoInstall (home, identity, auth, permissions, appman, settings, automation, …)
```

For a usable shell with login, always include at least `home`, `identity`, and `auth` (add `permissions` for RBAC-gated fields).
