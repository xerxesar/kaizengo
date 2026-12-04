# React SPA platform

How to write app views against the core shell. Platform UI lives in `apps/core/spa` (React + Vite CSR). Primitives come from shadcn/Radix under `@/components/ui`; Motion is used for light shell transitions.

Shell registry, Vite aliases, and GraphQL naming: [Internals](index.md#frontend-data-flow). Go contracts: [Go SDK](go-sdk.md). Workflow: [Development](../development/index.md).

## Idea

```text
apps/core/spa                 →  single React Vite SPA (/app/)
apps/myapp/views/*.page.tsx   →  compiled into the central bundle
```

## Directory

```text
apps/core/spa/src/
  components/ui/      # shadcn-style primitives
  components/shell/   # Layout, menus, search, layout-bits
  components/k/       # CQRS widgets (useKQuery, KTable, KForm, KCollection, …)
  lib/                # auth, gql, i18n, menus, model-client
  pages/              # Login
  styles/             # tokens + themes
```

## Imports

| Import | Role |
|--------|------|
| `@/lib` | Platform: Layout, `t()`, model client, menus, theme, keymap |
| `@/k` | Spec-driven CQRS UI: `KTable`, `KKanban`, `KCollection`, `KForm`, `useKQuery`, … |
| `@/components/ui` | Button, Input, Alert, Select, Dialog, … |
| `lucide-react` | Icons |
| `@/styles/index.css` | Theme tokens (imported once from `main.tsx`) |

Vite aliases `@` → `apps/core/spa/src`. App views are included in the SPA `tsconfig` / build.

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

`KStat` is a count card. Home uses it for unread notifications and mail, linking to those screens.

`KTable` `type` is `full` (grid), `compact` (tighter rows), or `simple` (title and meta). A collection `defaultView: simple` renders `KTable` with `type="simple"`.
```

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

On a spec screen (`ScreenRecordProvider`), a successful form save or row delete refetches visible collections and sibling forms. Each form and list also has a refresh control.

## View registry

Menu leaves resolve to React components in `apps/core/spa/src/lib/views/registry.ts`:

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

Cross-app pages and shell widgets can be registered explicitly when a glob edge case needs it (see `settings.Domains` in the same file). There is **no** per-app Vite bundle and **no** runtime `/app-assets/<app>/spa.js` load — everything ships in the central `make spa-build` output.

## Auth and routing

- Go owns sessions (`/auth/*`, GraphQL `RequireAuth`).
- The SPA checks `/auth/me` client-side and mounts Login vs shell.
- `react-router` basename `/app`; menu-driven views go through **ViewHost** + the registry above (not one file route per menu leaf).

## Dependencies

Owned by `apps/core/spa/package.json`: `react`, `react-dom`, `react-router`, Radix, `lucide-react`, `motion`, Tailwind v4, Vite + `@vitejs/plugin-react`.

## Dev

```bash
cd apps/core/spa && npm run dev
# or from repo root: make dev
```

Open **http://localhost:5173/app/core/home** (default landing). `/` and `/app/` redirect to Core Home. Production: `make spa-build` → Go serves `apps/core/spa/dist` at `/app/*`.
