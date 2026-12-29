<p align="center">
    <img src="static/icon.png" alt="KaizenGo logo" width="160" />
    <h1 align="center">KaizenGo</h1>
</p>


<p align="center">
  <strong>Enterprise Operations Platform</strong> — modular Go host with an apps registry, SPA shell, and GraphQL field plugins.
</p>

<p align="center">
  <a href="whitepaper_v1.md">Whitepaper</a> ·
  <a href="https://xerxesar.github.io/kaizengo/">Documentation</a>
</p>

---

KaizenGo is a platform for building integrated operational software: a single host that registers apps, serves a shared React shell with login, and composes GraphQL from a spec. The architecture favors **continuous improvement** — add apps without forking the core, wire services through a registry, and localize with `.po` catalogs. See [Architecture](docs/guides/architecture.md).

## Features

| Area | Stack |
|------|--------|
| HTTP routing | [chi](https://github.com/go-chi/chi) |
| App lifecycle | Registry, manifests, dependency injection |
| Auth | Session cookies (`kg_session`), identity + auth apps, RBAC permissions |
| Frontend shell | React SPA in `internal/spa` (`@/k`, `@/lib`, `@/components/ui`) |
| Localization | gettext `.po` catalogs, GraphQL `i18n`, RTL (`fa`) |
| API | Composable GraphQL field registry (auth-protected) |
| Tooling | `kaizengo` CLI for scaffolding new apps; language server for `app.yaml` navigation in VS Code/Cursor and Zed |

Bundled apps include **Home**, **Auth**, **Identity**, **Permissions**, **App Manager**, **Settings**, **Automation** (workflows/jobs), **Tasks**, **Purchasing**, **Inventory**, **Billing**, **Forms**, **Website CMS & hosting**, **Mines** (exploration), **Maps**, **Storage** (S3/SeaweedFS), and **AI**, plus the opt-in **Typesense**, **Audit**, and **HelloSpec** sample apps. Industry products can be built on the same foundation — see the [app catalog](docs/apps/index.md) and [apps system guide](docs/guides/apps-system.md).


## Requirements

- **Go** 1.26+ (see `go.mod`)
- **Node.js** 20+ and **npm** (core SPA and app builds)

See [Installation](docs/getting-started/installation.md) for full setup.

## Quick start

Build and serve:
```bash
cd internal/spa && npm install && cd -
make cli build
./bin/server
# http://localhost:8080/ → Home (/app/home/home)
```
Or run with hot-reload during development:

```bash
cd internal/spa && npm install && cd -
make dev   # Go :8080 + Vite :5173/app/ — shell and every app view hot-reload together
```

Open **http://localhost:5173/app/home/home** (or `http://localhost:8080/` — both land on Home). Sign in with `admin@kaizengo.local` / `changeme`. See [Development workflow](docs/getting-started/dev-workflow.md) and [Auth](docs/guides/auth.md).


## Documentation

| Guide | Description |
|-------|-------------|
| [Docs index](docs/index.md) | Overview and role-based site map |
| [Getting Started](docs/getting-started/installation.md) | Install, run the platform, daily dev workflow |
| [Tutorial](docs/tutorial/index.md) | Build a spec-driven Kaizen app |
| [Guides](docs/guides/apps-system.md) | Architecture, lifecycles, apps system, platform APIs, domains/revisions, Go SDK, React SPA, auth, ACL, GraphQL, CLI, workflows/jobs, gRPC |
| [Apps](docs/apps/index.md) | Catalog and per-app guides — [Forms](docs/apps/forms.md), [Website](docs/apps/website.md), [Mines](docs/apps/mines.md), [Automation](docs/apps/automation.md), [Task](docs/apps/task.md), [Purchasing](docs/apps/procure.md), [Inventory](docs/apps/inventory.md), [Billing](docs/apps/billing.md), [AI](docs/apps/ai.md), [Maps](docs/apps/maps.md), [Storage](docs/apps/storage.md), [Typesense](docs/apps/typesense.md), [Audit](docs/apps/audit.md) |
| [Operations](docs/operations/release.md) | Release bundle, databases/backups, website hosting |
| [Reference](docs/reference/internals.md) | Internals, environment variables, app checklist |
| [Roadmap](docs/roadmap/extension-platform.md) | Cross-app extension platform plan |
| [Documentation guidelines](docs/guides/documentation.md) | How docs are organized, written, and validated |
| [Whitepaper (v1)](whitepaper_v1.md) | Vision, problem space, and platform design |

## Create a new app

```bash
make cli
./bin/kaizengo new-app myapp
make generate && make dev   # views under apps/myapp/views/ hot-reload in the shell
```

Details: [CLI](docs/guides/cli.md) · [Apps system](docs/guides/apps-system.md) · [React SPA](docs/guides/react-spa.md)

## Editor tooling

The KaizenGo language server adds spec navigation, hover, completion, and diagnostics in any LSP client:

- **Language server**: [`packages/kaizengo-lsp`](packages/kaizengo-lsp/README.md) — build with `make lsp`
- **Zed**: [`packages/zed-kaizengo`](packages/zed-kaizengo/README.md) — install as a dev extension after `make lsp`
- **VS Code / Cursor**: [`packages/vscode-kaizengo`](packages/vscode-kaizengo/README.md) — `make vscode-ext-vsix`, then install the `.vsix`

## Project layout

```text
apps/           # Registered apps (home, automation, identity, hellospec, settings, …)
packages/       # Editor tooling (LSP, VS Code/Cursor, Zed)
cmd/            # server, kaizen runtime CLI, kaizengo scaffolding CLI
docs/           # Developer guides
internal/       # Platform kernel and contracts (domain, runtime, host, platform, SPA)
static/         # Shared assets (favicon, CSS)
whitepaper_v1.md
```

## Learn more

The [whitepaper](whitepaper_v1.md) describes KaizenGo as an **Enterprise Operations Platform (EOP)**: connecting processes, people, data, and continuous improvement rather than replacing ERP point-by-point. The codebase here is the reference implementation of that modular host.
