# In-tree Go APIs

How to declare apps, register hooks, and use host contracts from app code.

**`internal/domain`** holds YAML types (`appspec`, `acl`, `views`). **`internal/runtime`**, **`internal/host`**, and **`internal/platform`** hold the running host. Translations use **`internal/platform/i18n`** directly.

Architecture, boot, and data flows: [Internals](../reference/internals.md). UI: [React SPA](react-spa.md). Day-to-day workflow: [Development workflow](../getting-started/dev-workflow.md). Workflows/jobs: [Workflows and jobs](workflows-jobs.md).

## Package map

### `internal/domain`

| Path | Purpose |
|------|---------|
| `appspec` | Load/validate YAML, capabilities, `MarshalDomain` |
| `acl` | ACL evaluator, Authorizer |
| `views` | Menu/view GQL DTOs |

### `internal/runtime` · `internal/host`

| Path | Purpose |
|------|---------|
| `runtime/engine` | App runtime, CRUD, GQL, domains, Manager |
| `runtime/install` | Installed apps, locale load, migrations |
| `runtime/extension` | Global lifecycle handlers |
| `runtime/gql` | Resolver ACL guards |
| `runtime/shell` | platformShell |
| `platform/storage` | Central S3/SeaweedFS file storage contract (`FromHost`, `Service`) |
| `host/module` | Host bag, Load, GQL registry |
| `host/auth` | Sessions |
| `host/dbmanager` | DB catalog / swap |

**Cycle rule:** `runtime/engine` may import `host/module`; `host/module` must not import `runtime/engine`.

`internal/dev/codegen` is used only from `cmd/kaizengo`.

## What you import

| Need | Import |
|------|--------|
| Spec types / load helpers | `kaizengo/internal/domain/appspec` |
| `i18n.T` / `i18n.Error` | `kaizengo/internal/platform/i18n` |
| ACL checks in custom GQL | `kaizengo/internal/domain/acl` + `kaizengo/internal/runtime/gql` |
| Spec-driven app | `kaizengo/internal/runtime/engine` + `kaizengo/internal/host/module` |
| S3/SeaweedFS file storage | `kaizengo/internal/platform/storage` (`storage.FromHost(host)`, see [Storage app](../apps/storage.md)) |
| Cross-app hooks | `kaizengo/internal/runtime/extension` |

UI lives in [React SPA](react-spa.md). Host boot and mutation pipeline: [Internals](../reference/internals.md).

App development is **spec-first**:

1. Declare the app in `app.yaml` (`internal/domain/appspec`)
2. Register a one-liner with `internal/runtime/engine`
3. Add views under `views/*.page.tsx` — GraphQL CRUD comes from the spec

Hand-written Go is only for rules YAML cannot express (hooks, custom HTTP, aggregates). Auth is a hybrid: `engine.New` plus `Setup` / `Mount` for `/auth/*`.

## Spec-first app (recommended)

```text
apps/hello/
  app.yaml                 # models, screens, menus, locales
  module.go                # engine.New(...)
  models/greeting/         # optional per-model dir
    spec.yaml
    hooks.go
  views/*.page.tsx         # optional: hardcoded pages (menu view:)
  locale/*.po
```

`module.go`:

```go
package hello

import (
	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/host/module"
)

func init() {
	module.Register(engine.New(engine.Options{
		AppName: "hello",
		Version: "0.3.0",
	}))
}
```

`app.yaml` (minimal):

```yaml
name: hello
title: Hello
summary: Spec-driven greetings
depends: [home, identity, auth, permissions]
uses:
  - identity.users
  - permissions.rbac
extensions: true   # allow model.* wildcard handlers from addons
models:
  - name: greeting
    history: false            # disable automatic history for this model (default true)
    fields:
      - name: message
        type: string
        required: true
```

List and form layout comes from top-level `views:` (menu `view:`). A view is either a hardcoded page (`path: views/Name.page.tsx` — other fields ignored) or a dynamic layout (`kind:` + `model:` + columns, or form `view:` tree). When `views:` omits a model’s list/form, metadata is still auto-generated from `models`. Other `.tsx` files under `views/` that are not `*.page.tsx` are components, not pages.

Large apps can split models into directories referenced from `app.yaml`:

```yaml
models:
  - models/greeting
  - models/item
```

Each directory is `models/<model>/spec.yaml` plus optional Go (`hooks.go`, controllers).

Additional YAML in the app directory named `app-*.yaml` is merged automatically on top of `app.yaml` (sorted by filename). Fragments omit `name:` (optional; when present it must match the app) and may only add or repeat identical sections—same rules as domain overlay layers (`Merge`).

Set `internal: true` on a model to keep GraphQL **read-only** (list/get stay; create/update/delete are not registered, and no form view is generated). Writes succeed only from Go via `engine.WithInternal(ctx)`:

```yaml
models:
  - name: cost_layer
    internal: true
    fields:
      - name: quantity
        type: number
```

```go
_, err := registry.Create(engine.WithInternal(ctx), orgID, userID, "cost_layer", fields)
```

