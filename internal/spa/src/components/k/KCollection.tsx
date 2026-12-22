import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { formScreenFromCatalogView, modelFormScreenPath, navigateApp, type NavClick } from '@/lib/menu-route'
import { fetchModelViews, formViewForModel, type ModelView } from '@/lib/model-client'
import { usePageView } from '@/lib/page-view'
import { BarChart3, Columns3, Grid3x3, List, Plus, Table2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Progress } from '@/components/ui/progress'
import type { ModelRecord } from '@/lib/model-client'
import { resolveFieldWidget } from '@/lib/field-widgets'
import './KContextRecords'
import type { Column } from '@/lib/types'
import { getI18n } from '@/lib/i18n-context'
import { humanizeLabel, looksLikeMessageKey, translateOr } from '@/lib/labels'
import { kRecordShellBodyClass, kRecordShellClass, kRecordShellHeaderClass } from '@/lib/styles/classes'
import { cn } from '@/lib/utils'
import { KChartView, chartConfigFromPreset, DEFAULT_CHART_TYPES, type KChartMeasure, type KChartType } from './KChart'
import { KKanbanBoard, type KKanbanColumn } from './KKanban'
import { KPagination } from './KPagination'
import { KPivotView, type KPivotMeasure } from './KPivot'
import { KDataRefreshButton } from './KDataRefreshButton'
import { KQueryShell } from './KQueryShell'
import { KTableView, type KContextMenuOptions } from './KTable'
import { useKModelRowContextMenu } from './useKModelRowContextMenu'
import {
  DEFAULT_PAGE_SIZE,
  sliceItems,
  usePaginationParams,
  type PaginationParamsOptions,
} from './pagination'
import {
  enableConfig,
  useKQuery,
  type KQueryPaginationConfig,
  type KQuerySearchConfig,
} from './useKQuery'
import {
  resolveFormCatalogView,
  resolveItemClick,
  type KCollectionItemClick,
  type KCollectionItemOpen,
} from './k-collection-click'
import { recordIdOf, useScreenRecordOptional } from './k-screen-record'
import { useCollectionViewParam } from './url-state'

function inboxUnreadRowClass(row: Record<string, unknown>): string | undefined {
  if (row.read === false) {
    return 'bg-[var(--kg-surface-muted)] [&_span:first-child]:font-semibold'
  }
  return undefined
}

function inboxRowClassName(modelRef: string) {
  const name = modelRef.trim()
  if (!name.endsWith('.notification') && !name.endsWith('.mail')) return undefined
  return inboxUnreadRowClass
}

export type KCollectionView = 'table' | 'kanban' | 'chart' | 'pivot' | 'simple'

export type KCollectionChartConfig = {
  /** Prefer a named appspec chart preset when available. */
  chartId?: string
  xField?: string
  yField?: string
  measure?: KChartMeasure
  seriesField?: string
  type?: KChartType
  types?: KChartType[]
}

export type KCollectionPivotConfig = {
  rowFields?: string[]
  colFields?: string[]
  measureField?: string
  measure?: KPivotMeasure
}

export type KCollectionGroupBy<T> = {
  id: string
  label: string
  valueOf: (item: T) => string
  labelOf?: (value: string) => string
  columns?: KKanbanColumn[]
}

export type KCollectionFilter<T> = {
  id: string
  label: string
  valueOf: (item: T) => string | boolean | Array<string | boolean>
  options?: Array<{ value: string; label: string }>
}

export type KCollectionPaginationConfig = KQueryPaginationConfig
export type KCollectionSearchConfig = KQuerySearchConfig

const DEFAULT_VIEWS: KCollectionView[] = ['table', 'kanban']

function collectionCell(item: ModelRecord, col: Column<ModelRecord>) {
  const Widget = resolveFieldWidget(col.widget)
  if (!Widget) return String(item[col.key] ?? '')
  return (
    <Widget
      value={item[col.key]}
      record={item}
      field={{ key: col.key, label: col.label, type: col.type, values: col.values }}
      surface="collection"
      readOnly
    />
  )
}

