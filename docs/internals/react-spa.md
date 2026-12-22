# React SPA platform

How to write app views against the core shell. Platform UI lives in `internal/spa` (React + Vite CSR). Primitives come from shadcn/Radix under `@/components/ui`; Motion is used for light shell transitions.

Shell registry, Vite aliases, and GraphQL naming: [Internals](index.md#frontend-data-flow). Go contracts: [Go SDK](go-sdk.md). Workflow: [Development](../development/index.md).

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
| `StatCard` | `KStat` | SPA link routing (`onSpaLinkClick`) |
| `PaginationBar` | `KPagination` | URL sync, keymap ids (`k-page-prev` / `k-page-next`) |
| `Panel` | `KForm`, `KCollection` (chrome) | Record shell; collections still use `kRecordShell*` classes — migrate to `Panel` over time |
| `Button`, `Input`, `Dialog`, … | `KForm`, `KSearch`, `KRelationField`, … | CQRS, keymap, model metadata |
| `ContextMenu` | `KContextMenu`, row/tree menus | i18n action labels (`k.context.*`) |

### K component inventory

| K component | UI primitive(s) | Status |
|-------------|-----------------|--------|
| `KTable` / `KTableView` | `Table*`, `SimpleList`, `TableGroupHeaderRow` | **wired** |
| `KTreeView` | `TreeView`, `ContextMenu` | **wired** |
| `KKanban` / `KKanbanBoard` | `KanbanBoard`, `KanbanColumn`, `KanbanCard` | **wired** |
| `KStat` | `StatCard` / `StatCardLink` | **wired** |
| `KPagination` | `PaginationBar` + `Button` / `Input` / `Select` | **wired** (chrome) |
| `DataTable` (`@/lib`) | Full `Table*` composition | **wired** |
| `KForm` / `KFormField` | `Panel`, `Button`, `Input`, relation UI | partial — form chrome uses style tokens |
| `KSearch` | `Button`, `Input`, `DropdownMenu`, dialogs | partial — toolbar layout in K |
| `KChart` / `KChartView` | `chart-canvas` (K) + ECharts | **TODO:** `ui/chart-frame` |
| `KPivot` / `KPivotView` | inline `<table>` | **TODO:** `Table*` |
| `KCollection` | `Panel` + view switcher + delegates to K* views | partial |
| `KQueryShell` | layout only | composes `KSearch` + `KPagination` |
| `KStatus` | `Badge` + field widget registry | **wired** |
| `KDataRefreshButton` | `Button` | **wired** |
| `KAppStatus` | `Alert`, `Progress` | **wired** |
| `KRelationField` | `Input`, combobox patterns | partial |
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

`KTableView` is the Kaizen layer on the **`Table*` primitives** (`TableContainer`, `TableHead`, `TableCell`, `TableGroupHeaderRow`, `SimpleList`, …): field widgets, nested group-by, row context menus, and `simple` / `compact` densities. `DataTable` is the generic row/column grid for shell pages. `KTable` wraps `KTableView` with `useKQuery` and `KQueryShell`.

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

`KStat` is a count card. Home uses it for unread notifications and mail, linking to those screens.

`KTable` `type` is `full` (grid), `compact` (tighter rows), or `simple` (title and meta). A collection `defaultView: simple` renders `KTable` with `type="simple"`.

Kanban, chart, and pivot views follow the same idea as tables: presentational boards/charts in `k/` today; new work should extract reusable markup into `ui/` when it does not need the backend (see [UI primitives vs K components](#ui-primitives-vs-k-components)).

- Prefer `query` / `model` props; do not hand-fetch in normal app pages.
- Row click (`itemOpen: dialog`) opens `KForm` with `chrome="plain"` so the dialog title is the only heading. Relation fields (`many2one` / `many2many`) use a searchable picker, not raw ids.
- `widget: status` on a field renders `KStatus`. A form shows the field's enum values as a stepper (current step active). A collection column or card shows only the current value as a badge.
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

On a spec screen (`ScreenRecordProvider`), a successful form save or row delete refetches visible collections and sibling forms. Each form and list also has a refresh control. Switching the active company/site/project remounts the current view so lists and forms reload with the new placement scope.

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

## Dependencies

Owned by `internal/spa/package.json`: `react`, `react-dom`, `react-router`, Radix, `lucide-react`, `motion`, Tailwind v4, Vite + `@vitejs/plugin-react`.

## Dev

```bash
cd internal/spa && npm run dev
# or from repo root: make dev
```

Open **http://localhost:5173/app/home/home** (default landing). `/` and `/app/` redirect to Home. Production: `make spa-build` → Go serves `internal/spa/dist` at `/app/*`.
