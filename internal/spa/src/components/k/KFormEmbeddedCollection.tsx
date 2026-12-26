import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { Trash2 } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { DropdownInput } from '@/components/ui/dropdown-input'
import type { BatchChange, ModelField, ModelRecord } from '@/lib/model-client'
import { buildDeleteChange, buildWriteChange } from '@/lib/model-client'
import { resolveFieldWidget } from '@/lib/field-widgets'
import type { Domain } from './search/types'
import { useScreenRecordOptional } from './k-screen-record'
import { useKQuery } from './useKQuery'
import { KRelationField } from './KRelationField'
import { KFormCtx } from './kform-context'
import type { KFormBatchParent, KFormChildWriter } from './kform-types'
import { KTableView, type KTableViewEdit } from './KTable'
import { hasFieldValue } from './kform-validation'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import type { Column } from '@/lib/types'
import { cn } from '@/lib/utils'

type Props = {
  app: string
  screen: string
  spec: {
    createCommand?: string | null
    updateCommand?: string | null
    deleteCommand?: string | null
    linesAddRow?: string | null
  }
  modelRef: string
  parentLink?: string | null
  parentModelRef?: string
}

type LinesAddRowPosition = 'start' | 'end'

function linesAddRowPosition(raw?: string | null): LinesAddRowPosition {
  return raw?.trim().toLowerCase() === 'start' ? 'start' : 'end'
}

const DRAFT_PREFIX = '__draft__:'
let draftSequence = 0

function isDraftId(id: string): boolean {
  return id.startsWith(DRAFT_PREFIX)
}

function rowSequence(row: ModelRecord, edits: Record<string, Record<string, unknown>>): number {
  const raw = edits[String(row.id)]?.sequence ?? row.sequence
  const value = Number(raw)
  return raw === '' || raw == null || !Number.isFinite(value) ? 0 : value
}

function sortRowsBySequence(
  rows: ModelRecord[],
  edits: Record<string, Record<string, unknown>>,
): ModelRecord[] {
  return [...rows].sort((left, right) => {
    const sequenceDelta = rowSequence(left, edits) - rowSequence(right, edits)
    if (sequenceDelta !== 0) return sequenceDelta
    const createdDelta = String(left.createdAt ?? '').localeCompare(String(right.createdAt ?? ''))
    return createdDelta
  })
}

type EditorOptions = {
  app: string
  column: Column<ModelRecord>
  field: ModelField | undefined
  record: ModelRecord
  setField: (key: string, value: unknown) => void
  value: unknown
  disabled: boolean
  placeholder: string
  ariaLabel: string
  onChange: (value: unknown) => void
  onBlur: () => void
}

