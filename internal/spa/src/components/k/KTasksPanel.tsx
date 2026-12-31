import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, CalendarClock, Loader2, Plus, RefreshCw } from 'lucide-react'
import { Panel, PanelBody, PanelHeader, type PanePosition } from '@/components/ui/panel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { listModelRecordsPage, type ModelRecord, type ModelView } from '@/lib/model-client'
import { cn } from '@/lib/utils'
import { useScreenRecordOptional } from './k-screen-record'
import { KTaskDialog, type TaskRecord } from './KTaskDialog'

type Props = {
  app?: string
  model?: string
  recordId?: string
  spec?: ModelView | null
  parentModelRef?: string
  className?: string
  position?: PanePosition
}

const TASK_FIELDS = [
  'id',
  'name',
  'description',
  'startAt',
  'endAt',
  'allDay',
  'targetApp',
  'targetModel',
  'targetRecordId',
  'targetLabel',
]

function splitModelRef(raw?: string | null): { app: string; model: string } {
  const text = raw?.trim() ?? ''
  const dot = text.indexOf('.')
  if (dot <= 0) return { app: '', model: text }
  return { app: text.slice(0, dot), model: text.slice(dot + 1) }
}

function resolveTarget(props: Props) {
  const parent = splitModelRef(props.parentModelRef)
  const direct = splitModelRef(props.spec?.model ?? props.model)
  return {
    app: (props.app?.trim() || direct.app || parent.app).trim(),
    model: (props.spec?.model?.trim() || direct.model || parent.model).trim(),
  }
}

function str(rec: ModelRecord, key: string): string {
  const value = rec?.[key]
  if (value == null) return ''
  const text = String(value).trim()
  return text === '<nil>' ? '' : text
}

function toTask(rec: ModelRecord): TaskRecord {
  return {
    id: str(rec, 'id'),
    name: str(rec, 'name'),
    description: str(rec, 'description'),
    startAt: str(rec, 'startAt'),
    endAt: str(rec, 'endAt'),
    allDay: Boolean(rec.allDay),
    targetApp: str(rec, 'targetApp'),
    targetModel: str(rec, 'targetModel'),
    targetRecordId: str(rec, 'targetRecordId'),
    targetLabel: str(rec, 'targetLabel'),
  }
}

function intlLocale(locale: string): string | undefined {
  if (!locale) return undefined
  if (locale === 'fa') return 'fa-IR'
  return locale
}

function formatTask(task: TaskRecord, locale: string): string {
  const start = new Date(task.startAt)
  if (Number.isNaN(start.getTime())) return task.startAt
  const end = task.endAt ? new Date(task.endAt) : null
  const validEnd = end && !Number.isNaN(end.getTime()) && end.getTime() > start.getTime() ? end : null
  const loc = intlLocale(locale)
  if (task.allDay) {
    const lastDay = validEnd ? new Date(validEnd.getTime() - 1) : start
    const same =
      start.getFullYear() === lastDay.getFullYear() &&
      start.getMonth() === lastDay.getMonth() &&
      start.getDate() === lastDay.getDate()
    if (same) return new Intl.DateTimeFormat(loc, { dateStyle: 'medium' }).format(start)
    return `${new Intl.DateTimeFormat(loc, { dateStyle: 'medium' }).format(start)} – ${new Intl.DateTimeFormat(loc, { dateStyle: 'medium' }).format(lastDay)}`
  }
  const startDate = new Intl.DateTimeFormat(loc, { dateStyle: 'medium' }).format(start)
  const startTime = new Intl.DateTimeFormat(loc, { timeStyle: 'short' }).format(start)
  if (!validEnd) return `${startDate} ${startTime}`
  const sameDay =
    start.getFullYear() === validEnd.getFullYear() &&
    start.getMonth() === validEnd.getMonth() &&
    start.getDate() === validEnd.getDate()
  if (sameDay) {
    return `${startDate} ${startTime} – ${new Intl.DateTimeFormat(loc, { timeStyle: 'short' }).format(validEnd)}`
  }
  const endDate = new Intl.DateTimeFormat(loc, { dateStyle: 'medium' }).format(validEnd)
  const endTime = new Intl.DateTimeFormat(loc, { timeStyle: 'short' }).format(validEnd)
  return `${startDate} ${startTime} – ${endDate} ${endTime}`
}

