# Internals

How KaizenGo’s host and SDKs are structured and how data moves through the process. Trees, lifecycles, and data-flow maps for the host, combined with the plain-language internals tour. Full lifecycle map: [Lifecycles](../guides/lifecycles.md); product pipeline: [Architecture](../guides/architecture.md).

SDK usage recipes: [Go SDK](../guides/go-sdk.md) · [React SPA](../guides/react-spa.md). Day-to-day workflow: [Development workflow](../getting-started/dev-workflow.md). Environment variables: [Environment reference](environment.md).

## Guides

| Doc | What it covers |
|-----|----------------|
| This page | Layer map, project tree, boot/load lifecycle, domain revisions, mutation & UI data flows |
| [Go SDK](../guides/go-sdk.md) | Engine, hooks runtime, extension dispatch, package map |
| [React SPA](../guides/react-spa.md) | View registry, `ui/` vs `k/` layers, Vite aliases, `useKQuery` / K* ↔ GraphQL naming |
| [Environment reference](environment.md) | Canonical server/CLI/frontend env vars |
| [App checklist](app-checklist.md) | Files and verification for a new app |
| `AGENTS.md` | AI agent conventions + `.cursor/rules/` (repo root, not a site page) |

## Layer map

The product-level model (3+1 layers, GraphQL vs gRPC, CLI) is in [Architecture](../guides/architecture.md). This section maps it onto packages.

| Layer | What it is | Where it lives |
|---|---|---|
| **1. Platform engine** | Runs the system and applies domain logic: CQRS, model CRUD, hooks, ACL, install, search, domain tips | `internal/runtime/engine`, `internal/host/module`, `internal/platform`, `internal/host/auth` |
| **2. Domain definition** | Spec-driven models, fields, queries, commands, policies, menus | `apps/<name>/app.yaml` (+ `models/*/spec.yaml`, `security.yaml`), parsed by `internal/domain/appspec` |
| **+1. Dynamic domain** | The same definition as git-like tip revisions applied at runtime | `kaizengo.domain_revisions` |
| **3. Business data** | Records managed through commands/queries | Postgres tables in the app schema |

The +1 dynamic layer is the key idea: every app's domain is a **tip revision** — a full effective document analogous to a git commit. Compiled apps seed a first tip from code; dynamic apps start empty. Both then share the same mount/apply/migrate/rebase pipeline.

```text
cmd/server          → process entry, Host, Load, HTTP listen
internal/host/module     → App interface, registry, Host bag, GraphQL registry
internal/runtime/engine     → app.yaml → CRUD, GQL, hooks, install manager, domain tip revisions, platform meta GQL
internal/runtime/shell      → CLI grammar behind platformShell (web terminal, palette, native kaizen)
internal/plugin     → go-plugin host: external Go apps (domain, hooks, handlers, host services)
internal/runtime/extension  → global lifecycle handlers, exports/extends
internal/runtime/install        → schema migrator, install store, nav helpers
internal/platform   → i18n, time, config, postgres, search, storage
internal/host/auth       → session middleware / principal
internal/domain     → appspec, acl, views
internal/dev        → codegen (tooling)
internal/host/dbmanager → DB bootstrap
internal/spa       → React Vite SPA shell + shared UI (@/lib, @/k, @/components)
apps/<name>         → app.yaml + module.go + views + migrations
```

| Layer | Owns | Must not own |
|-------|------|--------------|
| `internal/` | Kernel, engine, lifecycle, middleware | Per-app business rules |
| `internal/domain` | Spec/ACL types | Host wiring / process kernel |
| `internal/spa` | Shared React UI + GraphQL clients | Product-only screens |
| `apps/` | Spec, hooks, views, migrations | Platform kernel forks |

→ Calling these from app code: [Apps system](../guides/apps-system.md) · [Go SDK](../guides/go-sdk.md) · [React SPA](../guides/react-spa.md)

## Project tree

```text
kaizengo/
  cmd/
    server/           # HTTP process: Host, Postgres, auth middleware, Load
    kaizengo/         # dev CLI: new-app, gen-types (codegen + .pot)
    kaizen/           # runtime CLI: GraphQL client for platformShell
  internal/
    domain/           # appspec, acl, views
    runtime/          # engine, extension, gql, install, shell
    host/             # module, auth, dbmanager
    platform/         # postgres, i18n, time, search, storage, config, drivers
    dev/codegen/      # gen-types, .pot
    plugin/           # host + sdk + proto (go-plugin)
  internal/spa/       # React Vite SPA: components/, lib/, pages/
  apps/
    apps.go           # blank-imports every bundled app
    <name>/
      app.yaml
      module.go
      models/         # optional spec.yaml + hooks.go
      views/          # *.page.tsx (React)
      migrations/
      locale/
```

## Boot and load lifecycle