function defaultCollectionCard(item: ModelRecord, columns: Column<ModelRecord>[]) {
  const cols = columns.filter((col) => col.key !== 'id').slice(0, 3)
  const title = cols[0]
  const rest = cols.slice(1)
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      {title ? (
        <div className="truncate text-sm font-medium text-[var(--kg-text)]">
          {collectionCell(item, title)}
        </div>
      ) : null}
      {rest.map((col) => (
        <div key={col.key} className="truncate text-xs text-[var(--kg-text-muted)]">
          {collectionCell(item, col)}
        </div>
      ))}
    </div>
  )
}

type SharedProps = {
  view?: KCollectionView
  defaultView?: KCollectionView
  onViewChange?: (view: KCollectionView) => void
  /** Which views appear in the toggle (default: table + kanban). */
  views?: KCollectionView[]
  /** Sync selected view to `?view=` (default true when uncontrolled). */
  url?: boolean
  emptyMessage?: string
  /** Header title. Spec `label` / `labelKey` wins when unset. */
  title?: string
  titleKey?: string
  className?: string
  /** @deprecated use className */
  class?: string
  /** `embedded` omits list chrome (header, search, filters) — notebook child tables. */
  chrome?: 'panel' | 'embedded'
  /** Extra controls in the collection header (before the view toggle). */
  headerExtra?: ReactNode
}

type QueryProps<T extends Record<string, unknown> = ModelRecord> = SharedProps & {
  query?: string
  model?: string
  /** Named spec screen to bind. */
  screen?: string
  card?: (item: T) => ReactNode
  paginated?: boolean | KCollectionPaginationConfig
  searchable?: boolean | KCollectionSearchConfig
  /** Kanban column field (defaults to KSearch groupBy[0]). */
  groupByField?: string
  /** Override table columns from the list view. */
  columns?: Column<T>[]
  keyOf?: (item: T) => string
  actions?: (item: T) => ReactNode
  deletable?: boolean
  /** Right-click table rows. Default `true` when query-backed. */
  contextMenu?: boolean | KContextMenuOptions<ModelRecord>
  chart?: KCollectionChartConfig
  pivot?: KCollectionPivotConfig
  onerror?: (message: string) => void
  refreshToken?: number
  /** Domain always merged into list queries (parent scoping). */
  fixedDomain?: import('./search/types').Domain
  /**
   * Row/card click behavior. Default `openForm` opens the model form
   * (inline on the screen, otherwise a dialog). Override with `onItemClick`.
   */
  itemClick?: KCollectionItemClick
  /** How openForm presents: auto (default), inline, dialog, or navigate. */
  itemOpen?: KCollectionItemOpen
  /** Custom handler; when set, replaces default `itemClick` behavior. */
  onItemClick?: (item: T, event?: NavClick) => void
  /** @deprecated use itemClick: 'none' */
  linkForm?: boolean
  items?: undefined
}

type ItemsProps<T extends Record<string, unknown>> = SharedProps & {
  items: T[]
  columns: Column<T>[]
  card: (item: T) => ReactNode
  searchIn?: Array<keyof T | ((item: T) => string)>
  searchPlaceholder?: string
  groupBy?: Array<KCollectionGroupBy<T>>
  defaultGroupBy?: string
  groupByValue?: string
  onGroupByChange?: (id: string) => void
  filters?: Array<KCollectionFilter<T>>
  keyOf?: (item: T) => string
  keyField?: string
  actions?: (item: T) => ReactNode
  /** Client-side pagination over filtered items (items mode only). */
  paginated?: boolean | KCollectionPaginationConfig
  chart?: KCollectionChartConfig
  pivot?: KCollectionPivotConfig
  loading?: boolean
  query?: undefined
  model?: undefined
}

export type KCollectionProps<T extends Record<string, unknown> = ModelRecord> =
  | QueryProps<T>
  | ItemsProps<T>

type SelectOption = { value: string; label: string }

const ALL = '__all__'
const NONE = '__none__'

function asStrings(value: string | boolean | Array<string | boolean>): string[] {
  const list = Array.isArray(value) ? value : [value]
  return list.map((v) => String(v))
}

function isQueryMode(props: { query?: string; model?: string }): props is QueryProps {
  return Boolean(props.query?.trim() || props.model?.trim())
}

const VIEW_META: Record<
  KCollectionView,
  { label: string; icon: typeof Table2 }
