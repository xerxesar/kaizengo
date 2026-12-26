# KaizenGo internals

How KaizenGo's host and SDKs are structured and how data moves through the process. This is the plain-language explanation of the internals (layer map, lifecycles, data-flow maps for the host). Full lifecycle map: [Lifecycles](../lifecycles.md).

## 1. The 3+1 backend layer model

| Layer | What it is | Where it lives |
|-------|------------|----------------|
| **1. Platform engine** | Runs the system and applies domain logic: CQRS queries/commands, model CRUD, hooks, ACL, install, search, and the domain-tip pipeline | `internal/runtime/engine`, `internal/host/module`, `internal/platform`, `internal/host/auth` |
| **2. Domain definition** | Spec-driven definitions: entities (models), fields, queries, commands, policies, menus | `apps/<name>/app.yaml` (+ `models/*/spec.yaml`, `security.yaml`), parsed by `internal/domain/appspec` |
| **+1 Dynamic domain** | The same domain definition, as git-like **tip revisions** applied at runtime | `kaizengo.domain_revisions`, applied through GraphQL or gRPC |
| **3. Business data** | Records managed through commands/queries | Postgres tables in the app schema, read/written only through the engine |

The +1 dynamic layer is the key idea: **every app's domain is a "tip revision"** — a full effective document (`internal/runtime/engine/domains.go`), analogous to a git commit. Compiled-in apps get their first tip seeded from code; dynamic apps start empty and get their tip applied at runtime.

### One pipeline, two seeding paths
- **Compiled apps:** first tip comes from `app.yaml` (source `compiled`); runtime `apply`/`set`/`remove` append tips.
- **Dynamic apps:** domain is empty until the first runtime domain is applied.

Both then go through the same **tip-revision** pipeline (git-like): mount → apply → soft/force DDL → data-migrate → policies.

## 2. API surfaces (GraphQL vs gRPC)

- **GraphQL (`/graphql`)** — used by the React SPA, in-web CLI, native CLI, and external non-Go tools. Carries business data (CQRS fields), domain definition (`platform*` meta fields), catalog, and shell.
- **gRPC (hashicorp/go-plugin)** — used only by **external Go apps**. Carries domain definitions, Go hooks, query/command handlers, and platform services those hooks call (auth, ACL/policies, records).

Rule: **everything except Go hooks/handlers must be possible through GraphQL**, so the CLI and non-Go tooling are first-class. gRPC exists because Go code has to run somewhere; the browser and CLI never use it.

## 3. Boot and load lifecycle

`cmd/server/main.go` wires it up:
1. Blank-import `kaizengo/apps` so every bundled app's `init()` runs `module.Register`.
2. Create `module.Host` (router, service bag, GraphQL registry).
3. Connect Postgres and attach it to the host.
4. Install session middleware (looks up `auth` at request time).
5. Resolve wanted apps (`KaizenGo_APPS` env or installed + `autoInstall`).
6. `module.Load`: capability check → Setup (dependency order) → OnStart hooks → Mount (dependency order).

`module.App` contract:
```go
type App interface {
    Manifest() Manifest
    Setup(host *Host) error
    Mount(host *Host) error
}
```
`Load` validates `provides`/`uses`, applies cross-app `exports`/`extends`, then runs **all** Setups, then OnStart hooks, then all Mounts.

## 4. Host bag and package map

Apps share services through `Provide`/`Lookup` — no cross-package imports for runtime wiring:
```go
host.Provide("my.service", svc)
raw, ok := host.Lookup("my.service")
host.GQL.RegisterQuery("myField", &graphql.Field{...})
host.RegisterNav(module.NavEntry{ID: "demo", Route: "demo"})
```