```mermaid
sequenceDiagram
  participant Main as cmd/server
  participant Reg as module.Registry
  participant Host as module.Host
  participant Eng as engine.Manager
  participant App as module.App

  Main->>Reg: blank-import apps (init Register)
  Main->>Host: NewHost + postgres.Attach
  Main->>Eng: NewManager + Wanted(KaizenGo_APPS)
  Main->>Host: module.Load(wanted)
  Note over Host,App: capability check, ApplyExports/Extends
  loop dependency order
    Host->>App: Setup
  end
  Host->>Host: OnStart hooks
  loop dependency order
    Host->>App: Mount
  end
```

`cmd/server/main.go` wires the host, then loads apps:

1. Blank-import `kaizengo/apps` so every bundled app’s `init()` runs `module.Register`
2. Create `module.Host` (router + service bag + GraphQL registry)
3. Connect Postgres and attach it to the host
4. Install session middleware (looks up `auth` at request time)
5. Resolve **wanted** apps (`KaizenGo_APPS` or installed + `autoInstall`)
6. `module.Load` — capability check → Setup (dep order) → OnStart hooks → Mount (dep order)

```go
host := module.NewHost(r, slog.Default())
db, err := postgres.Connect(context.Background(), config.PostgresDSN())
postgres.Attach(host, db)

mgr := engine.NewManager(host, module.Default, store)
wanted, err := mgr.Wanted(context.Background(), module.ParseAppList(os.Getenv("KaizenGo_APPS")))
if err := module.Load(host, module.Default, wanted); err != nil {
	log.Fatal(err)
}
```

### `module.App` contract

```go
type App interface {
	Manifest() Manifest
	Setup(host *Host) error
	Mount(host *Host) error
}
```

`Load` resolves dependency order, validates `provides` / `uses`, applies cross-app `exports` / `extends`, then runs **all** Setup, then `OnStart` hooks, then all Mount.

### Host bag

Apps share services through `Provide` / `Lookup` — they do not import each other’s packages for runtime wiring:

```go
host.Provide("my.service", svc)
raw, ok := host.Lookup("my.service")
host.GQL.RegisterQuery("myField", &graphql.Field{ /* … */ })
host.RegisterNav(module.NavEntry{ID: "demo", Route: "demo"})
```

→ Writing a one-liner app: [Development → Go](../guides/go-sdk.md)

## Mutation data flow

When GraphQL calls `createHellospecGreeting` (or any engine model mutation):

```mermaid
flowchart TD
  GQL[GraphQL model field] --> Norm[normalize fields]
  Norm --> AppBefore[app Before* hooks]
  AppBefore --> ExtBefore[extension Before*]
  ExtBefore --> Val[appspec validate]
  Val --> Write[SQL insert/update]
  Write --> AppAfter[app After* hooks]
  AppAfter --> ExtAfter[extension After*]
  ExtAfter --> Search[search index sync]
```

```text
normalize → app Before* → extension Before* (incl. gRPC plugin hooks)
→ validate → SQL write → app After* → extension After* → search sync
```

There is no event store: records are written directly to the app's Postgres tables. Plugin hooks are extension handlers that call the plugin over gRPC ([gRPC plugins](../guides/grpc-plugins.md)).

ACL for model CRUD is enforced inside `modelService` (`internal/domain/acl` via the `permissions` host service). Details: [Go host](../guides/go-sdk.md) · [ACL](../guides/acl.md).

