# Lifecycles

KaizenGo runs as a server with a platform engine, a spec-driven app layer, runtime domain revisions, durable workflows, and optional external Go plugins. This page maps the lifecycle stages: **server** boot/shutdown, the **platform engine**, **apps**, **domains and mutations**, **workflows**, and **plugins**. The React SPA and in-web CLI only speak GraphQL; they participate in the server lifecycle, not in it.

## Server lifecycle

### Boot

1. **Prerequisites** — Go 1.26+ (see `go.mod`), Node.js 20+, npm — see [Installation](../getting-started/installation.md).
2. **Build** — `make build`: generate types/locale (`kaizengo gen-types`), build the React shell with all `apps/*/views/*.page.tsx`, compile `./cmd/server` → `bin/server`.
3. **CLI** — `make cli` to get the native `kaizen` binary (`bin/kaizengo`).
4. **Verify** — start `./bin/server` and confirm the shell is reachable.

### Start

- Select which apps load via `KaizenGo_APPS=home,identity,auth,permissions,appman ./bin/server`. An empty value selects the installed apps plus every `autoInstall` app (`home`, `identity`, `auth`, `permissions`, `appman`, `settings`, `automation`, `duty`, `procure`, `inventory`, `billing`, `forms`, `website`, `mines`, `maps`, `ai`). Always include at least `home`, `identity`, and `auth` for a usable shell with login (add `permissions` for RBAC-gated fields).
- The engine creates its domain store before loading apps (`engine.NewDomains`), then for each app runs `Setup` (seed a tip from code where needed, mount the tip document) and mounts the spec-driven surface. On mount failure the previous surface is restored; Go code (`Options.Setup`/`Mount`, hooks, handlers) is not re-run.
- Loaded apps register their GraphQL resolvers, ACLs, menus, and per-model hooks/handlers, and the shell becomes available to the clients.
- Launch external Go plugins listed in `KaizenGo_PLUGINS`. A plugin that fails to start or apply its domains is recorded (via `platformPlugins`) and does not stop the platform.

### Shutdown

- Run the registered `OnStop` shutdown hooks in order (registered through `Host.OnStop`).
- Kill plugin processes, including when the database is switched.
- Plugins are never left running after shutdown.

```mermaid
flowchart LR
  Boot[Boot: prerequisites, build, CLI, verify] --> Start[Start: load apps, engine.NewDomains, Setup, mount, launch plugins]
  Start --> Shutdown[Shutdown: OnStop hooks, kill plugins, stop processes]
```

## Platform engine lifecycle

The platform engine is the single shared runtime (`internal/runtime/engine`, `internal/host/module`, `internal/platform`, `internal/host/auth`):

| Layer | Responsibility | Where it lives |
|-------|----------------|----------------|
| 1. Platform engine | Runs the system: CQRS queries/commands, model CRUD, hooks, ACL, install, search | `internal/runtime/engine`, `internal/host/module`, `internal/platform`, `internal/host/auth` |
| 2. Domain definition | Spec-driven entities, fields, queries, commands, policies, menus | `apps/<name>/app.yaml` (+ `models/*/spec.yaml`, `security.yaml`) via `internal/domain/appspec` |
| +1. Dynamic domain | The same domain definition as a tip revision, applied at runtime | `kaizengo.domain_revisions` |
| 3. Business data | Records managed through commands and queries | Postgres rows per app schema |

The engine exposes the platform API (`/graphql`): GraphQL business data and domain meta, `platform*` meta fields, the catalog, the shell, and loaded plugins. gRPC is used only by external Go apps.

```mermaid
flowchart TB
  Engine[1. Platform engine<br/>CQRS, CRUD, hooks, ACL, install, search]
  Domain[2. Domain definition<br/>app.yaml → appspec]
  Dynamic[+1. Dynamic domain<br/>kaizengo.domain_revisions]
  Data[3. Business data<br/>Postgres rows]
  Engine --> Domain
  Domain --> Dynamic
  Dynamic --> Data
```

## App lifecycle

An app is a namespace (`hellospec`, `crm`, …) that groups models, queries, commands, policies, and their schema.

```text
apps/<name>/
  app.yaml       # models, menus, locales
  module.go      # engine.New(...) — one-liner for spec apps
  models/        # optional per-model spec.yaml + hooks
  views/         # <Name>.page.tsx in the core shell
  migrations/    # Postgres tables for the app's models
```

Compiled-in spec apps are registered by blank-importing the app and calling `module.Register`. Dynamic apps get their domain document applied at runtime through the domain API and hot-mounted. Both apps share one pipeline — only how the first tip is seeded differs.

Each loaded app carries its own lifecycle hooks:

