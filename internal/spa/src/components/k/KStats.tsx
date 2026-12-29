import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { getI18n } from '@/lib/i18n-context'
import { humanizeLabel, translateOr } from '@/lib/labels'
import { fetchAppMenus } from '@/lib/menu-client'
import { findMenuByView, menuItemHref } from '@/lib/menu-route'
import {
  fetchModelViews,
  listModelRecordsPage,
  listViewForModel,
  listViewForQuery,
} from '@/lib/model-client'
import { isNamespaced, parseNamespace, resolveCqrsRef } from '@/lib/namespace'
import { cn } from '@/lib/utils'
import { KStat } from './KStat'
import { decodeDomain, encodeDomain, type Domain } from './search/types'
import { useScreenRecordOptional } from './k-screen-record'

export type KStatsAggregate = 'count' | 'sum' | 'avg' | 'min' | 'max'

export type KStatsItem = {
  id?: string | null
  label?: string | null
  labelKey?: string | null
  hint?: string | null
  hintKey?: string | null
  /** CQRS list query ref (`mines.boreholes`) or a list query name in the owning app. */
  query?: string | null
  /** Model ref (`mines.borehole`) or a bare model name in the owning app. */
  model?: string | null
  /** Encoded or structured domain applied to the count/aggregate. */
  domain?: Domain | string | null
  href?: string | null
  /** Menu view name resolved to an in-app route (`BoreholeList`). */
  view?: string | null
  aggregate?: KStatsAggregate | string | null
  field?: string | null
  /** Static value for items that do not query a model. */
  value?: ReactNode
}

export type KStatsProps = {
  items: KStatsItem[]
  app?: string
  className?: string
  refreshToken?: number
}

type StatSource = {
  app: string
  model: string
  queryField?: string
}

type StatState = {
  loading: boolean
  error: string
  value: number
}

const AGGREGATES = new Set<KStatsAggregate>(['count', 'sum', 'avg', 'min', 'max'])
const EMPTY_STAT_STATE: StatState = { loading: true, error: '', value: Number.NaN }
const menuHrefCache = new Map<string, Promise<string>>()

function parseAggregate(raw?: string | null): KStatsAggregate {
  const value = (raw ?? '').trim().toLowerCase() as KStatsAggregate
  return AGGREGATES.has(value) ? value : 'count'
}

function resolveStatApp(item: KStatsItem, app?: string): string {
  const explicit = app?.trim()
  if (explicit) return explicit
  for (const ref of [item.query, item.model]) {
    const text = ref?.trim() ?? ''
    if (text && isNamespaced(text)) return text.slice(0, text.indexOf('.'))
  }
  return ''
}

function qualifyRef(ref: string | null | undefined, app: string): string | undefined {
  const text = ref?.trim()
  if (!text) return undefined
  if (isNamespaced(text) || !app) return text
  return `${app}.${text}`
}

function loadMenuViewHref(app: string, view: string): Promise<string> {
  const key = `${app}\0${view}`
  let pending = menuHrefCache.get(key)

  if (!pending) {
    pending = fetchAppMenus(app).then((items) => {
      const menu = findMenuByView(items, view)
      return menu ? menuItemHref(app, menu) : ''
    })
    pending.catch(() => {
      menuHrefCache.delete(key)
    })
    menuHrefCache.set(key, pending)
  }

  return pending
}

function useStatHref(app: string, item: KStatsItem): string | undefined {
  const explicit = item.href?.trim() ?? ''
  const view = item.view?.trim() ?? ''
  const [resolved, setResolved] = useState('')

  useEffect(() => {
    if (explicit || !app || !view) {
      setResolved('')
      return
    }

    let cancelled = false
    void loadMenuViewHref(app, view)
      .then((href) => {
        if (!cancelled) setResolved(href)
      })
      .catch(() => {
        if (!cancelled) setResolved('')
      })

    return () => {
      cancelled = true
    }
  }, [app, explicit, view])

  const href = explicit || resolved
  return href || undefined
}

async function resolveStatSource(
  app: string,
  queryRef?: string,
  modelRef?: string,
): Promise<StatSource> {
  if (queryRef) {
    const ref = resolveCqrsRef(queryRef)
    const views = await fetchModelViews(ref.app)
    const view = listViewForQuery(views, ref.field)
    if (!view) throw new Error(`no list view bound to query ${queryRef}`)
    return { app: ref.app, model: view.model, queryField: ref.field }
  }

  if (!modelRef) throw new Error('stat item requires model or query')

  const { app: modelApp, name } = parseNamespace(modelRef)
  const views = await fetchModelViews(modelApp)
  const view = listViewForModel(views, name)
  return { app: modelApp, model: name, queryField: view?.listQuery?.trim() || undefined }
}