Layer map (package ownership):
- `cmd/server` → process entry, Host, Load, HTTP listen
- `internal/host/module` → App interface, registry, Host bag, GraphQL registry
- `internal/runtime/engine` → app.yaml → CRUD, GQL, hooks, install manager, domain tip revisions, platform meta GQL
- `internal/runtime/shell` → CLI grammar behind `platformShell` (web terminal, palette, native kaizen)
- `internal/plugin` → go-plugin host for external Go apps
- `internal/runtime/extension` → global lifecycle handlers, exports/extends
- `internal/runtime/install` → schema migrator, install store, nav helpers
- `internal/platform` → i18n, time, config, postgres, search
- `internal/host/auth` → session middleware / principal
- `internal/domain` → appspec, acl, views
- `internal/host/dbmanager` → DB bootstrap
- `internal/spa` → React Vite SPA shell + shared UI (`@/lib`, `@/k`, `@/components`)
- `apps/<name>` → app.yaml + module.go + views + migrations

Rule: `internal/` owns the kernel/lifecycle/middleware; per-app business rules live in `apps/`.

## 5. Mutation data flow (no event store)

When GraphQL calls `createHellospecGreeting` or any engine model mutation:

```
normalize fields
  → app Before* hooks
  → extension Before* hooks (incl. gRPC plugin hooks)
  → appspec validate
  → SQL insert/update
  → app After* hooks
  → extension After* hooks
  → search index sync
```

There is **no event store** — records are written directly to the app's Postgres tables. Plugin hooks are extension handlers that call the plugin over gRPC. ACL for model CRUD is enforced inside `modelService` (`internal/domain/acl` via the `permissions` host service).

## 6. Spec → runtime (engine Setup)

`engine.New` returns a `module.App`. During `Setup` it:
1. Loads the appspec (`app.yaml`), ensures a tip revision from code when needed, mounts the tip snapshot (`Domains.resolveCompiled`; legacy overlays still merge).
2. Loads `.po` catalogs and registers shell nav.
3. Opens the shared Postgres pool and applies migrations (`SetupEvents` — legacy name, no event store); tip additions get additive DDL (force drops only with `--force`).
4. Registers CRUD GraphQL + `{app}Views` / `{app}Menus`, remembering which root fields came from the spec (`App.ownedQueries` / `ownedMutations`).
5. Provides the model registry on the host (`ModelsKey(appName)`).

Dynamic apps run the same Setup with an empty tip until the first apply, then generated DDL for every model. Applying a tip later calls `App.remount`: spec-owned fields are swapped, model services are replaced inside the same `ModelRegistry`, and `Options.Setup`/`Mount` are **not** re-run.

## 7. Frontend data flow

```
{app}Menus GraphQL → core shell → resolve app.ViewName
  → Vite import.meta.glob registry
  → apps/.../views/X.page.tsx
  → model-client / KTable
  → /graphql CRUD fields
```

There is **one** shell SPA (`internal/spa`). Pages under `apps/<name>/views/*.page.tsx` are discovered at build time and keyed as `{app}.{ViewName}`.

## 8. Domain tip revisions (the +1 layer)

`kaizengo.domain_revisions` is append-only: `(app, revision)` with the full document, `source` (`compiled`, `graphql`, `rebase`, `baseline`, `plugin:<name>`, `revert:<n>`, `restore`), and the computed change list. `baseline` is the code snapshot a clean rebase merged against. It is not a tip.

| Operation | Effect |
|-----------|---------|
| Apply / add-* / set-* / remove-* | New tip revision (full snapshot) |
| Revert to *n* | New tip equal to the document at *n* (history stays append-only) |
| Delete | Soft-clear tip: compiled remounts code; dynamic unmounts (data + history kept) |
| Export | YAML bundle (`kind: kaizengo.domains/v1`) with each runtime tip |
| Import | Each bundle entry validated, then applied as a new tip (source `restore`) |

**Boot** (`engine.NewDomains` provided before `module.Load`): each compiled app's `Setup` ensures a tip exists from code when needed, then mounts the tip document; `Domains.LoadAll` mounts apps that only have stored tips. If code `app.yaml` changed under a tip that already has runtime edits, the engine runs a **three-way merge** (ancestor = last code snapshot, ours = current tip, theirs = new code). The ancestor is a `source=compiled` tip, a `source=baseline` row from the previous clean rebase, or a legacy base layer. A `source=rebase` or `source=graphql` tip is not the ancestor. Untouched paths auto-take code; only paths both sides changed become conflicts. Clean → append tip `source=rebase`, record the accepted code as `source=baseline` (not a tip), and mount. Platform start stamps the manifest version when that merge is clean. Conflicts → **keep the old tip mounted**, stash incoming code as pending, set `rebaseStatus=conflict`. A conflict, migration-file drift, or a data-migrate gate leaves the stamp until an admin resolves it on the app's page in App Manager (`resolutions` per path), or via `domain rebase <app>` / `--force` (code wins every conflict).

