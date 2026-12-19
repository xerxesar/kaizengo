import { useCallback, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import {
  Table,
  TableActionsCell,
  TableActionsHead,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableHeadRow,
  TableRow,
  TableScrollArea,
} from '@/components/ui/table'
import type { ModelField, ModelRecord } from '@/lib/model-client'
import {
  createModelRecord,
  updateModelRecord,
} from '@/lib/model-client'
import type { Domain } from './search/types'
import { useScreenRecordOptional } from './k-screen-record'
import { useKQuery } from './useKQuery'
import { KRelationField } from './KRelationField'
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

function isDraftId(id: string): boolean {
  return id.startsWith(DRAFT_PREFIX)
}

function cellEditor(
  app: string,
  col: Column<ModelRecord>,
  field: ModelField | undefined,
  value: unknown,
  disabled: boolean,
  onChange: (value: unknown) => void,
  onBlur: () => void,
) {
  const widget = col.widget?.trim() || field?.widget?.trim() || ''
  const type = (field?.type ?? col.type ?? 'string').toLowerCase()
  if (field?.readonly) {
    return <span className="text-sm text-[var(--kg-text)]">{String(value ?? '')}</span>
  }
  if (widget === 'relation' || type === 'many2one') {
    const relation =
      field?.relation?.trim() ||
      (col.key === 'catalogItemId' ? 'inventory.catalog_item' : undefined)
    return (
      <KRelationField
        app={app}
        relation={relation}
        value={value}
        disabled={disabled}
        onChange={(next) => {
          onChange(next)
        }}
        ariaLabel={col.label}
      />
    )
  }
  if (type === 'int' || type === 'float' || type === 'number') {
    return (
      <Input
        type="number"
        className="h-8 w-full min-w-[4rem] border-transparent bg-transparent px-2 shadow-none focus-visible:border-[var(--kg-border)] focus-visible:bg-[var(--kg-surface)]"
        value={value == null || value === '' ? '' : String(value)}
        disabled={disabled}
        onChange={(e) => {
          const raw = e.target.value
          onChange(raw === '' ? '' : Number(raw))
        }}
        onBlur={onBlur}
      />
    )
  }
  return (
    <Input
      className="h-8 w-full border-transparent bg-transparent px-2 shadow-none focus-visible:border-[var(--kg-border)] focus-visible:bg-[var(--kg-surface)]"
      value={value == null ? '' : String(value)}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
    />
  )
}

/** Odoo-style one2many lines: inline edit and add row on the parent form. */
export function KFormEmbeddedCollection(props: Props) {
  const screenRecord = useScreenRecordOptional()
  const i18n = getI18n()

  const parentId = useMemo(() => {
    if (!props.parentModelRef || !screenRecord) return ''
    return screenRecord.selectedId(props.parentModelRef)
  }, [props.parentModelRef, screenRecord, screenRecord?.dataRevision])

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
    fixedDomain,
    enabled: listEnabled,
  })

  const [drafts, setDrafts] = useState<ModelRecord[]>([])
  const [edits, setEdits] = useState<Record<string, Record<string, unknown>>>({})
  const [savingIds, setSavingIds] = useState<Set<string>>(() => new Set())

  const fields = kq.view?.fields ?? []
  const fieldMap = useMemo(() => new Map(fields.map((f) => [f.key, f])), [fields])
  const columns = kq.columns

  const addLabel = translateOr(
    i18n.t,
    [`${props.app}.lines.add`, 'k.lines.add'],
    'Add a line',
  )
  const saveFirst = translateOr(
    i18n.t,
    [`${props.app}.lines.save_first`, 'k.lines.save_first'],
    'Save the request first, then you can add lines.',
  )

  const canCreate = Boolean(kq.view?.createCommand?.trim())
  const canUpdate = Boolean(kq.view?.updateCommand?.trim())
  const canDelete = Boolean(kq.view?.deleteCommand?.trim())

  const mergeRow = useCallback(
    (row: ModelRecord, patch?: Record<string, unknown>): ModelRecord => {
      const id = String(row.id)
      const merged = { ...row, ...(edits[id] ?? {}), ...patch }
      return merged as ModelRecord
    },
    [edits],
  )

  const setCell = useCallback((rowId: string, key: string, value: unknown) => {
    setEdits((prev) => ({
      ...prev,
      [rowId]: { ...prev[rowId], [key]: value },
    }))
  }, [])

  const clearEdits = useCallback((rowId: string) => {
    setEdits((prev) => {
      if (!prev[rowId]) return prev
      const next = { ...prev }
      delete next[rowId]
      return next
    })
  }, [])

  const persistRow = useCallback(
    async (row: ModelRecord, patch?: Record<string, unknown>) => {
      const merged = mergeRow(row, patch)
      const id = String(merged.id)
      if (savingIds.has(id)) return

      const isDraft = isDraftId(id)
      const requiredKey = fields.find((f) => f.required && f.key !== parentField)?.key
      if (isDraft && requiredKey && !merged[requiredKey]) return

      if (parentField && parentId) merged[parentField] = parentId

      const payload: Record<string, unknown> = {}
      for (const f of fields) {
        if (f.readonly || f.key === 'id') continue
        if (merged[f.key] !== undefined) payload[f.key] = merged[f.key]
      }

      setSavingIds((prev) => new Set(prev).add(id))
      try {
        if (isDraft) {
          if (!canCreate) return
          await createModelRecord(
            kq.app,
            kq.model,
            fields,
            payload,
            kq.view?.createCommand?.trim() || undefined,
          )
          setDrafts((prev) => prev.filter((r) => String(r.id) !== id))
          clearEdits(id)
          screenRecord?.notifyDataChanged()
        } else {
          const patchOnly = edits[id]
          if (!patchOnly || !Object.keys(patchOnly).length || !canUpdate) return
          await updateModelRecord(
            kq.app,
            kq.model,
            id,
            fields,
            payload,
            kq.view?.updateCommand?.trim() || undefined,
          )
          clearEdits(id)
          screenRecord?.notifyDataChanged()
        }
      } finally {
        setSavingIds((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      }
    },
    [
      mergeRow,
      savingIds,
      fields,
      parentField,
      parentId,
      canCreate,
      canUpdate,
      kq.app,
      kq.model,
      kq.view?.createCommand,
      kq.view?.updateCommand,
      edits,
      clearEdits,
      screenRecord,
    ],
  )

  const addRowPosition = linesAddRowPosition(props.spec.linesAddRow)

  const appendDraft = useCallback(() => {
    if (!parentId || !canCreate) return
    const id = `${DRAFT_PREFIX}${Date.now()}`
    const defaults: Record<string, unknown> = { id }
    for (const f of fields) {
      if (f.key === 'id' || f.readonly) continue
      if (f.type === 'int') defaults[f.key] = f.key === 'quantity' ? 1 : ''
      else defaults[f.key] = ''
    }
    const draft = defaults as ModelRecord
    setDrafts((prev) =>
      addRowPosition === 'start' ? [draft, ...prev] : [...prev, draft],
    )
  }, [addRowPosition, canCreate, fields, parentId])

  async function removeRow(row: ModelRecord) {
    const id = String(row.id)
    if (isDraftId(id)) {
      setDrafts((prev) => prev.filter((r) => String(r.id) !== id))
      clearEdits(id)
      return
    }
    if (canDelete) await kq.remove(id)
  }

  function onCellBlur(row: ModelRecord) {
    void persistRow(row)
  }

  function onRelationChange(row: ModelRecord, key: string, value: unknown) {
    setCell(String(row.id), key, value)
    void persistRow(row, { [key]: value })
  }

  if (parentField && !parentId) {
    return <p className="text-sm text-[var(--kg-text-secondary)]">{saveFirst}</p>
  }

  const rows = [...kq.items, ...drafts]
  const colSpan = columns.length + (canDelete ? 1 : 0)
  const showInlineAdd = canCreate && Boolean(parentId)

  function renderDataRow(row: ModelRecord) {
    const id = String(row.id)
    const busy = savingIds.has(id)
    return (
      <TableRow key={id} className={cn(isDraftId(id) && 'bg-[var(--kg-surface-muted)]/40')}>
        {columns.map((col) => {
          const field = fieldMap.get(col.key)
          const value = edits[id]?.[col.key] ?? row[col.key]
          const widget = col.widget?.trim() || field?.widget?.trim() || ''
          const type = (field?.type ?? '').toLowerCase()
          const isRelation = widget === 'relation' || type === 'many2one'
          return (
            <TableCell
              key={col.key}
              className={cn(
                'p-1 align-middle',
                isRelation && 'relative min-w-[14rem] overflow-visible',
              )}
            >
              {cellEditor(
                props.app,
                col,
                field,
                value,
                busy,
                (next) => {
                  if (isRelation) onRelationChange(row, col.key, next)
                  else setCell(id, col.key, next)
                },
                () => onCellBlur(row),
              )}
            </TableCell>
          )
        })}
        {canDelete ? (
          <TableActionsCell>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-[var(--kg-text-muted)]"
              disabled={busy}
              aria-label={translateOr(i18n.t, ['k.context.delete'], 'Delete')}
              onClick={() => void removeRow(row)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </TableActionsCell>
        ) : null}
      </TableRow>
    )
  }

  function renderAddRow() {
    if (!showInlineAdd) return null
    return (
      <TableRow
        className={cn(
          'hover:bg-[var(--kg-surface-hover)]/60',
          addRowPosition === 'end'
            ? 'border-t border-dashed border-[var(--kg-border)]'
            : 'border-b border-dashed border-[var(--kg-border)]',
        )}
      >
        {columns.map((col, index) => (
          <TableCell key={col.key} className="p-0.5 align-middle">
            {index === 0 ? (
              <button
                type="button"
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--kg-radius-sm)] px-2 text-sm text-[var(--kg-primary)] hover:bg-[var(--kg-surface-hover)]"
                aria-label={addLabel}
                onClick={appendDraft}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden />
                <span className="text-[var(--kg-text-muted)]">{addLabel}</span>
              </button>
            ) : null}
          </TableCell>
        ))}
        {canDelete ? <TableActionsCell /> : null}
      </TableRow>
    )
  }

  return (
    <div className="flex min-h-40 min-w-0 w-full flex-1 flex-col overflow-visible">
      {kq.error ? <Alert variant="danger">{kq.error}</Alert> : null}
      <div className="min-h-40 flex-1 overflow-visible rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)]">
        <TableScrollArea className="overflow-x-auto overflow-y-visible">
          <Table className="kg-table">
            <TableHeader>
              <TableHeadRow>
                {columns.map((col) => (
                  <TableHead key={col.key} style={{ width: col.width }}>
                    {col.label}
                  </TableHead>
                ))}
                {canDelete ? <TableActionsHead /> : null}
              </TableHeadRow>
            </TableHeader>
            <TableBody>
              {kq.loading && rows.length === 0 && !showInlineAdd ? (
                <TableRow>
                  <TableCell colSpan={colSpan}>
                    <div className="flex justify-center py-6">
                      <Progress indeterminate className="w-40 max-w-full" />
                    </div>
                  </TableCell>
                </TableRow>
              ) : null}
              {addRowPosition === 'start' ? renderAddRow() : null}
              {rows.map((row) => renderDataRow(row))}
              {addRowPosition === 'end' ? renderAddRow() : null}
            </TableBody>
          </Table>
        </TableScrollArea>
      </div>
    </div>
  )
}