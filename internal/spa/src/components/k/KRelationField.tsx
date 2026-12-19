import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronsUpDown, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  getModelRecord,
  isNamespaced,
  listModelRecordsPage,
  listViewForModel,
  fetchModelViews,
  parseNamespace,
} from '@/lib/model-client'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import {
  comboboxControlClass,
  comboboxInputClass,
  comboboxTriggerClass,
} from '@/lib/styles/classes'

type Option = { id: string; label: string }

type Props = {
  app: string
  relation?: string
  value: unknown
  onChange: (value: unknown) => void
  multiple?: boolean
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
}

function asIds(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).map((s) => s.trim()).filter(Boolean)
  if (value == null) return []
  if (typeof value === 'object') {
    const id = (value as { id?: unknown }).id
    if (id != null && String(id).trim()) return [String(id).trim()]
    return []
  }
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function resolveTarget(app: string, relation?: string): { app: string; model: string } | null {
  const raw = relation?.trim()
  if (!raw) return null
  if (isNamespaced(raw)) {
    const { app: relApp, name } = parseNamespace(raw)
    const model = name.trim()
    const rel = relApp.trim()
    if (!rel || !model) return null
    return { app: rel, model }
  }
  const boundApp = (app ?? '').trim()
  if (!boundApp) return null
  return { app: boundApp, model: raw }
}

function recordLabel(record: Record<string, unknown>, field: string): string {
  const text = record[field]
  if (text != null && String(text).trim()) return String(text)
  for (const key of ['name', 'title', 'label', 'message']) {
    const v = record[key]
    if (v != null && String(v).trim()) return String(v)
  }
  return String(record.id ?? '')
}

function searchInFields(model: string, labelField: string): string[] {
  const fields = [labelField]
  if (model === 'catalog_item') return ['name', 'code', ...fields.filter((f) => f !== 'name' && f !== 'code')]
  return fields
}

async function labelFieldOf(app: string, model: string): Promise<string> {
  const appName = (app ?? '').trim()
  const modelName = (model ?? '').trim()
  if (!appName || !modelName) return 'name'
  try {
    const views = await fetchModelViews(appName)
    const view = listViewForModel(views, modelName)
    const keys = (view?.columns ?? []).map((c) => c.key)
    for (const pref of ['name', 'title', 'label', 'message']) {
      if (keys.includes(pref)) return pref
    }
    return keys.find((k) => k !== 'id') ?? 'name'
  } catch {
    return 'name'
  }
}