- `OnStart(fn)` — a startup hook run after all app `Setup` phases (registered via `Host.OnStart`).
- `OnStop(fn)` — a graceful shutdown hook (registered via `Host.OnStop`).

`OnStart`/`OnStop` are collected into `Host.startup` / `Host.shutdown` and run in order at server boot and shutdown.

## Domain lifecycle

Every app's domain is the **tip revision** — a full effective document (git-commit analogy). The domain pipeline:

- **Boot.** `engine.NewDomains` runs before `module.Load`. Compiled apps seed a tip from code; dynamic apps have no stored tips until the first runtime domain is applied.
- **Apply.** `platformApplyDomain` stores a complete effective document as the next tip and hot-mounts the spec-driven surface. DDL is additive by default; `force` drops removed columns/indexes/junctions.
- **Soft vs `--force`.** Default changes are additive — omit a field/index/relation from the tip (GraphQL drops it, Postgres keeps the column/index). With `force: true` / `--force`, removed objects are `DROP`ped when safe and type rewrites are allowed in the changelog with columns dropped/recreated.
- **Data migrate.** Tip changes that add/remove/retype stored fields require a migration gate (`--migrate-pre=SQL`, `--migrate=SQL`, `--migrate-go <name>`, or `--no-migrate`), ordered migrate-pre → additive DDL → migrate-post / Go → force drops. View-only tip edits skip this gate.
- **Policies.** Tip policy entries are applied on mount; entries a new revision no longer declares are disabled.

```mermaid
flowchart TD
  Boot[Boot: NewDomains before Load<br/>seed tip from code (compiled) or empty (dynamic)]
  Apply[Apply: platformApplyDomain stores + hot-mounts tip]
  Rebase[Rebase: three-way merge conflict paths]
  Conflict[Conflict: keep old tip, rebaseStatus=conflict]
  Revert[Revert: append tip equal to revision n]
  Delete[Delete: soft-clear tip, data kept]
  Boot --> Apply --> Rebase --> Conflict
  Revert -.-> Apply
  Delete -.-> Apply
```

### Conflicts and revisions

If code changed under a tip that already has runtime edits, the engine runs a **three-way merge** (ancestor = last code snapshot, ours = current tip, theirs = new code): untouched paths auto-take code, and only paths both sides changed become conflicts. The ancestor is a compiled tip or the `baseline` row stored at the previous clean rebase, not the rebase tip itself. Conflicts keep the old tip mounted and set `rebaseStatus=conflict`. Platform start stamps the new version when the merge is clean. A conflict, migration drift, or a data-migrate gate leaves the stamp until an admin resolves it on the app's page in App Manager, or via `domain rebase <app>` / `--force` (code wins every conflict). Data-migration gates return structured `migrateHints` + `proposedSpec` for the app page in App Manager. Reverting any prior revision stays available.

That stamp is the app's label on this database. It does not choose the binary. A hosted customer who has not accepted a new release stays on the previous process; see [Databases and releases](architecture.md#databases-and-releases).

`kaizengo.domain_revisions` is append-only: `(app, revision)` with the full document, `source` (`compiled`, `graphql`, `rebase`, `baseline`, `plugin:<name>`, `revert:<n>`, `restore`), and the computed change list. `baseline` is the code snapshot a clean rebase merged against. It is not a tip. New writes use layer label `revision` (legacy rows may still say `base` / `overlay`).

| Operation | Effect |
|-----------|--------|
| Apply / add-* / set-* / remove-* | New tip revision (full snapshot) |
| Revert to *n* | New tip equal to the document at *n* (history stays append-only) |
| Delete | Soft-clear tip: compiled remounts code; dynamic unmounts (data and history kept) |
| Export | YAML bundle (`kind: kaizengo.domains/v1`) with each runtime tip |
| Import | Each bundle entry is validated, then applied as a new tip (source `restore`) |

## Domain mutation lifecycle

Mutations validate, migrate, store, and hot-mount domain snapshots through the platform API, reachable from GraphQL and the shell:

| Operation | Effect |
|-----------|--------|
| `platformApplyDomain(spec, dryRun, force)` | Validate, migrate, store a tip snapshot, hot-mount (`force` drops removed DDL) |
| `platformRebaseDomain(app, force, dryRun, resolutions)` | Three-way merge tip onto pending/current code. `resolutions` is `[{path, side}]` (`ours`/`tip` or `theirs`/`code`). `force` takes code on every conflict path |
| `platformRevertDomain(app, revision, dryRun)` | Append a tip equal to that revision |
| `platformDeleteDomain(app, dryRun)` | Soft-clear tip: remount compiled from code, unmount dynamic (data and history kept) |
| `platformExportDomains(apps)` / `platformImportDomains(bundle, dryRun)` | Back up / restore tip snapshots |

