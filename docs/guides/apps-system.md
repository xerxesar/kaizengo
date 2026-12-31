# Apps system

kaizengo is organized as a **platform kernel** plus **apps** (products):

- **Platform** (`internal/platform`, `internal/host/auth`) — shared features and extension points (time calendars, i18n, sessions, …). Drivers blank-import to register.
- **Apps** (`apps/*`) — loadable products that *use* the platform. Customize by forking an app, not by patching another (see [Platform APIs](platform-apis.md)).

This guide covers app structure, lifecycle, Host wiring, install/upgrade, and uninstall. For the catalog of bundled apps, see **[Apps catalog](../apps/index.md)**.

## Concepts

| Piece | Role |
|-------|------|
| `internal/platform` | Kernel APIs + drivers |
| `internal/host/auth` | Session cookie / Bearer principal middleware |
| `apps/<name>` | A loadable app package (`app.yaml` + `module.go` + optional `views/`) |
| `internal/host/module` | Manifest, registry, `Host`, nav, GraphQL registry |
| `apps/apps.go` | Blank-imports bundled apps so `init()` runs |
| `home` | SPA shell + login gate + protected `/graphql` and `/api/apps` |
| `appman` | App manager — install / upgrade bundled apps, runs migrations |
| `identity` | Users, org structure, memberships |
| `auth` | Login, sessions, `/auth/*`, `me` query |
| `permissions` | RBAC service + Identity Access UI (`exports.menus`); guards engine CRUD — see [ACL system](acl.md) |
| `settings` | Locale, default calendar, shell title, default theme/menu mode, AI settings, keymap |
| `preferences` | Per-user language, app menu mode, and theme preferences (fallback: settings app defaults) |

Every app has an **`app.yaml`** manifest (name, title, summary, optional icon, color, categories, depends, nav, locales, models). Most apps run through `internal/runtime/engine`; apps such as `auth`, `forms`, `website`, `mines`, `home`, `identity`, `automation`, `duties`, `calendar`, and `appman` add custom `Setup`/`Mount` code for services, hooks, HTTP routes, or public screens.

```text
apps/<name>/
  app.yaml       # required — declarative manifest (icon: Lucide name or PNG/SVG path)
  module.go      # engine.New(...) or custom App
  models/        # optional — per-model spec.yaml + hooks
  views/         # optional UI — <Name>.page.tsx pages
  lib/           # optional shared TS for views
```

## Lifecycle

1. Blank import → `init()` → `module.Register(&App{})`
2. `module.Load` resolves dependencies (`Depends`)
3. **Setup** (all apps, dep order): provide services, register nav, register GraphQL fields
4. **OnStart** hooks run after all Setup phases
5. **Mount** (all apps, dep order): HTTP routes, static assets

```go
type App interface {
	Manifest() module.Manifest
	Setup(host *module.Host) error
	Mount(host *module.Host) error
}
```

## Host bag

```go
host.Provide("my.service", svc)
host.Lookup("my.service")

host.RegisterNav(module.NavEntry{
	ID: "notes", TitleKey: "nav.notes", Route: "notes",
})
// TitleKey resolves via i18n when serving GET /api/apps (auth required).

host.GQL.RegisterQuery("…", &graphql.Field{…})
host.GQL.RegisterMutation("…", &graphql.Field{…})
```

`Provide` / `Lookup` is in-process only. Cross-process capability providers use go-plugin + gRPC ([external Go apps](grpc-plugins.md)).

## Shell injection

The core SPA (after login):

1. `GET /api/apps` → nav catalog (requires session; see [Auth](auth.md))
2. On route change → `ViewHost` resolves menu metadata → `apps/<app>/views/<View>.page.tsx` or dynamic `ModelRecordPage`

All views compile into the single central SPA at `internal/spa`. See [React SPA](react-spa.md).

## Creating an app without touching core

1. Add `apps/myapp` (or use `kaizengo new-app`)
2. Blank-import in `apps/apps.go`
3. Add views under `apps/myapp/views/` (one `*.page.tsx` per menu `view:` that uses `path:` in `app.yaml`)
4. Register GraphQL and nav on `host` in your `Setup` (shell routes are platform-owned in `internal/runtime/shell`)
5. Locales load automatically from `apps/myapp/locale/*.po`; use `i18n.T` / `i18n.Error` from `kaizengo/internal/platform/i18n`