> = {
  table: { label: 'Table', icon: Table2 },
  kanban: { label: 'Kanban', icon: Columns3 },
  chart: { label: 'Chart', icon: BarChart3 },
  pivot: { label: 'Pivot', icon: Grid3x3 },
  simple: { label: 'List', icon: List },
}

function normalizeViews(views?: KCollectionView[]): KCollectionView[] {
  const list = views?.length ? views : DEFAULT_VIEWS
  return [...new Set(list)]
}

function initialView(
  views: KCollectionView[],
  preferred?: KCollectionView,
): KCollectionView {
  if (preferred && views.includes(preferred)) return preferred
  return views[0] ?? 'table'
}

function ViewToggle(props: {
  view: KCollectionView
  views: KCollectionView[]
  onChange: (view: KCollectionView) => void
}) {
  if (props.views.length <= 1) return null

  return (
    <div
      className="inline-flex shrink-0 overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)]"
      role="group"
      aria-label="Collection view"
    >
      {props.views.map((id) => {
        const meta = VIEW_META[id]
        const Icon = meta.icon
        return (
          <Button
            key={id}
            type="button"
            size="sm"
            variant={props.view === id ? 'secondary' : 'ghost'}
            aria-pressed={props.view === id}
            aria-label={meta.label}
            className="!rounded-none px-2.5"
            onClick={() => props.onChange(id)}
          >
            <Icon className="size-4" aria-hidden />
            {meta.label}
          </Button>
        )
      })}
    </div>
  )
}

function collectionHeading(opts: {
  title?: string
  titleKey?: string
  app?: string
  model?: string
  viewName?: string
  specLabel?: string | null
  specLabelKey?: string | null
}): string {
  const i18n = getI18n()
  const explicit = opts.title?.trim()
  if (explicit) return explicit
  const key = opts.titleKey?.trim() || opts.specLabelKey?.trim()
  const label = opts.specLabel?.trim()
  if (key || label) {
    const text = key
      ? translateOr(i18n.t, [key], label || humanizeLabel(key.split('.').pop() || ''))
      : label || ''
    if (text && !looksLikeMessageKey(text)) return text
  }
  const app = opts.app?.trim() || ''
  const model = opts.model?.trim() || ''
  const id = opts.viewName?.includes('.') ? opts.viewName.slice(opts.viewName.lastIndexOf('.') + 1) : ''
  const fallback = humanizeLabel(model) || 'Records'
  return translateOr(
    i18n.t,
    [
      app && id ? `${app}.collection.${id}` : '',
      app && model ? `${app}.menu.${model}s` : '',
      app && model ? `${app}.menu.${model}` : '',
    ].filter(Boolean),
    fallback,
  )
}

function fieldLabelOf(
  fields: Array<{ key: string; label: string }>,
  field: string,
): string {
  return fields.find((f) => f.key === field)?.label ?? field
}

function defaultCategoryField(
  columns: Array<{ key: string }>,
  groupBy: string[],
  explicit?: string,
): string {
  if (explicit?.trim()) return explicit.trim()
  if (groupBy[0]?.trim()) return groupBy[0].trim()
  const skip = new Set(['id', 'updatedAt', 'createdAt'])
  const col = columns.find((c) => !skip.has(c.key))
  return col?.key ?? columns[0]?.key ?? ''
}

function defaultPivotFields(
  columns: Array<{ key: string }>,
  groupBy: string[],
  rowFields?: string[],
  colFields?: string[],
): { rowFields: string[]; colFields: string[] } {
  const rows = rowFields?.filter(Boolean) ?? []
  const cols = colFields?.filter(Boolean) ?? []
  if (rows.length) {
    return { rowFields: rows, colFields: cols }
  }
  if (groupBy[0]?.trim()) {
    return {
      rowFields: [groupBy[0].trim()],
      colFields: groupBy[1]?.trim() ? [groupBy[1].trim()] : cols,
    }
  }
  const skip = new Set(['id', 'updatedAt', 'createdAt'])
  const col = columns.find((c) => !skip.has(c.key))
  return { rowFields: col ? [col.key] : [], colFields: cols }
}