export function KRelationField(props: Props) {
  const i18n = getI18n()
  const target = resolveTarget(props.app, props.relation)
  const selectedIds = asIds(props.value)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [options, setOptions] = useState<Option[]>([])
  const [labels, setLabels] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({})
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const placeholder =
    props.placeholder ||
    translateOr(i18n.t, ['k.relation.placeholder'], 'Select…')

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      const node = e.target as Node
      if (rootRef.current?.contains(node)) return
      if (menuRef.current?.contains(node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  const repositionMenu = useCallback(() => {
    const anchor = rootRef.current
    if (!anchor) return
    const rect = anchor.getBoundingClientRect()
    setMenuStyle({
      position: 'fixed',
      top: Math.round(rect.bottom + 4),
      left: Math.round(rect.left),
      width: Math.max(Math.round(rect.width), 240),
      zIndex: 10060,
    })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    repositionMenu()
    window.addEventListener('resize', repositionMenu)
    window.addEventListener('scroll', repositionMenu, true)
    return () => {
      window.removeEventListener('resize', repositionMenu)
      window.removeEventListener('scroll', repositionMenu, true)
    }
  }, [open, repositionMenu])

  useEffect(() => {
    if (open) {
      setLoading(true)
      setLoadError('')
      window.setTimeout(() => searchRef.current?.focus(), 0)
    } else {
      setQ('')
      setLoadError('')
    }
  }, [open])

  useEffect(() => {
    if (!target) return
    let cancelled = false
    async function loadSelected() {
      const missing = selectedIds.filter((id) => !labels[id])
      if (!missing.length) return
      const field = await labelFieldOf(target.app, target.model)
      const next: Record<string, string> = {}
      await Promise.all(
        missing.map(async (id) => {
          try {
            const rec = await getModelRecord(target.app, target.model, id, ['id', field])
            next[id] = recordLabel(rec, field)
          } catch {
            next[id] = id
          }
        }),
      )
      if (!cancelled) setLabels((prev) => ({ ...prev, ...next }))
    }
    void loadSelected()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.app, target?.model, selectedIds.join(',')])

  useEffect(() => {
    if (!open || !target?.app?.trim() || !target?.model?.trim()) return
    let cancelled = false
    const needle = q.trim()
    const timer = window.setTimeout(
      () => {
        setLoading(true)
        void (async () => {
          try {
            const field = await labelFieldOf(target.app, target.model)
            if (cancelled) return
            const searchIn = searchInFields(target.model, field)
            const page = await listModelRecordsPage(
              target.app,
              target.model,
              ['id', field, ...searchIn.filter((k) => k !== field)],
              {
                page: 1,
                pageSize: 40,
                q: needle || undefined,
                searchIn: needle ? searchIn : undefined,
                includeCount: false,
              },
            )
            if (cancelled) return
            const next = page.items.map((row) => ({
              id: String(row.id),
              label: recordLabel(row, field),
            }))
            setOptions(next)
            setLoadError('')
            setLabels((prev) => {
              const merged = { ...prev }
              for (const opt of next) merged[opt.id] = opt.label
              return merged
            })
          } catch (e) {
            if (!cancelled) {
              setOptions([])
              setLoadError(e instanceof Error ? e.message : String(e))
            }
          } finally {
            if (!cancelled) setLoading(false)
          }
        })()
      },
      needle ? 200 : 0,
    )
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, target?.app, target?.model, q])

  const selected = useMemo(
    () =>
      selectedIds.map((id) => ({
        id,
        label: labels[id] || id,
      })),
    [selectedIds, labels],
  )

  function toggle(id: string) {
    if (props.multiple) {
      const set = new Set(selectedIds)
      if (set.has(id)) set.delete(id)
      else set.add(id)
      props.onChange([...set])
      return
    }
    props.onChange(id)
    setOpen(false)
  }

  function clear(id?: string) {
    if (props.multiple && id) {
      props.onChange(selectedIds.filter((item) => item !== id))
      return
    }
    props.onChange(props.multiple ? [] : '')
  }

  if (!target) {
    return (
      <Input
        value={props.multiple ? selectedIds.join(', ') : String(props.value ?? '')}
        disabled={props.disabled}
        placeholder={placeholder}
        onChange={(e) =>
          props.onChange(props.multiple ? asIds(e.target.value) : e.target.value)
        }
      />
    )
  }

  const summary = props.multiple
    ? selected.length
      ? `${selected.length} selected`
      : placeholder
    : selected[0]?.label || placeholder

  const searchNeedle = q.trim()

  return (
    <div ref={rootRef} className="relative w-full">
      {props.multiple && selected.length ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {selected.map((item) => (
            <Badge key={item.id} variant="info" className="gap-1 pr-1">
              <span className="max-w-[12rem] truncate">{item.label}</span>
              <button
                type="button"
                className="rounded-[var(--kg-radius-sm)] p-0.5 opacity-70 hover:opacity-100"
                aria-label={`Remove ${item.label}`}
                onClick={() => clear(item.id)}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      ) : null}
      <div className={cn(comboboxControlClass, props.disabled && 'opacity-50')}>
        <button
          type="button"
          className={cn(
            comboboxInputClass,
            'cursor-pointer text-left',
            !selected.length && 'text-[var(--kg-text-muted)]',
          )}
          disabled={props.disabled}
          aria-label={props.ariaLabel}
          aria-expanded={open}
          aria-haspopup="listbox"
          onClick={() => setOpen((v) => !v)}
        >
          {props.multiple ? placeholder : summary}
        </button>
        {!props.multiple && selected.length ? (
          <button
            type="button"
            className={comboboxTriggerClass}
            aria-label={translateOr(i18n.t, ['k.relation.clear'], 'Clear')}
            onClick={() => clear()}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
        <button
          type="button"
          className={comboboxTriggerClass}
          tabIndex={-1}
          aria-hidden
          onClick={() => setOpen((v) => !v)}
        >
          <ChevronsUpDown className="h-4 w-4" />
        </button>
      </div>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              style={menuStyle}
              className="rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-elevated)] shadow-[var(--kg-shadow-lg)]"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="border-b border-[var(--kg-border)] p-2">
                <Input
                  ref={searchRef}
                  value={q}
                  placeholder={translateOr(i18n.t, ['k.relation.search'], 'Search…')}
                  onChange={(e) => setQ(e.target.value)}
                  aria-label={translateOr(i18n.t, ['k.relation.search'], 'Search…')}
                />
              </div>
              <ul role="listbox" className="max-h-56 overflow-auto py-1">
                {loading ? (
                  <li className="px-3 py-2 text-sm text-[var(--kg-text-muted)]">
                    {translateOr(i18n.t, ['shell.loading'], 'Loading…')}
                  </li>
                ) : loadError ? (
                  <li className="px-3 py-2 text-sm text-[var(--kg-danger)]">{loadError}</li>
                ) : options.length ? (
                  options.map((opt) => {
                    const checked = selectedIds.includes(opt.id)
                    return (
                      <li key={opt.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={checked}
                          className={cn(
                            'flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--kg-surface-hover)]',
                            checked && 'font-semibold text-[var(--kg-primary)]',
                          )}
                          onClick={() => toggle(opt.id)}
                        >
                          <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                          {checked ? <Check className="h-4 w-4 shrink-0" /> : null}
                        </button>
                      </li>
                    )
                  })
                ) : (
                  <li className="px-3 py-2 text-sm text-[var(--kg-text-muted)]">
                    {searchNeedle
                      ? translateOr(i18n.t, ['k.relation.empty'], 'No matches')
                      : translateOr(
                          i18n.t,
                          ['k.relation.no_items', 'k.relation.empty'],
                          'No items available — add catalog products in Inventory first.',
                        )}
                  </li>
                )}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