For new modules, prefer SDK helpers:

```go
app.MustLoadLocales("myapp")
app.RegisterNavFromSpec(host, "myapp", spec)
```

See the [CLI guide](cli.md) and [App checklist](../reference/app-checklist.md).

## Enable / disable / install

Compiled-in apps appear in **App Manager**. Only **installed** apps are Setup/Mounted (nav, GraphQL, migrations).

Most bundled product apps (`home`, `identity`, `auth`, `permissions`, `appman`, `settings`, `automation`, `duties`, `calendar`, `procure`, `inventory`, `billing`, `forms`, `website`, `mines`, `maps`, `ai`) set `autoInstall: true` and load on first boot. Opt-in samples/addons (`hellospec`, `typesense`, `audit`) require installation or `KaizenGo_APPS`. `apps/status` is not compiled in until wired into `apps/apps.go`.

```bash
# Dev override: load exactly this list (still compiled in)
KaizenGo_APPS=home,identity,auth,permissions,appman,hellospec ./bin/server
```

Install from the App Manager UI (or GraphQL `installApp`). That creates the app schema on **this** database and stamps `kaizengo.installed_apps`. The version string is the label compiled into the running binary (`module.go`), not a platform release. Which binary serves the database is the release id on the catalog entry — see [Databases and releases](architecture.md#databases-and-releases).

Platform start applies any `apps/<name>/migrations/*.sql` still pending and stamps the label when the upgrade is clean. The stamp is bookkeeping for code already running, not a code switch.

If the domain tip and the new code both changed the same path, the stamp stays put. Open the app in App Manager and choose per path (keep the tip, or take the new code). `upgradeApp` finishes that blocked app: pass `resolutions` (`[{"path","side"}]` with `ours`/`tip` or `theirs`/`code`), `force` (take code on every path), or `acceptDrift` (keep a migration file whose bytes changed after it was applied). A data-migration gate finishes on that same app page. A clean version bump does not need `upgradeApp`.

Empty `KaizenGo_APPS` / `*` does not mean “every compiled app” — it means installed + auto-install.

### Uninstalling an app

There is no live uninstall for a compiled app in a running process; removal is a code change plus restart, and boot cleanup is systematic for **every** compiled app (platform, sample, and product alike):

1. Update every dependent's `depends:` first (a rename such as `approval` → `duties` must repoint dependents), then remove `apps/<name>/` and its blank import in `apps/apps.go`, rebuild, and restart.
2. On boot, `Manager.Wanted` drops the `installed_apps` row once the app is no longer present **and** compiled-in, and `Domains.LoadAll` skips any stored tip whose history shows compiled origin (a `compiled`/`baseline` revision or legacy base layer) — even if the tip was later customized. Such orphans are never re-mounted as dynamic duplicates (no nav, GraphQL, or models), their seeded ACL entries are disabled best-effort, and boot logs `skipping stored tip for removed compiled app`. Genuine dynamic apps (history has only `graphql`/`restore`/`plugin:` revisions) still mount normally.
3. Optional tombstone: `domain delete <app>` soft-clears the tip so it also leaves `domain list` / `platformDomains`. Revision history is append-only and kept either way.

Data is retained by design (same rule as domain delete): the app schema and its tables stay in place; dropping a schema is a separate, manual, destructive step. Core apps (`home`, `identity`, `auth`, `permissions`, …) behave the same once dependents are repointed — removing one while dependents still declare it fails boot loudly at dependency resolution instead of resurrecting a ghost app. Subset boots (`KaizenGo_APPS=…`) never trigger orphan cleanup because the module registry still contains the app.

## Glossary

| Term | Meaning |
|---|---|
| **Capability** | Named contract an app `provides` and another `uses` (`identity.users`, `workflow.engine`); validated at startup |
| **Extension point** | Named lifecycle hook (`model.<app>.<model>.beforeCreate`, `model.*.*.afterCreate`, `platform.search.query`) with ordered handlers |
| **Addon** | Opt-in app that extends other apps through extension points/exports (for example `typesense`, `audit`) |
| **Provider** | App or external plugin that supplies a capability or out-of-process handlers |