The rejected-write message is `{app}.error.{model}.internal`. Inventory uses this for `cost_layer`, `stock_ledger`, and `stock_quant` (posting still writes them in-process).

### What the engine wires automatically

| From spec | Runtime |
|---|---|
| `models[].fields` | Model table CRUD + `{app}Views` list/form metadata (tables via migrations) |
| `models` (no CQRS) | GraphQL CRUD + `{app}Views` list/form metadata |
| `queries` / `commands` | Named GraphQL API; skips generic model CRUD; shorthand or Go handlers |
| `models[].internal` | No public mutations unless via commands; Go/command writes use `WithInternal` / `WithInternalWrite` |
| `models[].virtual` | No Postgres table; CQRS `list:` uses `RegisterModel` List (in-memory filter/page). Example: `appman` |
| `models` + `RegisterModel` | YAML fields/search merged with Go handlers (legacy) |
| `views:` (+ optional `views/*.page.tsx`) | Menu `view:` → path page or dynamic layout |
| `models` (any) | Automatic `kaizengo.record_history` create/update/delete entries (actor, timestamp, field changes); one-level child changes propagate to the parent record; `history: false` disables a model or field; global `recordHistory` / `updateRecordHistoryReason` GraphQL |
| `nav` | Shell apps dropdown entry (label, route, order) |
| `menus` | `{app}Menus` in-app navigation tree |
| app name | `helloPing`, SPA mount, locales |
| `resource` (app-level; models use `{app}.{model}`) | ACL via `internal/domain/acl` + `permissions` |
| `security:` file list | Roles, `acl_entry` rows, demo users (`security.yaml`) |

Schema defaults to app name (`KaizenGo_<APP>_SCHEMA` overrides).

### CQRS (commands & queries)

Declare the **public** surface in `app.yaml`. Models stay the persistence layer (`internal: true` recommended).

```yaml
models:
  - name: greeting
    internal: true
    fields: [...]

queries:
  - name: greetings
    list: greeting          # → hellospecGreetings
  - name: greeting
    get: greeting           # → hellospecGreeting(id)

commands:
  - name: postGreeting
    create: greeting        # → hellospecPostGreeting
  - name: reviseGreeting
    update: greeting
  - name: discardGreeting
    delete: greeting
```

Shorthand delegates to `ModelRegistry` (writes use `WithInternalWrite` so model field ACL still applies). **Partial patch commands** declare explicit `args` (must include required `id`) and either `update: <model>` or `returns: <model>`; they may update `readonly` fields that generic `update: model` shorthands omit. Arg defaults from the spec apply when the client omits optional fields.

**Lifecycle fields** make status transitions declarative:

```yaml
fields:
  - name: status
    type: enum
    readonly: true
    default: draft
    values: [draft, approval, approved, done]
    lifecycle:
      transitions:
        - { id: request, from: [draft], to: [approval], command: requestApproval }
        - { id: complete, from: [approval], to: [done], system: true }
```

The engine verifies a transition command's current state is in `from` and its patched state is in `to`; patch commands bound to a transition must declare the lifecycle field arg. `system: true` transitions have no command and are used by trusted writers (workflow runtime `SetLifecycleStatus`). View actions bound to transition commands derive their state `domain` automatically.

Lifecycle guards (`engine.OnLifecycleTransition`) run for command transitions and trusted `SetLifecycleStatus` writes. The `duties` app uses a guard to refuse leaving a status while a duty request is pending or a configured duty targeting that status is not approved; workflow `duty` steps open those requests and resume on decision.

```yaml
commands:
  - name: approveRequest
    args:
      - { name: id, type: string, required: true }
      - name: status
        type: enum
        required: true
        values: [approved, rejected]
    returns: purchase_request
    criteria:
      - [status, "=", approval]   # enforced server-side before the patch
```

Custom logic in Go (when patch rules are not enough):

```go
module.Register(engine.New(engine.Options{
  AppName: "todo",
}).Command("completeAllTasks", func(c engine.HandlerCtx, _ map[string]any) (any, error) {
  return svc.CompleteAll(c.Context, c.OrgID, c.UserID)
}))
```

GraphQL field names are `{app}{Name}` (e.g. `hellospecPostGreeting`). ACL resources: `{app}.query.{field}` and `{app}.command.{field}` — call-style allow/deny (no actions). View metadata exposes `listQuery` / `createCommand` / … so pages use `KTable query="hellospec.greetings"` / `KForm command="hellospec.postGreeting"`.

### Virtual models (code-backed lists)

For registries that are not Postgres tables (e.g. appman), declare a model with `virtual: true` and implement `engine.RegisterModel` in `Setup` (CQRS mounts after Setup):

```yaml
models:
  - name: app
    internal: true
    virtual: true
    fields: [...]
queries:
  - name: apps
    list: app   # → appmanApps + Count + Groups (in-memory page/filter)
```

```go
engine.RegisterModel(host, spec, engine.RegisteredModel{
  Name: "app",
  ObjectType: …,
  List: func(ctx engine.RequestContext) ([]any, error) { /* return []engine.Record */ },
})
```