function OptionSelect(props: {
  label: string
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <div className={cn('flex min-w-[9rem] flex-col gap-1', props.className)}>
      <span className="text-xxs font-medium uppercase tracking-wide text-[var(--kg-text-muted)]">
        {props.label}
      </span>
      <Select value={props.value} onValueChange={props.onChange}>
        <SelectTrigger aria-label={props.label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {props.options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/**
 * Collection shell: table | kanban over one data source.
 * Prefer `query`/`model` (useKQuery + server search/pagination).
 * Pass `items` for non-CQRS lists (client filter / optional client page).
 */
export function KCollection<T extends Record<string, unknown> = ModelRecord>(
  props: KCollectionProps<T>,
) {
  if (isQueryMode(props)) {
    return <KCollectionQuery {...(props as QueryProps<T>)} />
  }
  return <KCollectionItems {...(props as ItemsProps<T>)} />
}

function KCollectionQuery<T extends Record<string, unknown> = ModelRecord>(props: QueryProps<T>) {
  const kq = useKQuery({
    query: props.query,
    model: props.model,
    screen: props.screen,
    paginated: props.paginated,
    searchable: props.searchable,
    groupByField: props.groupByField,
    refreshToken: props.refreshToken,
    fixedDomain: props.fixedDomain,
    onerror: props.onerror,
  })
  const specViews = (kq.view?.views ?? []).filter((item): item is KCollectionView =>
    item === 'table' || item === 'kanban' || item === 'chart' || item === 'pivot' || item === 'simple',
  )
  const availableViews = useMemo(
    () => normalizeViews(props.views ?? (specViews.length ? specViews : undefined)),
    [props.views, kq.view?.views],
  )
  const specDefault = specViews.includes(kq.view?.defaultView as KCollectionView)
    ? (kq.view?.defaultView as KCollectionView)
    : undefined
  const defaultView = initialView(availableViews, props.defaultView ?? specDefault ?? 'kanban')
  const useUrl = props.view == null && props.url !== false
  const [urlView, setUrlView] = useCollectionViewParam({
    url: useUrl,
    allowed: availableViews,
    defaultView,
  })
  const view = (props.view ?? urlView) as KCollectionView

  function setView(next: KCollectionView) {
    if (!availableViews.includes(next)) return
    if (props.view == null) setUrlView(next)
    props.onViewChange?.(next)
  }

  const columns = props.columns ?? (kq.columns as Column<T>[])
  const items = kq.items as T[]
  const columnField = kq.columnField
  const kanbanColumns = kq.groupColumns
  const pivotFields = defaultPivotFields(
    columns,
    kq.groupByFields,
    props.pivot?.rowFields,
    props.pivot?.colFields,
  )
  const chartPresets = useMemo(
    () =>
      (kq.view?.chartPresets ?? [])
        .map((p) => chartConfigFromPreset(p))
        .filter((p): p is NonNullable<typeof p> => Boolean(p)),
    [kq.view?.chartPresets],
  )

  const { view: screenView } = usePageView()
  const screenRecord = useScreenRecordOptional()
  const modelRef = kq.modelRef
  const rowClassName = useMemo(() => inboxRowClassName(modelRef), [modelRef])
  const [catalogViews, setCatalogViews] = useState<ModelView[]>([])
  useEffect(() => {
    if (!kq.app) return
    let cancelled = false
    void fetchModelViews(kq.app).then((views) => {
      if (!cancelled) setCatalogViews(views)
    })
    return () => {
      cancelled = true
    }
  }, [kq.app])

  const itemClickConfig = useMemo(() => {
    if (props.linkForm === false) {
      return resolveItemClick({ itemClick: 'none' })
    }
    return resolveItemClick({
      itemClick: props.itemClick,
      itemOpen: props.itemOpen,
      specItemClick: kq.view?.itemClick,
      specItemForm: kq.view?.itemForm,
      specItemOpen: kq.view?.itemOpen,
      screenView: screenView || undefined,
      catalogViews,
    })
  }, [
    props.itemClick,
    props.itemOpen,
    props.linkForm,
    kq.view?.itemClick,
    kq.view?.itemForm,
    kq.view?.itemOpen,
    screenView,
    catalogViews,
  ])
  const createFormView = useMemo(() => {
    if (props.linkForm === false || !screenRecord) return ''
    const model = kq.model?.trim() || kq.view?.model?.trim() || ''
    if (!model) return ''
    const ref = kq.view?.itemForm?.trim() ?? ''
    const name = ref
      ? resolveFormCatalogView(ref, screenView || undefined, catalogViews)
      : formViewForModel(catalogViews, model)?.name
    if (!name) return ''
    const form = catalogViews.find((view) => view.kind === 'form' && view.name === name)
    if (!form) return ''
    if (!(form.createCommand?.trim() || kq.view?.createCommand?.trim())) return ''
    return form.name
  }, [
    props.linkForm,
    screenRecord,
    kq.model,
    kq.view?.model,
    kq.view?.itemForm,
    kq.view?.createCommand,
    screenView,
    catalogViews,
  ])
  const createScreen = useMemo(() => {
    if (!createFormView) return ''
    const screen = formScreenFromCatalogView(createFormView) ?? ''
    if (!screen) return ''
    return catalogViews.some((view) => view.kind === 'screen' && view.name === screen)
      ? screen
      : ''
  }, [createFormView, catalogViews])
  const createLabel = useMemo(() => {
    const app = kq.app?.trim() ?? ''
    const model = kq.model?.trim() ?? ''
    const labelKey = app && model ? `${app}.menu.${model}_new` : ''
    return translateOr(
      getI18n().t,
      [labelKey],
      `New ${humanizeLabel(model)}`,
    )
  }, [kq.app, kq.model])
  const rowContextMenuItems = useKModelRowContextMenu(kq, {
    contextMenu: isQueryMode(props) ? (props.contextMenu ?? true) : false,
    catalogViews,
    itemClick: itemClickConfig,
  })

  const openFormEnabled =
    itemClickConfig.action === 'openForm' && Boolean(modelRef && screenRecord) && !props.onItemClick
  const selectedRecordId =
    openFormEnabled && modelRef && screenRecord
      ? screenRecord.selectedId(modelRef)
      : ''
  const openedQueued = useRef('')
  useEffect(() => {
    if (!openFormEnabled || !modelRef || !screenRecord) return
    if (itemClickConfig.open !== 'dialog') return
    const id = screenRecord.selectedId(modelRef)
    if (!id) return
    const token = `${modelRef}:${id}:${itemClickConfig.formView ?? ''}`
    if (openedQueued.current === token) return
    openedQueued.current = token
    screenRecord.openRecord(modelRef, id, {
      view: itemClickConfig.formView,
      open: 'dialog',
    })
  }, [
    openFormEnabled,
    modelRef,
    screenRecord,
    selectedRecordId,
    itemClickConfig.open,
    itemClickConfig.formView,
  ])

  function itemKey(item: T, index: number): string {
    return props.keyOf?.(item) ?? recordIdOf(item as Record<string, unknown>) ?? String(index)
  }

  function handleItemClick(item: T, event?: NavClick) {
    if (props.onItemClick) {
      props.onItemClick(item, event)
      return
    }
    if (!screenRecord || !modelRef) return
    const click =
      props.linkForm === false
        ? resolveItemClick({ itemClick: 'none' })
        : resolveItemClick({
            itemClick: props.itemClick,
            itemOpen: props.itemOpen,
            specItemClick: kq.view?.itemClick,
            specItemForm: kq.view?.itemForm,
            specItemOpen: kq.view?.itemOpen,
            screenView: screenView || undefined,
            catalogViews,
          })
    if (click.action !== 'openForm') return
    const id = recordIdOf(item as Record<string, unknown>)
    if (!id) return
    screenRecord.openRecord(modelRef, id, {
      view: click.formView,
      open: click.open,
      app: kq.app,
      event,
    })
  }

  const openHandlers =
    props.onItemClick || openFormEnabled
      ? {
          onRowClick: handleItemClick,
          onCardClick: handleItemClick,
          selectedRowKey: openFormEnabled && selectedRecordId ? selectedRecordId : undefined,
          selectedCardKey: openFormEnabled && selectedRecordId ? selectedRecordId : undefined,
        }
      : {}

  const heading = collectionHeading({
    title: props.title,
    titleKey: props.titleKey,
    app: kq.app,
    model: kq.view?.model || kq.model,
    viewName: kq.view?.name,
    specLabel: kq.view?.label,
    specLabelKey: kq.view?.labelKey,
  })

  const embedded = props.chrome === 'embedded'

  const tableBody = (
        <KQueryShell
          query={kq}
          emptyMessage={props.emptyMessage}
          showRefresh={!embedded}
          toolbar={
            embedded && props.headerExtra ? (
              <div className="flex justify-end">{props.headerExtra}</div>
            ) : undefined
          }
        >
      {view === 'kanban' ? (
        <KKanbanBoard
          items={items}
          columns={kanbanColumns}
          columnOf={(item) =>
            columnField ? String((item as ModelRecord)[columnField] ?? '') : 'all'
          }
          nestedGroupField={kq.nestedGroupField || undefined}
          nestedGroupLabel={(value) => {
            const field = kq.searchFields.find((f) => f.key === kq.nestedGroupField)
            return field ? `${field.label}: ${value}` : value
          }}
          card={
            props.card ??
            ((item) => defaultCollectionCard(item as ModelRecord, columns as Column<ModelRecord>[]))
          }
          keyOf={props.keyOf ?? ((item) => itemKey(item as T, 0))}
          onCardClick={openHandlers.onCardClick}
          selectedCardKey={openHandlers.selectedCardKey}
        />
      ) : view === 'chart' ? (
        <KChartView
          rows={items}
          presets={chartPresets}
          chartId={props.chart?.chartId}
          xField={
            props.chart?.xField?.trim() ||
            (chartPresets.length
              ? undefined
              : defaultCategoryField(columns, kq.groupByFields))
          }
          yField={props.chart?.yField}
          measure={props.chart?.measure}
          seriesField={
            props.chart?.seriesField ?? (kq.nestedGroupField || undefined)
          }
          type={props.chart?.type}
          types={props.chart?.types}
          fields={kq.searchFields}
          model={kq.modelRef || undefined}
          fieldLabel={(field) => fieldLabelOf(kq.searchFields, field)}
          url={props.url !== false}
        />
      ) : view === 'pivot' ? (
        <KPivotView
          rows={items}
          rowFields={pivotFields.rowFields}
          colFields={pivotFields.colFields}
          measureField={props.pivot?.measureField}
          measure={props.pivot?.measure}
          fields={kq.searchFields}
          fieldLabel={(field) => fieldLabelOf(kq.searchFields, field)}
          url={props.url !== false}
        />
      ) : (
        <KTableView
          type={view === 'simple' ? 'simple' : 'full'}
          columns={columns}
          rows={items}
          groupBy={kq.groupByFields}
          fieldLabel={(field) => fieldLabelOf(kq.searchFields, field)}
          keyOf={props.keyOf ?? ((row) => itemKey(row as T, 0))}
          onRowClick={openHandlers.onRowClick}
          selectedRowKey={openHandlers.selectedRowKey}
          rowClassName={rowClassName}
          rowContextMenuItems={isQueryMode(props) ? rowContextMenuItems : undefined}
          actions={
            props.actions ??
            (props.deletable
              ? (row) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void kq.remove(String((row as ModelRecord).id))}
                  >
                    Delete
                  </Button>
                )
              : undefined)
          }
        />
      )}
        </KQueryShell>
  )

  if (embedded) {
    return <div className={cn('min-w-0', props.className ?? props.class)}>{tableBody}</div>
  }

  return (
    <section className={cn(kRecordShellClass, props.className ?? props.class)}>
      <header className={kRecordShellHeaderClass}>
        <KDataRefreshButton onClick={() => void kq.refresh()} loading={kq.loading} />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--kg-text)]">
          {heading}
        </h2>
        {kq.paginated || kq.searchable ? (
          <span className="shrink-0 text-xs tabular-nums text-[var(--kg-text-muted)]">
            {kq.total}
          </span>
        ) : null}
        {props.headerExtra ? <span className="shrink-0">{props.headerExtra}</span> : null}
        {createFormView && screenRecord ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (createScreen) {
                screenRecord.clearRecord(modelRef)
                navigateApp(modelFormScreenPath(kq.app, createScreen))
              } else {
                screenRecord.openCreate(modelRef, { view: createFormView })
              }
            }}
          >
            <Plus className="size-4" aria-hidden />
            {createLabel}
          </Button>
        ) : null}
        <ViewToggle view={view} views={availableViews} onChange={setView} />
      </header>
      <div className={kRecordShellBodyClass}>{tableBody}</div>
    </section>
  )
}

