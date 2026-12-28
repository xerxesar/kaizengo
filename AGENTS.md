# KaizenGo — agent guide

Enterprise Operations Platform (EOP). Spec-driven apps under `apps/`, React SPA shell in `internal/spa`, Go host under `internal/`.

## Architecture (3+1)

Canonical map: [`docs/guides/architecture.md`](docs/guides/architecture.md).

| Layer | Code |
|-------|------|
| 1. Platform engine | `internal/runtime/engine`, `internal/host/module`, `internal/platform`, `internal/host/auth` |
| 2. Domain definition | `apps/<name>/app.yaml` → `internal/domain/appspec` |
| 3. Business data | Postgres rows via the engine (`ModelRegistry`, CQRS fields) |
| +1 Dynamic domain | Tip revisions: `internal/runtime/engine/domains.go`, `kaizengo.domain_revisions`, `platformApplyDomain` |

- Clients (React, in-web CLI, native `kaizen` CLI) use **GraphQL only**. platformShell lives in `internal/runtime/shell`.
- **gRPC** (go-plugin): `internal/plugin` (host), `internal/plugin/sdk` + `internal/plugin/proto` for external Go apps.
- Build: `make kaizen`, `make plugins`, `make proto` (regenerate `internal/plugin/proto`).

## Internal layout

```text
internal/
  spa/              React Vite shell (@/k, @/lib, shell chrome)
  domain/           appspec, acl, views, revision (placeholder)
  runtime/          engine, extension, gql, install, shell (platformShell)
  host/             module, auth, dbmanager
  platform/         postgres, i18n, search, workflow, … (platform.* capabilities)
  dev/codegen       kaizengo gen-types / .pot (cmd only)
  plugin/           go-plugin host + sdk + proto
```

## In-tree Go imports

| Need | Import |
|------|--------|
| Register spec app | `internal/runtime/engine` + `internal/host/module` |
| Spec types | `internal/domain/appspec` |
| ACL in app GQL | `internal/domain/acl` + `internal/runtime/gql` |
| Translations in hooks | `internal/platform/i18n` |
| Install / domain store helpers | `internal/runtime/install` |

See [`docs/guides/go-sdk.md`](docs/guides/go-sdk.md) and [`docs/guides/react-spa.md`](docs/guides/react-spa.md).

## Stack map (frontend)

```text
internal/spa/src/
  components/ui/    →  generic primitives (TreeView, DataTable, shadcn) — no backend
  components/k/     →  CQRS UI (@/k) composes ui/ + model-client, i18n, keymap
  components/shell/ →  layout, menus (product SPA — not platformShell)
  lib/              →  model-client, i18n, auth, keymap, xyflow (vendor: internal/spa/vendor/xyflow)
apps/<name>/ui/     →  app-only React (import platform via @/…); views/*.page.tsx are entrypoints
```

Do **not** reintroduce Solid or `packages/sdk-solid`.

## Before changing code

1. Read matching docs under `docs/` (especially `docs/guides/` and `docs/reference/`).
2. Prefer `apps/hellospec` and `internal/spa/src/components/k`.
3. Keep docs in sync when you change `app.yaml`, routes, GraphQL/env surface, install defaults, workflows, `internal/` layout, or public K APIs.

## Documentation guidelines

Canonical guide: [`docs/guides/documentation.md`](docs/guides/documentation.md).
Agent rules: [`.opencode/instructions/documentation.md`](.opencode/instructions/documentation.md) (loaded via `.opencode/opencode.json`) and [`.cursor/rules/documentation.mdc`](.cursor/rules/documentation.mdc).

- App guides live in `docs/apps/<app>.md`; update `docs/apps/index.md` and `zensical.toml` nav with them.
- Global env vars live only in `docs/reference/environment.md`.
- Cross-app workflow/job concepts live in `docs/guides/workflows-jobs.md`; app UI/API detail goes in the app guide.
- Verify names/routes/commands/env vars against code; never invent APIs. Keep moved-page redirect stubs marked `<!-- legacy redirect stub -->` and out of nav.
- Before finishing docs changes run `make docs-check`, `make docs-build`, and `git diff --check`.

## Cursor rules

| Rule | When |
|------|------|
| `.cursor/rules/project.mdc` | Always |
| `.cursor/rules/documentation.mdc` | Docs, READMEs, guides |
| `.cursor/rules/k-components.mdc` | K* widgets, `useKQuery` |
| `.cursor/rules/keymap.mdc` | Hotkeys |
| `.cursor/rules/spa-views.mdc` | `views/*.page.tsx` |
| `.cursor/rules/spec-apps.mdc` | `app.yaml`, modules |
| `.cursor/rules/app-workflows.mdc` | `workflows:` |

## Canonical list UI

```tsx
<KTable query="hellospec.greetings" paginated searchable />
```

List chrome hotkeys: `apps/home/keymap.yaml` — see `.cursor/rules/keymap.mdc`.