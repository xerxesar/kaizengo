import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  Check,
  History,
  Loader2,
  MessageSquare,
  Pencil,
  PlusCircle,
  RefreshCw,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Panel, PanelBody, PanelHeader, type PanePosition } from '@/components/ui/panel'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { showToast } from '@/components/ui/toast'
import { AuthContext } from '@/lib/auth-context'
import { getI18n, type I18nScope } from '@/lib/i18n-context'
import { humanizeLabel, translateOr } from '@/lib/labels'
import { formatCalendarValue } from '@/lib/calendar-runtime'
import {
  fetchModelViews,
  fetchRecordHistory,
  updateRecordHistoryReason,
  type ModelView,
  type RecordHistoryChange,
  type RecordHistoryEntry,
} from '@/lib/model-client'
import { cn } from '@/lib/utils'
import { useScreenRecordOptional } from './k-screen-record'
import { loadRelationLabels } from './relation'

type Props = {
  app?: string
  model?: string
  recordId?: string
  spec?: ModelView | null
  parentModelRef?: string
  className?: string
  position?: PanePosition
}

type FieldMeta = { label?: string; type?: string }

type ActionResult = { icon: LucideIcon; iconClass: string }

const actorLabelCache = new Map<string, string>()
const fieldMetaCache = new Map<string, Promise<Record<string, FieldMeta>>>()
const IDENTITY_USER_TARGET = {
  app: 'identity',
  model: 'user',
  modelRef: 'identity.user',
}

async function loadFieldMeta(app: string, model: string): Promise<Record<string, FieldMeta>> {
  const appName = app.trim()
  const modelName = model.trim()
  if (!appName || !modelName) return {}
  const key = `${appName}.${modelName}`
  let pending = fieldMetaCache.get(key)
  if (!pending) {
    pending = (async () => {
      const views = await fetchModelViews(appName)
      const map: Record<string, FieldMeta> = {}
      for (const view of views) {
        if (view.model !== modelName) continue
        for (const field of view.fields ?? []) {
          if (field.key && !map[field.key]) {
            map[field.key] = { label: field.label || undefined, type: field.type }
          }
        }
        for (const column of view.columns ?? []) {
          if (column.key && !map[column.key]) {
            map[column.key] = { label: column.label || undefined }
          }
        }
      }
      return map
    })()
    pending.catch(() => {
      fieldMetaCache.delete(key)
    })
    fieldMetaCache.set(key, pending)
  }
  return pending
}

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
  const resolvedModel = (spec?.model?.trim() || direct.model || parent.model).trim()
  return { app: resolvedApp, model: resolvedModel }
}

function actionLabel(
  action: string,
  relatedModel: string | null | undefined,
  tr: (key: string, fallback: string) => string,
): string {
  const normalized = action.trim().toLowerCase()
  const related = relatedModel?.trim()
  if (related) {
    const modelLabel = humanizeLabel(related)
    if (normalized === 'create') {
      return `${tr('k.history.action.related_create', 'Added')} ${modelLabel}`
    }
    if (normalized === 'delete') {
      return `${tr('k.history.action.related_delete', 'Removed')} ${modelLabel}`
    }
    return `${tr('k.history.action.related_update', 'Updated')} ${modelLabel}`
  }
  switch (normalized) {
    case 'create':
      return tr('k.history.action.create', 'Created')
    case 'delete':
      return tr('k.history.action.delete', 'Deleted')
    default:
      return tr('k.history.action.update', 'Updated')
  }
}

function actionResult(action: string): ActionResult {
  switch (action.trim().toLowerCase()) {
    case 'create':
      return { icon: PlusCircle, iconClass: 'bg-[var(--kg-success-bg)] text-[var(--kg-success)]' }
    case 'delete':
      return { icon: Trash2, iconClass: 'bg-[var(--kg-danger-bg)] text-[var(--kg-danger)]' }
    default:
      return { icon: Pencil, iconClass: 'bg-[var(--kg-surface-muted)] text-[var(--kg-info)]' }
  }
}

function parseHistoryValue(raw?: string | null): unknown {
  if (raw == null || raw === '') return null
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return raw
  }
}

