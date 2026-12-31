import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, Check, ClipboardCheck, Clock, Loader2, RefreshCw, X } from 'lucide-react'
import { Panel, PanelBody, PanelHeader, type PanePosition } from '@/components/ui/panel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { showToast } from '@/components/ui/toast'
import { gqlFetch } from '@/lib/auth'
import { getI18n } from '@/lib/i18n-context'
import { enumBadgeVariant, titleCase, translateOr } from '@/lib/labels'
import { formatCalendarValue } from '@/lib/calendar-runtime'
import { cn } from '@/lib/utils'
import { listModelRecords, listModelRecordsPage, type ModelRecord, type ModelView } from '@/lib/model-client'
import { useScreenRecordOptional } from './k-screen-record'

type Props = {
  app?: string
  model?: string
  recordId?: string
  spec?: ModelView | null
  parentModelRef?: string
  className?: string
  position?: PanePosition
}

type DutyRequestRow = {
  id: string
  kind: string
  name: string
  status: string
  targetStatus: string
  requestedBy: string
  decidedBy: string
  decidedAt: string
  comment: string
  escalationCount: number
  nextEscalationAt: string
  lastEscalatedAt: string
  createdAt: string
}

const TASK_FIELDS = [
  'kind',
  'name',
  'status',
  'targetStatus',
  'requestedBy',
  'decidedBy',
  'decidedAt',
  'comment',
  'escalationCount',
  'nextEscalationAt',
  'lastEscalatedAt',
  'createdAt',
]

const STATUS_WEIGHT: Record<string, number> = { pending: 0, approved: 1, rejected: 2, cancelled: 3 }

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
  const v = rec?.[key]
  if (v == null) return ''
  const s = String(v).trim()
  return s === '<nil>' ? '' : s
}

function num(rec: ModelRecord, key: string): number {
  const v = Number(rec?.[key])
  return Number.isFinite(v) ? v : 0
}

function toRow(rec: ModelRecord): DutyRequestRow {
  return {
    id: str(rec, 'id'),
    kind: str(rec, 'kind') || 'approval',
    name: str(rec, 'name'),
    status: str(rec, 'status'),
    targetStatus: str(rec, 'targetStatus'),
    requestedBy: str(rec, 'requestedBy'),
    decidedBy: str(rec, 'decidedBy'),
    decidedAt: str(rec, 'decidedAt'),
    comment: str(rec, 'comment'),
    escalationCount: num(rec, 'escalationCount'),
    nextEscalationAt: str(rec, 'nextEscalationAt'),
    lastEscalatedAt: str(rec, 'lastEscalatedAt'),
    createdAt: str(rec, 'createdAt'),
  }
}

function sortDuties(rows: DutyRequestRow[]): DutyRequestRow[] {
  return [...rows].sort((a, b) => {
    const wa = STATUS_WEIGHT[a.status] ?? 9
    const wb = STATUS_WEIGHT[b.status] ?? 9
    if (wa !== wb) return wa - wb
    return b.createdAt.localeCompare(a.createdAt)
  })
}

function fmtDate(value: string): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return formatCalendarValue(value, { dateStyle: 'medium', timeStyle: 'short' })
}

let userLabelsPromise: Promise<Map<string, string>> | null = null

function loadUserLabels(): Promise<Map<string, string>> {
  if (!userLabelsPromise) {
    userLabelsPromise = listModelRecords('identity', 'user', ['name', 'email'])
      .then((rows) => {
        const map = new Map<string, string>()
        for (const row of rows) {
          const id = str(row, 'id')
          const label = str(row, 'name') || str(row, 'email')
          if (id && label) map.set(id, label)
        }
        return map
      })
      .catch(() => new Map<string, string>())
  }
  return userLabelsPromise
}