/** Tasks pane: calendar tasks related to the open record. Self-hides without the calendar app. */
export function KTasksPanel(props: Props) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const screenRecord = useScreenRecordOptional()
  const { app: targetApp, model: targetModel } = resolveTarget(props)
  const modelRef = targetApp && targetModel ? `${targetApp}.${targetModel}` : ''
  const activeId = (props.recordId?.trim() || (modelRef ? screenRecord?.selectedId(modelRef) ?? '' : '')).trim()
  const dataRevision = screenRecord?.dataRevision ?? 0

  const [tasks, setTasks] = useState<TaskRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [hidden, setHidden] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<TaskRecord | null>(null)

  useEffect(() => {
    if (!targetApp || !targetModel || !activeId) {
      setTasks([])
      setError('')
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    const domain = JSON.stringify([
      ['targetApp', '=', targetApp],
      ['targetModel', '=', targetModel],
      ['targetRecordId', '=', activeId],
    ])
    listModelRecordsPage('calendar', 'task', TASK_FIELDS, {
      page: 1,
      pageSize: 100,
      domain,
      orderBy: ['startAt:asc'],
      includeCount: false,
    })
      .then((page) => {
        if (cancelled) return
        setHidden(false)
        setTasks(page.items.map(toTask))
      })
      .catch((err: unknown) => {
        if (cancelled) return
        const message = err instanceof Error ? err.message : String(err)
        if (/no list query/i.test(message)) {
          setHidden(true)
          setTasks([])
          return
        }
        setError(message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [targetApp, targetModel, activeId, dataRevision, reloadToken])

  const title = translateOr(
    i18n.t,
    [props.spec?.labelKey ?? ''],
    props.spec?.label?.trim() || tr('k.tasks.title', 'Tasks'),
  )

  const upcomingLabel = useMemo(() => {
    const now = new Date().toISOString()
    return tasks.filter((item) => (item.endAt || item.startAt) >= now).length
  }, [tasks])

  if (hidden) return null

  const openCreate = () => {
    if (!activeId) return
    setEditing(null)
    setDialogOpen(true)
  }

  return (
    <>
      <Panel position={props.position} className={cn('flex min-h-0 min-w-0 w-full self-stretch', props.className)}>
        <PanelHeader className="py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <CalendarClock className="h-3.5 w-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
            <span className="truncate text-sm font-medium">{title}</span>
            {upcomingLabel > 0 ? (
              <Badge variant="info">{upcomingLabel}</Badge>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            title={tr('k.tasks.add', 'New task')}
            aria-label={tr('k.tasks.add', 'New task')}
            disabled={!activeId}
            onClick={openCreate}
          >
            <Plus className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            title={tr('k.tasks.refresh', 'Refresh tasks')}
            aria-label={tr('k.tasks.refresh', 'Refresh tasks')}
            disabled={loading || !activeId}
            onClick={() => setReloadToken((token) => token + 1)}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
          </Button>
        </PanelHeader>
        <PanelBody className="min-h-0 flex-1 gap-3 overflow-y-auto">
          {!activeId ? (
            <p className="text-xs text-[var(--kg-text-muted)]">
              {tr('k.tasks.save_first', 'Save the record to see its tasks.')}
            </p>
          ) : error ? (
            <p className="flex items-start gap-1.5 text-xs text-[var(--kg-danger)]" role="alert">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{error}</span>
            </p>
          ) : loading && tasks.length === 0 ? (
            <p className="flex items-center gap-1.5 text-xs text-[var(--kg-text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              {tr('k.tasks.loading', 'Loading tasks…')}
            </p>
          ) : tasks.length === 0 ? (
            <div className="flex flex-col items-center gap-1 py-6 text-center">
              <CalendarClock className="h-5 w-5 text-[var(--kg-text-muted)]" aria-hidden />
              <p className="text-sm font-medium text-[var(--kg-text)]">
                {tr('k.tasks.empty', 'No tasks yet')}
              </p>
              <p className="max-w-[14rem] text-xs text-[var(--kg-text-muted)]">
                {tr('k.tasks.empty_hint', 'Add a task linked to this record to see it here and on the calendar.')}
              </p>
            </div>
          ) : (
            tasks.map((task) => (
              <button
                key={task.id}
                type="button"
                className="space-y-1 rounded-[var(--kg-radius)] border border-[var(--kg-border)] border-l-[3px] border-l-[var(--kg-primary)] bg-[var(--kg-surface-muted)]/50 p-3 text-left hover:bg-[var(--kg-surface-hover)]"
                onClick={() => {
                  setEditing(task)
                  setDialogOpen(true)
                }}
              >
                <span className="block text-sm font-medium leading-snug text-[var(--kg-text)]">
                  {task.name}
                </span>
                <span className="block text-xs text-[var(--kg-text-muted)]">
                  {formatTask(task, i18n.translator.locale)}
                </span>
                {task.description ? (
                  <span className="line-clamp-2 block text-xs text-[var(--kg-text-secondary)]">
                    {task.description}
                  </span>
                ) : null}
              </button>
            ))
          )}
        </PanelBody>
      </Panel>
      <KTaskDialog
        open={dialogOpen}
        onOpenChange={(next) => {
          setDialogOpen(next)
          if (!next) setEditing(null)
        }}
        task={editing}
        defaults={
          editing
            ? undefined
            : {
                targetApp,
                targetModel,
                targetRecordId: activeId,
                targetLabel: activeId,
              }
        }
        onSaved={() => {
          setReloadToken((token) => token + 1)
          screenRecord?.notifyDataChanged()
        }}
      />
    </>
  )
}