function aggregateValues(rows: Record<string, unknown>[], field: string, aggregate: KStatsAggregate): number {
  if (!field) return Number.NaN

  let count = 0
  let sum = 0
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY

  for (const row of rows) {
    const value = Number(row[field])
    if (!Number.isFinite(value)) continue
    count += 1
    sum += value
    if (value < min) min = value
    if (value > max) max = value
  }

  if (!count) return Number.NaN

  switch (aggregate) {
    case 'sum':
      return sum
    case 'avg':
      return sum / count
    case 'min':
      return min
    case 'max':
      return max
    default:
      return count
  }
}

function useStatData(options: {
  app: string
  query?: string
  model?: string
  domain?: Domain | string | null
  aggregate: KStatsAggregate
  field: string
  refreshToken?: number
}): StatState {
  const screenRecord = useScreenRecordOptional()
  const dataRevision = screenRecord?.dataRevision ?? 0
  const [state, setState] = useState<StatState>(EMPTY_STAT_STATE)
  const domainText = useMemo(() => {
    const raw = options.domain
    if (!raw) return ''
    if (typeof raw === 'string') return raw.trim()
    return encodeDomain(raw)
  }, [options.domain])

  useEffect(() => {
    let cancelled = false
    setState((prev) => ({ ...prev, loading: true, error: '' }))

    void (async () => {
      try {
        const source = await resolveStatSource(options.app, options.query, options.model)
        if (cancelled) return

        const isCount = options.aggregate === 'count'
        const page = await listModelRecordsPage(
          source.app,
          source.model,
          ['id', ...(options.aggregate !== 'count' && options.field ? [options.field] : [])],
          {
            page: 1,
            pageSize: isCount ? 1 : 0,
            domain: domainText || undefined,
            includeCount: isCount,
          },
          source.queryField,
        )
        if (cancelled) return

        const value = isCount
          ? page.total
          : aggregateValues(page.items, options.field, options.aggregate)
        setState({ loading: false, error: '', value })
      } catch (e: unknown) {
        if (!cancelled) {
          setState({
            loading: false,
            error: e instanceof Error ? e.message : String(e),
            value: Number.NaN,
          })
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [
    options.app,
    options.query,
    options.model,
    options.aggregate,
    options.field,
    options.refreshToken,
    dataRevision,
    domainText,
  ])

  return state
}

function formatStatValue(value: number): string {
  if (!Number.isFinite(value)) return '—'
  if (Number.isInteger(value)) return value.toLocaleString()
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)
}

function KStatsQueryCard(props: {
  item: KStatsItem
  app: string
  query?: string
  model?: string
  label: string
  hint?: string
  href?: string
  refreshToken?: number
}) {
  const i18n = getI18n()
  const aggregate = parseAggregate(props.item.aggregate)
  const field = props.item.field?.trim() ?? ''
  const state = useStatData({
    app: props.app,
    query: props.query,
    model: props.model,
    domain: props.item.domain,
    aggregate,
    field,
    refreshToken: props.refreshToken,
  })
  const value = state.loading
    ? '…'
    : state.error
      ? '—'
      : formatStatValue(state.value)
  const hint = state.error
    ? translateOr(i18n.t, ['k.stat.error'], 'Could not load')
    : props.hint

  return <KStat label={props.label} value={value} hint={hint} href={props.href} />
}

function KStatsCard(props: { item: KStatsItem; app?: string; refreshToken?: number }) {
  const i18n = getI18n()
  const { item } = props
  const app = resolveStatApp(item, props.app)
  const labelKey = item.labelKey?.trim() ?? ''
  const fallbackLabel =
    item.label?.trim() ||
    humanizeLabel(item.model || item.query || item.view || '') ||
    translateOr(i18n.t, ['k.stat.value'], 'Value')
  const label = translateOr(i18n.t, [labelKey], fallbackLabel)
  const rawHint = item.hint?.trim() ?? ''
  const hintKey = item.hintKey?.trim() ?? ''
  const hint = rawHint || hintKey
    ? translateOr(i18n.t, [hintKey], rawHint)
    : undefined
  const href = useStatHref(app, item)
  const query = qualifyRef(item.query, app)
  const model = qualifyRef(item.model, app)

  if (!query && !model) {
    return <KStat label={label} value={item.value ?? '—'} hint={hint} href={href} />
  }

  return (
    <KStatsQueryCard
      item={item}
      app={app}
      query={query}
      model={model}
      label={label}
      hint={hint}
      href={href}
      refreshToken={props.refreshToken}
    />
  )
}

/** Overview stat cards backed by CQRS count/aggregate queries. */
export function KStats(props: KStatsProps) {
  if (!props.items.length) return null

  return (
    <div
      className={cn(
        'grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3',
        props.className,
      )}
    >
      {props.items.map((item, index) => (
        <KStatsCard
          key={item.id ?? `${item.labelKey ?? item.label ?? 'stat'}-${index}`}
          item={item}
          app={props.app}
          refreshToken={props.refreshToken}
        />
      ))}
    </div>
  )
}