**Apply** (`platformApplyDomain`): takes the complete effective document and stores it as the next tip. Compiled-origin entities may be overridden. Soft vs `--force`: default side effects stay additive (omit a field/index/relation from the tip and GraphQL, but keep Postgres columns/indexes/junctions); `force: true` / `--force` drops removed objects when safe.

**Hot mount:** the spec-driven surface of a mounted app is swapped in place; on failure the previous surface is restored. Go code (`Options.Setup`/`Mount`, hooks, handlers) is not re-run.

**DDL:** soft apply uses `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` only. Force: explicit `DROP INDEX` / `DROP TABLE` junction / `DROP COLUMN`. Compiled apps keep migrations for code tables; the engine still creates indexes and junction tables for the tip.

**Data migrate:** tip changes that add/remove/retype stored fields require `--migrate-pre=SQL`, `--migrate=SQL` (post), `--migrate-go <name>` (compiled `RegisterDomainMigration`), or `--no-migrate`. Order: migrate-pre → additive DDL → migrate-post / Go → force drops. `set-field --name` defaults to a pre `RENAME COLUMN`. View-only tip edits skip this gate.

**Policies:** tip policy entries are applied on mount; entries a new revision no longer declares are disabled.

## 9. External Go apps (gRPC)

An external app is a separate Go binary served with hashicorp/go-plugin. At boot the host launches each binary listed in `KaizenGo_PLUGINS`, and the plugin:
1. **Describes itself** — name, version, optional domain document, hook bindings, handler names.
2. **Provides domain definitions** — applied through the same domain pipeline (source `plugin:<name>`).
3. **Registers Go hooks** — bound as extension handlers on model points (`model.<app>.<model>.beforeCreate`, …), for its own apps or any other app.
4. **Implements handlers** — queries/commands declared without `list`/`create`/… shorthand.
5. **Calls platform services** from hooks through the host broker: `Authorize` (ACL/policy evaluation), `Principal`, record `Get`/`List`/`Create`/`Update`/`Delete`, and domain `Apply`/`Get`.

A plugin that fails to start or apply its domains is recorded with its error in `platformPlugins` and does not stop the platform. Plugin hooks and handlers are unbound and the processes are killed when the platform shuts down (including database switches).

## 10. CLI grammar (server-side, shared)

The command grammar is implemented once on the server (`internal/runtime/shell`) and exposed through `platformShell(line)`. Every client — web terminal, command palette, native `kaizen` binary — sends lines and prints the result. Each command maps to GraphQL operations executed against the live schema with the caller's session, so ACL is enforced exactly as for the SPA.

Commands: `help`, `whoami`, `apps`, `ls`, `describe`, `query`, `run`, `domain list/show/history/conflicts/rebase/apply/diff/revert/delete/export/import`, `plugins`, `workflow runs/show/notifications/approve`, `job runs/show/run`, `gql <document>`.

## 11. Workflow runs

Workflow runs live in the platform (`kaizengo.workflow_*`). A step calls a command or query by `app.name` through the same in-process path as GraphQL. The flow itself is `workflows:` on the owning app. `apps/automation` is the Automation surface for runs and the workflow editor; `apps/task` owns task steps and kinds (approval, quality control, review, query, contact, report), task requests, escalation, triggers, and lifecycle gates (a model cannot leave a guarded status while a task is pending or required). Jobs are `jobs:` on the owning app; a schedule that passes while the process is down is a failed run and is not executed late. Sample processes (`procure`, `inventory`, `billing`) are compiled apps, not dynamic domains.

---

**Bottom line:** KaizenGo is a spec-driven platform where domain definitions are captured as git-like tip revisions, mounted hot, and applied with additive DDL by default; data lives only in Postgres written through the engine; clients reach everything except Go hooks/handlers via GraphQL, and Go-only capabilities go through a gRPC plugin lane.