`useKQuery` / `KCollection query="appman.apps"` then work like a normal model list.

The handler is stored on the `host` passed to `Setup`. Each database has its own host, so `List` must read that host's services. A process-wide handler would show one database's rows on every other database.

### App checklist (current standard)

Every app under `apps/<name>/` should have:

| Piece | Requirement |
|-------|-------------|
| `app.yaml` | Spec (models optional) |
| `security.yaml` (optional) | Listed under `security:`; roles, ACL entries, demo users |
| `migrations/001_*.sql` | Schema placeholder / bootstrap |
| `migrations/*.sql` | One per model (plural table name, e.g. `greetings`) |
| `__types__/` | Generated by `make generate` / `kaizengo gen-types` |
| `locale/template.pot` | Generated catalog template (msgids from spec + `t()` / `labelKey`) |
| `locale/*.po` | Translations (`en.po`, `fa.po`, …) — edit these, not the `.pot` |
| `//go:generate go run ../../cmd/kaizengo gen-types <name>` | In `module.go` |
| Postgres | Via `engine.SetupEvents` or `postgres.FromHost(host)` — never a private pool |

```go
db, err := postgres.FromHost(host)
pool := db.Pool()
// or in handlers:
db, ok := postgres.FromContext(ctx)
```

`make generate` (also run before `make build` / `make dev`) runs:

```bash
go run ./cmd/kaizengo gen-types          # all apps
go run ./cmd/kaizengo gen-types identity # one app
```

Each model becomes two files under `apps/<app>/__types__/`:

- `<model>.go` (package `types`): system fields `ID`, `OrgID`, `AuthorID`, `Deleted`, `CreatedAt`, `UpdatedAt`, plus declared fields. Enums get a typed string and `Valid()`. Dates are `time.Time`.
- `<model>.ts`: the same record for the SPA. Field names match the GraphQL JSON names (`internalNote`). Dates are `string`. Optional scalars are `T | null`. Enums are string unions. Relation lists are `string[]`.

Both files start with `// Code generated … DO NOT EDIT`. Import the Go struct as `kaizengo/apps/<app>/__types__`. In a hardcoded page, import the TypeScript type from `../__types__/<model>`.

It also writes `apps/<app>/locale/template.pot` (and `internal/platform/i18n/locale/template.pot` on a full generate) from `app.yaml` keys plus static `t('…')` / `labelKey` / `emptyKey` in the app sources. Translate in `en.po` / `fa.po`; do not edit the `.pot`.

### Field attributes

| Attribute | Meaning |
|-----------|---------|
| `type` | `string`, `text`, `int`, `number`, `bool`, `enum`, `date`, `datetime`, `json`, `code`, `many2one`, `one2many`, `many2many` (aliases: `float`, `integer`, `fk`, `relation`, …). `code` is a stored string assigned on create via org-scoped sequences (`prefix`, `padding`, optional `sequence` key; default `app.model`). Allocation commits independently of the record transaction, so failed creates may leave gaps but never reuse a rolled-back number |
| `required` | Must be present on create (unless `default` is set) |
| `default` | Applied on create when the field is omitted |
| `readonly` | Omitted from GraphQL generic create/update args; ignored on generic update; writable via named patch commands (`args` + `update` / `returns`) |
| `editableIn` | States of the model's lifecycle field where this field is editable on update; enforced server-side and reflected by `KForm` |
| `lifecycle` | On a readonly enum field: `transitions` (`from`, `to`, `command`; `system: true` for trusted workflow writes). Server enforces source/target states; view action domains derive `from` |
| `compute` | Expression (`len(message)`, `message + " · " + mood`, `lower(message)`) or `hook` |
| `related` | Copy a column through many2one hops (`topicId.name`) |
| `depends` | Fields that feed `compute` / `related` (inferred when omitted) |
| `store` | Persist a computed field. Default is stored. `store: false` is filled on read and has no column |
| `values` | Allowed values when `type: enum` (or when `values:` is set) |
| `relation` | Target `model` or `app.model` (required for relation types) |
| `inverse` | Field name on the related model (`one2many` only) |
| `indexed` | Btree index on `(org_id, column)`. A `many2one` already has this index |
| `unique` | Single-column unique index `(org_id, column) WHERE deleted = false` |
| `onDelete` | `many2one` action: `restrict` (default), `set null`, or `cascade` |
| `validate` | `minLength`, `maxLength`, `pattern`, `min`, `max` |
| `history` | Set `false` to exclude this field from history changes (and skip child propagation through a disabled relation); models also accept `history: false` to disable tracking entirely |

Example:

```yaml
fields:
  - name: status
    type: enum
    values: [active, suspended, invited]
    default: active
  - name: slug
    type: string
    required: true
    readonly: true
    default: draft
  - name: qty
    type: number
  - name: categoryId
    type: many2one
    relation: category
    onDelete: restrict   # restrict (default) | set null | cascade
  - name: label
    type: string
    compute: slug + " / " + status
    depends: [slug, status]
  - name: codeName
    type: string
    related: categoryId.name
  - name: shout
    type: string
    compute: hook          # Hooks.Compute["shout"]
    store: true
```

