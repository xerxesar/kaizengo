import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { gqlFetch } from '@/lib/auth'
import { fetchNavApps } from '@/lib/apps-menu'
import { getI18n } from '@/lib/i18n-context'
import { humanizeLabel, recordLabel, translateOr } from '@/lib/labels'
import { listModelRecordsPage } from '@/lib/model-client'
import { cn } from '@/lib/utils'

export type TargetFieldInfo = {
  name: string
  type?: string | null
}

export type TargetModelInfo = {
  app: string
  model: string
  label: string
  fields: TargetFieldInfo[]
  labelFields: string[]
}

export type TargetAppInfo = {
  id: string
  title: string
  models: TargetModelInfo[]
}

export type TaskTargetCatalog = {
  apps: TargetAppInfo[]
  models: TargetModelInfo[]
}

export type TargetRecordOption = {
  id: string
  label: string
}

type CatalogOperation = {
  app: string
  kind: string
  name: string
  model?: string | null
  fields?: TargetFieldInfo[] | null
}

const LABEL_FIELD_CANDIDATES = ['displayName', 'title', 'label', 'name', 'code', 'subject', 'message']
const RECORD_SEARCH_LIMIT = 50
const SEARCH_DEBOUNCE_MS = 200

let catalogPromise: Promise<TaskTargetCatalog> | null = null
const recordCache = new Map<string, TargetRecordOption[]>()

async function loadCatalogOperations(): Promise<CatalogOperation[]> {
  const data = await gqlFetch<{ platformCatalog: CatalogOperation[] }>(
    `query {
      platformCatalog {
        app kind name model
        fields { name type }
      }
    }`,
  )
  return data.platformCatalog ?? []
}

function pickLabelFields(fields: TargetFieldInfo[]): string[] {
  const names = new Set(fields.map((field) => field.name))
  const out: string[] = []
  for (const candidate of LABEL_FIELD_CANDIDATES) {
    if (names.has(candidate)) out.push(candidate)
  }
  if (!out.length) {
    const fallback = fields.find(
      (field) =>
        field.name !== 'id' &&
        field.name !== 'orgId' &&
        field.name !== 'authorId' &&
        (!field.type || /string|text|name|title|code/i.test(field.type)),
    )
    if (fallback) out.push(fallback.name)
  }
  return out.length ? out : ['id']
}

function buildCatalog(
  operations: CatalogOperation[],
  navApps: Array<{ id: string; title?: string }>,
): TaskTargetCatalog {
  const fieldsByModel = new Map<string, Map<string, TargetFieldInfo>>()
  const appsWithModels = new Set<string>()
  for (const op of operations) {
    if (op.kind !== 'query' || !op.model) continue
    const key = `${op.app}.${op.model}`
    appsWithModels.add(op.app)
    let fields = fieldsByModel.get(key)
    if (!fields) {
      fields = new Map()
      fieldsByModel.set(key, fields)
    }
    for (const field of op.fields ?? []) {
      if (field.name && !fields.has(field.name)) fields.set(field.name, field)
    }
  }

  const titles = new Map(navApps.map((app) => [app.id, app.title?.trim() || app.id]))
  const navOrder = new Map(navApps.map((app, index) => [app.id, index]))
  const models: TargetModelInfo[] = []
  for (const [key, fieldMap] of fieldsByModel.entries()) {
    const dot = key.indexOf('.')
    const app = key.slice(0, dot)
    const model = key.slice(dot + 1)
    if (app === 'calendar') continue
    const fields = [...fieldMap.values()]
    models.push({
      app,
      model,
      label: humanizeLabel(model) || model,
      fields,
      labelFields: pickLabelFields(fields),
    })
  }
  models.sort((a, b) => {
    const appOrder = (navOrder.get(a.app) ?? Number.MAX_SAFE_INTEGER) - (navOrder.get(b.app) ?? Number.MAX_SAFE_INTEGER)
    if (appOrder !== 0) return appOrder
    if (a.app !== b.app) return a.app.localeCompare(b.app)
    return a.label.localeCompare(b.label)
  })

  const appIds = [...new Set(models.map((model) => model.app))]
  appIds.sort((a, b) => {
    const order = (navOrder.get(a) ?? Number.MAX_SAFE_INTEGER) - (navOrder.get(b) ?? Number.MAX_SAFE_INTEGER)
    if (order !== 0) return order
    return (titles.get(a) ?? a).localeCompare(titles.get(b) ?? b)
  })
  const apps = appIds.map((id) => ({
    id,
    title: titles.get(id) || humanizeLabel(id),
    models: models.filter((model) => model.app === id),
  }))
  return { apps, models }
}

export function fetchTaskTargetCatalog(): Promise<TaskTargetCatalog> {
  if (!catalogPromise) {
    catalogPromise = Promise.all([loadCatalogOperations(), fetchNavApps().catch(() => [])])
      .then(([operations, navApps]) => buildCatalog(operations, navApps))
      .catch((error) => {
        catalogPromise = null
        throw error
      })
  }
  return catalogPromise
}

