import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react'
import {
  AlertCircle,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react'
import { Panel, PanelBody, PanelHeader, type PanePosition } from '@/components/ui/panel'
import { Button } from '@/components/ui/button'
import { getI18n } from '@/lib/i18n-context'
import { recordLabel, titleCase, translateOr } from '@/lib/labels'
import {
  fetchModelViews,
  listModelRecordsPage,
  type ModelRecord,
  type ModelView,
} from '@/lib/model-client'
import { usePageView } from '@/lib/page-view'
import { cn } from '@/lib/utils'
import { resolveItemClick } from './k-collection-click'
import { useScreenRecordOptional } from './k-screen-record'
import { openModelRecordForm } from '@/lib/open-model-view'

type Props = {
  app?: string
  model?: string
  spec?: ModelView | null
  parentModelRef?: string
  className?: string
  position?: PanePosition
  limit?: number
  refreshToken?: number
  /** `embedded` renders only the list body (used inside KOverview). */
  chrome?: 'panel' | 'embedded'
}

const DEFAULT_RECENT_LIMIT = 10
const LABEL_FIELD_PREFERENCE = ['title', 'displayName', 'name', 'code']
const STATUS_FIELD_PREFERENCE = ['status', 'state']

function splitModelRef(raw?: string | null): { app: string; model: string } {
  const text = raw?.trim() ?? ''
  const dot = text.indexOf('.')
  if (dot <= 0) return { app: '', model: text }
  return { app: text.slice(0, dot), model: text.slice(dot + 1) }
}

function resolveModel(app?: string, model?: string, parentModelRef?: string, spec?: ModelView | null) {
  const parent = splitModelRef(parentModelRef)
  const direct = splitModelRef(spec?.model ?? model)
  const resolvedApp = (app?.trim() || direct.app || parent.app).trim()
  const resolvedModel = (direct.model || parent.model).trim()
  return { app: resolvedApp, model: resolvedModel }
}

function RecentSkeleton({ label }: { label: string }) {
  return (
    <div
      className="flex flex-col gap-2 p-2"
      role="status"
      aria-label={label}
      aria-busy="true"
    >
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          className="rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-2.5"
        >
          <div className="flex items-center gap-2">
            <span className="h-4 w-4 animate-pulse rounded bg-[var(--kg-surface-muted)]" />
            <span className="h-2.5 w-32 animate-pulse rounded bg-[var(--kg-surface-muted)]" />
            <span className="ml-auto h-2 w-12 animate-pulse rounded bg-[var(--kg-surface-muted)]" />
          </div>
        </div>
      ))}
    </div>
  )
}

function viewFieldKeys(view: ModelView | undefined): Set<string> {
  const keys = new Set<string>()
  for (const column of view?.columns ?? []) keys.add(column.key)
  for (const field of view?.fields ?? []) keys.add(field.key)
  return keys
}

function recentLabelField(view: ModelView | undefined): string {
  const keys = viewFieldKeys(view)
  for (const key of LABEL_FIELD_PREFERENCE) {
    if (keys.has(key)) return key
  }
  const column = (view?.columns ?? []).find(
    (item) => item.key !== 'id' && !STATUS_FIELD_PREFERENCE.includes(item.key),
  )
  return column?.key ?? 'id'
}

function recentStatusField(view: ModelView | undefined): string {
  const keys = viewFieldKeys(view)
  for (const key of STATUS_FIELD_PREFERENCE) {
    if (keys.has(key)) return key
  }
  return ''
}

function RecentRecordRow({
  record,
  labelField,
  statusField,
  icon: Icon,
  onOpen,
}: {
  record: ModelRecord
  labelField: string
  statusField: string
  icon: LucideIcon
  onOpen: (record: ModelRecord, event: ReactMouseEvent<HTMLButtonElement>) => void
}) {
  const label = recordLabel(record, labelField)
  const rawStatus = statusField ? record[statusField] : undefined
  const status = rawStatus == null ? '' : titleCase(String(rawStatus))
  const hasStatus = Boolean(status)

  return (
    <li className="rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <span
          className="grid h-6 w-6 shrink-0 place-items-center rounded-[var(--kg-radius)] bg-[var(--kg-surface-muted)] text-[var(--kg-text-secondary)]"
          aria-hidden
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        <button
          type="button"
          onClick={(event) => onOpen(record, event)}
          className="min-w-0 flex-1 truncate text-left text-xs font-medium text-[var(--kg-text)] transition-colors hover:text-[var(--kg-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kg-focus-ring)]"
          title={label}
        >
          {label}
        </button>
        {hasStatus ? (
          <span className="shrink-0 text-[10px] text-[var(--kg-text-muted)]">{status}</span>
        ) : null}
        <button
          type="button"
          onClick={(event) => onOpen(record, event)}
          aria-label={`Open ${label}`}
          title={`Open ${label}`}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-[var(--kg-radius)] text-[var(--kg-text-muted)] transition-colors hover:bg-[var(--kg-surface-muted)] hover:text-[var(--kg-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kg-focus-ring)]"
        >
          <ExternalLink className="h-3 w-3" aria-hidden />
        </button>
      </div>
    </li>
  )
}

