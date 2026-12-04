import { useEffect, useMemo, useRef, useState } from 'react'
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
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function resolveTarget(app: string, relation?: string): { app: string; model: string } | null {
  const raw = relation?.trim()
  if (!raw) return null
  if (isNamespaced(raw)) return parseNamespace(raw)
  return { app, model: raw }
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

async function labelFieldOf(app: string, model: string): Promise<string> {
  try {
    const views = await fetchModelViews(app)
    const view = listViewForModel(views, model)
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
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const placeholder =
    props.placeholder ||
    translateOr(i18n.t, ['k.relation.placeholder'], 'Select…')

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  useEffect(() => {
    if (open) {
      window.setTimeout(() => searchRef.current?.focus(), 0)
    } else {
      setQ('')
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
    if (!open || !target) return
    let cancelled = false
    setLoading(true)
    void (async () => {
      try {
        const field = await labelFieldOf(target.app, target.model)
        const page = await listModelRecordsPage(target.app, target.model, ['id', field], {
          page: 1,
          pageSize: 50,
        })
        if (cancelled) return
        const next = page.items.map((row) => ({
          id: String(row.id),
          label: recordLabel(row, field),
        }))
        setOptions(next)
        setLabels((prev) => {
          const merged = { ...prev }
          for (const opt of next) merged[opt.id] = opt.label
          return merged
        })
      } catch {
        if (!cancelled) setOptions([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, target?.app, target?.model])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return options
    return options.filter((opt) => opt.label.toLowerCase().includes(needle))
  }, [options, q])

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
      {open ? (
        <div className="absolute z-[10060] mt-1 w-full rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-elevated)] shadow-[var(--kg-shadow-lg)]">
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
            ) : filtered.length ? (
              filtered.map((opt) => {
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
                {translateOr(i18n.t, ['k.relation.empty'], 'No matches')}
              </li>
            )}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
