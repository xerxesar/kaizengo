import { useMemo, useState, type ComponentType, type ReactNode } from 'react'
import {
  BarChart3,
  Clock,
  LayoutDashboard,
  Map as MapIcon,
  type LucideIcon,
} from 'lucide-react'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { getI18n } from '@/lib/i18n-context'
import { humanizeLabel, translateOr } from '@/lib/labels'
import type { ModelMap, ModelOverview, ModelView } from '@/lib/model-client'
import { cn } from '@/lib/utils'
import { KChart, type KChartMeasure, type KChartType } from './KChart'
import { KDataRefreshButton } from './KDataRefreshButton'
import { KMapView } from './KMapView'
import { KRecentPanel } from './KRecentPanel'
import { KStats, type KStatsItem } from './KStats'

export type KOverviewStatsConfig = {
  kind: 'stats'
  items: KStatsItem[]
}

export type KOverviewChartConfig = {
  kind: 'chart'
  query?: string
  model?: string
  chartId?: string
  xField?: string
  yField?: string
  seriesField?: string
  measure?: KChartMeasure
  type?: KChartType
  types?: KChartType[]
  height?: number | string
  toolbar?: boolean
}

export type KOverviewRecentConfig = {
  kind: 'recent'
  model?: string
  limit?: number
  itemForm?: string
  itemOpen?: string
}

export type KOverviewMapConfig = {
  kind: 'map'
  model?: string
  map?: ModelMap | null
  itemForm?: string
  itemOpen?: string
  showLayerPanel?: boolean
}

export type KOverviewConfig =
  | KOverviewStatsConfig
  | KOverviewChartConfig
  | KOverviewRecentConfig
  | KOverviewMapConfig
  | ({ kind: string } & Record<string, unknown>)

export type KOverviewWidgetProps<C extends KOverviewConfig = KOverviewConfig> = {
  config: C
  app?: string
  spec?: ModelView | null
  overviewId?: string
  refreshToken?: number
}

export type KOverviewWidget = ComponentType<KOverviewWidgetProps>

export type KOverviewProps = {
  title?: string
  titleKey?: string
  /** Inline widget configuration (JSX usage). */
  config?: KOverviewConfig
  /** Spec-driven mode from SpecScreen / ModelRecordPage. */
  app?: string
  spec?: ModelView | null
  /** Unique id for local persistence keys when no spec is present. */
  id?: string
  className?: string
  actions?: ReactNode
  children?: ReactNode
  chrome?: 'panel' | 'embedded'
  refreshToken?: number
}

const widgetRegistry = new Map<string, KOverviewWidget>()
const KIND_ICONS: Record<string, LucideIcon> = {
  stats: LayoutDashboard,
  chart: BarChart3,
  recent: Clock,
  map: MapIcon,
}

function normalizeKind(kind?: string | null): string {
  return (kind ?? '').trim().toLowerCase()
}

/** Register a dynamic widget renderer for `<KOverview>` by config kind. */
export function registerOverviewWidget<C extends KOverviewConfig = KOverviewConfig>(
  kind: string,
  widget: ComponentType<KOverviewWidgetProps<C>>,
) {
  const key = normalizeKind(kind)
  if (!key) return
  widgetRegistry.set(key, widget as unknown as KOverviewWidget)
}

export function resolveOverviewWidget(kind: string): KOverviewWidget | null {
  return widgetRegistry.get(normalizeKind(kind)) ?? null
}

function optionalText(value?: string | null): string | undefined {
  const text = value?.trim()
  return text || undefined
}

function optionalTypes(values?: string[] | null): KChartType[] | undefined {
  const types = (values ?? [])
    .map((value) => value.trim())
    .filter(Boolean) as KChartType[]
  return types.length ? types : undefined
}

function configFromSpec(spec: ModelView): KOverviewConfig | null {
  const overview: ModelOverview | null | undefined = spec.overview
  if (!overview) return null

  const kind = normalizeKind(overview.kind)
  const model = optionalText(overview.model) ?? optionalText(spec.model)

  if (kind === 'stats') {
    return { kind: 'stats', items: (overview.items ?? []) as KStatsItem[] }
  }

  if (kind === 'chart') {
    return {
      kind: 'chart',
      query: optionalText(overview.query),
      model,
      chartId: optionalText(overview.chartId),
      xField: optionalText(overview.xField),
      yField: optionalText(overview.yField),
      seriesField: optionalText(overview.seriesField),
      measure: optionalText(overview.measure) as KChartMeasure | undefined,
      type: optionalText(overview.type) as KChartType | undefined,
      types: optionalTypes(overview.types),
      height: optionalText(overview.height),
    }
  }

  if (kind === 'recent') {
    return {
      kind: 'recent',
      model,
      limit: overview.limit && overview.limit > 0 ? overview.limit : undefined,
      itemForm: optionalText(spec.itemForm),
      itemOpen: optionalText(spec.itemOpen),
    }
  }

  if (kind === 'map') {
    return {
      kind: 'map',
      model,
      map: overview.map ?? spec.map ?? null,
      itemForm: optionalText(spec.itemForm),
      itemOpen: optionalText(spec.itemOpen),
    }
  }

  return { kind }
}

function qualifyRef(ref: string | undefined, app?: string): string | undefined {
  const text = ref?.trim()
  if (!text) return undefined
  if (text.includes('.') || !app?.trim()) return text
  return `${app.trim()}.${text}`
}