function formatHistoryValue(
  value: unknown,
  tr: (key: string, fallback: string) => string,
): string {
  if (value == null || value === '') return tr('k.history.empty_value', '(empty)')
  if (typeof value === 'boolean') {
    return value ? tr('k.history.yes', 'Yes') : tr('k.history.no', 'No')
  }
  if (Array.isArray(value)) {
    if (!value.length) return tr('k.history.empty_value', '(empty)')
    return value.map((item) => formatHistoryValue(item, tr)).join(', ')
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  const text = String(value).trim()
  return text || tr('k.history.empty_value', '(empty)')
}

function formatHistoryTime(raw: string, locale?: string): string {
  if (!raw) return raw
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  return formatCalendarValue(raw, { dateStyle: 'medium', timeStyle: 'short', locale })
}

function fieldLabel(
  key: string,
  meta: FieldMeta | undefined,
  app: string,
  i18n: I18nScope,
): string {
  const field = key.trim()
  if (!field) return ''
  const fallback = humanizeLabel(meta?.label || field) || field
  return translateOr(
    i18n.t,
    [`${app}.field.${field}`, `${app}.${field}`],
    fallback,
  )
}

function actorLabel(actorId: string, tr: (key: string, fallback: string) => string): string {
  const id = actorId.trim()
  if (!id) return tr('k.history.actor_system', 'System')
  return actorLabelCache.get(id) ?? id
}

function HistorySkeleton({ label }: { label: string }) {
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
            <span className="h-6 w-6 animate-pulse rounded-[var(--kg-radius)] bg-[var(--kg-surface-muted)]" />
            <span className="h-2.5 w-24 animate-pulse rounded bg-[var(--kg-surface-muted)]" />
            <span className="ml-auto h-2.5 w-16 animate-pulse rounded bg-[var(--kg-surface-muted)]" />
          </div>
          <div className="mt-2 h-3 w-2/3 animate-pulse rounded bg-[var(--kg-surface-muted)]" />
        </div>
      ))}
    </div>
  )
}

function ChangeRow({
  change,
  action,
  meta,
  app,
  i18n,
  tr,
}: {
  change: RecordHistoryChange
  action: string
  meta: FieldMeta | undefined
  app: string
  i18n: I18nScope
  tr: (key: string, fallback: string) => string
}) {
  const normalizedAction = action.trim().toLowerCase()
  const fromValue = formatHistoryValue(parseHistoryValue(change.from), tr)
  const toValue = formatHistoryValue(parseHistoryValue(change.to), tr)
  let valueNode: ReactNode
  if (normalizedAction === 'create') {
    valueNode = <span className="text-[var(--kg-text)]">{toValue}</span>
  } else if (normalizedAction === 'delete') {
    valueNode = <span className="text-[var(--kg-text)]">{fromValue}</span>
  } else {
    valueNode = (
      <>
        <span className="text-[var(--kg-text-muted)] line-through decoration-[var(--kg-text-muted)]/60">
          {fromValue}
        </span>
        <span className="mx-1 text-[var(--kg-text-muted)]" aria-hidden>
          →
        </span>
        <span className="text-[var(--kg-text)]">{toValue}</span>
      </>
    )
  }
  return (
    <li className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[11px] leading-5">
      <span className="shrink-0 font-medium text-[var(--kg-text-secondary)]">
        {fieldLabel(change.field, meta, app, i18n)}
      </span>
      <span className="min-w-0 break-words">{valueNode}</span>
    </li>
  )
}

function ReasonEditor({
  draft,
  saving,
  error,
  onDraftChange,
  onSave,
  onCancel,
  tr,
}: {
  draft: string
  saving: boolean
  error: string
  onDraftChange: (value: string) => void
  onSave: () => void
  onCancel: () => void
  tr: (key: string, fallback: string) => string
}) {
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      <Textarea
        rows={2}
        className="min-h-[3rem] text-xs"
        value={draft}
        placeholder={tr('k.history.reason_placeholder', 'Optional: why did this happen?')}
        onChange={(event) => onDraftChange(event.target.value)}
        aria-label={tr('k.history.reason_placeholder', 'Optional: why did this happen?')}
      />
      {error ? (
        <p className="text-[11px] text-[var(--kg-danger)]" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-1.5">
        <Button type="button" size="sm" onClick={onSave} disabled={saving}>
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <Check className="h-3.5 w-3.5" aria-hidden />
          )}
          {tr('k.history.reason_save', 'Save')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
          <X className="h-3.5 w-3.5" aria-hidden />
          {tr('k.history.reason_cancel', 'Cancel')}
        </Button>
      </div>
    </div>
  )
}