`compute` and `related` are not client input. Stored formulas run after `Before*` hooks and are written with the row. `store: false` is calculated when the row is read. A `compute: hook` field calls `Hooks.Compute[field]`. `depends` orders formulas that read other formulas and is inferred from the expression or the first related hop when omitted. A stored `related` path is copied at write time; renaming the target later does not rewrite existing rows.

`one2many` `inverse` must name a `many2one` on the related model when that model is in the same spec, and that many2one must point back here. `inverse: orgId` is allowed for the builtin organization column.

### Default context fields

Every model carries placement context unless disabled per model with `context: {disable: [...]}` (`internal/domain/appspec/context.go`): `createdAt`, `modifiedAt` (alias of `updatedAt`), `organization` (alias of builtin `orgId`), and injected indexed columns `companyId`, `projectId`, `siteId` (aliases `company`/`project`/`site` accepted on input and in filters). Disable names: `createdAt`, `modifiedAt`, `organization`, `company`, `project`, `site`. Declaring e.g. `companyId` as a proper `many2one` replaces the injected plain column. `createdAt`/`organization` stay as storage columns even when disabled (tenancy); only their aliases are hidden. `engine.WithContextScope(ctx, engine.ContextScope{CompanyID, ProjectID, SiteID})` (or the fields on `RequestContext`) stamps missing context fields on create.

### Database migrations

There is **no auto schema sync**. Every app uses Postgres with explicit SQL migrations under `apps/<app>/migrations/`.

The server connects once via `internal/platform/postgres` and registers `platform.postgres` on the host. Apps call `postgres.FromHost(host)` (setup) or `postgres.FromContext(ctx)` (handlers). `engine.SetupEvents` uses that shared pool and a schema-scoped migrator without creating extra connections.

| App style | Migrations |
|-----------|------------|
| Spec-driven (`engine`) | `apps/<app>/migrations/*.sql` — applied at startup in sorted order |
| Hybrid (auth sessions) | Same directory; side tables + model tables |

Model-backed apps need:

1. Schema is created by the migrator (`EnsureBootstrap`)
2. **`00N_<plural>.sql`** — table per spec model (e.g. `greeting` → `greetings`, `acl_entry` → `acl_entries`)

Model tables share standard columns: `id`, `org_id`, `author_id`, `deleted`, `created_at`, `updated_at`, plus one column per model field (snake_case). Compiled apps do not generate DDL from `app.yaml` for their base tables.