function overviewTitle(
  props: KOverviewProps,
  i18n: ReturnType<typeof getI18n>,
): string {
  const specName = props.spec?.name?.split('.').pop() ?? ''
  const fallback =
    props.title?.trim() ||
    props.spec?.label?.trim() ||
    humanizeLabel(specName) ||
    translateOr(i18n.t, ['k.overview.title'], 'Overview')

  return translateOr(
    i18n.t,
    [props.titleKey?.trim() ?? '', props.spec?.labelKey?.trim() ?? ''],
    fallback,
  )
}

function KOverviewStatsWidget(props: KOverviewWidgetProps<KOverviewStatsConfig>) {
  return (
    <KStats
      items={props.config.items ?? []}
      app={props.app}
      refreshToken={props.refreshToken}
    />
  )
}

function KOverviewChartWidget(props: KOverviewWidgetProps<KOverviewChartConfig>) {
  const i18n = getI18n()
  const { config } = props
  const query = qualifyRef(config.query, props.app)
  const model = qualifyRef(config.model, props.app)

  if (!query && !model) {
    return (
      <p className="p-2 text-sm text-[var(--kg-danger)]">
        {translateOr(
          i18n.t,
          ['k.overview.missing_source'],
          'Set query or model for this overview chart.',
        )}
      </p>
    )
  }

  return (
    <KChart
      query={query}
      model={model}
      chartId={config.chartId}
      xField={config.xField}
      yField={config.yField}
      seriesField={config.seriesField}
      measure={config.measure}
      type={config.type}
      types={config.types}
      height={config.height}
      toolbar={config.toolbar ?? false}
      usePresets={Boolean(config.chartId)}
      showRefresh={false}
      url={false}
      refreshToken={props.refreshToken}
      className="min-w-0"
    />
  )
}

function KOverviewRecentWidget(props: KOverviewWidgetProps<KOverviewRecentConfig>) {
  const { config, spec } = props
  const recentSpec = useMemo<ModelView>(
    () => ({
      name: spec?.name ?? props.overviewId ?? 'overview_recent',
      kind: 'recent',
      model: config.model ?? spec?.model ?? '',
      label: spec?.label ?? undefined,
      labelKey: spec?.labelKey ?? undefined,
      itemForm: config.itemForm ?? spec?.itemForm ?? undefined,
      itemOpen: config.itemOpen ?? spec?.itemOpen ?? undefined,
    }),
    [config, props.overviewId, spec],
  )

  return (
    <KRecentPanel
      app={props.app}
      spec={recentSpec}
      chrome="embedded"
      limit={config.limit}
      refreshToken={props.refreshToken}
      className="min-w-0"
    />
  )
}

function KOverviewMapWidget(props: KOverviewWidgetProps<KOverviewMapConfig>) {
  const { config, spec } = props
  const mapView = useMemo<ModelView>(
    () => ({
      name: spec?.name ?? props.overviewId ?? 'overview_map',
      kind: 'map',
      model: config.model ?? spec?.model ?? '',
      label: spec?.label ?? undefined,
      labelKey: spec?.labelKey ?? undefined,
      itemForm: config.itemForm ?? spec?.itemForm ?? undefined,
      itemOpen: config.itemOpen ?? spec?.itemOpen ?? undefined,
      map: config.map ?? spec?.map ?? null,
    }),
    [config, props.overviewId, spec],
  )

  return (
    <KMapView
      app={props.app ?? ''}
      spec={mapView}
      chrome="embedded"
      refreshToken={props.refreshToken}
      showLayerPanel={config.showLayerPanel ?? false}
      className="min-w-0"
    />
  )
}

registerOverviewWidget('stats', KOverviewStatsWidget)
registerOverviewWidget('chart', KOverviewChartWidget)
registerOverviewWidget('recent', KOverviewRecentWidget)
registerOverviewWidget('map', KOverviewMapWidget)

/**
 * Overview card that dynamically renders stats, charts, recent lists, maps,
 * or any widget registered with `registerOverviewWidget`.
 */
export function KOverview(props: KOverviewProps) {
  const i18n = getI18n()
  const [refreshTick, setRefreshTick] = useState(0)
  const specConfig = useMemo(
    () => (props.spec ? configFromSpec(props.spec) : null),
    [props.spec],
  )
  const config = props.config ?? specConfig
  const kind = normalizeKind(config?.kind)
  const Widget = kind ? resolveOverviewWidget(kind) : null
  const title = overviewTitle(props, i18n)
  const refreshToken = (props.refreshToken ?? 0) + refreshTick
  const Icon = KIND_ICONS[kind] ?? LayoutDashboard
  const embedded = props.chrome === 'embedded'

  const content = props.children ?? (
    config && Widget ? (
      <Widget
        config={config}
        app={props.app}
        spec={props.spec}
        overviewId={props.id ?? props.spec?.name}
        refreshToken={refreshToken}
      />
    ) : (
      <p className="p-2 text-sm text-[var(--kg-danger)]">
        {config
          ? translateOr(
              i18n.t,
              ['k.overview.unknown_kind'],
              `Unknown overview kind "${kind}".`,
            )
          : translateOr(
              i18n.t,
              ['k.overview.missing_config'],
              'Overview is not configured.',
            )}
      </p>
    )
  )

  if (embedded) {
    return <div className={cn('min-w-0', props.className)}>{content}</div>
  }

  return (
    <Panel className={cn('mb-0 flex min-h-0 w-full min-w-0', props.className)}>
      <PanelHeader className="py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
          <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-secondary)]">
            {title}
          </h2>
        </div>
        {props.actions}
        {config ? (
          <KDataRefreshButton onClick={() => setRefreshTick((tick) => tick + 1)} />
        ) : null}
      </PanelHeader>
      <PanelBody className="min-h-0 flex-1 gap-0 p-3">{content}</PanelBody>
    </Panel>
  )
}