export async function searchTargetRecords(
  model: TargetModelInfo,
  query: string,
): Promise<TargetRecordOption[]> {
  const key = `${model.app}.${model.model}`
  const normalized = query.trim()
  if (!normalized && recordCache.has(key)) return recordCache.get(key) ?? []
  const fields = ['id', ...model.labelFields.filter((field) => field !== 'id')]
  const page = await listModelRecordsPage(model.app, model.model, fields, {
    page: 1,
    pageSize: RECORD_SEARCH_LIMIT,
    q: normalized || undefined,
    includeCount: false,
  })
  const options = page.items.map((record) => ({
    id: String(record.id ?? ''),
    label: recordLabel(record, model.labelFields),
  }))
  if (!normalized) recordCache.set(key, options)
  return options
}

export function TargetRecordPicker({
  app,
  model,
  value,
  valueLabel,
  onChange,
  disabled = false,
  allowEmpty = true,
  placeholder,
  emptyLabel,
  className,
}: {
  app: string
  model: string
  value: string
  valueLabel?: string
  onChange: (next: { id: string; label: string }) => void
  disabled?: boolean
  allowEmpty?: boolean
  placeholder?: string
  emptyLabel?: string
  className?: string
}) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const [catalog, setCatalog] = useState<TaskTargetCatalog | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState<TargetRecordOption[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    fetchTaskTargetCatalog()
      .then((next) => {
        if (!cancelled) setCatalog(next)
      })
      .catch(() => {
        /* selection still works with the label from the record */
      })
    return () => {
      cancelled = true
    }
  }, [])

  const modelInfo = useMemo(
    () => catalog?.models.find((item) => item.app === app && item.model === model) ?? null,
    [catalog, app, model],
  )

  useEffect(() => {
    if (!open || !app || !model) return
    if (!modelInfo) {
      setOptions([])
      return
    }
    let cancelled = false
    const timeout = window.setTimeout(() => {
      setLoading(true)
      setError('')
      searchTargetRecords(modelInfo, query)
        .then((next) => {
          if (!cancelled) setOptions(next)
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timeout)
    }
  }, [open, app, model, modelInfo, query])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const selected = options.find((option) => option.id === value)
  const display =
    selected?.label ||
    valueLabel?.trim() ||
    value.trim() ||
    placeholder ||
    tr('k.tasks.select_record', 'Select a record…')
  const allLabel = emptyLabel || tr('k.tasks.no_record', 'No related record')

  return (
    <div ref={rootRef} className={cn('relative flex min-w-0 flex-col gap-1', className)}>
      <button
        type="button"
        className="kg-control flex h-[var(--kg-control-height)] w-full items-center justify-between gap-2 px-4 text-left text-sm disabled:cursor-not-allowed disabled:opacity-60"
        disabled={disabled || !app || !model}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className={cn('truncate', !value && 'text-[var(--kg-text-muted)]')}>{display}</span>
        <ChevronDown className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
      </button>
      {open ? (
        <div className="flex min-w-0 flex-col gap-1 rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-elevated)] p-1.5 shadow-[var(--kg-shadow-lg)]">
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={tr('k.tasks.search_records', 'Search records…')}
            className="h-8 text-sm"
          />
          <div className="flex max-h-48 flex-col gap-0.5 overflow-auto">
            {allowEmpty ? (
              <button
                type="button"
                className="rounded px-2 py-1.5 text-left text-xs text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)]"
                onClick={() => {
                  onChange({ id: '', label: '' })
                  setOpen(false)
                }}
              >
                {allLabel}
              </button>
            ) : null}
            {value && !options.some((option) => option.id === value) ? (
              <button
                type="button"
                className="rounded px-2 py-1.5 text-left text-xs font-medium text-[var(--kg-primary)] hover:bg-[var(--kg-surface-hover)]"
                onClick={() => {
                  setOpen(false)
                }}
              >
                {valueLabel || value}
              </button>
            ) : null}
            {loading ? (
              <span className="flex items-center gap-1.5 px-2 py-1.5 text-xs text-[var(--kg-text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                {tr('k.tasks.loading_records', 'Loading records…')}
              </span>
            ) : error ? (
              <span className="px-2 py-1.5 text-xs text-[var(--kg-danger)]">{error}</span>
            ) : options.length === 0 ? (
              <span className="px-2 py-1.5 text-xs text-[var(--kg-text-muted)]">
                {tr('k.tasks.no_records', 'No records found')}
              </span>
            ) : (
              options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={cn(
                    'truncate rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--kg-surface-hover)]',
                    option.id === value
                      ? 'bg-[var(--kg-primary)]/15 font-medium text-[var(--kg-primary)]'
                      : 'text-[var(--kg-text)]',
                  )}
                  onClick={() => {
                    onChange({ id: option.id, label: option.label })
                    setOpen(false)
                    setQuery('')
                  }}
                >
                  {option.label}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