/** Duties pane: approval/QC/review/... cards for the open record. Self-hides when the task app is not loaded. */
export function KDutiesPanel(props: Props) {
  const i18n = getI18n()
  const screenRecord = useScreenRecordOptional()
  const { app: targetApp, model: targetModel } = resolveTarget(props)
  const modelRef = targetApp && targetModel ? `${targetApp}.${targetModel}` : ''
  const activeId = (props.recordId?.trim() || (modelRef ? screenRecord?.selectedId(modelRef) ?? '' : '')).trim()
  const dataRevision = screenRecord?.dataRevision ?? 0

  const [duties, setDuties] = useState<DutyRequestRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [hidden, setHidden] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [userLabels, setUserLabels] = useState<Map<string, string>>(new Map())

  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)

  useEffect(() => {
    let cancelled = false
    void loadUserLabels().then((map) => {
      if (!cancelled) setUserLabels(map)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!targetApp || !targetModel || !activeId) {
      setDuties([])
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
    listModelRecordsPage('duties', 'duty_request', TASK_FIELDS, { page: 1, pageSize: 100, domain })
      .then((page) => {
        if (cancelled) return
        setHidden(false)
        setDuties(sortDuties(page.items.map(toRow)))
      })
      .catch((e: unknown) => {
        if (cancelled) return
        const message = e instanceof Error ? e.message : String(e)
        if (/no list query/i.test(message)) {
          setHidden(true)
          setDuties([])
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

  const pendingCount = useMemo(() => duties.filter((t) => t.status === 'pending').length, [duties])

  async function decide(task: DutyRequestRow, status: 'approved' | 'rejected') {
    if (busyId) return
    setBusyId(task.id)
    try {
      await gqlFetch(
        `mutation($id: ID!, $status: String!) { dutiesDecideDuty(id: $id, status: $status) { id status } }`,
        { id: task.id, status },
      )
      showToast(
        status === 'approved'
          ? tr('k.duties.approved', 'Duty approved')
          : tr('k.duties.rejected', 'Duty rejected'),
        'success',
      )
      setReloadToken((t) => t + 1)
      screenRecord?.notifyDataChanged()
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'danger')
    } finally {
      setBusyId('')
    }
  }

  if (hidden) return null

  const title = translateOr(
    i18n.t,
    [props.spec?.labelKey ?? ''],
    props.spec?.label?.trim() || tr('k.duties.title', 'Duties'),
  )
  const actorLabel = (id: string) => userLabels.get(id) || id

  return (
    <Panel position={props.position} className={cn('flex min-h-0 min-w-0 w-full self-stretch', props.className)}>
      <PanelHeader className="py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <ClipboardCheck className="h-3.5 w-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
          <span className="truncate text-sm font-medium">{title}</span>
          {pendingCount > 0 ? (
            <Badge variant="warning">{pendingCount} {tr('k.duties.pending', 'pending')}</Badge>
          ) : null}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          title={tr('k.duties.refresh', 'Refresh duties')}
          aria-label={tr('k.duties.refresh', 'Refresh duties')}
          disabled={loading || !activeId}
          onClick={() => setReloadToken((t) => t + 1)}
        >
          <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
        </Button>
      </PanelHeader>
      <PanelBody className="min-h-0 flex-1 gap-3 overflow-y-auto">
        {!activeId ? (
          <p className="text-xs text-[var(--kg-text-muted)]">{tr('k.duties.save_first', 'Save the record to see its duties.')}</p>
        ) : error ? (
          <p className="flex items-start gap-1.5 text-xs text-[var(--kg-danger)]" role="alert">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>{error}</span>
          </p>
        ) : loading && duties.length === 0 ? (
          <p className="flex items-center gap-1.5 text-xs text-[var(--kg-text-muted)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            {tr('k.duties.loading', 'Loading duties…')}
          </p>
        ) : duties.length === 0 ? (
          <div className="flex flex-col items-center gap-1 py-6 text-center">
            <ClipboardCheck className="h-5 w-5 text-[var(--kg-text-muted)]" aria-hidden />
            <p className="text-sm font-medium text-[var(--kg-text)]">{tr('k.duties.empty', 'No duties yet')}</p>
            <p className="max-w-[14rem] text-xs text-[var(--kg-text-muted)]">
              {tr('k.duties.empty_hint', 'Approval, QC, review and other duties for this record appear here.')}
            </p>
          </div>
        ) : (
          duties.map((task) => (
            <div
              key={task.id}
              className="space-y-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted)]/50 p-3"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="info">{titleCase(task.kind.replace(/_/g, ' '))}</Badge>
                <Badge variant={enumBadgeVariant(task.status)}>{titleCase(task.status)}</Badge>
                {task.targetStatus ? (
                  <span className="text-[11px] text-[var(--kg-text-muted)]">
                    {tr('k.duties.target', 'Target')}: {task.targetStatus}
                  </span>
                ) : null}
              </div>
              <p className="text-sm font-medium leading-snug text-[var(--kg-text)]">{task.name || task.kind}</p>
              <dl className="space-y-0.5 text-xs text-[var(--kg-text-muted)]">
                {task.requestedBy ? (
                  <div>
                    {tr('k.duties.requested_by', 'Requested by')} {actorLabel(task.requestedBy)}
                    {task.createdAt ? ` · ${fmtDate(task.createdAt)}` : ''}
                  </div>
                ) : null}
                {task.decidedBy || task.decidedAt ? (
                  <div>
                    {tr('k.duties.decided_by', 'Decided by')} {actorLabel(task.decidedBy)}
                    {task.decidedAt ? ` · ${fmtDate(task.decidedAt)}` : ''}
                  </div>
                ) : null}
                {task.escalationCount > 0 || task.nextEscalationAt || task.lastEscalatedAt ? (
                  <div className="flex items-center gap-1">
                    <Clock className="h-3 w-3 shrink-0" aria-hidden />
                    <span>
                      {tr('k.duties.escalations', 'Escalations')}: {task.escalationCount}
                      {task.nextEscalationAt && task.status === 'pending'
                        ? ` · ${tr('k.duties.next', 'next')} ${fmtDate(task.nextEscalationAt)}`
                        : ''}
                      {task.lastEscalatedAt ? ` · ${tr('k.duties.last', 'last')} ${fmtDate(task.lastEscalatedAt)}` : ''}
                    </span>
                  </div>
                ) : null}
              </dl>
              {task.comment ? (
                <p className="text-xs italic text-[var(--kg-text-secondary)]">“{task.comment}”</p>
              ) : null}
              {task.status === 'pending' ? (
                <div className="flex gap-2 pt-0.5">
                  <Button
                    type="button"
                    variant="success"
                    size="sm"
                    disabled={busyId === task.id}
                    onClick={() => void decide(task, 'approved')}
                  >
                    {busyId === task.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    {tr('k.duties.approve', 'Approve')}
                  </Button>
                  <Button
                    type="button"
                    variant="danger-soft"
                    size="sm"
                    disabled={busyId === task.id}
                    onClick={() => void decide(task, 'rejected')}
                  >
                    <X className="h-3.5 w-3.5" />
                    {tr('k.duties.reject', 'Reject')}
                  </Button>
                </div>
              ) : null}
            </div>
          ))
        )}
      </PanelBody>
    </Panel>
  )
}
