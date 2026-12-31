# React SPA platform

How to write app views against the core shell. Platform UI lives in `internal/spa` (React + Vite CSR). Primitives come from shadcn/Radix under `@/components/ui`; Motion is used for light shell transitions.

Shell registry, Vite aliases, and GraphQL naming: [Internals](../reference/internals.md#frontend-data-flow). Go contracts: [Go SDK](go-sdk.md). Workflow: [Development workflow](../getting-started/dev-workflow.md).

## Idea

```text
internal/spa                 →  single React Vite SPA (/app/) — generic shell, K*, ui
apps/myapp/views/*.page.tsx   →  menu screens (thin entrypoints)
apps/myapp/ui/                →  optional app-specific React (editors, pickers, …)
apps/myapp/lib/               →  optional shared TS for that app's views/ui
```

## Directory

```text
internal/spa/src/
  components/ui/      # generic primitives (Button, TreeView, DataTable, …)
  components/shell/   # product chrome (Layout, menus, search, ClosableTabBar, …)
  components/k/       # KaizenGo CQRS widgets (useKQuery, KTable, KTreeView, …)
  lib/                # auth, gql, i18n, menus, model-client, xyflow
  pages/              # Login
  styles/             # tokens + themes

apps/<name>/ui/       # not under internal/spa — bespoke UI for that app only
```

## UI primitives vs K components

Platform widgets follow a **two-layer** split: generic presentation under `components/ui/`, KaizenGo behavior under `components/k/` (`@/k`). Do not pull GraphQL, model client, field widgets, or i18n resolution into `ui/`.

```text
@/components/ui/*     presentational building blocks (theme tokens only)
        ↑
@/components/k/*      field widgets, useKQuery, grouping, translated empty/loading chrome
        ↑
apps/*/views, apps/*/ui   pages and app-specific editors
```

| Layer | Import | Coupled to backend? | Examples |
|-------|--------|---------------------|----------|
| **UI** | `@/components/ui/…` | No | `Button`, `Dialog`, `TreeView`, `DataTable`, `TableFrame`, `TableEmptyState` |
| **K** | `@/k` | Yes (when needed) | `KTable` / `KTableView`, `KTreeView`, `KForm`, `KCollection`, `useKQuery` |
| **Shell** | `@/lib` (re-exports) or `@/components/shell` | Sometimes (menus, search) | `Layout`, `DataTable` wrapper, legacy `TreeView` re-export |
| **App** | `apps/<name>/ui/` | App GraphQL / domain | Automation editors, custom pickers |
| **xyflow** | `@/lib/xyflow` | No | App wrapper around vendored React Flow (`internal/spa/vendor/xyflow`). Register `nodeTypes` / `edgeTypes`. Path editing is `<EdgeSegmentHandle />`. |

**Dependency rule:** `k` → `ui` only. `ui` must not import `@/k` or `@/lib/model-client`.

### Pairing pattern

Each K widget should compose a UI primitive (or shared table/tree shell) and add platform concerns:

| UI (`components/ui/`) | K (`components/k/`) | K adds |
|----------------------|---------------------|--------|
| `TreeView` | `KTreeView` | Loading spinner, `emptyMessage` / `emptyMessageKey` (i18n), context menu |
| `Table` … `TableGroupHeaderRow`, `SimpleList`, `DataTable` | `KTableView`, `KTable` | Field widgets, enum badges, nested group-by, `useKQuery`, row context menu |
| `KanbanBoard`, `KanbanCard`, … | `KKanbanBoard`, `KKanban` | Column swimlanes, nested groups, `useKQuery` |
| `StatCard` | `KStat`, `KStats` | SPA link routing (`onSpaLinkClick`); `KStats` resolves CQRS counts/aggregates |
| `Panel` | `KOverview` | Overview card chrome; dynamically dispatches stats/chart/recent/map widgets |
| `PaginationBar` | `KPagination` | URL sync, keymap ids (`k-page-prev` / `k-page-next`) |
| `Panel` (optional `position: left \| right` for panes) | `KForm`, `KCollection` (chrome), `KHistoryPanel`, … | Record shell; collections still use `kRecordShell*` classes — migrate to `Panel` over time |
| `Button`, `Input`, `Dialog`, … | `KForm`, `KSearch`, `KRelationField`, … | CQRS, keymap, model metadata |
| `ContextMenu` | `KContextMenu`, row/tree menus | i18n action labels (`k.context.*`) |

### K component inventory

| K component | UI primitive(s) | Status |
|-------------|-----------------|--------|
| `KTable` / `KTableView` | `Table*`, `SimpleList`, `TableGroupHeaderRow` | **wired** |
| `KTreeView` | `TreeView`, `ContextMenu` | **wired** |
| `KKanban` / `KKanbanBoard` | `KanbanBoard`, `KanbanColumn`, `KanbanCard` | **wired** |
| `KStat` | `StatCard` / `StatCardLink` | **wired** |
| `KStats` | `KStat` grid | **wired** |
| `KOverview` | `Panel` + widget registry | **wired** |
| `KPagination` | `PaginationBar` + `Button` / `Input` / `Select` | **wired** (chrome) |
| `DataTable` (`@/lib`) | Full `Table*` composition | **wired** |
| `KForm` / `KFormField` | `Panel`, `Button`, `Input`, relation UI | partial — form chrome uses style tokens |
| `KSearch` | `Button`, `Input`, `DropdownMenu`, dialogs | partial — toolbar layout in K |
| `KChart` / `KChartView` | `chart-canvas` (K) + ECharts | **TODO:** `ui/chart-frame` |
| `KMap` / `KMapView` | Leaflet + `Checkbox` layer panel | presentational `KMap`; spec wrapper `KMapView` |
| `KCalendar` | inline calendar grid + `Button` | presentational; month/week/day/agenda; KCollection calendar view and Calendar app |
| `KTaskDialog` / `KTasksPanel` | `Dialog`, `TargetRecordPicker` | create/edit `calendar.task` and show related calendar tasks for a record; `KDutiesPanel` is the Duties pane |
| `KPivot` / `KPivotView` | inline `<table>` | **TODO:** `Table*` |
| `KCollection` | `Panel` + view switcher + delegates to K* views | partial |
| `KQueryShell` | layout only | composes `KSearch` + `KPagination` |
| `KStatus` | `Badge` + field widget registry | **wired** |
| `KDataRefreshButton` | `Button` | **wired** |
| `KAppStatus` | `Alert`, `Progress` | **wired** |
| `KRelationField` | `Autocomplete`, combobox patterns | partial |
| `DomainConflictResolver` | `Button`, `Badge`, `Table`-like layout | domain-specific K UI |
| `MigrateHintTable` | custom table markup | **TODO:** `DataTable` or `Table*` |
| `KChartDesigner` | `Dialog`, form controls | partial |
| Search dialogs (`KFilterCriteriaDialog`, …) | `Dialog`, `Input` | partial |

Presentational pieces that are not backend-specific but are not shadcn primitives (e.g. `Card`, `Toolbar` in `components/shell/layout-bits.tsx`) stay in **shell** for now. Prefer moving new reusable layout widgets into `ui/` when they have no platform imports.

### Trees

Generic expandable list — no data fetching:

```tsx
import { TreeView, type TreeNode } from '@/components/ui/tree-view'

const nodes: TreeNode<{ kind: 'job' }>[] = […]
<TreeView nodes={nodes} selectedId={id} onSelect={(node) => …} />
```

Platform tree sidebar (loading + empty copy):

```tsx
import { KTreeView } from '@/k'

<KTreeView
  nodes={nodes}
  selectedId={id}
  loading={loading}
  emptyMessage={t('myapp.tree_empty')}
  onSelect={(node) => …}
/>
```

`TreeNode` is defined in `ui/tree-view.tsx` and re-exported from `@/lib` types for app code. `shell/TreeView.tsx` re-exports the UI component for older `import { TreeView } from '@/lib'` call sites.

### Tables

Generic grid — columns supply `cell` / `render`; optional loading and empty state:

```tsx
import { DataTable } from '@/components/ui/data-table'

<DataTable columns={columns} rows={rows} loading={loading} emptyMessage="No rows" />
```

CQRS list (spec screens and model lists):

```tsx
import { KTable } from '@/k'

<KTable query="hellospec.greetings" paginated searchable />
```

`KTableView` is the Kaizen layer on the **`Table*` primitives** (`TableContainer`, `TableHead`, `TableCell`, `TableGroupHeaderRow`, `SimpleList`, …): field widgets, nested group-by, row context menus, and `simple` / `compact` densities. Its grid state and row models (sorting, grouping, visibility, selection, expanding) run on **TanStack Table v9** (`@tanstack/react-table`) via `components/k/table-model.ts`; `KTable` wraps `KTableView` with `useKQuery` and `KQueryShell`. `DataTable` is the generic row/column grid for shell pages with no TanStack dependency.

Enterprise table UX (automatic for `KTable` / `KCollection`, spec screens, and items-mode collections):

- **Server-side sorting**: `useKQuery` owns `orderBy` (`?sort=field:desc,…`) and passes it to `listModelRecordsPage` (`orderBy` GraphQL arg). Click a header to cycle asc → desc → off; Shift+click for multi-column sort. `KTableView` also supports local sorting for items-mode lists.
- **Column prefs**: `KCollectionSettings` in the collection header / table toolbar toggles visible columns, density (`compact` / `default` / `comfortable`) and resets; persisted per view in `localStorage` under `kaizengo:table-prefs:*`. Drag a header edge (or arrow keys on the handle) to resize, double-click to reset.
- **Smart cells**: numeric columns right-align with locale formatting, booleans render check/minus icons, codes use mono text, and `many2one` / `many2many` cells batch-resolve labels via `useRelationLabels` (cached, chunked `in` queries).
- **Selection & bulk**: row checkboxes + page select-all, Shift-click ranges, keyboard grid nav (`↑` / `↓` / `Home` / `End` / `Space` / `Enter` / `Ctrl+A` / `Esc`), floating `BulkActionBar` with bulk delete, eligible declarative `actions:` on selected rows, and CSV/JSON export.
- **Atomic save**: the engine exposes `platformSaveBatch(changes: [PlatformSaveChange!]!): String!` — a JSON-args command batch executed inside one Postgres transaction with per-command ACL checks, command hooks after commit, and `{ "$ref": "key.id" }` argument references for parent→child creates. All model services and commands are transaction-aware through `engine.WithTx`. `KForm` collects changes from registered child writers (`registerChildWriter` / `setChildDirty`) and submits parent + embedded-table edits together; `KFormEmbeddedCollection` stages all cell edits, sequence drags, deletes and draft rows locally and registers itself as a child writer, so inline tables save atomically with their form by default. Shared client helpers: `buildWriteChange`, `buildDeleteChange`, `saveBatch` (`@/lib/model-client`).
- **Inline editing**: `KTableView` exposes an `edit` prop (`editor`, `valueOf`, `onCellChange`, `isRowDisabled`, `rowError`, `addRow`, `loading`) for editable grids. `KFormEmbeddedCollection` uses this mode for notebook one2many lists (borehole logsheet, purchase request lines) with buffered draft rows, staged row edits/deletes, row errors and inline add-row. Keyboard navigation works across editable cells: `Tab` / `Shift+Tab` traverse cells, `Enter` moves to the next row in the same column (creating a row if `addRow` is configured and none exists), `↑` / `↓` move between rows in the same column, and `Esc` cancels the cell edit. `KTableView` also supports row reordering through `reorder` (drag handle column plus keyboard `↑` / `↓` on the handle); `KFormEmbeddedCollection` enables it for models with a `sequence` field, sorting rows by `sequence` with creation-time fallback and renumbering on drop.
- **Loading**: skeleton rows (`TableSkeletonRows`) on first load; refetches keep rows visible with a slim progress bar instead of collapsing the table.
- **Rich filters**: `KFilterCriteriaDialog` uses relation pickers, date/datetime inputs, enum/boolean selects and localized operator labels.

Shell pages that already use `DataTable` from `@/lib` get the UI implementation via a thin re-export in `layout-bits.tsx` — no API change required.

### Context menus

Right-click on **tree nodes** (`KTreeView`) or **table rows** (`KTable`, query-mode `KCollection`). Primitives live in `@/components/ui/context-menu`; labels and model wiring live in `@/k`.

| Default action | Model table (`KTable` / `KCollection`) | Custom tree (`KTreeView`) |
|----------------|----------------------------------------|---------------------------|
| Edit | Opens record form (`itemClick` / `openForm`) | Set `onEdit` |
| New | Clears selection → create on sibling `KForm` | Set `onNew` |
| Duplicate | `createCommand` with copied writable fields | Set `onDuplicate` |
| Delete | `deleteCommand` via `useKQuery.remove` | Set `onDelete` |

`contextMenu={true}` (default) enables defaults when the handler exists; `contextMenu={false}` disables the menu. Partial toggles: `contextMenu={{ defaults: { duplicate: false } }}`. Add entries with `items: [...]` or `items: (row) => [...]`.

```tsx
<KTable query="hellospec.greetings" contextMenu />

<KTreeView
  nodes={tree}
  contextMenu={{
    defaults: { new: false },
    onEdit: (node) => select(node),
    items: [{ label: 'Archive', onSelect: () => archive(node), separatorBefore: true }],
  }}
/>
```

i18n keys: `k.context.edit`, `k.context.new`, `k.context.duplicate`, `k.context.delete` (`apps/home/locale`). Model-row delete runs through `useKQuery.remove` → view `deleteCommand` after `confirmDelete` (`ConfirmHost` in the shell).

App UI imports platform via `@/lib`, `@/k`, `@/components/ui`. Register a Vite/TS alias when convenient (e.g. `@automation/*` → `apps/automation/ui/*`). Views stay one-liners when helpful:

```tsx
export { default } from '@automation/Editor'
```

## Imports

| Import | Role |
|--------|------|
| `@/lib` | Platform: Layout, `t()`, model client, menus, theme, keymap |
| `@/k` | CQRS UI: `KTable`, `KTreeView`, `KCollection`, `KForm`, `useKQuery`, … — [layers](#ui-primitives-vs-k-components) |
| `@/components/ui` | Generic primitives: Button, Input, Dialog, `TreeView`, `DataTable`, … (no backend) |
| `lucide-react` | Icons |
| `@/styles/index.css` | Theme tokens (imported once from `main.tsx`) |

Vite aliases `@` → `internal/spa/src`. `@xyflow/react` and `@xyflow/system` resolve to `internal/spa/vendor/xyflow` (fork of xyflow 13). App views are included in the SPA `tsconfig` / build.

Node drag, select, and `NodeResizer` are React Flow’s own APIs. Edge path editing is `<EdgeSegmentHandle />` in that fork (d3-drag on SVG, same idea as `NodeResizer`). Orthogonal routing math for automation lives in `@/lib/xyflow`.

```tsx
import { t, cn } from '@/lib'
import { KTable, KAppStatus } from '@/k'
import { Button } from '@/components/ui/button'

export default function GreetingList() {
  return (
    <>
      <KTable query="hellospec.greetings" paginated searchable emptyMessage={t('hellospec.empty')} />
      <Button variant="primary">OK</Button>
      <KAppStatus />
    </>
  )
}
```

### Pagination

`KPagination` provides prev/next, manual page entry, and page size. It syncs to `?page=` / `?pageSize=` by default.

- **Flag:** `<KTable paginated />`, `<KKanban paginated />`, or `<KCollection paginated />` — wired through **`useKQuery`** (server `page` / `pageSize`)
- **Composable:** `<KPagination total={n} />`, or `usePaginationParams()` when you own chrome yourself
- **Server:** list queries accept optional `page` / `pageSize`; companion `{listField}Count` returns the total
- **Hotkeys** (core keymap): `Alt+,` previous page, `Alt+.` next page

### Collection / chart / pivot URL state

List presentation settings sync to the address bar (same `replaceState` + `kaizengo:location` pattern as pagination/search):

| UI | Params |
|----|--------|
| `KCollection` view toggle | `?view=table\|kanban\|chart\|pivot` (omitted when default) |
| `KChart` / chart view | `?chart=` preset id, `?chartType=`, draft `?chartX=` / `?chartY=` / `?chartSeries=` / `?chartMeasure=` |
| `KPivot` / pivot view | `?pivotRows=` / `?pivotCols=` (CSV), `?pivotY=` measure field, `?pivotMeasure=` |

Pass `url={false}` to keep state local. Controlled `view={…}` on `KCollection` also disables view URL sync.

### Search / filter / groupBy

`KSearch` is an Odoo-inspired toolbar (multi-field search, AND/OR filters, nested groupBy, saved templates). Syncs to `?q=` / `?searchIn=` / `?domain=` / `?groupBy=`.

```tsx
<KTable query="hellospec.greetings" paginated searchable />
```

- **Flag:** `searchable` on `KTable` / `KKanban` / `KCollection` — `useKQuery` passes filters into `listModelRecordsPage`
- **Composable:** `<KSearch model="hellospec.greeting" fields={…} />` + `useKSearchParams()`
- **Domain:** JSON Odoo-style (`|` / `&` / `!`, leaves `[field, op, value]`)
- **Templates:** saved per model in localStorage (`listSearchTemplates` / `saveSearchTemplate`)
- **Groups:** `{listField}Groups(groupBy: …)` → `{ values, count }[]` (kanban columns)
- **Hotkeys** (core keymap): `Alt+F` focus search, `Alt+Shift+F` filter, `Alt+G` group by

### Charts (Apache ECharts)

`KChart` / `KCollection` chart view render via **Apache ECharts**. Chart presets come from `app.yaml` `models[].charts` (same pattern as `filters`):

```yaml
models:
  - name: app
    charts:
      - id: by_status
        labelKey: appman.chart.by_status
        type: bar                    # default type
        types: [bar, line, area, pie, doughnut]  # UI switcher
        xField: status
        measure: count               # count | sum | avg
        # yField: amount             # required for sum/avg
        # seriesField: category      # optional series split
```

```tsx
<KChart query="appman.apps" searchable />
// or within a collection:
<KCollection query="…" views={['table', 'kanban', 'chart']} card={…} />
```

Supported types: `bar`, `line`, `area`, `pie`, `doughnut`, `scatter`, `radar`. Spec `types` (or `DEFAULT_CHART_TYPES`) drives the in-toolbar type switcher.

**Chart builder:** `KChartView` shows a **Build** button when `fields` are available. Opens `KChartDesigner` — edit type / x / y / series / measure with live preview. **Apply** uses the config immediately; **Save** stores a user preset (with optional **Share with others** and **Set as default**) via GraphQL `chartViewPresets` / `saveChartViewPreset` (falls back to `localStorage`). Defaults apply automatically when opening the chart view.

### Shared query hook

```text
useKQuery → KQueryShell (KSearch + KPagination) → KTableView | KKanbanBoard | KChartView | KPivotView
```

`KStat` is a presentational count card; `KStats` renders a responsive grid of stat cards whose numbers come from CQRS queries (`model`/`query` plus optional `domain`, `aggregate: count | sum | avg | min | max`, and `field` for non-count aggregates). Each stat can link with `href` or a menu `view` name (`BoreholeList`). Home uses `KStat` for unread notifications and mail.

### Overview pages

`KOverview` (`@/k`) is the overview-page card, analogous to `KCollection` for lists: it owns the panel chrome (title, refresh, embedded mode) and dynamically renders an existing widget by config `kind`:

| `kind` | Renders | Main config |
|--------|---------|-------------|
| `stats` | `KStats` | `items: [{ label / labelKey, model / query, domain, aggregate, field, view, href }]` |
| `chart` | `KChart` (toolbar off, URL sync off) | `model` / `query`, `chartId`, `xField`, `yField`, `seriesField`, `measure`, `type`, `types`, `height`, `toolbar` |
| `recent` | `KRecentPanel` (embedded) | `model`, `limit`, `itemForm`, `itemOpen` |
| `map` | `KMapView` (embedded mini map) | `map` (`MapSpec`: layers, height, …), `showLayerPanel`, `itemForm`, `itemOpen` |

```tsx
<KOverview
  title={t('mines.overview.stats')}
  app="mines"
  config={{
    kind: 'stats',
    items: [
      { labelKey: 'mines.overview.stat.boreholes', model: 'borehole', view: 'BoreholeList' },
    ],
  }}
/>
```

In a spec screen, declare `pageComponents` with `kind: overview` and an `overview:` block (`kind: stats | chart | recent | map`, plus that widget's fields; map uses `overview.map` with the same `MapSpec` as `kind: map`). The page layout composes multiple overview cards like any other components:

```yaml
pages:
  - name: MinesOverview
    view:
      col:
        - component: overview_stats
        - row:
            items:
              - component: overview_boreholes_by_state
              - component: overview_map
pageComponents:
  - id: overview_stats
    kind: overview
    labelKey: mines.overview.stats
    overview:
      kind: stats
      items:
        - { labelKey: mines.overview.stat.boreholes, model: borehole, view: BoreholeList }
  - id: overview_boreholes_by_state
    kind: overview
    labelKey: mines.overview.boreholes_by_state
    overview:
      kind: chart
      model: borehole
      xField: state
      type: doughnut
      measure: count
      height: 15rem
  - id: overview_map
    kind: overview
    labelKey: mines.overview.map
    itemForm: BoreholeForm
    itemOpen: dialog
    overview:
      kind: map
      map:
        height: 20rem
        layers:
          - { id: boreholes, label: Boreholes, model: borehole, latField: latitude, lonField: longitude, labelField: name }
```

Register additional widget kinds globally with `registerOverviewWidget('myKind', MyWidget)`; the widget receives `{ config, app, spec, overviewId, refreshToken }`. Pass `children` for a static custom card, or `chrome="embedded"` to drop the `KOverview` panel chrome. `KStats` is also exported standalone for stat grids outside an overview.

`KTable` `type` is `full` (grid), `compact` (tighter rows), or `simple` (title and meta). A collection `defaultView: simple` renders `KTable` with `type="simple"`.

Kanban, chart, and pivot views follow the same idea as tables: presentational boards/charts in `k/` today; new work should extract reusable markup into `ui/` when it does not need the backend (see [UI primitives vs K components](#ui-primitives-vs-k-components)).

- Prefer `query` / `model` props; do not hand-fetch in normal app pages.
- Row click (`itemOpen: dialog`) opens `KForm` with `chrome="plain"` so the dialog title is the only heading. Relation fields (`many2one` / `many2many`) use a searchable picker, not raw ids.
- `widget: status` on a field renders `KStatus`. A form shows the field's enum values as a stepper (current step active). A collection column or card shows only the current value as a badge.
- `widget: image` / `widget: imageThumb` render image previews for URL/computed fields. In kanban cards (`KCollection`) a column with `widget: image` becomes the full-width card preview above the text columns; `imageThumb` is a compact table cell.
- **Forms** (`KForm`):
  - `{app}Views` exposes field `validate { minLength maxLength pattern min max }`; forms validate on blur and submit (required, length, pattern, numeric range/integer). Invalid fields get `aria-invalid`, inline errors, a jump-to-field summary, and notebook tabs/groups show error dots (notebooks auto-switch to the tab containing the first error).
  - Dirty tracking compares the draft against a baseline: `Save` is disabled only while saving or when an edit has no changes; `Discard` resets to baseline (hotkey `Alt+D` / `form-discard`). Dirty forms guard `beforeunload`, dialog close, record switching, Cancel/New.
  - Updates send only dirty fields and coerce cleared optional values to `null` / `""` / `[]` so clearing a value persists.
  - Success feedback uses the shell toast (`showToast` → `ToastHost`); errors stay inline. Header/footer action bars stick while scrolling.
  - When opened from a collection, forms/dialogs show a `< 3 / 42 >` record pager (`KRecordPager`, `Alt+P` / `Alt+N`); collections register their ordered ids via `ScreenRecordProvider`.
  - Titled `group:` sections collapse and are compact-width by default; set `fullWidth: true` (or `width: full`) on a group to span the full form width. Every form layout child (field, group, row/col, box, notebook, component) supports `span` and Tailwind `class` utilities (e.g. `min-w-[16rem] w-1/3 max-w-[24rem]`), applied on its wrapper. `notebook:` tabs follow ARIA tab semantics with arrow/Home/End keys.
  - `KRelationField` supports keyboard navigation, type-to-open, open record (when no form is dirty), and quick-create for simple lookup models. With `autocomplete: true` (or `candidateMode: shadow | list` on a form field item) select/relation dropdowns render as a simple text input; `Autocomplete` shows candidates as inline shadow text or a list below, applies candidates with `Tab` / `Enter` / `Space`, and renders multiple values as chips inside the box. `autoCompleteFields` controls which target fields are searched/completed (`[code, id]`); omitting it uses display-label precedence (`displayName`, `title`, `label`, `code`, `name`). `SearchableCombobox`, `SearchableMultiSelect`, and the `DropdownInput` UI primitive expose the same behavior.
  - `KFormEmbeddedCollection` (one2many lines) buffers drafts in create mode and persists them after the parent is created, adds enum/bool/date editors, Enter-to-next-row / add-row flow, inline row errors, and Escape to cancel a draft/edit.
  - **Tasks pane** (`kind: tasks` page component / `KTasksPanel`) shows `calendar.tasks` linked to the open record (`targetApp` / `targetModel` / `targetRecordId`) with add/edit/delete via the shared task dialog; it self-hides when the calendar app is not loaded. Declare it on a page with `model` set to the parent model. The Duties app has its own auto-injected/explicit `kind: duties` pane (`KDutiesPanel`).
  - **History pane** (`KHistoryPanel`) is a sibling panel outside the form, like the relations pane. Screen layouts get one injected automatically after each form component (all panes stack horizontally; explicit `kind: history` components opt out of injection). It lists automatic model create/update/delete entries with what changed, when, by who, and an optional reason that the acting user can edit. One-level child record changes (e.g. purchase-request lines) appear in the parent's history as related entries. Disable tracking with `history: false` on a model or field. The page header toggles collapse it like the relations pane.
- Presentational escape hatches: `KTableView`, `KKanbanBoard`, or `KCollection` **`items`** mode for ad-hoc client lists. Prefer a **virtual model** + `query=` (see appman) when the data is a platform registry.
- Agent conventions: repo-root `AGENTS.md` and `.cursor/rules/k-components.mdc`.

```tsx
import { KPagination, usePaginationParams } from '@/k'
import { listModelRecordsPage } from '@/lib'

const { page, pageSize, setPage, setPageSize } = usePaginationParams()
const data = await listModelRecordsPage('hellospec', 'greeting', ['message'], { page, pageSize }, 'hellospecGreetings')
// Prefer useKQuery / KTable for normal pages; this is the low-level escape hatch.
```

## Spec-driven pages

```tsx
import { KForm, KTable } from '@/k'

export default function GreetingForm() {
  return (
    <>
      <KForm command="hellospec.postGreeting" />
      <KTable query="hellospec.greetings" paginated searchable />
    </>
  )
}
```

Sibling page sections (forms, collections, cards) get vertical spacing from `ViewHost` (`gap: var(--kg-layout-gap)`). Do not wrap them in an extra spacer unless the page needs a different rhythm.

### Maps

`KMap` (`@/k`) is a generic Leaflet map with toggleable point layers and no backend coupling: pass `layers` with `{ id, label, shape, points }` (each point has `latitude`, `longitude`, optional `label` / `title` / `popup` / `color`) plus optional `center`, `zoom`, `height`, and `onPointClick`. Layer `shape` supports `circle` (default), `square`, `triangle`, `diamond`, `cross`, `plus`, `pin` (aliases `location`, `marker`), `human` (alias `person`), `animal`, `danger` (aliases `warning`, `hazard`), `star`, and `hexagon`; grouped collection maps override the layer color with a per-group palette color and inherit the layer shape. `KMapView` is the spec wrapper for standalone `kind: map` pageComponents: `map.layers` fetches each layer through its model list binding (`latField` / `lonField`), formats tooltips/popups, and opens clicked records via `itemForm` / `itemOpen`. A collection component can also include `map` in its `views:` list (`views: [table, map]`); the map view plots the collection's current rows using the matching `map.layers` entry, so search/filter behavior matches table/kanban/chart. When `groupBy` is active, points are split into toggleable group layers colored from the map palette (panel heading becomes **Groups**), with the same active `groupBy` fields selected in the query. Map markers render at 32px base size and share a **Point scale** slider (0.5×–4×, URL param `mapPointScale`). The legend color swatch opens a color + shape picker; a reset control clears color/shape/order overrides and point scale, and **Delete all custom layers** removes imported attachments for the map. Saved filter templates store the current map legend state (`mapState`) alongside filters/grouping and restore it on apply. Layer visibility toggles live in the map's layer panel. Zoom/pan, legend visibility, legend colors, and layer order are synced to URL params (`mapLat`, `mapLng`, `mapZoom`, `mapLayers`, `mapColors`, `mapOrder`) when `url` is enabled (default); legend width/height persists in localStorage (`kaizengo:map-legend:<key>`). The legend is resizable, items show full-name tooltips, hierarchy groups are indented (multi-field collection grouping creates nested group layers) and derive shades of the root group color unless overridden via the color swatch picker, and layers/groups reorder by drag-and-drop within their hierarchy level. localStorage (`kaizengo:map-view:<key>`) remains a fallback when callers pass `persistenceKey` (`KMapView` and collection map mode do). The reset-view button clears the URL/local saved view and fits the visible layers again (or restores the configured center/zoom). Maps with a `persistenceKey` also show an **Import layer** control backed by the global `maps` app (`maps.attachment` model): images (PNG/JPEG/WebP/GIF) render as georeferenced image overlays, and point sets (GeoJSON Point/MultiPoint, CSV with latitude/longitude columns) render as marker layers; imported layers live alongside system layers and can be toggled, edited, or removed from the legend. The edit dialog changes point layer name/color/shape or image name/opacity/bounds, and for images opens a near-full-screen QGIS-style **Georeferencer**: pan/zoom the source image (wheel, buttons, fit-to-view) to place control points precisely, click the reference map for destination coordinates, then fit an affine transform to apply calculated bounds (control points persist in `controlPoints`). See `apps/mines/app-pageComponents.yaml` (`borehole_list` → `map` view, plus the `overview_map` card in the mines overview page).

On a spec screen (`ScreenRecordProvider`), a successful form save or row delete refetches visible collections and sibling forms. Each form and list also has a refresh control. Switching the active company/site/project remounts the current view so lists and forms reload with the new placement scope.

### Calendar and tasks

`KCalendar` (`@/k`) is a Google-Calendar-style presentational component with month, week, day, and agenda modes. Pass `events` (`KCalendarEvent`: `id`, `title`, `start`, optional `end`, `allDay`, `color`, `subtitle`, `data`), `loading`, `chrome` (`panel` draws its own card frame; `bare` is used inside `KCollection`), and callbacks `onEventClick` / `onSlotClick` (create from an empty day or time slot). It has no backend coupling.

A collection can add **`calendar`** to `views` alongside `table` and `kanban`; `KCollection` then renders `KCalendar` over the same filtered, searched query rows and switches between views through the standard view toggle. Bind the model fields in the view spec:

```yaml
defaultView: calendar
views: [calendar, kanban, table]
calendar:
  startField: startAt
  endField: endAt
  titleField: name
  allDayField: allDay
  subtitleField: targetLabel
  colorField: targetApp
```

`useKQuery` includes the bound fields in the selection set. Clicking an event uses the normal collection `itemClick`/`itemForm` path, and clicking an empty slot calls `ScreenRecordProvider.openCreate` with the start/end/all-day defaults. Filtering, advanced criteria, saved templates, and view URL state are the existing table/collection ones — there is no separate calendar filter UI.

`KTaskDialog` creates, edits, and deletes one `calendar.task` record, including the optional related-record picker (backed by `platformCatalog` and the target model's list query). `KTasksPanel` is the related-tasks pane (`kind: tasks`); the bundled [Calendar app](../apps/calendar.md) uses the same components for its `calendar.task` collection with Calendar/Kanban/Table views. Core calendar copy lives under `k.calendar.*` and `k.tasks.*`.

## View registry

Menu leaves resolve to React components in `internal/spa/src/lib/views/registry.ts`:

```text
{app}Menus → ViewHost → resolveView({ app, view, component, model })
```

| Menu metadata | Resolution |
|---------------|------------|
| `view: GreetingList` (no `path` in spec) | `ModelRecordPage` — layout from `{app}Views` / `SpecLayout` |
| `view: GreetingBoard` with `path: views/GreetingBoard.page.tsx` | Eager glob: `viewByKey.get("hellospec.GreetingBoard")` |
| `component: platform.SearchBar` | `exports.components` → `registerComponentExport` (addon injection) |
| `model:` only | `ModelRecordPage` for record chrome |

Build-time discovery:

```ts
import.meta.glob('@apps/*/views/**/*.page.tsx', { eager: true })
// keys: {app}.{Name}  e.g. hellospec.GreetingBoard
```

Cross-app pages and shell widgets can be registered explicitly in that file when a glob edge case needs it. There is **no** per-app Vite bundle and **no** runtime `/app-assets/<app>/spa.js` load — everything ships in the central `make spa-build` output.

## Auth and routing

- Go owns sessions (`/auth/*`, GraphQL `RequireAuth`).
- The SPA checks `/auth/me` client-side and mounts Login vs shell.
- `react-router` basename `/app`; menu-driven views go through **ViewHost** + the registry above (not one file route per menu leaf).
- The shell app menu renders in the top bar by default. **Preferences** (`/app/preferences`) sets each user's language, menu mode (`top` navbar or `sidebar`), and theme; users with no saved preferences inherit the platform defaults from **Settings → General**. The shell syncs effective preferences after login (`userPreferences` GraphQL), with theme/menu values cached locally only as a startup hint. In sidebar mode the menu is a left-docked sidebar (flat layout like the AI assistant dock, not a card; visibility, width, auto-hide, and edge-reveal persist in `kaizengo:menu-pane`) with a hide/show button in the page title bar before the app/page name. A control row at the bottom of the sidebar switches the menu to the navbar, toggles **auto-hide** (the sidebar overlays content and hides after the pointer leaves), and toggles **reveal at screen edge** (moving the pointer to the outer left edge peeks the hidden/auto-hidden sidebar). The same controls live in a gear dropdown at the end of the top menubar. The pane is drag-resizable on its content-facing edge, scrolls independently, and hides/shows without rebuilding `LayoutMenu`. `LayoutMenu` renders the same menu tree for both placements. On phones the sidebar becomes an overlay drawer with a backdrop. The sidebar tree supports roving focus with arrow keys (Up/Down move, Right expands/enters, Left collapses/returns to parent), Home/End, and Space activation; `Alt+M` focuses the active menu item and opens the pane first when in sidebar mode.
- Capability pages opt in via `/app/pub/<app>/<View>/*` (**PublicViewHost**, no shell/Login); the page must authenticate with its own token, never a session. Used by the `apps/forms` customer wizard.

## Dependencies

Owned by `internal/spa/package.json`: `react`, `react-dom`, `react-router`, Radix, `lucide-react`, `motion`, Tailwind v4, Vite + `@vitejs/plugin-react`.

## Dev

```bash
cd internal/spa && npm run dev
# or from repo root: make dev
```

Open **http://localhost:5173/app/home/home** (default landing). `/` and `/app/` redirect to Home. Production: `make spa-build` → Go serves `internal/spa/dist` at `/app/*`.