→ Authoring hooks: [Development → Go → lifecycle hooks](../guides/go-sdk.md#lifecycle-hooks)

## Spec → runtime (engine Setup)

`engine.New` returns a `module.App`. During `Setup` it:

1. Loads the appspec (`apps/<name>/app.yaml`), ensures a tip revision from code when needed, and mounts the tip snapshot (`Domains.resolveCompiled`; legacy overlays still merge)
2. Loads `.po` catalogs and registers shell nav
3. Opens the shared Postgres pool and applies migrations (`SetupEvents` — legacy name, no event store); tip additions get additive DDL (force drops only with `--force`)
4. Registers CRUD GraphQL + `{app}Views` / `{app}Menus`, remembering which root fields came from the spec (`App.ownedQueries` / `ownedMutations`)
5. Provides the model registry on the host (`ModelsKey(appName)`)

CQRS operations (`RegisterOp`) and workflow command hooks are keyed by that host. Loading a second database must not replace the first database's query and command implementations.

Dynamic apps run the same Setup with an empty tip until the first apply, then generated DDL for every model. Applying a tip later calls `App.remount`: the spec-owned fields are swapped, model services are replaced inside the same `ModelRegistry`, and `Options.Setup`/`Mount` are not re-run. See [Architecture → One domain pipeline](../guides/architecture.md#one-domain-pipeline-tip-revisions-git-like).

## Boot order with domain revisions and plugins

```text
engine.NewManager + engine.NewDomains (kaizengo.domain_revisions)
→ module.Load(compiled-in apps; each Setup resolves tip) → Manager.SyncLoaded
→ RegisterPlatformAPI (platformDomain*, platformCatalog) + shell.Register (platformShell*)
→ Domains.LoadAll (apps without code; errors recorded per app, boot continues)
→ plugin.NewManager + plugin.Register (platformPlugins) + host.OnStop(Stop)
→ plugin.Manager.Start (KaizenGo_PLUGINS: handshake → Describe → apply domains → bind handlers and hooks)
```

All of this runs once per active database (`buildPlatform` in `cmd/server`); a database switch shuts the previous platform down, which unbinds plugin hooks and kills plugin processes.

Engine apps are provided on the host under `engine.AppKey(name)` (`engine.app.<name>`) as well as their bare name; use `engine.AppFromHost`, because an app may provide a service under its own name (`permissions`).

## Domain tip revisions (the +1 layer)

`kaizengo.domain_revisions` is append-only: each row stores `(app, revision)` with the full document, `source` (`compiled`, `graphql`, `rebase`, `baseline`, `plugin:<name>`, `revert:<n>`, `restore`), and the computed change list. `baseline` is the code snapshot a clean rebase merged against; it is not a tip.

| Operation | Effect |
|---|---|
| Apply / add-* / set-* / remove-* | New tip revision (full snapshot) |
| Revert to *n* | New tip equal to the document at *n* (history stays append-only) |
| Delete | Soft-clear tip: compiled remounts code; dynamic unmounts (data and history kept) |
| Export / import | YAML bundle (`kind: kaizengo.domains/v1`); import applies each runtime tip as a new revision |

**Boot:** each compiled app ensures a tip exists from code, then mounts it; `Domains.LoadAll` mounts stored-only dynamic apps. If code changed under a tip with runtime edits, the engine runs a three-way merge (ancestor = compiled/baseline snapshot, ours = current tip, theirs = new code). Untouched paths take code; both-changed paths become conflicts. A clean merge appends a `source=rebase` tip and records `source=baseline`; conflicts keep the old tip mounted and set `rebaseStatus=conflict` until resolved in App Manager or via `domain rebase`.

**Apply:** stores the complete effective document as the next tip and hot-mounts the spec surface. Default DDL is additive (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`); `force: true` drops removed columns/indexes/junctions. Stored-field changes require an explicit migration path (`--migrate-pre`, `--migrate`, `--migrate-go`, or `--no-migrate`). Go code (`Options.Setup`/`Mount`, hooks, handlers) is not re-run on remount.

Step-by-step concepts and UI test scenarios: [Domains, revisions, and UI testing](../guides/domains-revisions.md). Full pipeline reference: [Architecture](../guides/architecture.md#one-domain-pipeline-tip-revisions-git-like).

## CLI grammar and workflow runs

The CLI grammar is implemented once on the server (`internal/runtime/shell`) and exposed through `platformShell(line)`. Web terminal, command palette, native `kaizen`, and the AI `platform_shell` tool all send lines and execute the same GraphQL operations with the caller's session/ACL. See [CLI](../guides/cli.md).

Workflow runs live in `kaizengo.workflow_*`; a step calls a command or query by `app.name` in-process on the owning database. Workflows are `workflows:` on the owning app; `apps/automation` is the Automation surface; `apps/duties` owns duty steps, requests, escalation, and lifecycle gates. Jobs are `jobs:` on the owning app. See [Workflows and jobs](../guides/workflows-jobs.md), [Duties app](../apps/duties.md), and [Automation app](../apps/automation.md).

## Frontend data flow

```mermaid
flowchart LR
  Menu["{app}Menus GraphQL"] --> Shell[core shell]
  Shell --> Key["resolve app.ViewName"]
  Key --> Reg[Vite import.meta.glob registry]
  Reg --> Page["apps/.../views/X.page.tsx"]
  Page --> Client[model-client / KTable]
  Client --> GQL["/graphql CRUD fields"]
```

There is **one** shell SPA (`internal/spa`). Pages under `apps/<name>/views/*.page.tsx` are discovered at build time and keyed as `{app}.{ViewName}`.

→ Writing pages: [React SPA](../guides/react-spa.md#view-registry)

## Worked map: hellospec

| File | Role in the flows above |
|------|-------------------------|
| `apps/hellospec/app.yaml` | Spec, `views:`, menus → engine Setup |
| `apps/hellospec/module.go` | `engine.New` + `module.Register` |
| `apps/hellospec/hooks.go` | App Before*/After* on the mutation path |
| `apps/hellospec/migrations/` | `greetings` model table |

## Related reference

- [Architecture](../guides/architecture.md) — 3+1 layers, API surfaces, CLI, databases and releases
- [Apps system](../guides/apps-system.md) · [Apps catalog](../apps/index.md) — package layout, install/upgrade, Host details
- [Go SDK](../guides/go-sdk.md) · [React SPA](../guides/react-spa.md) — app authoring contracts
- [Environment reference](environment.md) · [App checklist](app-checklist.md)
- [Auth](../guides/auth.md) · [ACL](../guides/acl.md) · [GraphQL](../guides/graphql.md) · [Capabilities](../guides/capabilities.md)