export function KRecentPanel(props: Props) {
  const i18n = getI18n()
  const { view: screenView } = usePageView()
  const screenRecord = useScreenRecordOptional()
  const { app, model } = resolveModel(props.app, props.model, props.parentModelRef, props.spec)
  const dataRevision = screenRecord?.dataRevision ?? 0
  const embedded = props.chrome === 'embedded'
  const limit =
    props.limit && props.limit > 0 ? props.limit : DEFAULT_RECENT_LIMIT

  const [records, setRecords] = useState<ModelRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [labelField, setLabelField] = useState('id')
  const [statusField, setStatusField] = useState('')
  const [catalogViews, setCatalogViews] = useState<ModelView[]>([])

  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)

  useEffect(() => {
    if (!app || !model) {
      setRecords([])
      setError('')
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    setError('')
    setRecords([])

    void (async () => {
      try {
        const views = await fetchModelViews(app)
        if (cancelled) return

        setCatalogViews(views)
        const listView =
          views.find(
            (view) =>
              view.model === model &&
              ['list', 'collection', 'table'].includes(view.kind),
          ) ?? views.find((view) => view.model === model)
        const nextLabelField = recentLabelField(listView)
        const nextStatusField = recentStatusField(listView)
        setLabelField(nextLabelField)
        setStatusField(nextStatusField)

        const fields = [...new Set(['id', nextLabelField, nextStatusField].filter(Boolean))]
        const page = await listModelRecordsPage(app, model, fields, {
          page: 1,
          pageSize: limit,
          orderBy: ['createdAt:desc'],
          includeCount: false,
        })
        if (!cancelled) setRecords(page.items)
      } catch (e: unknown) {
        if (!cancelled) {
          setRecords([])
          setError(e instanceof Error ? e.message : String(e))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [app, model, dataRevision, reloadToken, props.refreshToken, limit])

  const title = translateOr(
    i18n.t,
    [props.spec?.labelKey ?? ''],
    props.spec?.label?.trim() || tr('k.recent.title', 'Recent'),
  )
  const emptyTitle = tr('k.recent.empty', 'No records yet')
  const emptyHint = tr('k.recent.empty_hint', 'Recently created records will appear here.')

  function handleOpen(record: ModelRecord, event: ReactMouseEvent<HTMLButtonElement>) {
    const click = resolveItemClick({
      specItemForm: props.spec?.itemForm,
      specItemOpen: props.spec?.itemOpen,
      screenView: screenView || undefined,
      catalogViews,
    })

    if (click.action !== 'openForm') return

    if (screenRecord) {
      screenRecord.openRecord(`${app}.${model}`, record.id, {
        view: click.formView,
        open: click.open,
        app,
        event,
      })
      return
    }

    openModelRecordForm({ app, model, id: record.id }, event)
  }

  const body = error ? (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
      <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--kg-danger-bg)] text-[var(--kg-danger)]">
        <AlertCircle className="h-4 w-4" aria-hidden />
      </span>
      <p className="text-sm font-medium text-[var(--kg-text)]">
        {tr('k.recent.error', 'Could not load recent records')}
      </p>
      <p className="max-w-full break-words text-xs text-[var(--kg-text-muted)]">{error}</p>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="mt-1 gap-1.5"
        onClick={() => setReloadToken((n) => n + 1)}
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        {tr('k.recent.retry', 'Retry')}
      </Button>
    </div>
  ) : loading && !records.length ? (
    <RecentSkeleton label={tr('k.recent.loading', 'Loading recent records')} />
  ) : !records.length ? (
    <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
      <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--kg-surface-muted)] text-[var(--kg-text-muted)]">
        <Clock className="h-4 w-4" aria-hidden />
      </span>
      <p className="text-sm font-medium text-[var(--kg-text-secondary)]">{emptyTitle}</p>
      <p className="max-w-[18rem] text-xs text-[var(--kg-text-muted)]">{emptyHint}</p>
    </div>
  ) : (
    <div className={embedded ? undefined : 'p-2'}>
      <ol className="flex flex-col gap-2">
        {records.map((record) => (
          <RecentRecordRow
            key={record.id}
            record={record}
            labelField={labelField}
            statusField={statusField}
            icon={FileText}
            onOpen={handleOpen}
          />
        ))}
      </ol>
    </div>
  )

  if (embedded) {
    return <div className={cn('min-w-0', props.className)}>{body}</div>
  }

  return (
    <Panel position={props.position} className={cn('flex min-h-0 min-w-0 w-full self-stretch', props.className)}>
      <PanelHeader className="py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
          <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-secondary)]">
            {title}
          </h2>
          {loading ? (
            <Loader2
              className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--kg-text-muted)]"
              aria-hidden
            />
          ) : null}
        </div>
        {!loading && records.length > 0 ? (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--kg-surface)] px-1.5 text-[10px] font-semibold tabular-nums text-[var(--kg-text-secondary)]">
            {records.length}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => setReloadToken((token) => token + 1)}
          aria-label={tr('k.recent.refresh', 'Refresh recent records')}
          title={tr('k.recent.refresh', 'Refresh recent records')}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-[var(--kg-radius)] text-[var(--kg-text-muted)] transition-colors hover:bg-[var(--kg-surface-muted)] hover:text-[var(--kg-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kg-focus-ring)]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        </button>
      </PanelHeader>
      <PanelBody className="min-h-0 flex-1 gap-0 p-0">{body}</PanelBody>
    </Panel>
  )
}