function cellEditor(options: EditorOptions) {
  const { column, field, value, disabled, onChange, onBlur } = options
  const widget = column.widget?.trim() || field?.widget?.trim() || ''
  const type = (field?.type ?? column.type ?? 'string').toLowerCase()
  const values = field?.values ?? column.values ?? []
  const candidateMode =
    (field?.candidateMode || column.candidateMode) === 'shadow' ? 'shadow' : 'list'
  const autocomplete = Boolean(
    field?.autocomplete || field?.candidateMode || column.autocomplete || column.candidateMode,
  )
  const Widget = resolveFieldWidget(widget)

  if (Widget) {
    return (
      <Widget
        value={value}
        record={options.record}
        field={{
          key: column.key,
          label: options.ariaLabel,
          type,
          values,
        }}
        onChange={onChange}
        setField={options.setField}
        readOnly={disabled || Boolean(field?.readonly)}
        surface="collection"
      />
    )
  }

  if (field?.readonly) {
    return <span className="text-sm text-[var(--kg-text)]">{String(value ?? '')}</span>
  }

  if (
    widget === 'relation' ||
    type === 'many2one' ||
    type === 'many2many' ||
    type === 'one2many'
  ) {
    const relation =
      field?.relation?.trim() ||
      column.relation?.trim() ||
      (column.key === 'catalogItemId' ? 'inventory.catalog_item' : undefined)
    return (
      <KRelationField
        app={options.app}
        relation={relation}
        value={value}
        multiple={type === 'many2many' || type === 'one2many'}
        disabled={disabled}
        autocomplete={autocomplete}
        candidateMode={candidateMode}
        autoCompleteFields={field?.autoCompleteFields ?? column.autoCompleteFields}
        onChange={(next) => onChange(next)}
        ariaLabel={options.ariaLabel}
      />
    )
  }

  if (widget === 'checkbox' || type === 'bool' || type === 'boolean') {
    return (
      <div className="flex h-8 items-center px-2">
        <Checkbox
          checked={value === true || value === 'true' || value === 1 || value === '1'}
          disabled={disabled}
          aria-label={options.ariaLabel}
          onCheckedChange={(checked) => onChange(checked === true)}
        />
      </div>
    )
  }

  if (widget === 'select' || values.length > 0 || type === 'enum') {
    return (
      <DropdownInput
        compact
        options={values.map((option) => ({ value: option, label: option }))}
        value={value == null || value === '' ? '' : String(value)}
        disabled={disabled}
        placeholder={options.placeholder}
        ariaLabel={options.ariaLabel}
        autocomplete={autocomplete}
        candidateMode={candidateMode}
        onChange={(next) => onChange(next)}
      />
    )
  }

  if (type === 'int' || type === 'number' || type === 'float' || type === 'decimal' || type === 'monetary') {
    return (
      <Input
        type="number"
        className="h-8 w-full min-w-0 border-transparent bg-transparent px-2 shadow-none focus-visible:border-[var(--kg-border)] focus-visible:bg-[var(--kg-surface)]"
        value={value == null || value === '' ? '' : String(value)}
        disabled={disabled}
        aria-label={options.ariaLabel}
        onChange={(event) => {
          const raw = event.target.value
          onChange(raw === '' ? '' : Number(raw))
        }}
        onBlur={onBlur}
      />
    )
  }

  if (type === 'date') {
    return (
      <Input
        type="date"
        className="h-8 w-full min-w-0 border-transparent bg-transparent px-2 shadow-none focus-visible:border-[var(--kg-border)] focus-visible:bg-[var(--kg-surface)]"
        value={value == null ? '' : String(value)}
        disabled={disabled}
        aria-label={options.ariaLabel}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
    )
  }

  return (
    <Input
      className="h-8 w-full min-w-0 border-transparent bg-transparent px-2 shadow-none focus-visible:border-[var(--kg-border)] focus-visible:bg-[var(--kg-surface)]"
      value={value == null ? '' : String(value)}
      disabled={disabled}
      aria-label={options.ariaLabel}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
    />
  )
}

