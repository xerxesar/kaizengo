# Internals

How KaizenGo’s host and SDKs are structured and how data moves through the process. Trees, lifecycles, and data-flow maps for the host. Full lifecycle map: [Lifecycles](../lifecycles.md).

SDK usage recipes: [Go SDK](go-sdk.md) · [React SPA](react-spa.md). Day-to-day workflow: [Development](../development/index.md).

## Guides

| Doc | What it covers |
|-----|----------------|
| [This page](index.md) | Layer map, project tree, boot & load lifecycle, mutation & UI data flows |
| [Go SDK](go-sdk.md) | Engine, hooks runtime, extension dispatch, package map |
| [React SPA](react-spa.md) | View registry, Vite aliases, `useKQuery` / K* ↔ GraphQL naming |
| `AGENTS.md` | AI agent conventions + `.cursor/rules/` (repo root, not a site page) |

## Layer map

The product-level model (3+1 layers, GraphQL vs gRPC, CLI) is in [Architecture](../architecture.md). This section maps it onto packages.

```text
cmd/server          → process entry, Host, Load, HTTP listen
internal/module     → App interface, registry, Host bag, GraphQL registry
internal/engine     → app.yaml → CRUD, GQL, hooks, install manager, domain tip revisions, platform meta GQL
internal/shell      → CLI grammar behind platformShell (web terminal, palette, native kaizen)
internal/plugin     → go-plugin host: external Go apps (domain, hooks, handlers, host services)
internal/extension  → global lifecycle handlers, exports/extends
internal/app        → schema migrator, install store, nav helpers
internal/platform   → i18n, time, config, postgres, search
internal/auth       → session middleware / principal
packages/sdk-go     → appspec, acl, i18n, views, codegen, plugin (portable contracts + plugin SDK)
apps/core/spa       → React Vite SPA shell + shared UI (@/lib, @/k, @/components)
apps/<name>         → app.yaml + module.go + views + migrations
```

| Layer | Owns | Must not own |
|-------|------|--------------|
| `internal/` | Kernel, engine, lifecycle, middleware | Per-app business rules |
| `packages/sdk-go` | Spec/ACL/i18n contracts for apps | Host wiring / process kernel |
| `apps/core/spa` | Shared React UI + GraphQL clients | Product-only screens |
| `apps/` | Spec, hooks, views, migrations | Platform kernel forks |

→ Calling these from app code: [Development](../development/index.md)

## Project tree

```text
kaizengo/
  cmd/
    server/           # HTTP process: Host, Postgres, auth middleware, Load
    kaizengo/         # dev CLI: new-app, gen-types (codegen + .pot)
    kaizen/           # runtime CLI: GraphQL client for platformShell
  internal/
    module/           # Register, Host, Load, GQL registry, nav
    engine/           # Options/New, SetupEvents, modelService, Manager, Domains
    shell/            # CLI grammar + executor (platformShell)
    plugin/           # go-plugin host, gRPC broker services
    app/              # locales, installed-apps store, nav helpers
    extension/        # Register / Run / ApplyExports|Extends
    gql/              # RequireAction / RequirePrincipal
    auth/             # session cookie → Principal
    platform/         # postgres, i18n, time, search, config, drivers
  packages/
    sdk-go/
      appspec/        # YAML load + validate
      acl/            # evaluate / match / Authorizer
      i18n/           # facade over platform catalogs
      views/          # menu/view DTOs
      codegen/        # kaizengo helpers
      plugin/         # external Go app SDK (Serve, Host client, proto)
  apps/
    apps.go           # blank-imports every bundled app
    core/spa/         # React Vite SPA: components/, lib/, pages/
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

→ Writing a one-liner app: [Development → Go](go-sdk.md)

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

There is no event store: records are written directly to the app's Postgres tables. Plugin hooks are extension handlers that call the plugin over gRPC ([gRPC plugins](../grpc-plugins.md)).

ACL for model CRUD is enforced inside `modelService` (`packages/sdk-go/acl` via the `permissions` host service). Details: [Go host](go-sdk.md) · [ACL](../acl.md).

→ Authoring hooks: [Development → Go → lifecycle hooks](go-sdk.md#lifecycle-hooks)

## Spec → runtime (engine Setup)

`engine.New` returns a `module.App`. During `Setup` it:

1. Loads the appspec (`apps/<name>/app.yaml`), ensures a tip revision from code when needed, and mounts the tip snapshot (`Domains.resolveCompiled`; legacy overlays still merge)
2. Loads `.po` catalogs and registers shell nav
3. Opens the shared Postgres pool and applies migrations (`SetupEvents` — legacy name, no event store); tip additions get additive DDL (force drops only with `--force`)
4. Registers CRUD GraphQL + `{app}Views` / `{app}Menus`, remembering which root fields came from the spec (`App.ownedQueries` / `ownedMutations`)
5. Provides the model registry on the host (`ModelsKey(appName)`)

Dynamic apps run the same Setup with an empty tip until the first apply, then generated DDL for every model. Applying a tip later calls `App.remount`: the spec-owned fields are swapped, model services are replaced inside the same `ModelRegistry`, and `Options.Setup`/`Mount` are not re-run. See [Architecture → One domain pipeline](../architecture.md#one-domain-pipeline-tip-revisions-git-like).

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

There is **one** shell SPA (`apps/core/spa`). Pages under `apps/<name>/views/*.page.tsx` are discovered at build time and keyed as `{app}.{ViewName}`.

→ Writing pages: [React SPA](react-spa.md#view-registry)

## Worked map: hellospec

| File | Role in the flows above |
|------|-------------------------|
| `apps/hellospec/app.yaml` | Spec, `views:`, menus → engine Setup |
| `apps/hellospec/module.go` | `engine.New` + `module.Register` |
| `apps/hellospec/hooks.go` | App Before*/After* on the mutation path |
| `apps/hellospec/migrations/` | `greetings` model table |

## Related reference

- [Platform](../platform.md) — apps, auth, ACL, GraphQL, CLI
- [Apps system](../apps.md) — install / upgrade / Host details
- [Auth](../auth.md) · [ACL](../acl.md) · [GraphQL](../graphql.md) · [Capabilities](../capabilities.md)