Dynamic apps, and columns a domain tip adds, do. `internal/runtime/engine/autoschema.go` runs additive DDL by default (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`). With `platformApplyDomain(..., force: true)` / `domain … --force`, removed fields/indexes/junctions are dropped. Each new table also gets an index on `(org_id, updated_at DESC)`. `indexed: true` adds a btree index on `(org_id, column)` named `idx_<table>_<column>`. A `many2one` already receives that index from the relation pass, so `indexed: true` does not add a second one. A second pass (`relationDDL`) runs after every table and column exists.

A `many2one` column the engine creates is `TEXT NULL`, or `TEXT NOT NULL` when `required: true` (empty is stored as `NULL`). It gets a foreign key to the target `(id)` and an index on `(org_id, column)`. `onDelete` is `restrict` unless set to `set null` or `cascade`. `one2many` has no column; the engine ensures the same `(org_id, inverse)` index on the inverse `many2one`. `many2many` has no JSON column. The junction table `"{model}_{field}_rel"` has `org_id`, `left_id`, `right_id`, primary key `(org_id, left_id, right_id)`, foreign keys on both ids, and an index on `(org_id, right_id)`. GraphQL stays `string[]`. An existing `TEXT` many2many column is left in place.

Model `indexes:` declare composite btree indexes, `unique: true` indexes on `(org_id, …) WHERE deleted = false`, or a one-column `hash` / `gin` index (`gin` uses `to_tsvector('simple', column)` because `json` is stored as text). A btree key may be `field:desc`. `include` adds covering columns. `where` is a conjunction of `column = value` (or `<>`) predicates; unique indexes AND it with `deleted = false`. `hash` and `gin` stay a single column. A foreign key is added only when this apply creates the column, so an existing `TEXT NOT NULL DEFAULT ''` column is not rewritten. Soft-removing a field, index, or relation from the tip omits it from the API but keeps the database object; `--force` drops it. Tip revisions may override compiled-origin indexes and views. A unique partial index that compiled migrations already own, such as `organizations.slug`, stays in SQL. Stored computed fields are ordinary columns and can be indexed. `store: false` fields cannot.

Hand-written side tables live in the same `migrations/` folder (see auth `002_auth.sql`). Custom stores use `postgres.FromHost(host).Pool()` or `events.Pool` from `Options.Setup` — never open a separate connection.

### Navigation and menus

**Shell menu** (`nav`) — one entry in the core Apps dropdown:

```yaml
nav:
  labelKey: nav.hello        # i18n key (preferred)
  # label: Hello             # literal fallback
  route: hello               # default: app name → /app/hello
  order: 45                  # sort order in dropdown
```

If `nav` is omitted, defaults are `labelKey: nav.{name}`, `route: {name}`, `label: {title}`.

**App appearance and grouping** (`icon`, `color`, `categories`) — shown in the wide Apps
dropdown, command palette, and App Manager:

```yaml
icon: ClipboardList          # Lucide icon name (PascalCase or kebab-case)
# or a custom PNG/SVG file relative to apps/<name>/:
# icon: assets/icon.svg
color: "#2563eb"             # Lucide icons inherit this accent color
categories: [Operations]     # Apps menu groups; apps may belong to several
```

Lucide names resolve against the SPA's `lucide-react` icon set; `clipboard-list` and
`lucide:ClipboardList` are accepted and normalized to `ClipboardList`. Custom images must
be `.png` or `.svg` inside the app directory (spec validation checks that the file exists)
and are served from `GET /api/apps/<name>/icon` (requires a session). Apps without an icon
or with an unknown Lucide name render the shell fallback icon.

`color` accepts a hex value, a named CSS color, or `var(--token)`; the Apps menu uses it for
the icon tint and tile background. `categories` is a list of app-defined labels (max 60
characters each); the Apps menu groups apps by category and groups apps with no categories
under **Other**. An app listed in multiple categories appears in each.

Admins can customize the Apps menu from **Settings → Apps menu**: reorder categories, switch
between the **Columns** and **Sections** layouts, choose 1–4 columns, and hide apps from the
Apps menu and command palette. Those settings are persisted in `.kaizengo/apps-menu.json`
(`KaizenGo_APPS_MENU_CONFIG`) and exposed through the `appsMenu` / `updateAppsMenu` GraphQL
fields and `GET /api/apps/menu`.

**In-app menus** (`menus`) — Odoo-style tree linking to views:

A menu leaf picks **one** of:

| Key | Meaning |
|-----|---------|
| `view:` | Entry under top-level `views:` (path page **or** dynamic layout) |
| `model:` | Generated list for that model (no `views:` override) |

```yaml
menus:
  - id: greetings
    labelKey: hellospec.menu.greetings
    children:
      - id: greeting_list
        labelKey: hellospec.menu.list
        view: GreetingList
      - id: greeting_new
        labelKey: hellospec.menu.new
        view: GreetingForm
```

Rules:
- `id` must be unique across the tree
- a leaf sets only one of `view` or `model` (folders use `children`)
- `view` must name a `views:` entry (path or dynamic)
- folders group **multiple** views; do not wrap a single leaf in a folder (it adds a redundant menu level)
- items sort by `order`, then `id`; set `order` when the visual sequence differs from alphabetical
- if `menus` is omitted, apps without menus fall back to `views/Index.page.tsx`

The core shell renders the app menu in the top bar by default. Users choose the app menu
placement (navbar or sidebar), language, and theme in the **Preferences** app; users with no
saved preferences inherit the platform defaults configured in **Settings → General**. In
sidebar mode the app menu is a collapsible left-docked sidebar (flat layout like the AI assistant dock) with drag-resize and persisted width, a title-bar hide/show button, arrow-key tree navigation, and `Alt+M` focusing (and opening, if needed) the sidebar.

GraphQL: `helloMenus { id label view model route children { … } }`

**Views** (`views`) — every mountable UI surface. A screen lists `components` (each with `id`, `kind`, `model`, and its own columns, form `view`, filters, and groupBy) and a `layout`. `layout` is a scalar `column` or `row`, or a tree of regions. A region has `direction`, nested `items`, and either a `component` id or more regions. `span` is the track weight (`2` → `2fr`); `size` is an explicit track (`18rem`, `40%`, `1fr`, `auto`). `resizable: true` on a region lets the user drag the split between its `items` (weights persist in `localStorage`). A dynamic screen has no `path` and the shell renders the tree. `path:` mounts a compiled page; `<SpecLayout />` renders that same tree, or `<SpecScreen id="…" />` places one component. A page with no model screen is `path` only. Catalog name of a component is `{view}.{id}`. Do not set `kind` on the view itself. Admins edit components and layout on the tip (`domain set-view`). A layout whose name matches the generated `{Model}List` or `{Model}Form` replaces that catalog entry. Component `filters` replace the model's presets for that screen when set. Built-in widgets: `input`, `textarea`, `checkbox`, `select`, `relation`. `widget: status` is `KStatus`: on a form it draws every enum value with the current one active; in a collection it draws that value as a badge. `widget: image` renders an image preview/thumbnail (used in form previews and gallery kanban cards); `widget: imageThumb` renders a compact table thumbnail. Form field items (and list columns) accept `autocomplete: true` plus `candidateMode: shadow | list` to switch `select` / `relation` dropdowns into a plain autocomplete text input: candidates appear as inline ghost text (`shadow`) or a panel below (`list`), `Tab` / `Enter` / `Space` apply a candidate, and multiple relation values render as chips inside the control. `autoCompleteFields: [code, id]` limits relation matching/completion to those fields; when omitted, the display-label precedence fields are used (`displayName`, `title`, `label`, `code`, `name`, filtered to the model). Form/list `fields` expose each model field's `default`, which `KForm` seeds into new create drafts. Any other `widget` id must be registered with `registerFieldWidget`. `kind: map` components render `KMapView` with `map.layers` (model, `latField` / `lonField`, optional label/title/popup fields and color); layer points come from each model's list binding and marker clicks open `itemForm` records. `kind: duties` components render the Duties pane (`KDutiesPanel`) for the component `model` and open record; `kind: tasks` renders the Calendar app tasks pane (`KTasksPanel`) filtering `calendar.tasks` by target app/model/record. A collection with `calendar` in `views` renders `KCalendar` and binds date/title fields through its `calendar:` block (`startField`, `endField`, `titleField`, `allDayField`, `subtitleField`, `colorField`). `kind: overview` components render `KOverview` with an `overview:` block whose `kind` is `stats`, `chart`, `recent` or `map`: stats items bind model/query counts or aggregates, charts bind model/query plus `xField` / `yField` / `measure` / `type`, recent binds a model and `limit`, and map reuses the `map:` layer spec; compose multiple overview components in the page layout, and use `itemForm` / `itemOpen` for record clicks.

```yaml
views:
  - name: GreetingList
    layout: column
    components:
      - id: list
        kind: collection        # collection | table | kanban | chart | form | relations | history | duties | tasks | recent | map | overview
        model: greeting
        defaultView: table
        views: [table, kanban]   # collection modes: table | kanban | chart | pivot | simple | map | calendar | calendar | calendar
        groupBy: [mood]
        columns:
          - field: message
            width: 2fr
            order: 1
          - field: mood
            width: 8rem
            widget: hellospec.MoodBadge
  - name: GreetingForm
    layout:
      direction: column
      items:
        - direction: row
          items:
            - component: form
              span: 2
            - component: recent
              span: 1
              size: 18rem
    components:
      - id: form
        kind: form
        model: greeting
        view:
          col:
            - group:
                labelKey: hellospec.menu.group
                fullWidth: false      # default compact; true spans the full form width
                class: "min-w-[16rem] w-1/3"  # Tailwind utilities on any layout child
                col:
                    - { field: message, span: 2, widget: textarea }
                    - row:
                        - { field: mood, autocomplete: true, candidateMode: shadow }
                        - { field: topicId, widget: relation, autocomplete: true, autoCompleteFields: [code, id] }
      - id: recent
        kind: collection
        model: greeting
        columns:
          - field: message
            order: 1
  - name: GreetingBoard
    path: views/GreetingBoard.page.tsx
    components:
      - id: board
        kind: collection
        model: greeting
        groupBy: [mood]
        columns:
          - field: message
            order: 1
          - field: mood
            order: 2
      - id: composer
        kind: form
        model: greeting
        view:
          col:
            - group:
                label: New greeting
                col:
                  - { field: message, widget: textarea }

The page renders `<SpecLayout />`. `domain set-view hellospec GreetingBoard` edits those components.
```

Model indexes:

```yaml
indexes:
  - name: greeting_mood
    fields: [mood:desc, message]
    include: [label]
    where: "mood = 'formal'"
    unique: true
    method: btree             # btree | hash | gin
```

SPAs do **not** own menus. The **core** shell loads `{app}Menus`, renders the menubar, and mounts the matching `views/<Name>.page.tsx` from the central bundle:

```text
/app/settings/search
  → core LayoutMenu (settingsMenus)
  → leaf view SearchSettings (optionally sourceApp/component from an addon)
  → registry resolves settings.SearchSettings or typesense.SearchSettings
```

URL shape: `/app/{hostApp}/{page}` (page defaults to menu `id`). Contributed menu items may point at another app’s view via `sourceApp` / `component`.

Helpers: `fetchAppMenus`, `navigateApp`, `contentAppForMenu` from `@/lib`.

**Cross-app menu contributions** — addons inject items into another app’s menu tree:

```yaml
# apps/typesense/app.yaml
exports:
  menus:
    - app: settings              # target app
      # parent: general          # optional: nest under an existing menu id
      id: search
      labelKey: typesense.menu.search
      view: SearchSettings
      component: typesense.SearchSettings
      order: 50
```

`{app}Menus` merges the app’s own `menus:` with all `exports.menus` targeting that app (top-level or under `parent`).

### Lifecycle hooks

CRUD mutations run through a fixed pipeline:

```text
normalize
→ app-local Before*
→ extension.Run(model.<app>.<model>.before*)
→ stored compute / related / Compute hooks
→ spec validate
→ append event → project
→ app-local After*
→ extension.Run(model.<app>.<model>.after*)
```

**Declarative validation** in `app.yaml` (no Go code):

```yaml
fields:
  - name: message
    type: string
    required: true
    validate:
      minLength: 1
      maxLength: 500
      pattern: "^[A-Za-z].*"   # optional regex
  - name: count
    type: int
    validate:
      min: 0
      max: 100
```

**Go hooks** for custom controller logic (trim, defaults, side effects). See `apps/hellospec/hooks.go` for a full runnable example.

Register hooks on the model name from `app.yaml`:

```go
app := engine.New(engine.Options{AppName: "hellospec"})
module.Register(app.Hooks("greeting", engine.Hooks{
	BeforeCreate: beforeCreateGreeting,
	AfterCreate:  logGreetingCreated,
	BeforeUpdate: beforeUpdateGreeting,
	AfterUpdate:  logGreetingRevised,
	BeforeDelete: protectPinnedGreetings,
	AfterDelete:  logGreetingDeleted,
	Compute: map[string]func(engine.HookContext) (any, error){
		"shout": computeShout,
	},
}))
```

`Compute` runs while stored formulas are applied, after `Before*` and before validation. The hook reads `hc.Fields` (the merged row) and returns the field value. `hellospec` uses this for `shout` after the prefix hook has rewritten `message`. Non-stored formulas, including hooks, run again on read.

#### Example: normalize + default (BeforeCreate)

Runs after normalize, before `validate:`. Mutate `hc.Fields` in place:

```go
func trimGreetingMessage(hc engine.HookContext) error {
	msg, ok := hc.Fields["message"].(string)
	if !ok {
		return nil
	}
	hc.Fields["message"] = strings.TrimSpace(msg)
	return nil
}

func ensureGreetingPrefix(hc engine.HookContext) error {
	msg, _ := hc.Fields["message"].(string)
	if msg != "" && !strings.HasPrefix(strings.ToLower(msg), "hello") {
		hc.Fields["message"] = "Hello, " + msg
	}
	return nil
}
```

Chain multiple Before* helpers in one callback:

```go
func beforeCreateGreeting(hc engine.HookContext) error {
	for _, fn := range []func(engine.HookContext) error{
		trimGreetingMessage,
		ensureGreetingPrefix,
		rejectProfanity,
	} {
		if err := fn(hc); err != nil {
			return err
		}
	}
	return nil
}
```

#### Example: business rule / abort (BeforeDelete)

`Before*` errors cancel the mutation. Use `hc.Record` for the current projected row:

```go
func protectPinnedGreetings(hc engine.HookContext) error {
	msg, _ := hc.Record["message"].(string)
	if strings.Contains(msg, "[protected]") {
		return fmt.Errorf("protected greetings cannot be deleted")
	}
	return nil
}
```

Try creating a greeting with message `[protected] Keep this` — delete will fail with that error.

#### Example: side effect (AfterCreate)

`After*` runs after the row is written. `hc.Record` is the stored row; `hc.UserID` is set on create:

```go
func logGreetingCreated(hc engine.HookContext) error {
	slog.Info("greeting created",
		"id", hc.RecordID,
		"orgId", hc.OrgID,
		"authorId", hc.UserID,
		"message", hc.Record["message"],
	)
	return nil
}
```

`After*` errors are ignored today — use them for logging, notifications, or fire-and-forget work, not invariants.

#### Hook reference

| Hook | When | `Fields` | `Record` |
|---|---|---|---|
| `BeforeCreate` | Before event append | mutable input | — |
| `AfterCreate` | After write | final input | created row |
| `BeforeUpdate` | Before event append | mutable patch | previous row |
| `AfterUpdate` | After write | patch | updated row |
| `BeforeDelete` | Before event append | — | row being deleted |
| `AfterDelete` | After write | — | deleted row |
| `Compute[field]` | After `Before*`, and again on read when `store: false` | merged row | previous row on update |

Return an error from `Before*` to abort the mutation (GraphQL surfaces it to the client). Use the same `.po` catalogs as the SPA:

```go
import "kaizengo/internal/platform/i18n"

return i18n.Error("inventory.error.qty_positive")
// or in a hook: hc.T("inventory.error.qty_positive")
```

The engine loads `apps/<name>/locale/*.po` during Setup. `T` / `Tf` follow the active platform locale (set by the settings app), then English, then the key.

**Spec validate vs hooks:** put structural rules in `app.yaml` (`minLength`, `pattern`, …). Use Go hooks for cross-field logic, defaults, external calls, and side effects.

### Global extension points

Addon apps register handlers on shared lifecycle points without editing product app code. Registry: `internal/runtime/extension`.

| API | Purpose |
|-----|---------|
| `extension.Register(pattern, priority, fn)` | Register a handler |
| `extension.Run(point, ctx, stopOnError)` | Run matching handlers (priority ascending) |
| `extension.ModelPoint(app, model, phase)` | Build point name, e.g. `model.hellospec.greeting.afterCreate` |

**Point naming:** `model.<app>.<model>.<phase>` where phase is `beforeCreate`, `afterCreate`, `beforeUpdate`, `afterUpdate`, `beforeDelete`, or `afterDelete`.

**Wildcards:** `*` matches one segment. Example: `model.*.*.afterCreate` matches all engine apps' after-create hooks.

**Opt-in:** Apps must set `extensions: true` in `app.yaml` before wildcard handlers (`model.*`) run against them. Exact points (no `*`) always match.

**Order:** App-local hooks run first, then global extensions. `Before*` extensions stop on first error; `After*` errors are logged and execution continues.

**Proof addon:** `apps/audit` registers `model.*.*.afterCreate|afterUpdate|afterDelete` and logs structured JSON via `slog`. Enable with audit in `KaizenGo_APPS`; create a hellospec greeting and watch server logs.

```go
extension.Register("model.*.*.afterCreate", 100, func(ctx extension.Context) error {
    slog.Info("audit", "point", ctx.Point, "recordId", ctx.RecordID)
    return nil
})
```

See [extension-platform.md](../roadmap/extension-platform.md) and [capabilities.md](capabilities.md). How extension dispatch works: [Internals](../reference/internals.md#mutation-data-flow).

### Capability contracts

Declare `provides` and `uses` in `app.yaml`. Startup validates every `uses` against loaded `provides` plus platform built-ins (`platform.i18n`, `platform.time`, `platform.config`).

```yaml
provides:
  - identity.users
uses:
  - identity.users
  - permissions.rbac
```

Full catalog: [capabilities.md](capabilities.md).

### Frontend

App views are React pages compiled into `internal/spa`. Import `@/k` for `KTable` / `KForm`, `@/lib` for `t()` and the model client, and `@/components/ui` for primitives. See [React SPA](react-spa.md).

Search in list views is the shell search bar. `apps/typesense` exports it into other apps’ toolbars when that app is loaded (`exports.components` in `apps/typesense/app.yaml`).

### Yaml `extends` (addon apps)

Addon apps register named handlers in Go, then wire them from `app.yaml`:

```yaml
extends:
  - point: model.*.*.afterCreate
    handler: indexDocument
    priority: 50
```

```go
extension.RegisterNamed("indexDocument", indexDocument)
// module.Setup:
extension.SetupAddon(spec)
```

Scaffold: `kaizengo new-app myaddon --addon`

### View slots

Addon apps export components and inject them into product app views:

```yaml
exports:
  components:
    - id: platform.SearchBar
      module: "@/components/shell/SearchBar.tsx"
    - id: typesense.SearchSettings
      module: "@apps/typesense/views/SearchSettings.page.tsx"
  views:
    - app: hellospec
      match: "*.list"
      slot: toolbar
      component: platform.SearchBar
    - app: settings
      match: SearchSettings
      slot: page
      component: typesense.SearchSettings
  menus:
    - app: settings
      id: search
      labelKey: typesense.menu.search
      view: SearchSettings
      component: typesense.SearchSettings
```

GraphQL: `hellospecViewSlots(view: "GreetingList") { slot component module sourceApp id labelKey }`  
Menus: `{app}Menus` includes local `menus:` plus `exports.menus` contributions (`component`, `sourceApp` on contributed items).

### Platform search

Declare indexing on engine models:

```yaml
models:
  - name: greeting
    search:
      collection: hellospec.greeting
      fields: [message]
```

GraphQL: `search(q: "hello", collections: ["hellospec.greeting"]) { id title snippet }`

Backend: in-memory by default. `apps/typesense` registers write sync and **query middleware** (`search.UseQuery` / `platform.search.query`) so indexed-field searches go to Typesense when `KaizenGo_TYPESENSE_URL` is set, falling through to memory on error.

### GraphQL naming convention

For app `hello` and model `greeting`:

```graphql
query { helloPing }
query { helloViews { name kind model } }
query { helloGreetings { id message updatedAt } }
mutation { createHelloGreeting(message: "Hi") { id } }
mutation { updateHelloGreeting(id: "…", message: "…") { id } }
mutation { deleteHelloGreeting(id: "…") }
```

Layer ownership and the host package map live in [Internals](../reference/internals.md#layer-map).

## Custom apps (escape hatch)

When you need sharing, complex aggregates, or non-CRUD APIs (see Notes):

```text
apps/<name>/
  app.yaml          # still useful as documentation
  module.go         # manual Setup
  domain/
  service/
  gql/
  spa/
```

Use `kaizengo/internal/runtime/gql` for custom GraphQL guards.

## Environment variables

| Variable | Purpose |
|---|---|
| `KaizenGo_POSTGRES_DSN` | Postgres server connection; selected catalog DB name replaces the DSN path (`internal/platform/postgres`) |
| `KaizenGo_DATABASES_CONFIG` | Path to DB catalog JSON — names/selection/master hash only (default `.kaizengo/databases.json`) |
| `KaizenGo_<APP>_SCHEMA` | Per-app schema override (default = app name) |

## Generator

```bash
./bin/kaizengo new-app demo
```

Creates `app.yaml`, engine `module.go`, locales, migrations, and SPA stubs. Add `security:` / `security.yaml` entries for `{app}.{model}` if non-admin roles need access (admin already has `*`). See [ACL system](acl.md).

See [cli.md](cli.md) and [Workflow](../getting-started/dev-workflow.md).

For cross-app addons (search, audit, shared components), see [extension-platform.md](../roadmap/extension-platform.md). For out-of-process providers (gRPC + go-plugin), see [grpc-plugins.md](grpc-plugins.md).