function HistoryEntryCard({
  entry,
  app,
  fieldMetaByModel,
  i18n,
  tr,
  currentUserId,
  editing,
  draftReason,
  savingReason,
  reasonError,
  onStartEdit,
  onDraftChange,
  onSaveReason,
  onCancelEdit,
}: {
  entry: RecordHistoryEntry
  app: string
  fieldMetaByModel: Record<string, Record<string, FieldMeta>>
  i18n: I18nScope
  tr: (key: string, fallback: string) => string
  currentUserId: string
  editing: boolean
  draftReason: string
  savingReason: boolean
  reasonError: string
  onStartEdit: () => void
  onDraftChange: (value: string) => void
  onSaveReason: () => void
  onCancelEdit: () => void
}) {
  const { icon: ActionIcon, iconClass } = actionResult(entry.action)
  const canEditReason = Boolean(currentUserId && entry.actorId.trim() === currentUserId)
  const locale = i18n.translator?.locale
  const changes = entry.changes ?? []
  const relatedModel = entry.relatedModel?.trim() ?? ''
  const metaApp = relatedModel ? entry.relatedApp?.trim() || app : entry.app?.trim() || app
  const metaModel = relatedModel || entry.model
  const fieldMeta = fieldMetaByModel[`${metaApp}.${metaModel}`] ?? {}
  const relatedLabel = entry.relatedLabel?.trim() ?? ''
  return (
    <li className="rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-2.5">
      <div className="flex items-start gap-2">
        <span
          className={cn(
            'mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-[var(--kg-radius)]',
            iconClass,
          )}
          aria-hidden
        >
          <ActionIcon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-xs font-semibold text-[var(--kg-text)]">
              {actionLabel(entry.action, relatedModel, tr)}
            </span>
            <span
              className="ml-auto shrink-0 text-[10px] tabular-nums text-[var(--kg-text-muted)]"
              title={entry.createdAt}
            >
              {formatHistoryTime(entry.createdAt, locale)}
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-[var(--kg-text-secondary)]">
            {actorLabel(entry.actorId, tr)}
            {relatedLabel ? (
              <span className="text-[var(--kg-text-muted)]"> · {relatedLabel}</span>
            ) : null}
          </p>
          {changes.length ? (
            <ul className="mt-1.5 flex flex-col gap-0.5 border-t border-[var(--kg-border)] pt-1.5">
              {changes.map((change) => (
                <ChangeRow
                  key={`${entry.id}:${change.field}`}
                  change={change}
                  action={entry.action}
                  meta={fieldMeta[change.field]}
                  app={metaApp}
                  i18n={i18n}
                  tr={tr}
                />
              ))}
            </ul>
          ) : null}
          {editing ? (
            <ReasonEditor
              draft={draftReason}
              saving={savingReason}
              error={reasonError}
              onDraftChange={onDraftChange}
              onSave={onSaveReason}
              onCancel={onCancelEdit}
              tr={tr}
            />
          ) : (
            <div className="mt-1.5 flex items-start gap-1.5">
              {entry.reason ? (
                <p className="min-w-0 flex-1 whitespace-pre-wrap break-words rounded-[var(--kg-radius)] bg-[var(--kg-surface-muted)] px-2 py-1 text-[11px] text-[var(--kg-text-secondary)]">
                  <MessageSquare
                    className="mr-1 inline h-3 w-3 -translate-y-px text-[var(--kg-text-muted)]"
                    aria-hidden
                  />
                  {entry.reason}
                </p>
              ) : (
                <span className="flex-1" />
              )}
              {canEditReason ? (
                <button
                  type="button"
                  onClick={onStartEdit}
                  aria-label={
                    entry.reason
                      ? tr('k.history.reason_edit', 'Edit reason')
                      : tr('k.history.reason_add', 'Add a reason')
                  }
                  title={
                    entry.reason
                      ? tr('k.history.reason_edit', 'Edit reason')
                      : tr('k.history.reason_add', 'Add a reason')
                  }
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-[var(--kg-radius)] text-[var(--kg-text-muted)] transition-colors hover:bg-[var(--kg-surface-muted)] hover:text-[var(--kg-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kg-focus-ring)]"
                >
                  <Pencil className="h-3 w-3" aria-hidden />
                </button>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </li>
  )
}

export function KHistoryPanel(props: Props) {
  const i18n = getI18n()
  const screenRecord = useScreenRecordOptional()
  const auth = useContext(AuthContext)
  const currentUserId = auth?.user.id?.trim() ?? ''
  const { app, model } = resolveModel(props.app, props.model, props.parentModelRef, props.spec)
  const modelRef = app && model ? `${app}.${model}` : ''
  const activeId = (
    props.recordId?.trim() ||
    (modelRef ? screenRecord?.selectedId(modelRef) ?? '' : '')
  ).trim()
  const dataRevision = screenRecord?.dataRevision ?? 0

  const [entries, setEntries] = useState<RecordHistoryEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [fieldMetaByModel, setFieldMetaByModel] = useState<
    Record<string, Record<string, FieldMeta>>
  >({})
  const [, setActorVersion] = useState(0)
  const [editingId, setEditingId] = useState('')
  const [draftReason, setDraftReason] = useState('')
  const [savingReason, setSavingReason] = useState(false)
  const [reasonError, setReasonError] = useState('')

  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)

  const neededModelKey = useMemo(() => {
    const keys = new Set<string>()
    if (app && model) keys.add(`${app}.${model}`)
    for (const entry of entries) {
      const relatedModel = entry.relatedModel?.trim()
      if (!relatedModel) continue
      keys.add(`${entry.relatedApp?.trim() || app}.${relatedModel}`)
    }
    return [...keys].sort().join('|')
  }, [app, model, entries])

  useEffect(() => {
    const keys = neededModelKey.split('|').filter(Boolean)
    if (!keys.length) {
      setFieldMetaByModel({})
      return
    }
    let cancelled = false
    void Promise.all(
      keys.map(async (key) => {
        const dot = key.indexOf('.')
        const modelApp = key.slice(0, dot)
        const modelName = key.slice(dot + 1)
        try {
          const meta = await loadFieldMeta(modelApp, modelName)
          return [key, meta] as const
        } catch {
          return [key, {} as Record<string, FieldMeta>] as const
        }
      }),
    ).then((pairs) => {
      if (!cancelled) setFieldMetaByModel(Object.fromEntries(pairs))
    })
    return () => {
      cancelled = true
    }
  }, [neededModelKey])

  useEffect(() => {
    setEditingId('')
    setDraftReason('')
    setReasonError('')
    if (!app || !model || !activeId) {
      setEntries([])
      setError('')
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    setEntries([])
    void fetchRecordHistory(app, model, activeId)
      .then((items) => {
        if (!cancelled) setEntries(items)
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setEntries([])
          setError(e instanceof Error ? e.message : String(e))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [app, model, activeId, reloadToken, dataRevision])

  useEffect(() => {
    const missing = [
      ...new Set(
        entries
          .map((entry) => entry.actorId.trim())
          .filter((id) => id && !actorLabelCache.has(id)),
      ),
    ]
    if (!missing.length) return
    let cancelled = false
    void loadRelationLabels(IDENTITY_USER_TARGET, missing)
      .then((labels) => {
        for (const [id, label] of Object.entries(labels)) {
          if (label) actorLabelCache.set(id, label)
        }
      })
      .catch(() => {
        /* keep raw actor ids when labels cannot be resolved */
      })
      .finally(() => {
        if (!cancelled) setActorVersion((version) => version + 1)
      })
    return () => {
      cancelled = true
    }
  }, [entries])

  async function saveReason(entryId: string) {
    if (savingReason) return
    setSavingReason(true)
    setReasonError('')
    try {
      const updated = await updateRecordHistoryReason(entryId, draftReason.trim())
      setEntries((prev) =>
        prev.map((entry) => (entry.id === updated.id ? updated : entry)),
      )
      setEditingId('')
      setDraftReason('')
      showToast(tr('k.history.reason_saved', 'Reason saved'), 'success')
    } catch (e) {
      setReasonError(e instanceof Error ? e.message : String(e))
    } finally {
      setSavingReason(false)
    }
  }

  const title = translateOr(
    i18n.t,
    [props.spec?.labelKey ?? ''],
    props.spec?.label?.trim() || tr('k.history.title', 'History'),
  )
  const emptyTitle = activeId
    ? tr('k.history.empty', 'No history yet')
    : tr('k.history.save_first', 'Save the record to see its history')
  const emptyHint = activeId
    ? tr('k.history.empty_hint', 'Changes will appear here as the record is edited.')
    : tr('k.history.save_first_hint', 'History appears after the first save.')

  return (
    <Panel position={props.position} className={cn('flex min-h-0 min-w-0 w-full self-stretch', props.className)}>
      <PanelHeader className="py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <History className="h-3.5 w-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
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
        {!loading && entries.length > 0 ? (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--kg-surface)] px-1.5 text-[10px] font-semibold tabular-nums text-[var(--kg-text-secondary)]">
            {entries.length}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => setReloadToken((token) => token + 1)}
          aria-label={tr('k.history.refresh', 'Refresh history')}
          title={tr('k.history.refresh', 'Refresh history')}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-[var(--kg-radius)] text-[var(--kg-text-muted)] transition-colors hover:bg-[var(--kg-surface-muted)] hover:text-[var(--kg-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kg-focus-ring)]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        </button>
      </PanelHeader>
      <PanelBody className="min-h-0 flex-1 gap-0 p-0">
        {error ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--kg-danger-bg)] text-[var(--kg-danger)]">
              <AlertCircle className="h-4 w-4" aria-hidden />
            </span>
            <p className="text-sm font-medium text-[var(--kg-text)]">
              {tr('k.history.error', 'Could not load history')}
            </p>
            <p className="max-w-full break-words text-xs text-[var(--kg-text-muted)]">{error}</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-1 gap-1.5"
              onClick={() => setReloadToken((token) => token + 1)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              {tr('k.history.retry', 'Retry')}
            </Button>
          </div>
        ) : loading && !entries.length ? (
          <HistorySkeleton label={tr('k.history.loading', 'Loading history')} />
        ) : !entries.length ? (
          <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--kg-surface-muted)] text-[var(--kg-text-muted)]">
              <History className="h-4 w-4" aria-hidden />
            </span>
            <p className="text-sm font-medium text-[var(--kg-text-secondary)]">{emptyTitle}</p>
            <p className="max-w-[18rem] text-xs text-[var(--kg-text-muted)]">{emptyHint}</p>
          </div>
        ) : (
          <div className="p-2">
            <ol className="flex flex-col gap-2">
              {entries.map((entry) => (
                <HistoryEntryCard
                  key={entry.id}
                  entry={entry}
                  app={app}
                  fieldMetaByModel={fieldMetaByModel}
                  i18n={i18n}
                  tr={tr}
                  currentUserId={currentUserId}
                  editing={editingId === entry.id}
                  draftReason={editingId === entry.id ? draftReason : ''}
                  savingReason={savingReason}
                  reasonError={editingId === entry.id ? reasonError : ''}
                  onStartEdit={() => {
                    setEditingId(entry.id)
                    setDraftReason(entry.reason ?? '')
                    setReasonError('')
                  }}
                  onDraftChange={setDraftReason}
                  onSaveReason={() => void saveReason(entry.id)}
                  onCancelEdit={() => {
                    setEditingId('')
                    setDraftReason('')
                    setReasonError('')
                  }}
                />
              ))}
            </ol>
          </div>
        )}
      </PanelBody>
    </Panel>
  )
}