The shell grammar lives on the server (`internal/runtime/shell`) and is exposed through `platformShell(line)`, so the React SPA, in-web CLI, and native `kaizen` binary share it. ACL is enforced per command exactly as for the SPA. Key commands: `help`, `whoami`, `apps`, `ls`, `describe`, `query`, `run`, `domain list` / `show <app> [--rev N]` / `history <app>`, `domain conflicts <app>` / `rebase <app> [--force]`, `domain apply` / `add-*` / `set-*` / `remove-*` / `diff`, `domain revert` / `delete` / `export` / `import`, `plugins`, `workflow runs` / `show` / `notifications` / `approve`, `job runs` / `show` / `run <app.name>`, `gql`. Values are coerced by the argument's GraphQL type (`count=3`, `done=true`, `tags=a,b`, JSON for input objects).

## Workflow lifecycle

Workflow runs live in the platform (`kaizengo.workflow_*`). A step calls a command or query by `app.name` through the same in-process path as GraphQL, on the host that owns that database. The flow itself is declared as `workflows:` on the owning app; `apps/automation` is the Automation surface for runs, and `apps/duties` owns duty steps, duty requests, duty kinds (approval, quality control, review, query, contact, report), escalation, and triggers. A `duty` workflow step references a named duty definition (`duty:`) or sets one inline (`name:`, `dutyKind:`, `escalation:`, `onRequest` / `onEscalate` / `onApprove` / `onReject`). Multiple duty steps may guard one transition; the engine lifecycle guard rejects leaving a guarded status while a request is pending or a required duty targeting that status is not approved. Sample processes compiled into apps are `procure` (draft → inprogress duty approval flow), `inventory`, and `billing` (not dynamic domains). The platform exposes `workflow runs` / `show` / `notifications` / `approve` both through GraphQL and the shell. The `duties` app provides named duty definitions (`duty`) with a `kind`, configurable escalation minutes/max/audience, child trigger actions (`notify` or start another `workflow`), pending/decided `duty_request` rows, and a background escalation ticker.

Jobs are `jobs:` on the owning app and occurrences in `kaizengo.job_run`. The scheduler is per database. A due time more than a minute late is stored as failed with `job failed to start on time, you can run it manually now` and is not executed. `job run <app.name>` starts a new run as the signed-in user. A workflow `trigger.schedule` starts that workflow from the scheduler. A `job` step with `persist: true` repeats until an assignee releases it.

```mermaid
flowchart LR
  Flow[Flow declared via workflows:<br/>on owning app]
  Step[Step calls command/query by app.name<br/>in-process path like GraphQL]
  Run[Run surface: apps/automation]
  Show[show / notifications / approve]
  Flow --> Step --> Run
  Run --> Show
```

## Plugin lifecycle (external Go apps)

An external app is a separate Go binary served with hashicorp/go-plugin. At boot the host launches each binary listed in `KaizenGo_PLUGINS` (one list for every database this process opens). A customer's plugins are meant to be pinned on that database and started only by the process for the release it has accepted ([Databases and releases](architecture.md#databases-and-releases)). The plugin lifecycle:

1. **Describe itself** — name, version, optional domain document, hook bindings, handler names.
2. **Provide domain definitions** — applied through the same domain pipeline (source `plugin:<name>`).
3. **Register Go hooks** — bound as extension handlers on model points (`model.<app>.<model>.beforeCreate`, …), for its own apps or any other app; the host calls the plugin over gRPC.
4. **Implement handlers** — queries/commands declared without `list`/`create`/… shorthand.
5. **Call platform services** from hooks through the host broker: `Authorize` (ACL/policy evaluation), `Principal`, record `Get`/`List`/`Create`/`Update`/`Delete`, and domain `Apply`/`Get`.

```mermaid
flowchart TD
  Boot[Boot: launch plugins from KaizenGo_PLUGINS]
  Desc[1. Describe itself]
  Domain[2. Provide domain definitions]
  Hooks[3. Register Go hooks]
  Handlers[4. Implement handlers]
  Services[5. Call platform services via host broker]
  Fail[Failure recorded in platformPlugins<br/>unbound + killed on shutdown]
  Boot --> Desc --> Domain --> Hooks --> Handlers --> Services
  Handlers -.-> Fail
```

A plugin that fails to start or apply its domains is recorded with its error in `platformPlugins` and does not stop the platform; its hooks and handlers are unbound and its process is killed when the platform shuts down (including database switches).

Details and the protobuf contract: [gRPC plugins](grpc-plugins.md).

## Related

- [Architecture](architecture.md)
- [Domain revisions and UI testing](domains-revisions.md)
- [Workflows and jobs](workflows-jobs.md)
- [Apps system](apps-system.md)

