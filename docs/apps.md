# Apps system

kaizengo is organized as a **platform kernel** plus **apps** (products):

- **Platform** (`internal/platform`, `internal/host/auth`) — shared features and extension points (time calendars, i18n, sessions, …). Drivers blank-import to register.
- **Apps** (`apps/*`) — loadable products that *use* the platform. Customize by forking an app, not by patching another app (see [Platform APIs](development/platform.md)).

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
| `settings` | Locale, default calendar, shell title |

Compiled-in apps (see `apps/apps.go`) include **home**, **auth**, **identity**, **permissions**, **appman**, **settings**, **hellospec**, **typesense**, **audit**, **automation**, **task**, **procure**, **inventory**, **maps**, **mines**, and **billing**. The workflow testbed (**automation**, **task**, **procure**, **inventory**, **billing**) auto-installs, and the purchase flow is `workflows:` in `apps/procure/app.yaml` using a `task` step from the **task** app. **mines** is the mining exploration surface (surveys, samples, boreholes) with an exploration map (`kind: map`, first layer boreholes) and an empty placeholder Excavation menu. Additional sample trees such as `apps/status` may exist in the repo without a blank import until you wire them in. See [auth.md](auth.md) for identity and permissions.
For the module convention, see [Go SDK](internals/go-sdk.md).

Every app has an **`app.yaml`** manifest (name, depends, nav, locales, models). Apps using **`internal/runtime/engine`** (`hellospec`, `status`, `identity`, `auth`) are spec-driven; others load the spec for manifest/nav and keep custom `Setup` code.

```text
apps/<name>/
  app.yaml       # required — declarative manifest
  module.go      # engine.New(...) or custom App
  models/        # optional — per-model spec.yaml + hooks
  views/         # optional UI — <Name>.page.tsx pages
  lib/           # optional shared TS for views
```

## Lifecycle

1. Blank import → `init()` → `module.Register(&App{})`
2. `module.Load` resolves dependencies (`Depends`)
3. **Setup** (all apps, dep order): provide services, register nav, register GraphQL fields
4. **Mount** (all apps, dep order): HTTP routes, static assets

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

`Provide` / `Lookup` is in-process only. Cross-process capability providers are planned via go-plugin + gRPC ([grpc-plugins.md](grpc-plugins.md)).

## Shell injection

The core SPA (after login):

1. `GET /api/apps` → nav catalog (requires session; see [auth.md](auth.md))
2. On route change → `ViewHost` resolves menu metadata → `apps/<app>/views/<View>.page.tsx` or dynamic `ModelRecordPage`

All views compile into the single central SPA at `internal/spa`. See [React SPA](internals/react-spa.md).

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

## Enable / disable / install

Compiled-in apps appear in **App Manager**. Only **installed** apps are Setup/Mounted (nav, GraphQL, migrations).

Platform apps (`home`, `identity`, `auth`, `permissions`, `appman`, `settings`) set `autoInstall: true` and load on first boot.

```bash
# Dev override: load exactly this list (still compiled in)
KaizenGo_APPS=home,identity,auth,permissions,appman,hellospec ./bin/server
```

Install from the App Manager UI (or GraphQL `installApp`). That creates the app schema on **this** database and stamps `kaizengo.installed_apps`. The version string is the label compiled into the running binary (`module.go`), not a platform release. Which binary serves the database is the release id on the catalog entry — see [Databases and releases](architecture.md#databases-and-releases).

Platform start applies any `apps/<name>/migrations/*.sql` still pending and stamps the label when the upgrade is clean. The stamp is bookkeeping for code already running, not a code switch.

If the domain tip and the new code both changed the same path, the stamp stays put. Open the app in App Manager and choose per path (keep the tip, or take the new code). `upgradeApp` finishes that blocked app: pass `resolutions` (`[{"path","side"}]` with `ours`/`tip` or `theirs`/`code`), `force` (take code on every path), or `acceptDrift` (keep a migration file whose bytes changed after it was applied). A data-migration gate finishes on that same app page. A clean version bump does not need `upgradeApp`.

Empty `KaizenGo_APPS` / `*` no longer means “every compiled app” — it means installed + auto-install.

**maps** is a headless (`spa: false`) global attachment store for maps: `maps.attachment` rows are keyed by `mapKey` and hold imported image overlays or normalized point-set layers shared across map views.