/** Odoo-style one2many lines: inline edit, buffered drafts, atomic save with parent. */
export function KFormEmbeddedCollection(props: Props) {
  const screenRecord = useScreenRecordOptional()
  const form = useContext(KFormCtx)
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const rootRef = useRef<HTMLDivElement>(null)
  const childId = useId()

  const parentId = useMemo(() => {
    if (!props.parentModelRef) return ''
    if (form) return form.recordId
    return screenRecord?.selectedId(props.parentModelRef) ?? ''
  }, [props.parentModelRef, form, screenRecord, screenRecord?.dataRevision])

  const parentField = props.parentLink?.trim() ?? ''
  const listEnabled = !parentField || Boolean(parentId)

  const fixedDomain = useMemo((): Domain | undefined => {
    if (!parentField || !parentId) return undefined
    return [[parentField, '=', parentId]]
  }, [parentField, parentId])

  const kq = useKQuery({
    model: props.modelRef,
    screen: props.screen,
    paginated: false,
    searchable: false,
    sortable: false,
    fixedDomain,
    enabled: listEnabled,
  })

  const [drafts, setDrafts] = useState<ModelRecord[]>([])
  const [edits, setEdits] = useState<Record<string, Record<string, unknown>>>({})
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set())
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [focusRequest, setFocusRequest] = useState<{ rowId: string; colKey: string } | null>(null)

  const fields = kq.view?.fields ?? []
  const fieldMap = useMemo(() => new Map(fields.map((field) => [field.key, field])), [fields])
  const hasSequence = fields.some((field) => field.key === 'sequence')
  const columns = kq.columns
  const createCommand = kq.view?.createCommand?.trim() || props.spec.createCommand?.trim() || undefined
  const updateCommand = kq.view?.updateCommand?.trim() || props.spec.updateCommand?.trim() || undefined
  const deleteCommand = kq.view?.deleteCommand?.trim() || props.spec.deleteCommand?.trim() || undefined

  const addLabel = translateOr(i18n.t, [`${props.app}.lines.add`, 'k.lines.add'], 'Add a line')
  const saveFirst = translateOr(
    i18n.t,
    [`${props.app}.lines.save_first`, 'k.lines.save_first'],
    'Save the request first, then you can add lines.',
  )
  const pendingHint = translateOr(
    i18n.t,
    ['k.lines.pending_hint'],
    'Lines will be saved with the record.',
  )
  const selectPlaceholder = translateOr(i18n.t, ['k.lines.select_placeholder'], 'Select…')

  const canCreate = Boolean(createCommand)
  const canDelete = Boolean(deleteCommand)
  const formSaving = Boolean(form?.saving)
  const registerChildWriter = form?.registerChildWriter
  const setChildDirty = form?.setChildDirty

  const draftsRef = useRef(drafts)
  const editsRef = useRef(edits)
  const removedIdsRef = useRef(removedIds)
  const latestRef = useRef({
    app: kq.app,
    model: kq.model,
    fields,
    createCommand,
    updateCommand,
    deleteCommand,
    parentField,
    parentId,
    items: kq.items,
    refresh: kq.refresh,
  })
  draftsRef.current = drafts
  editsRef.current = edits
  removedIdsRef.current = removedIds
  latestRef.current = {
    app: kq.app,
    model: kq.model,
    fields,
    createCommand,
    updateCommand,
    deleteCommand,
    parentField,
    parentId,
    items: kq.items,
    refresh: kq.refresh,
  }

  useEffect(() => {
    if (!focusRequest) return
    const cell = rootRef.current?.querySelector<HTMLElement>(
      `[data-table-cell][data-row-key="${CSS.escape(focusRequest.rowId)}"][data-col-key="${CSS.escape(focusRequest.colKey)}"]`,
    )
    const control = cell?.querySelector<HTMLElement>('input, textarea, select, button')
    control?.focus()
  }, [focusRequest])

  const clearEdits = useCallback((rowId: string) => {
    setEdits((prev) => {
      if (!prev[rowId]) return prev
      const next = { ...prev }
      delete next[rowId]
      return next
    })
  }, [])

  const setCell = useCallback((rowId: string, key: string, value: unknown) => {
    setEdits((prev) => ({
      ...prev,
      [rowId]: { ...prev[rowId], [key]: value },
    }))
    setRowErrors((prev) => {
      if (!(rowId in prev)) return prev
      const next = { ...prev }
      delete next[rowId]
      return next
    })
  }, [])

  const resetLocal = useCallback(() => {
    setDrafts([])
    setEdits({})
    setRemovedIds(new Set())
    setRowErrors({})
    setFocusRequest(null)
  }, [])

  const buildChildChanges = useCallback(
    async (parent: KFormBatchParent): Promise<BatchChange[]> => {
      const latest = latestRef.current
      const currentDrafts = draftsRef.current
      const currentEdits = editsRef.current
      const currentRemoved = removedIdsRef.current
      const requiredFields = latest.fields.filter(
        (field) => field.required && !field.readonly && field.key !== latest.parentField,
      )
      const parentValue = latest.parentField
        ? parent.id
          ? parent.id
          : { $ref: `${parent.ref}.id` }
        : undefined
      const changes: BatchChange[] = []
      const draftErrors: Record<string, string> = {}

      for (const draftRow of currentDrafts) {
        const id = String(draftRow.id)
        const merged = { ...draftRow, ...(currentEdits[id] ?? {}) }
        const missing = requiredFields.find((field) => !hasFieldValue(field, merged[field.key]))
        if (missing) {
          draftErrors[id] = `${missing.label || missing.key} is required.`
          continue
        }
        const values: Record<string, unknown> = {}
        for (const field of latest.fields) {
          if (field.readonly || field.key === 'id') continue
          if (merged[field.key] !== undefined) values[field.key] = merged[field.key]
        }
        if (latest.parentField) values[latest.parentField] = parentValue
        changes.push(
          await buildWriteChange('create', latest.app, latest.model, latest.fields, values, {
            mutationField: latest.createCommand,
          }),
        )
      }
      if (Object.keys(draftErrors).length) {
        setRowErrors(draftErrors)
        throw new Error(Object.values(draftErrors)[0])
      }

      for (const [rowId, rowEdits] of Object.entries(currentEdits)) {
        if (isDraftId(rowId) || currentRemoved.has(rowId)) continue
        const changedKeys = Object.keys(rowEdits).filter((key) => key !== 'id')
        if (!changedKeys.length) continue
        changes.push(
          await buildWriteChange('update', latest.app, latest.model, latest.fields, rowEdits, {
            id: rowId,
            mutationField: latest.updateCommand,
            changedFields: changedKeys,
          }),
        )
      }

      for (const rowId of currentRemoved) {
        if (isDraftId(rowId)) continue
        changes.push(
          await buildDeleteChange(latest.app, latest.model, rowId, latest.deleteCommand),
        )
      }

      return changes
    },
    [],
  )

  const writer = useMemo<KFormChildWriter>(
    () => ({
      isDirty: () =>
        draftsRef.current.length > 0 ||
        removedIdsRef.current.size > 0 ||
        Object.values(editsRef.current).some((row) => Object.keys(row).length > 0),
      buildChanges: buildChildChanges,
      reset: resetLocal,
      onSaved: () => {
        resetLocal()
        const latest = latestRef.current
        if (!latest.parentField || latest.parentId) void latest.refresh()
      },
    }),
    [buildChildChanges, resetLocal],
  )

  useEffect(() => {
    if (!registerChildWriter) return
    return registerChildWriter(childId, writer)
  }, [registerChildWriter, childId, writer])

  const dirty =
    drafts.length > 0 ||
    removedIds.size > 0 ||
    Object.values(edits).some((row) => Object.keys(row).length > 0)

  useEffect(() => {
    if (!setChildDirty) return
    setChildDirty(childId, dirty)
  }, [setChildDirty, childId, dirty])

  useEffect(() => {
    if (!setChildDirty) return
    return () => setChildDirty(childId, false)
  }, [setChildDirty, childId])

  const addRowPosition = linesAddRowPosition(props.spec.linesAddRow)

  const appendDraft = useCallback(
    (focusCol?: string): string | null => {
      if (!canCreate) return null
      if (parentField && !parentId && !form) return null
      draftSequence += 1
      const id = `${DRAFT_PREFIX}${Date.now()}-${draftSequence}`
      const defaults: Record<string, unknown> = { id }
      for (const field of fields) {
        if (field.key === 'id' || field.readonly || field.key === parentField) continue
        const type = (field.type ?? 'string').toLowerCase()
        if (type === 'bool' || type === 'boolean') defaults[field.key] = false
        else if (type === 'many2many' || type === 'one2many') defaults[field.key] = []
        else if (type === 'int') {
          defaults[field.key] = field.default?.trim()
            ? Number(field.default)
            : field.key === 'quantity'
              ? 1
              : ''
        } else if (field.default?.trim()) defaults[field.key] = field.default.trim()
        else defaults[field.key] = ''
      }
      if (hasSequence) {
        const maxSequence = [...kq.items, ...draftsRef.current].reduce(
          (max, row) => Math.max(max, rowSequence(row, editsRef.current)),
          0,
        )
        defaults.sequence = maxSequence + 1
      }
      const parentDraft = form?.draft
      if (parentDraft) {
        for (const field of fields) {
          if (field.key === 'id' || field.key === parentField || field.readonly) continue
          if (!Object.prototype.hasOwnProperty.call(parentDraft, field.key)) continue
          const inherited = parentDraft[field.key]
          if (inherited == null || inherited === '') continue
          if (Array.isArray(inherited) && inherited.length === 0) continue
          defaults[field.key] = Array.isArray(inherited) ? [...inherited] : inherited
        }
      }
      const draft = defaults as ModelRecord
      setDrafts((prev) =>
        addRowPosition === 'start' ? [draft, ...prev] : [...prev, draft],
      )
      if (focusCol) setFocusRequest({ rowId: id, colKey: focusCol })
      return id
    },
    [addRowPosition, canCreate, fields, parentField, parentId, form, hasSequence, kq.items],
  )

  function removeRow(row: ModelRecord) {
    const id = String(row.id)
    if (isDraftId(id)) {
      setDrafts((prev) => prev.filter((item) => String(item.id) !== id))
      clearEdits(id)
      return
    }
    if (!canDelete) return
    clearEdits(id)
    setRemovedIds((prev) => new Set(prev).add(id))
  }

  function handleGridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape') return
    const target = event.target as HTMLElement
    const cell = target.closest<HTMLElement>('[data-table-cell]')
    if (!cell) return
    const rowId = cell.getAttribute('data-row-key') ?? ''
    if (!rowId) return
    if (isDraftId(rowId)) {
      event.preventDefault()
      setDrafts((prev) => prev.filter((item) => String(item.id) !== rowId))
      clearEdits(rowId)
    } else if (edits[rowId]) {
      event.preventDefault()
      clearEdits(rowId)
    }
  }

  if (parentField && !parentId && !form) {
    return <p className="text-sm text-[var(--kg-text-secondary)]">{saveFirst}</p>
  }
  if (parentField && !parentId && form && !canCreate) {
    return <p className="text-sm text-[var(--kg-text-secondary)]">{saveFirst}</p>
  }

  const visibleItems = kq.items.filter((row) => !removedIds.has(String(row.id)))
  const rows = sortRowsBySequence([...visibleItems, ...drafts], edits)
  const showInlineAdd = canCreate && (Boolean(parentId) || Boolean(form))
  const pendingDrafts = Boolean(parentField) && !parentId && drafts.length > 0

  function reorderRows(
    sourceKey: string,
    targetKey: string,
    position: 'before' | 'after',
  ) {
    const sourceIndex = rows.findIndex((row) => String(row.id) === sourceKey)
    if (sourceIndex < 0) return
    const next = [...rows]
    const [moved] = next.splice(sourceIndex, 1)
    const targetIndex = next.findIndex((row) => String(row.id) === targetKey)
    if (targetIndex < 0) return
    next.splice(position === 'after' ? targetIndex + 1 : targetIndex, 0, moved)

    const draftSequences = new Map<string, number>()
    for (let index = 0; index < next.length; index += 1) {
      const row = next[index]
      const sequence = index + 1
      if (rowSequence(row, edits) === sequence) continue
      const id = String(row.id)
      if (isDraftId(id)) {
        draftSequences.set(id, sequence)
        continue
      }
      setCell(id, 'sequence', sequence)
    }
    if (draftSequences.size) {
      setDrafts((prev) =>
        prev.map((row) => {
          const sequence = draftSequences.get(String(row.id))
          return sequence == null ? row : { ...row, sequence }
        }),
      )
    }
  }

  function isRelationColumn(column: Column<ModelRecord>, field: ModelField | undefined): boolean {
    const widget = column.widget?.trim() || field?.widget?.trim() || ''
    const type = (field?.type ?? '').toLowerCase()
    return (
      widget === 'relation' ||
      type === 'many2one' ||
      type === 'many2many' ||
      type === 'one2many'
    )
  }

  const visibleColumns = useMemo(() => {
    const draft = form?.draft
    if (!draft) return columns
    return columns.filter((column) => {
      const dep = column.visibleWhen?.trim()
      return !dep || Boolean(draft[dep])
    })
  }, [columns, form?.draft])

  const edit: KTableViewEdit<ModelRecord> = {
    loading: kq.loading && rows.length === 0,
    valueOf: (row, column) => edits[String(row.id)]?.[column.key] ?? row[column.key],
    isRowDisabled: () => formSaving,
    rowError: (row) => rowErrors[String(row.id)],
    cellClassName: (row, column) => {
      const field = fieldMap.get(column.key)
      return cn(
        'p-1 align-middle',
        isRelationColumn(column, field) && 'relative min-w-[14rem] overflow-visible',
      )
    },
    onCellChange: (row, column, value) => {
      setCell(String(row.id), column.key, value)
    },
    editor: ({ row, column, value, disabled, onCommit, onBlur }) => {
      const rowId = String(row.id)
      const mergedRow = { ...row, ...(edits[rowId] ?? {}) }
      return cellEditor({
        app: props.app,
        column,
        field: fieldMap.get(column.key),
        record: mergedRow,
        setField: (key, next) => setCell(rowId, key, next),
        value,
        disabled,
        placeholder: selectPlaceholder,
        ariaLabel: column.label,
        onChange: onCommit,
        onBlur,
      })
    },
    addRow: showInlineAdd
      ? {
          label: addLabel,
          position: addRowPosition,
          onClick: (columnKey) => appendDraft(columnKey ?? visibleColumns[0]?.key),
        }
      : undefined,
  }

  return (
    <div
      ref={rootRef}
      className="flex min-h-40 w-full min-w-0 flex-1 flex-col gap-1 overflow-visible"
      onKeyDown={handleGridKeyDown}
    >
      {pendingDrafts ? <p className="text-xs text-[var(--kg-text-muted)]">{pendingHint}</p> : null}
      {kq.error ? <Alert variant="danger">{kq.error}</Alert> : null}
      <KTableView
        columns={visibleColumns}
        rows={rows}
        keyField="id"
        keyOf={(row) => String(row.id)}
        rowClassName={(row) =>
          isDraftId(String(row.id)) ? 'bg-[var(--kg-surface-muted)]/40' : undefined
        }
        actions={
          canDelete
            ? (row) => (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-[var(--kg-text-muted)]"
                  disabled={formSaving}
                  aria-label={translateOr(i18n.t, ['k.context.delete'], 'Delete')}
                  onClick={() => removeRow(row)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              )
            : undefined
        }
        actionsHeader=""
        edit={edit}
        reorder={
          hasSequence
            ? {
                label: translateOr(i18n.t, ['k.table.reorder_row'], 'Drag to reorder row'),
                canDrag: () => !formSaving,
                onReorder: (sourceKey, targetKey, position) =>
                  reorderRows(sourceKey, targetKey, position),
              }
            : undefined
        }
      />
    </div>
  )
}