/** Escape hatch for custom / non-CQRS item lists (e.g. appman). */
function KCollectionItems<T extends Record<string, unknown>>(props: ItemsProps<T>) {
  const paging = enableConfig<KCollectionPaginationConfig>(props.paginated)
  const pageOpts: PaginationParamsOptions = {
    defaultPageSize: paging?.pageSize ?? DEFAULT_PAGE_SIZE,
    pageSizeOptions: paging?.pageSizeOptions,
    pageParam: paging?.pageParam,
    pageSizeParam: paging?.pageSizeParam,
    url: paging ? paging.url !== false : false,
  }
  const pagination = usePaginationParams(pageOpts)

  const availableViews = useMemo(
    () => normalizeViews(props.views),
    [props.views],
  )
  const defaultView = initialView(availableViews, props.defaultView ?? 'kanban')
  const useUrl = props.view == null && props.url !== false
  const [urlView, setUrlView] = useCollectionViewParam({
    url: useUrl,
    allowed: availableViews,
    defaultView,
  })
  const [query, setQuery] = useState('')
  const [internalGroupBy, setInternalGroupBy] = useState(
    props.defaultGroupBy ?? props.groupBy?.[0]?.id ?? '',
  )
  const [filterValues, setFilterValues] = useState<Record<string, string>>({})

  const view = (props.view ?? urlView) as KCollectionView
  const groupById = props.groupByValue ?? internalGroupBy

  function setView(next: KCollectionView) {
    if (!availableViews.includes(next)) return
    if (props.view == null) setUrlView(next)
    props.onViewChange?.(next)
  }

  function setGroupBy(id: string) {
    if (props.groupByValue == null) setInternalGroupBy(id)
    props.onGroupByChange?.(id)
  }

  function setFilter(id: string, value: string) {
    setFilterValues((prev) => ({ ...prev, [id]: value }))
  }

  function filterValue(id: string): string {
    return filterValues[id] ?? ALL
  }

  const activeGroup = useMemo(
    () => props.groupBy?.find((g) => g.id === groupById),
    [props.groupBy, groupById],
  )

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return props.items
    const keys = props.searchIn
    return props.items.filter((item) => {
      if (!keys?.length) {
        return Object.values(item).some((v) => String(v ?? '').toLowerCase().includes(q))
      }
      return keys.some((key) => {
        const text = typeof key === 'function' ? key(item) : String(item[key] ?? '')
        return text.toLowerCase().includes(q)
      })
    })
  }, [props.items, props.searchIn, query])

  const filtered = useMemo(() => {
    const filters = props.filters ?? []
    if (!filters.length) return searched
    return searched.filter((item) =>
      filters.every((filter) => {
        const selected = filterValue(filter.id)
        if (selected === ALL) return true
        return asStrings(filter.valueOf(item)).includes(selected)
      }),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searched, props.filters, filterValues])

  const paged = useMemo(() => {
    if (!paging) return filtered
    return sliceItems(filtered, pagination.page, pagination.pageSize)
  }, [filtered, paging, pagination.page, pagination.pageSize])

  const groupOptions = useMemo<SelectOption[]>(
    () => [
      { value: NONE, label: 'None' },
      ...(props.groupBy ?? []).map((g) => ({ value: g.id, label: g.label })),
    ],
    [props.groupBy],
  )

  function filterOptions(filter: KCollectionFilter<T>): SelectOption[] {
    if (filter.options?.length) {
      return [{ value: ALL, label: 'All' }, ...filter.options]
    }
    const seen = new Map<string, string>()
    for (const item of props.items) {
      for (const raw of asStrings(filter.valueOf(item))) {
        if (!seen.has(raw)) seen.set(raw, raw)
      }
    }
    return [
      { value: ALL, label: 'All' },
      ...[...seen.entries()].map(([value, label]) => ({ value, label })),
    ]
  }

  const kanbanColumns = useMemo<KKanbanColumn[]>(() => {
    const group = activeGroup
    if (!group || groupById === NONE) return [{ id: 'all', label: 'All' }]
    if (group.columns?.length) return group.columns

    const order: string[] = []
    const seen = new Set<string>()
    for (const item of filtered) {
      const id = group.valueOf(item)
      if (!seen.has(id)) {
        seen.add(id)
        order.push(id)
      }
    }
    return order.map((id) => ({
      id,
      label: group.labelOf?.(id) ?? id,
    }))
  }, [activeGroup, filtered, groupById])

  const visible = paging ? paged : filtered

  const pagerProps = paging
    ? {
        total: filtered.length,
        page: pagination.page,
        pageSize: pagination.pageSize,
        onPageChange: pagination.setPage,
        onPageSizeChange: pagination.setPageSize,
        pageSizeOptions: pagination.pageSizeOptions,
        url: false as const,
      }
    : null

  const heading = collectionHeading({
    title: props.title,
    titleKey: props.titleKey,
  })

  return (
    <section className={cn(kRecordShellClass, props.className ?? props.class)}>
      <header className={kRecordShellHeaderClass}>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--kg-text)]">
          {heading}
        </h2>
        <span className="shrink-0 text-xs tabular-nums text-[var(--kg-text-muted)]">
          {filtered.length}
        </span>
        {props.headerExtra ? <span className="shrink-0">{props.headerExtra}</span> : null}
        <ViewToggle view={view} views={availableViews} onChange={setView} />
      </header>
      <div className={kRecordShellBodyClass}>
      <div className="flex flex-col gap-3">
        <div className="flex min-h-10 flex-wrap items-end justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-end gap-3">
            <div className="flex min-w-[14rem] max-w-sm flex-1 flex-col gap-1">
              <span className="text-xxs font-medium uppercase tracking-wide text-[var(--kg-text-muted)]">
                Search
              </span>
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={props.searchPlaceholder ?? 'Search…'}
              />
            </div>

            {groupOptions.length > 1 ? (
              <OptionSelect
                label="Group by"
                value={groupById || NONE}
                options={groupOptions}
                onChange={setGroupBy}
              />
            ) : null}

            {(props.filters ?? []).map((filter) => (
              <OptionSelect
                key={filter.id}
                label={filter.label}
                value={filterValue(filter.id)}
                options={filterOptions(filter)}
                onChange={(value) => setFilter(filter.id, value)}
              />
            ))}
          </div>
        </div>

        {query.trim() || Object.values(filterValues).some((v) => v && v !== ALL) ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--kg-text-muted)]">
            <span>
              Showing {filtered.length} of {props.items.length}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setQuery('')
                setFilterValues({})
              }}
            >
              Clear
            </Button>
          </div>
        ) : null}
      </div>

      {props.loading ? (
        <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
          <Progress indeterminate className="w-48 max-w-full" />
        </div>
      ) : view === 'kanban' ? (
        <KKanbanBoard
          items={visible}
          columns={kanbanColumns}
          columnOf={(item) =>
            activeGroup && groupById !== NONE ? activeGroup.valueOf(item) : 'all'
          }
          card={props.card}
          keyOf={props.keyOf}
          emptyMessage={props.emptyMessage}
        />
      ) : view === 'chart' ? (
        <KChartView
          rows={visible}
          xField={
            props.chart?.xField ??
            (activeGroup && groupById !== NONE ? activeGroup.id : props.columns[0]?.key ?? '')
          }
          yField={props.chart?.yField}
          measure={props.chart?.measure}
          seriesField={props.chart?.seriesField}
          type={props.chart?.type}
          types={props.chart?.types ?? DEFAULT_CHART_TYPES}
          emptyMessage={props.emptyMessage}
          url={props.url !== false}
        />
      ) : view === 'pivot' ? (
        <KPivotView
          rows={visible}
          rowFields={
            props.pivot?.rowFields ??
            (activeGroup && groupById !== NONE ? [activeGroup.id] : [props.columns[0]?.key ?? ''])
          }
          colFields={props.pivot?.colFields}
          measureField={props.pivot?.measureField}
          measure={props.pivot?.measure}
          fields={props.columns.map((c) => ({ key: c.key, label: c.label ?? c.key }))}
          emptyMessage={props.emptyMessage}
          url={props.url !== false}
        />
      ) : (
        <KTableView
          columns={props.columns}
          rows={visible}
          keyField={props.keyField ?? 'id'}
          keyOf={props.keyOf}
          emptyMessage={props.emptyMessage}
          actions={props.actions}
        />
      )}

      {pagerProps ? (
        <KPagination {...pagerProps} className="border-0 bg-transparent px-0 py-1" />
      ) : null}
      </div>
    </section>
  )
}
