import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronsUpDown, ExternalLink, Plus, X } from 'lucide-react'
import {
  Autocomplete,
  type AutocompleteCandidateMode,
} from '@/components/ui/autocomplete'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  createModelRecord,
  fetchModelViews,
  formViewForModel,
  getModelRecord,
  listModelRecordsPage,
  listViewForModel,
  type ModelField,
} from '@/lib/model-client'
import { getI18n } from '@/lib/i18n-context'
import { cleanRecordLabel, translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import {
  comboboxControlClass,
  comboboxInputClass,
  comboboxTriggerClass,
} from '@/lib/styles/classes'
import {
  labelFieldFor,
  labelFieldsFor,
  normalizeSearchFields,
  recordLabel,
  resolveRelationTarget,
  searchInFields,
} from './relation'
import { hasFieldValue } from './kform-validation'
import { useScreenRecordOptional } from './k-screen-record'

type Option = { id: string; label: string; searchValues?: string[] }

type QuickMeta = {
  fields: ModelField[]
  createCommand: string
  labelField: string
  initialValues: Record<string, unknown>
}

type Props = {
  app: string
  relation?: string
  value: unknown
  onChange: (value: unknown) => void
  multiple?: boolean
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
  invalid?: boolean
  /** Render a plain text input with autocomplete candidates instead of a popup trigger. */
  autocomplete?: boolean
  /** Candidate display when `autocomplete` is enabled: inline shadow text or list below. */
  candidateMode?: AutocompleteCandidateMode
  /** Fields used for autocomplete matching and shadow completion (default: display label fields). */
  autoCompleteFields?: string[]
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

function quickDefault(field: ModelField): unknown {
  const type = (field.type ?? 'string').toLowerCase()
  const raw = field.default?.trim() ?? ''
  if (raw) {
    if (type === 'bool' || type === 'boolean') {
      return raw === 'true' || raw === '1' || raw === 'yes'
    }
    return raw
  }
  if (type === 'bool' || type === 'boolean') return false
  if (type === 'enum' && field.required && field.values?.length) return field.values[0]
  if (type === 'many2many' || type === 'one2many') return []
  return ''
}

export function KRelationField(props: Props) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const target = resolveRelationTarget(props.app, props.relation)
  const selectedIds = asIds(props.value)
  const screenRecord = useScreenRecordOptional()
  const listboxId = useId()

  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [options, setOptions] = useState<Option[]>([])
  const [labels, setLabels] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({})
  const [highlight, setHighlight] = useState(0)
  const [quickMeta, setQuickMeta] = useState<QuickMeta | null>(null)
  const [creating, setCreating] = useState(false)
  const [autocompleteReset, setAutocompleteReset] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const placeholder =
    props.placeholder || translateOr(i18n.t, ['k.relation.placeholder'], 'Select…')
  const autocompleteEnabled = Boolean(props.autocomplete || props.candidateMode)
  const configuredSearchFields = normalizeSearchFields(props.autoCompleteFields)
  const configuredSearchKey = configuredSearchFields.join(',')

  useEffect(() => {
    if (!open) return
    function onDoc(event: MouseEvent) {
      const node = event.target as Node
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
      width: Math.max(Math.round(rect.width), 260),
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
      setHighlight(0)
      window.setTimeout(() => searchRef.current?.focus(), 0)
    } else {
      setQ('')
      setLoadError('')
      setHighlight(0)
    }
  }, [open])

  useEffect(() => {
    const activeTarget = target
    if (!activeTarget) return
    let cancelled = false
    async function loadSelected() {
      if (!activeTarget) return
      const missing = selectedIds.filter((id) => !labels[id])
      if (!missing.length) return
      const fields = await labelFieldsFor(activeTarget.app, activeTarget.model)
      const selectFields = ['id', ...fields]
      const next: Record<string, string> = {}
      await Promise.all(
        missing.map(async (id) => {
          try {
            const record = await getModelRecord(activeTarget.app, activeTarget.model, id, selectFields)
            next[id] = recordLabel(record)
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
            const labelFields = await labelFieldsFor(target.app, target.model)
            if (cancelled) return
            const searchFields = configuredSearchFields.length
              ? configuredSearchFields
              : labelFields
            const searchIn = searchInFields(target.model, searchFields)
            const selectFields = [
              ...new Set(['id', ...labelFields, ...searchIn]),
            ]
            const page = await listModelRecordsPage(
              target.app,
              target.model,
              selectFields,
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
              label: recordLabel(row),
              searchValues: searchFields
                .map((field) => cleanRecordLabel(row[field]))
                .filter(Boolean),
            }))
            setOptions(next)
            setLoadError('')
            setLabels((prev) => {
              const merged = { ...prev }
              for (const option of next) merged[option.id] = option.label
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
  }, [open, target?.app, target?.model, q, configuredSearchKey])

  useEffect(() => {
    if (!open || !target?.app?.trim() || !target?.model?.trim()) {
      setQuickMeta(null)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const views = await fetchModelViews(target.app)
        const formView = formViewForModel(views, target.model)
        const view = formView ?? listViewForModel(views, target.model)
        const createCommand = (view?.createCommand ?? '').trim()
        const labelField = await labelFieldFor(target.app, target.model)
        if (cancelled) return
        const fields = view?.fields ?? []
        if (!createCommand || !fields.length || !fields.some((field) => field.key === labelField)) {
          setQuickMeta(null)
          return
        }
        const initialValues: Record<string, unknown> = {}
        let usable = true
        for (const field of fields) {
          if (field.readonly || field.key === labelField) continue
          const value = quickDefault(field)
          if (value !== undefined && value !== '') initialValues[field.key] = value
          if (field.required && !hasFieldValue(field, value)) usable = false
        }
        setQuickMeta(
          usable ? { fields, createCommand, labelField, initialValues } : null,
        )
      } catch {
        if (!cancelled) setQuickMeta(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, target?.app, target?.model])

  const selected = useMemo(
    () => selectedIds.map((id) => ({ id, label: labels[id] || id })),
    [selectedIds, labels],
  )

  const summary = props.multiple
    ? selected.length
      ? tr('k.relation.selected', '{count} selected').replace('{count}', String(selected.length))
      : placeholder
    : selected[0]?.label || placeholder

  const activeHighlight =
    options.length > 0 ? Math.min(Math.max(highlight, 0), options.length - 1) : -1

  const needle = q.trim()
  const showQuickCreate = Boolean(
    quickMeta &&
      needle.length > 0 &&
      !options.some((option) => option.label.toLowerCase() === needle.toLowerCase()),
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

  async function createQuick() {
    if (!quickMeta || !target || creating) return
    const value = q.trim()
    if (!value) return
    setCreating(true)
    setLoadError('')
    try {
      const record = await createModelRecord(
        target.app,
        target.model,
        quickMeta.fields,
        { ...quickMeta.initialValues, [quickMeta.labelField]: value },
        quickMeta.createCommand,
      )
      const id = String(record.id ?? '').trim()
      if (!id) throw new Error('create returned no id')
      const label = recordLabel(record, quickMeta.labelField)
      const searchFieldsForCreate = configuredSearchFields.length
        ? configuredSearchFields
        : [quickMeta.labelField]
      const searchValues = searchFieldsForCreate
        .map((field) => cleanRecordLabel(record[field]))
        .filter(Boolean)
      setLabels((prev) => ({ ...prev, [id]: label }))
      setOptions((prev) => [
        { id, label, searchValues: searchValues.length ? searchValues : [label] },
        ...prev.filter((option) => option.id !== id),
      ])
      if (props.multiple) {
        const set = new Set(selectedIds)
        set.add(id)
        props.onChange([...set])
        setQ('')
        if (autocompleteEnabled) setAutocompleteReset((tick) => tick + 1)
      } else {
        props.onChange(id)
        if (autocompleteEnabled) {
          setAutocompleteReset((tick) => tick + 1)
        } else {
          setOpen(false)
        }
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e))
    } finally {
      setCreating(false)
    }
  }

  function openFromKeyboard(event: KeyboardEvent<HTMLButtonElement>) {
    if (open) return
    const printable = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey
    if (event.key === 'ArrowDown' || event.key === 'Enter' || printable) {
      event.preventDefault()
      if (printable) setQ(event.key)
      setHighlight(0)
      setOpen(true)
    }
  }

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const max = Math.max(0, options.length - 1)
    const current = Math.min(Math.max(highlight, 0), max)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlight(Math.min(current + 1, max))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlight(Math.max(current - 1, 0))
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      return
    }
    if (event.key === 'Tab') {
      setOpen(false)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (activeHighlight >= 0 && options[activeHighlight]) toggle(options[activeHighlight].id)
      else if (showQuickCreate) void createQuick()
      return
    }
    if (event.key === 'Backspace' && q === '' && props.multiple && selectedIds.length) {
      event.preventDefault()
      clear(selectedIds[selectedIds.length - 1])
    }
  }

  if (!target) {
    return (
      <Input
        value={props.multiple ? selectedIds.join(', ') : String(props.value ?? '')}
        disabled={props.disabled}
        placeholder={placeholder}
        aria-invalid={props.invalid || undefined}
        onChange={(event) =>
          props.onChange(props.multiple ? asIds(event.target.value) : event.target.value)
        }
      />
    )
  }

  const openBlocked = Boolean(screenRecord?.hasDirtyForms)
  const canOpenRecord =
    !props.multiple && selectedIds.length === 1 && Boolean(screenRecord)

  if (autocompleteEnabled) {
    const footer =
      showQuickCreate || canOpenRecord
        ? (footerQuery: string) => {
            const term = footerQuery.trim()
            return (
              <div className="flex flex-col">
                {canOpenRecord ? (
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-2 py-2 text-left text-sm text-[var(--kg-text)] hover:bg-[var(--kg-surface-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={openBlocked}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (openBlocked) return
                      screenRecord?.openRecord(target.modelRef, selectedIds[0], {
                        app: target.app,
                        open: 'dialog',
                      })
                    }}
                  >
                    <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
                    {tr('k.relation.open', 'Open record')}
                  </button>
                ) : null}
                {showQuickCreate && term ? (
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-2 py-2 text-left text-sm text-[var(--kg-primary)] hover:bg-[var(--kg-surface-hover)] disabled:opacity-50"
                    disabled={creating}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => void createQuick()}
                  >
                    <Plus className="h-4 w-4 shrink-0" aria-hidden />
                    {creating
                      ? tr('k.relation.creating', 'Creating…')
                      : tr('k.relation.create', 'Create “{term}”').replace('{term}', term)}
                  </button>
                ) : null}
              </div>
            )
          }
        : undefined

    return (
      <Autocomplete
        options={options.map((option) => ({
          value: option.id,
          label: option.label,
          searchValues: option.searchValues,
        }))}
        selectedOptions={selected.map((item) => ({ value: item.id, label: item.label }))}
        value={props.multiple ? selectedIds : (selectedIds[0] ?? '')}
        onChange={(next) => props.onChange(next)}
        multiple={props.multiple}
        candidateMode={props.candidateMode ?? 'list'}
        placeholder={placeholder}
        disabled={props.disabled}
        invalid={props.invalid}
        ariaLabel={props.ariaLabel}
        clearable
        clearLabel={translateOr(i18n.t, ['k.relation.clear'], 'Clear')}
        removeLabel={(label) =>
          tr('k.relation.remove', 'Remove {name}').replace('{name}', label)
        }
        filterLocally={false}
        loading={loading}
        loadingText={translateOr(i18n.t, ['k.shell.loading', 'shell.loading'], 'Loading…')}
        emptyText={
          needle
            ? translateOr(i18n.t, ['k.relation.empty'], 'No matches')
            : translateOr(
                i18n.t,
                ['k.relation.no_items', 'k.relation.empty'],
                'No items available',
              )
        }
        onQueryChange={setQ}
        onOpenChange={setOpen}
        renderFooter={footer}
        resetKey={autocompleteReset}
      />
    )
  }

  return (
    <div ref={rootRef} className="relative w-full">
      {props.multiple && selected.length ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {selected.map((item) => (
            <Badge key={item.id} variant="info" className="gap-1 pe-1">
              <span className="max-w-[12rem] truncate">{item.label}</span>
              <button
                type="button"
                className="rounded-[var(--kg-radius-sm)] p-0.5 opacity-70 hover:opacity-100"
                aria-label={tr('k.relation.remove', 'Remove {name}').replace('{name}', item.label)}
                onClick={() => clear(item.id)}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      ) : null}
      <div
        className={cn(comboboxControlClass, props.disabled && 'opacity-50')}
        aria-invalid={props.invalid || undefined}
      >
        <button
          type="button"
          className={cn(
            comboboxInputClass,
            'min-w-0 flex-1 cursor-pointer truncate text-left',
            !selected.length && 'text-[var(--kg-text-muted)]',
          )}
          disabled={props.disabled}
          aria-label={props.ariaLabel}
          aria-expanded={open}
          aria-haspopup="listbox"
          onClick={() => setOpen((value) => !value)}
          onKeyDown={openFromKeyboard}
        >
          {summary}
        </button>
        {canOpenRecord ? (
          <button
            type="button"
            className={cn(
              comboboxTriggerClass,
              openBlocked ? 'cursor-not-allowed opacity-40' : '',
            )}
            disabled={openBlocked || props.disabled}
            aria-label={tr('k.relation.open', 'Open record')}
            title={
              openBlocked
                ? tr('k.form.unsaved', 'Unsaved changes')
                : tr('k.relation.open', 'Open record')
            }
            onClick={(event) => {
              event.stopPropagation()
              if (openBlocked) return
              screenRecord?.openRecord(target.modelRef, selectedIds[0], {
                app: target.app,
                open: 'dialog',
              })
            }}
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </button>
        ) : null}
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
          onClick={() => setOpen((value) => !value)}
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
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="border-b border-[var(--kg-border)] p-2">
                <Input
                  ref={searchRef}
                  value={q}
                  placeholder={translateOr(i18n.t, ['k.relation.search'], 'Search…')}
                  aria-label={translateOr(i18n.t, ['k.relation.search'], 'Search…')}
                  role="combobox"
                  aria-expanded={open}
                  aria-controls={listboxId}
                  aria-activedescendant={
                    activeHighlight >= 0 ? `${listboxId}-opt-${activeHighlight}` : undefined
                  }
                  aria-autocomplete="list"
                  onChange={(event) => {
                    setQ(event.target.value)
                    setHighlight(0)
                  }}
                  onKeyDown={onSearchKeyDown}
                />
              </div>
              <ul id={listboxId} role="listbox" className="max-h-56 overflow-auto py-1">
                {loading ? (
                  <li className="px-3 py-2 text-sm text-[var(--kg-text-muted)]">
                    {translateOr(i18n.t, ['k.shell.loading', 'shell.loading'], 'Loading…')}
                  </li>
                ) : loadError && !quickMeta ? (
                  <li className="px-3 py-2 text-sm text-[var(--kg-danger)]">{loadError}</li>
                ) : options.length ? (
                  options.map((option, index) => {
                    const checked = selectedIds.includes(option.id)
                    const highlighted = index === activeHighlight
                    return (
                      <li key={option.id}>
                        <button
                          id={`${listboxId}-opt-${index}`}
                          type="button"
                          role="option"
                          aria-selected={checked}
                          className={cn(
                            'flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--kg-surface-hover)]',
                            highlighted && 'bg-[var(--kg-surface-hover)]',
                            checked && 'font-semibold text-[var(--kg-primary)]',
                          )}
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseEnter={() => setHighlight(index)}
                          onClick={() => toggle(option.id)}
                        >
                          <span className="min-w-0 flex-1 truncate">{option.label}</span>
                          {checked ? <Check className="h-4 w-4 shrink-0" /> : null}
                        </button>
                      </li>
                    )
                  })
                ) : loadError ? (
                  <li className="px-3 py-2 text-sm text-[var(--kg-danger)]">{loadError}</li>
                ) : (
                  <li className="px-3 py-2 text-sm text-[var(--kg-text-muted)]">
                    {needle
                      ? translateOr(i18n.t, ['k.relation.empty'], 'No matches')
                      : translateOr(
                          i18n.t,
                          ['k.relation.no_items', 'k.relation.empty'],
                          'No items available — add catalog products in Inventory first.',
                        )}
                  </li>
                )}
              </ul>
              {showQuickCreate ? (
                <div className="border-t border-[var(--kg-border)] p-1">
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-2 py-2 text-left text-sm text-[var(--kg-primary)] hover:bg-[var(--kg-surface-hover)] disabled:opacity-50"
                    disabled={creating}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => void createQuick()}
                  >
                    <Plus className="h-4 w-4 shrink-0" aria-hidden />
                    {creating
                      ? translateOr(i18n.t, ['k.relation.creating'], 'Creating…')
                      : translateOr(i18n.t, ['k.relation.create'], 'Create “{term}”').replace(
                          '{term}',
                          needle,
                        )}
                  </button>
                </div>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
