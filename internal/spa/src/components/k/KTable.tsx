import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Check, GripVertical, Minus, Plus } from 'lucide-react'
import type { NavClick } from '@/lib/nav-click'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { BulkActionBar } from '@/components/ui/bulk-action-bar'
import { Progress } from '@/components/ui/progress'
import { SimpleList, SimpleListItemButton } from '@/components/ui/simple-list'
import {
  Table,
  TableActionsCell,
  TableActionsHead,
  TableBody,
  TableCell,
  TableContainer,
  TableEmptyState,
  TableGroupHeaderRow,
  TableHead,
  TableHeader,
  TableHeadRow,
  TableRow,
  TableScrollArea,
  TableSkeletonRows,
  tableInteractiveRowProps,
  type TableDensity,
} from '@/components/ui/table'
import type { ModelRecord } from '@/lib/model-client'
import { resolveFieldWidget } from '@/lib/field-widgets'
import { useIsMobile } from '@/lib/media-query'
import './KImage'
import './KStatus'
import './KContextRecords'
import { enumBadgeVariant, titleCase, translateOr } from '@/lib/labels'
import { getI18n } from '@/lib/i18n-context'
import {
  useTable,
  type RowSelectionState,
  type SortingState,
  type Updater,
} from '@tanstack/react-table'
import type { Column } from '@/lib/types'
import { cn } from '@/lib/utils'
import { KQueryShell } from './KQueryShell'
import {
  useKQuery,
  type KQueryPaginationConfig,
  type KQuerySearchConfig,
} from './useKQuery'
import {
  type KContextMenuItem,
  type KContextMenuOptions,
} from './context-menu'
import { KContextMenu } from './KContextMenu'
import { useKModelRowContextMenu } from './useKModelRowContextMenu'
import { useTablePrefs } from './table-prefs'
import type { AutoSizeRequest } from './table-autosize'
import { useFieldValueLabel } from './useRelationLabels'
import {
  buildColumnVisibility,
  buildTableColumnDefs,
  collectLeafRowIds,
  flattenVisibleRows,
  K_TABLE_FEATURES,
  orderByToSorting,
  selectionToRowSelection,
  sortingToOrderBy,
} from './table-model'
import { KCollectionSettings } from './KCollectionSettings'
import { useColumnAutoSize } from './table-autosize'
import { exportTableRows } from './table-export'
import { recordIdOf, useScreenRecordOptional } from './k-screen-record'
import { fieldRelation } from './relation'

export type KTablePaginationConfig = KQueryPaginationConfig
export type KTableSearchConfig = KQuerySearchConfig

export type KTableSelection<T> = {
  selected: Set<string>
  onChange: (next: Set<string>) => void
  selectRowLabel?: string
  selectAllLabel?: string
}

export type KTableViewPrefs = {
  hidden?: Set<string>
  widths?: Record<string, number>
  density?: TableDensity
  onColumnWidthChange?: (columnKey: string, widthPx: number | null) => void
}

export type KTableEditorContext<T> = {
  row: T
  rowKey: string
  column: Column<T>
  value: unknown
  disabled: boolean
  onCommit: (value: unknown) => void
  onBlur: () => void
}

export type KTableViewAddRow = {
  label: string
  position?: 'start' | 'end'
  /** Called on the add-row button and on Enter in the last row's cell. */
  onClick: (columnKey?: string) => void
}

export type KTableViewEdit<T> = {
  /** Override the value shown in a cell editor (e.g. local edits before save). */
  valueOf?: (row: T, column: Column<T>) => unknown
  /** Render the inline editor for a cell. */
  editor: (context: KTableEditorContext<T>) => ReactNode
  onCellChange?: (row: T, column: Column<T>, value: unknown) => void
  onCellBlur?: (row: T, column: Column<T>) => void
  isRowDisabled?: (row: T) => boolean
  rowError?: (row: T) => string | undefined
  cellClassName?: (row: T, column: Column<T>) => string | undefined
  addRow?: KTableViewAddRow
  loading?: boolean
}

export type KTableViewReorder<T> = {
  /** Called when a row is dropped before/after another row, or moved via keyboard. */
  onReorder: (sourceKey: string, targetKey: string, position: 'before' | 'after') => void
  canDrag?: (row: T) => boolean
  label?: string
}

export type KTableViewProps<T extends Record<string, unknown> = ModelRecord> = {
  columns: Column<T>[]
  rows: T[]
  groupBy?: string[]
  fieldLabel?: (field: string) => string
  emptyMessage?: string
  actions?: (row: T) => ReactNode
  actionsHeader?: string
  keyField?: string
  keyOf?: (row: T) => string
  onRowClick?: (row: T, event?: NavClick) => void
  selectedRowKey?: string
  rowClassName?: (row: T) => string | undefined
  className?: string
  type?: 'full' | 'compact' | 'simple'
  rowContextMenuItems?: (row: T) => KContextMenuItem[]
  sortable?: boolean
  orderBy?: string[]
  onOrderByChange?: (orderBy: string[]) => void
  prefs?: KTableViewPrefs
  selection?: KTableSelection<T>
  relationLabelOf?: (column: Column<T>, value: unknown) => string | null
  fieldValueLabel?: (field: string, value: string) => string
  resizeLabel?: string
  /** Inline editing configuration (editable cells, row errors, inline add row). */
  edit?: KTableViewEdit<T>
  /** Row drag-and-drop reordering (e.g. sequence fields). */
  reorder?: KTableViewReorder<T>
  /** One-time column auto-size request (header/data/default widths). */
  autoSizeRequest?: AutoSizeRequest
  onAutoSize?: (widths: Record<string, number> | null) => void
}

export type { KContextMenuOptions, KContextMenuItem }

const EMPTY_SELECTED = new Set<string>()
const NUMERIC_TYPES = new Set(['int', 'number', 'float', 'decimal', 'monetary'])
const RELATION_TYPES = new Set(['many2one', 'many2many', 'one2many', 'fk', 'relation'])
const EDITABLE_CONTROL_SELECTOR =
  'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])'

function hasCellControl(cell: HTMLElement): boolean {
  return Boolean(cell.querySelector(EDITABLE_CONTROL_SELECTOR))
}

function focusCellControl(cell: HTMLElement): boolean {
  const control = cell.querySelector<HTMLElement>(EDITABLE_CONTROL_SELECTOR)
  if (!control) return false
  control.focus()
  return true
}

type CellKind = 'numeric' | 'bool' | 'date' | 'datetime' | 'time' | 'code' | 'relation' | 'enum' | 'text'

function cellKind(column: Column<Record<string, unknown>>): CellKind {
  const type = (column.type ?? '').toLowerCase()
  if (NUMERIC_TYPES.has(type)) return 'numeric'
  if (type === 'bool' || type === 'boolean') return 'bool'
  if (type === 'date') return 'date'
  if (type === 'datetime' || type === 'timestamp') return 'datetime'
  if (type === 'time') return 'time'
  if (type === 'code') return 'code'
  if (type === 'enum') return 'enum'
  if (RELATION_TYPES.has(type) || column.widget === 'relation') return 'relation'
  if (fieldRelation(column.key, column.relation)) return 'relation'
  return 'text'
}

function isCompactColumn(column: Column<Record<string, unknown>>): boolean {
  const kind = cellKind(column)
  if (kind !== 'text') return true
  const key = String(column.key).toLowerCase()
  return key.endsWith('_at') || key.endsWith('_date') || key === 'kind'
}

function alignOf(column: Column<Record<string, unknown>>): 'left' | 'center' | 'right' {
  if (column.align) return column.align
  return cellKind(column) === 'numeric' ? 'right' : 'left'
}

function formatNumeric(value: unknown): string {
  if (value == null || value === '') return ''
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Intl.NumberFormat(undefined, {
      maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
    }).format(value)
  }
  const numeric = Number(value)
  if (String(value).trim() !== '' && Number.isFinite(numeric)) {
    return new Intl.NumberFormat(undefined, {
      maximumFractionDigits: Number.isInteger(numeric) ? 0 : 2,
    }).format(numeric)
  }
  return String(value)
}

function isTruthyBool(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1'
}

const ROOT_FONT_PX = 16
const MIN_COLUMN_WIDTH_PX = 64
const AUTO_SIZE_BUFFER_PX = 4
const SELECTION_COLUMN_WIDTH = 48
const REORDER_COLUMN_WIDTH = 40
const ACTIONS_COLUMN_WIDTH = 208
const MOBILE_SELECTION_COLUMN_WIDTH = 40
const MOBILE_REORDER_COLUMN_WIDTH = 36
const MOBILE_ACTIONS_COLUMN_WIDTH = 76

function cssLengthToPx(value: string | undefined): number | null {
  if (!value) return null
  const match = /^(\d*\.?\d+)(px|rem|em|ch|ex|cm|mm|in|pt|pc)?$/i.exec(value.trim())
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return null
  switch ((match[2] ?? 'px').toLowerCase()) {
    case 'rem':
    case 'em':
      return amount * ROOT_FONT_PX
    case 'ch':
    case 'ex':
      return amount * 8
    case 'cm':
      return (amount * 96) / 2.54
    case 'mm':
      return (amount * 96) / 25.4
    case 'in':
      return amount * 96
    case 'pt':
      return (amount * 96) / 72
    case 'pc':
      return amount * 16
    default:
      return amount
  }
}

/** Minimum width that keeps a header label and its sort/resize affordances readable. */
function headerMinWidthPx(label: string | undefined): number {
  const length = Array.from(String(label ?? '').trim()).length
  return Math.min(240, Math.max(80, Math.ceil(length * 7.2) + 48))
}

type ColumnMetrics = { width: number; minWidth: number; maxWidth?: number }

function columnMetrics(
  column: Column<Record<string, unknown>>,
  widths?: Record<string, number>,
): ColumnMetrics {
  const saved = widths?.[column.key]
  if (saved) {
    const width = Math.max(MIN_COLUMN_WIDTH_PX, saved)
    return { width, minWidth: width, maxWidth: width }
  }
  const declared = cssLengthToPx(column.width)
  const declaredMin = cssLengthToPx(column.minWidth)
  const declaredMax = cssLengthToPx(column.maxWidth)
  const labelMin = headerMinWidthPx(column.label || column.key)
  const minWidth = Math.max(declared ?? 0, declaredMin ?? 0, labelMin)
  const width = Math.max(declared ?? 0, minWidth)
  const maxWidth = declaredMax != null ? Math.max(declaredMax, width) : undefined
  return { width, minWidth, maxWidth }
}

function widthStyle(
  column: Column<Record<string, unknown>>,
  widths?: Record<string, number>,
): CSSProperties {
  const { width, minWidth, maxWidth } = columnMetrics(column, widths)
  const style: CSSProperties = { width: `${width}px`, minWidth: `${minWidth}px` }
  if (maxWidth != null) style.maxWidth = `${maxWidth}px`
  return style
}

/** Natural single-line content width of rendered cell/header content (ignores cell width). */
function naturalContentWidth(root: HTMLElement): number {
  const range = document.createRange()
  let total = 0
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!(node.textContent ?? '').trim()) return
      range.selectNodeContents(node)
      total += range.getBoundingClientRect().width
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    const display = getComputedStyle(el).display
    if (
      display === 'inline' ||
      display === 'inline-block' ||
      display === 'inline-flex' ||
      display === 'inline-grid'
    ) {
      total += el.getBoundingClientRect().width
      return
    }
    for (const child of Array.from(el.childNodes)) visit(child)
  }
  for (const child of Array.from(root.childNodes)) visit(child)
  return total
}

function horizontalPadding(el: HTMLElement): number {
  const style = getComputedStyle(el)
  return (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
}

function measureHeaderWidth(th: HTMLElement, column?: Column<Record<string, unknown>>): number {
  const button = th.querySelector<HTMLElement>('button')
  let content = 0
  if (button) {
    const children = Array.from(button.children) as HTMLElement[]
    const style = getComputedStyle(button)
    const gap = parseFloat(style.columnGap) || parseFloat(style.gap) || 0
    children.forEach((child, index) => {
      if (index > 0) content += gap
      // The first child is the (possibly truncated) label; measure its text, not its box.
      content +=
        index === 0 ? naturalContentWidth(child) : child.getBoundingClientRect().width
    })
  } else {
    content = naturalContentWidth(th)
  }
  if (content <= 0 && column) return headerMinWidthPx(column.label || column.key)
  return content + horizontalPadding(th) + 2
}

function measureDataCellWidth(td: HTMLElement): number {
  const inner = td.firstElementChild as HTMLElement | null
  const content = inner ? naturalContentWidth(inner) : 0
  return content + horizontalPadding(td)
}

/** Kaizen table: TanStack-powered sorting, grouping, selection, context menus. */
export function KTableView<T extends Record<string, unknown>>(props: KTableViewProps<T>) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const mobile = useIsMobile()
  const selectionColumnWidth = mobile ? MOBILE_SELECTION_COLUMN_WIDTH : SELECTION_COLUMN_WIDTH
  const reorderColumnWidth = mobile ? MOBILE_REORDER_COLUMN_WIDTH : REORDER_COLUMN_WIDTH
  const actionsColumnWidth = mobile ? MOBILE_ACTIONS_COLUMN_WIDTH : ACTIONS_COLUMN_WIDTH
  const groupKey = (props.groupBy ?? []).filter(Boolean).join('\u0000')
  const groupBy = useMemo(() => (groupKey ? groupKey.split('\u0000') : []), [groupKey])
  const labelOf = props.fieldLabel ?? ((field: string) => field)
  const density: TableDensity =
    props.prefs?.density ?? (props.type === 'compact' ? 'compact' : 'default')
  const [localOrderBy, setLocalOrderBy] = useState<string[]>([])
  const activeOrderBy = props.orderBy ?? localOrderBy
  const sortingState = useMemo(() => orderByToSorting(activeOrderBy), [activeOrderBy])
  const manualSorting = props.orderBy != null || props.onOrderByChange != null
  const sortable = Boolean(props.sortable) && props.type !== 'simple'
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const [activeRowIndex, setActiveRowIndex] = useState(-1)
  const [draggingRowKey, setDraggingRowKey] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{
    key: string
    position: 'before' | 'after'
  } | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const lastSelectedKeyRef = useRef<string | null>(null)
  const draggingRowKeyRef = useRef<string | null>(null)

  function rowKey(row: T, index: number): string {
    return props.keyOf?.(row) ?? String(row[props.keyField ?? 'id'] ?? index)
  }

  const hidden = props.prefs?.hidden
  const columnDefs = useMemo(
    () => buildTableColumnDefs(props.columns, groupBy, sortable),
    [props.columns, groupBy, sortable],
  )
  const columnVisibility = useMemo(
    () => buildColumnVisibility(props.columns, hidden, groupBy),
    [props.columns, hidden, groupBy],
  )
  const selection = props.selection
  const selectedSet = selection?.selected ?? EMPTY_SELECTED
  const rowSelectionState = useMemo(() => selectionToRowSelection(selectedSet), [selectedSet])

  function handleSortingChange(updater: Updater<SortingState>) {
    const next = typeof updater === 'function' ? updater(sortingState) : updater
    const orderBy = sortingToOrderBy(next)
    if (props.onOrderByChange) props.onOrderByChange(orderBy)
    else if (props.orderBy == null) setLocalOrderBy(orderBy)
  }

  function handleRowSelectionChange(updater: Updater<RowSelectionState>) {
    if (!selection) return
    const next = typeof updater === 'function' ? updater(rowSelectionState) : updater
    selection.onChange(new Set(Object.keys(next).filter((key) => next[key])))
  }

  const table = useTable({
    features: K_TABLE_FEATURES,
    data: props.rows,
    columns: columnDefs,
    state: {
      sorting: sortingState,
      rowSelection: rowSelectionState,
      columnVisibility,
      grouping: groupBy,
    },
    onSortingChange: handleSortingChange,
    onRowSelectionChange: handleRowSelectionChange,
    manualSorting,
    groupedColumnMode: false,
    enableMultiSort: true,
    enableSortingRemoval: true,
    enableMultiRemove: true,
    sortDescFirst: false,
    enableRowSelection: Boolean(selection),
    getRowId: (row, index) => rowKey(row, index),
  })

  useEffect(() => {
    const request = props.autoSizeRequest
    if (!request || !gridRef.current || !props.onAutoSize) return
    if (request.mode === 'default') {
      props.onAutoSize(null)
      return
    }
    const grid = gridRef.current
    const headers = grid.querySelectorAll<HTMLElement>('thead th[data-col-key]')
    if (!headers.length) return
    const widths: Record<string, number> = {}
    headers.forEach((th) => {
      const key = th.dataset.colKey
      if (!key) return
      const column = props.columns.find((item) => item.key === key) as
        | Column<Record<string, unknown>>
        | undefined
      const headerW = measureHeaderWidth(th, column)
      let dataW = 0
      grid
        .querySelectorAll<HTMLElement>(`tbody td[data-col-key="${CSS.escape(key)}"]`)
        .forEach((td) => {
          dataW = Math.max(dataW, measureDataCellWidth(td))
        })
      const natural =
        request.mode === 'header'
          ? Math.max(headerW, dataW)
          : dataW > 0
            ? dataW
            : MIN_COLUMN_WIDTH_PX
      widths[key] = Math.max(MIN_COLUMN_WIDTH_PX, Math.ceil(natural) + AUTO_SIZE_BUFFER_PX)
    })
    if (Object.keys(widths).length) props.onAutoSize(widths)
    // Only run for a new explicit auto-size request; measurement happens after render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.autoSizeRequest])

  if (!props.rows.length && !props.edit) {
    return (
      <TableEmptyState
        className={props.className}
        title={props.emptyMessage ?? tr('k.table.empty', 'No records found')}
        hint={tr('k.table.empty_hint', 'Try another search or clear filters.')}
      />
    )
  }

  function toggleGroup(key: string) {
    setCollapsed((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const columnByKey = new Map(props.columns.map((column) => [column.key, column]))
  const visibleColumns = table
    .getVisibleLeafColumns()
    .map((column) => columnByKey.get(column.id))
    .filter((column): column is Column<T> => column != null)
  const tableMinWidth =
    visibleColumns.reduce(
      (sum, column) =>
        sum +
        columnMetrics(column as Column<Record<string, unknown>>, props.prefs?.widths).width,
      0,
    ) +
    (selection ? selectionColumnWidth : 0) +
    (props.reorder ? reorderColumnWidth : 0) +
    (props.actions ? actionsColumnWidth : 0)
  const allRowKeys = collectLeafRowIds(table.getSortedRowModel().rows)
  const allSelected = Boolean(selection) && table.getIsAllRowsSelected()
  const someSelected = Boolean(selection) && table.getIsSomeRowsSelected()
  const tableRows = flattenVisibleRows(table.getRowModel().rows, collapsed)
  const leafRows = tableRows.filter((row) => !row.getIsGrouped())
  const visibleDataRows = leafRows.map((row) => row.original)
  const visibleDataKeys = leafRows.map((row) => row.id)
  const rowIndexByKey = new Map(visibleDataKeys.map((key, index) => [key, index]))

  function toggleRowSelection(key: string, additive = false) {
    if (!selection) return
    const next = new Set(selection.selected)
    if (additive && lastSelectedKeyRef.current) {
      const from = allRowKeys.indexOf(lastSelectedKeyRef.current)
      const to = allRowKeys.indexOf(key)
      if (from >= 0 && to >= 0) {
        const [start, end] = from < to ? [from, to] : [to, from]
        const shouldSelect = !next.has(key)
        for (let i = start; i <= end; i += 1) {
          if (shouldSelect) next.add(allRowKeys[i])
          else next.delete(allRowKeys[i])
        }
        lastSelectedKeyRef.current = key
        selection.onChange(next)
        return
      }
    }
    if (next.has(key)) next.delete(key)
    else next.add(key)
    lastSelectedKeyRef.current = key
    selection.onChange(next)
  }

  function toggleAllSelection() {
    if (!selection) return
    table.toggleAllRowsSelected()
  }

  function focusRow(index: number) {
    const rows = gridRef.current?.querySelectorAll<HTMLElement>('tbody tr[data-row-index]')
    const target = rows?.[index]
    if (!target) return
    target.focus()
    setActiveRowIndex(index)
  }

  function handleGridKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return
    const interactive = target.closest('button, a')
    if (interactive && target !== gridRef.current) return

    const count = visibleDataRows.length
    if (!count) return
    const current = activeRowIndex >= 0 && activeRowIndex < count ? activeRowIndex : -1

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && selection) {
      e.preventDefault()
      toggleAllSelection()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      focusRow(current < 0 ? 0 : Math.min(count - 1, current + 1))
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      focusRow(current < 0 ? count - 1 : Math.max(0, current - 1))
      return
    }
    if (e.key === 'Home') {
      e.preventDefault()
      focusRow(0)
      return
    }
    if (e.key === 'End') {
      e.preventDefault()
      focusRow(count - 1)
      return
    }
    if (e.key === 'Escape' && selection && selection.selected.size > 0) {
      e.preventDefault()
      table.resetRowSelection(true)
      return
    }
    if (e.key === ' ' && selection) {
      if (current < 0) return
      e.preventDefault()
      toggleRowSelection(visibleDataKeys[current], e.shiftKey)
      return
    }
    if (e.key === 'Enter' && current >= 0 && props.onRowClick) {
      e.preventDefault()
      const navEvent: NavClick = {
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        preventDefault: () => e.preventDefault(),
      }
      props.onRowClick(visibleDataRows[current], navEvent)
    }
  }

  function editableCells(): HTMLElement[] {
    return Array.from(
      gridRef.current?.querySelectorAll<HTMLElement>('[data-table-cell]') ?? [],
    ).filter(hasCellControl)
  }

  function columnEditableCells(columnKey: string): HTMLElement[] {
    return Array.from(
      gridRef.current?.querySelectorAll<HTMLElement>(
        `[data-table-cell][data-col-key="${CSS.escape(columnKey)}"]`,
      ) ?? [],
    ).filter(hasCellControl)
  }

  function handleEditKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const editConfig = props.edit
    if (!editConfig) return
    const target = e.target as HTMLElement
    if (target.closest('[role="combobox"], [data-k-widget-control]')) return
    const cell = target.closest<HTMLElement>('[data-table-cell]')
    if (!cell) return
    const columnKey = cell.getAttribute('data-col-key') ?? ''
    if (!columnKey) return

    if (e.key === 'Tab') {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const cells = editableCells()
      const currentIndex = cells.indexOf(cell)
      if (currentIndex < 0) return
      const nextCell = cells[currentIndex + (e.shiftKey ? -1 : 1)]
      if (!nextCell) return
      e.preventDefault()
      e.stopPropagation()
      focusCellControl(nextCell)
      return
    }

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const cells = columnEditableCells(columnKey)
      const currentIndex = cells.indexOf(cell)
      if (currentIndex < 0) return
      e.preventDefault()
      e.stopPropagation()
      const nextCell = cells[currentIndex + (e.key === 'ArrowDown' ? 1 : -1)]
      if (nextCell) focusCellControl(nextCell)
      return
    }

    if (e.key !== 'Enter' || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    const cells = columnEditableCells(columnKey)
    const currentIndex = cells.indexOf(cell)
    const nextCell = currentIndex >= 0 ? cells[currentIndex + 1] : undefined
    if (nextCell && focusCellControl(nextCell)) return
    if (!editConfig.addRow) return
    target.blur()
    editConfig.addRow.onClick(columnKey)
  }

  function dragRowStart(event: ReactDragEvent<HTMLSpanElement>, rowKey: string) {
    if (!props.reorder) return
    event.stopPropagation()
    draggingRowKeyRef.current = rowKey
    setDraggingRowKey(rowKey)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', rowKey)
  }

  function dragRowEnd() {
    draggingRowKeyRef.current = null
    setDraggingRowKey(null)
    setDropTarget(null)
  }

  function rowDropPosition(event: ReactDragEvent<HTMLTableRowElement>): 'before' | 'after' {
    const rect = event.currentTarget.getBoundingClientRect()
    return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
  }

  function dragRowOver(event: ReactDragEvent<HTMLTableRowElement>, rowKey: string) {
    const source = draggingRowKeyRef.current
    if (!props.reorder || !source || source === rowKey) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const position = rowDropPosition(event)
    setDropTarget((previous) =>
      previous?.key === rowKey && previous.position === position
        ? previous
        : { key: rowKey, position },
    )
  }

  function dropRow(event: ReactDragEvent<HTMLTableRowElement>, rowKey: string) {
    const reorder = props.reorder
    const source = draggingRowKeyRef.current ?? event.dataTransfer.getData('text/plain')
    if (!reorder || !source) return
    event.preventDefault()
    const position = rowDropPosition(event)
    dragRowEnd()
    if (source !== rowKey) reorder.onReorder(source, rowKey, position)
  }

  function handleReorderKeyDown(event: KeyboardEvent<HTMLSpanElement>, rowKey: string) {
    const reorder = props.reorder
    if (!reorder || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    event.stopPropagation()
    const index = visibleDataKeys.indexOf(rowKey)
    if (index < 0) return
    const nextKey = visibleDataKeys[index + (event.key === 'ArrowDown' ? 1 : -1)]
    if (!nextKey) return
    reorder.onReorder(rowKey, nextKey, event.key === 'ArrowDown' ? 'after' : 'before')
  }

  function cellText(row: T, column: Column<T>): string {
    if (column.render) return column.render(row)
    const value = row[column.key]
    return value == null ? '' : String(value)
  }

  function cellTitle(row: T, column: Column<T>): string | undefined {
    if (column.cell) return undefined
    const kind = cellKind(column as Column<Record<string, unknown>>)
    if (kind === 'bool') return undefined
    if (kind === 'enum') {
      const raw = row[column.key]
      return raw == null || raw === '' ? undefined : titleCase(String(raw))
    }
    if (kind === 'relation') {
      const relationText = props.relationLabelOf?.(column, row[column.key])
      if (relationText != null) return relationText || undefined
    }
    return cellText(row, column) || undefined
  }

  function renderTableCell(row: T, column: Column<T>): ReactNode {
    const Widget = resolveFieldWidget(column.widget)
    if (Widget) {
      return (
        <Widget
          value={row[column.key]}
          record={row}
          field={{
            key: column.key,
            label: column.label,
            type: column.type,
            values: column.values,
          }}
          surface="collection"
          readOnly
        />
      )
    }
    if (column.cell) return column.cell(row)
    const kind = cellKind(column as Column<Record<string, unknown>>)
    const raw = row[column.key]
    if (kind === 'enum') {
      if (raw == null || raw === '') return ''
      const text = titleCase(String(raw))
      return <Badge variant={enumBadgeVariant(String(raw))}>{text}</Badge>
    }
    if (kind === 'bool') {
      if (raw == null) return <span className="text-[var(--kg-text-muted)]">—</span>
      const truthy = isTruthyBool(raw)
      const label = truthy ? tr('k.table.yes', 'Yes') : tr('k.table.no', 'No')
      return (
        <span
          className="inline-flex items-center"
          title={label}
          aria-label={label}
          role="img"
        >
          {truthy ? (
            <Check className="h-4 w-4 text-[var(--kg-success)]" aria-hidden />
          ) : (
            <Minus className="h-4 w-4 text-[var(--kg-text-muted)]" aria-hidden />
          )}
        </span>
      )
    }
    if (kind === 'relation') {
      const relationText = props.relationLabelOf?.(column, raw)
      if (relationText != null) return relationText || ''
    }
    if (kind === 'code') {
      const text = cellText(row, column)
      if (!text) return ''
      return <span className="font-mono text-xs text-[var(--kg-text)]">{text}</span>
    }
    if (kind === 'numeric') {
      const source = raw !== undefined && raw !== null ? raw : cellText(row, column)
      return <span className="tabular-nums">{formatNumeric(source)}</span>
    }
    if (kind === 'date' || kind === 'datetime' || kind === 'time') {
      const text = cellText(row, column)
      if (!text) return ''
      return <span title={raw == null ? undefined : String(raw)}>{text}</span>
    }
    return cellText(row, column)
  }

  if (props.type === 'simple') {
    const [title, ...meta] = visibleColumns
    const simpleRows = table.getCoreRowModel().rows
    return (
      <div ref={gridRef} className="min-w-0">
        <SimpleList className={props.className}>
          {simpleRows.map((tableRow, index) => {
            const row = tableRow.original
            const key = tableRow.id
            const selectedRow = props.selectedRowKey === key
            const checked = tableRow.getIsSelected()
            const menuItems = props.rowContextMenuItems?.(row) ?? []
            const rowButton = (
              <SimpleListItemButton
                selected={selectedRow}
                interactive={Boolean(props.onRowClick)}
                className={props.rowClassName?.(row)}
                onClick={(e) => {
                  setActiveRowIndex(index)
                  props.onRowClick?.(row, e)
                }}
                onAuxClick={(e) => props.onRowClick?.(row, e)}
              >
                {title ? (
                  <span className="truncate text-sm font-medium text-[var(--kg-text)]">
                    {renderTableCell(row, title)}
                  </span>
                ) : null}
                {meta.length ? (
                  <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--kg-text-muted)]">
                    {meta.map((column) => (
                      <span key={column.key} className="truncate">
                        {renderTableCell(row, column)}
                      </span>
                    ))}
                  </span>
                ) : null}
              </SimpleListItemButton>
            )
            return (
              <li key={key} className="flex items-center gap-2">
                {selection ? (
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(next) => {
                      if (next === true && !checked) toggleRowSelection(key)
                      else if (next === false && checked) toggleRowSelection(key)
                    }}
                    aria-label={selection.selectRowLabel ?? tr('k.table.select_row', 'Select row')}
                    className="ms-3"
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <KContextMenu items={menuItems}>{rowButton}</KContextMenu>
                </div>
              </li>
            )
          })}
        </SimpleList>
      </div>
    )
  }

  const colSpan =
    visibleColumns.length +
    (props.actions ? 1 : 0) +
    (selection ? 1 : 0) +
    (props.reorder ? 1 : 0)
  const sortCount = sortingState.length
  const edit = props.edit
  const addRowPosition = edit?.addRow?.position ?? 'end'
  const reorder = props.reorder
  const reorderLabel =
    reorder?.label ?? tr('k.table.reorder_row', 'Drag to reorder row')

  function groupValueLabel(field: string, value: string): string {
    const formatted = props.fieldValueLabel?.(field, value)
    if (formatted != null && formatted !== '') return formatted
    return value || tr('k.table.empty_value', '(empty)')
  }

  function groupLeafCount(row: (typeof tableRows)[number]): number {
    return row.getLeafRows().filter((leaf) => !leaf.getIsGrouped()).length
  }

  function renderAddRow() {
    const addRow = edit?.addRow
    if (!addRow) return null
    return (
      <TableRow
        className={cn(
          'hover:bg-[var(--kg-surface-hover)]/60',
          addRowPosition === 'end'
            ? 'border-t border-dashed border-[var(--kg-border)]'
            : 'border-b border-dashed border-[var(--kg-border)]',
        )}
      >
        <TableCell colSpan={colSpan} className="p-0.5 align-middle">
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--kg-radius-sm)] px-2 text-sm text-[var(--kg-primary)] hover:bg-[var(--kg-surface-hover)]"
            aria-label={addRow.label}
            onClick={() => addRow.onClick()}
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden />
            <span className="text-[var(--kg-text-muted)]">{addRow.label}</span>
          </button>
        </TableCell>
      </TableRow>
    )
  }

  return (
    <div
      ref={gridRef}
      tabIndex={0}
      role="group"
      aria-label={tr('k.table.grid', 'Records table')}
      className="min-w-0 outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kg-primary)]"
      onKeyDownCapture={handleEditKeyDown}
      onKeyDown={handleGridKeyDown}
    >
      <TableContainer className={props.className}>
        <TableScrollArea>
          <Table className="table-fixed" style={{ minWidth: `${Math.round(tableMinWidth)}px` }}>
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableHeadRow key={headerGroup.id}>
                  {reorder ? (
                    <TableHead
                      density={density}
                      sticky
                      className="kg-table-freeze-start sticky start-0 z-[3] bg-[var(--kg-surface-muted)] px-2"
                      style={{
                        width: reorderColumnWidth,
                        minWidth: reorderColumnWidth,
                        insetInlineStart: 0,
                      }}
                      resizable={false}
                      aria-label={reorderLabel}
                    />
                  ) : null}
                  {selection ? (
                    <TableHead
                      density={density}
                      sticky
                      className="kg-table-freeze-start sticky z-[3] bg-[var(--kg-surface-muted)] px-2 text-center"
                      style={{
                        width: selectionColumnWidth,
                        minWidth: selectionColumnWidth,
                        insetInlineStart: reorder ? reorderColumnWidth : 0,
                      }}
                      resizable={false}
                    >
                      <div className="flex justify-center">
                        <Checkbox
                          checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                          onCheckedChange={() => toggleAllSelection()}
                          aria-label={
                            selection.selectAllLabel ??
                            tr('k.table.select_all', 'Select all rows on this page')
                          }
                        />
                      </div>
                    </TableHead>
                  ) : null}
                  {headerGroup.headers.map((header) => {
                    if (header.isPlaceholder) return null
                    const column = columnByKey.get(header.column.id)
                    if (!column) return null
                    const typed = column as Column<Record<string, unknown>>
                    const sortDirection = header.column.getIsSorted()
                    const sortIndex = header.column.getSortIndex()
                    const canSort = sortable && header.column.getCanSort()
                    return (
                      <TableHead
                        key={header.id}
                        sticky
                        density={density}
                        data-col-key={column.key}
                        align={alignOf(typed)}
                        style={widthStyle(typed, props.prefs?.widths)}
                        sortable={canSort}
                        sortDirection={sortDirection || undefined}
                        sortIndex={sortCount > 1 && sortIndex >= 0 ? sortIndex : -1}
                        onSort={
                          canSort
                            ? (options) =>
                                header.column.toggleSorting(undefined, options.additive)
                            : undefined
                        }
                        resizable={Boolean(props.prefs?.onColumnWidthChange)}
                        onResize={(width) => props.prefs?.onColumnWidthChange?.(column.key, width)}
                        onResetWidth={() => props.prefs?.onColumnWidthChange?.(column.key, null)}
                        resizeLabel={
                          props.resizeLabel ?? tr('k.table.resize_column', 'Resize column')
                        }
                      >
                        {column.label}
                      </TableHead>
                    )
                  })}
                  {props.actions ? (
                    <TableActionsHead
                      density={density}
                      className="px-2 md:px-3"
                      style={{ width: actionsColumnWidth, minWidth: actionsColumnWidth }}
                    >
                      {props.actionsHeader ?? tr('k.table.actions', 'Actions')}
                    </TableActionsHead>
                  ) : null}
                </TableHeadRow>
              ))}
            </TableHeader>
            <TableBody>
              {edit?.loading && !tableRows.length ? (
                <TableRow>
                  <TableCell colSpan={colSpan}>
                    <div className="flex justify-center py-6">
                      <Progress indeterminate className="w-40 max-w-full" />
                    </div>
                  </TableCell>
                </TableRow>
              ) : null}
              {addRowPosition === 'start' ? renderAddRow() : null}
              {tableRows.map((tableRow) => {
                if (tableRow.getIsGrouped()) {
                  const field = tableRow.groupingColumnId ?? ''
                  const rawValue =
                    tableRow.groupingValue == null ? '' : String(tableRow.groupingValue)
                  return (
                    <TableGroupHeaderRow
                      key={tableRow.id}
                      colSpan={colSpan}
                      level={tableRow.depth}
                      fieldLabel={labelOf(field)}
                      value={groupValueLabel(field, rawValue)}
                      count={groupLeafCount(tableRow)}
                      open={!collapsed.has(tableRow.id)}
                      onToggle={() => toggleGroup(tableRow.id)}
                    />
                  )
                }
                const row = tableRow.original
                const key = tableRow.id
                const selected = Boolean(props.selectedRowKey && props.selectedRowKey === key)
                const checked = tableRow.getIsSelected()
                const menuItems = props.rowContextMenuItems?.(row) ?? []
                const dataIndex = rowIndexByKey.get(key) ?? -1
                const active = dataIndex >= 0 && activeRowIndex === dataIndex
                const dropPosition = dropTarget?.key === key ? dropTarget.position : null
                const dataRow = (
                  <TableRow
                    selected={selected}
                    tabIndex={-1}
                    data-row-index={dataIndex >= 0 ? dataIndex : undefined}
                    data-row-key={key}
                    onFocus={() => {
                      if (dataIndex >= 0) setActiveRowIndex(dataIndex)
                    }}
                    className={cn(
                      props.rowClassName?.(row),
                      active && !selected && 'bg-[var(--kg-surface-hover)]',
                      draggingRowKey === key && 'opacity-50',
                      dropPosition === 'before' &&
                        'border-t-2 border-[var(--kg-primary)]',
                      dropPosition === 'after' &&
                        'border-b-2 border-[var(--kg-primary)]',
                      'outline-none',
                    )}
                    {...(reorder
                      ? {
                          onDragOver: (event: ReactDragEvent<HTMLTableRowElement>) =>
                            dragRowOver(event, key),
                          onDrop: (event: ReactDragEvent<HTMLTableRowElement>) =>
                            dropRow(event, key),
                        }
                      : {})}
                    {...(props.onRowClick
                      ? tableInteractiveRowProps((e) => props.onRowClick?.(row, e))
                      : {})}
                  >
                    {reorder ? (
                      <TableCell
                        density={density}
                        className="kg-table-freeze-start sticky start-0 z-[1] bg-inherit px-2 align-middle"
                        style={{
                          width: reorderColumnWidth,
                          insetInlineStart: 0,
                        }}
                      >
                        {reorder.canDrag?.(row) === false ? null : (
                          <span
                            role="button"
                            tabIndex={0}
                            draggable
                            aria-label={reorderLabel}
                            title={reorderLabel}
                            className="inline-flex cursor-grab touch-none items-center justify-center rounded p-0.5 text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)] active:cursor-grabbing"
                            onDragStart={(event) => dragRowStart(event, key)}
                            onDragEnd={dragRowEnd}
                            onKeyDown={(event) => handleReorderKeyDown(event, key)}
                          >
                            <GripVertical className="h-4 w-4" aria-hidden />
                          </span>
                        )}
                      </TableCell>
                    ) : null}
                    {selection ? (
                      <TableCell
                        density={density}
                        className="kg-table-freeze-start sticky z-[1] bg-inherit px-2 align-middle text-center"
                        style={{
                          width: selectionColumnWidth,
                          insetInlineStart: reorder ? reorderColumnWidth : 0,
                        }}
                      >
                        <div className="flex justify-center">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(next) => {
                              if (next === true && !checked) toggleRowSelection(key)
                              else if (next === false && checked) toggleRowSelection(key)
                            }}
                            aria-label={
                              selection.selectRowLabel ??
                              tr('k.table.select_row', 'Select row')
                            }
                          />
                        </div>
                      </TableCell>
                    ) : null}
                    {tableRow.getVisibleCells().map((cell, columnIndex) => {
                      const column = columnByKey.get(cell.column.id)
                      if (!column) return null
                      const typed = column as Column<Record<string, unknown>>
                      const compact = isCompactColumn(typed)
                      const editProps = edit
                        ? {
                            'data-table-cell': '',
                            'data-row-key': key,
                            'data-col-key': column.key,
                          }
                        : {}
                      return (
                        <TableCell
                          key={cell.id}
                          density={density}
                          data-col-key={column.key}
                          emphasize={!edit && columnIndex === 0}
                          mono={edit ? false : column.mono}
                          className={cn(
                            !edit && compact && 'tabular-nums',
                            edit?.cellClassName?.(row, column),
                          )}
                          style={{
                            ...widthStyle(typed, props.prefs?.widths),
                            textAlign: alignOf(typed),
                            paddingLeft:
                              columnIndex === 0 && tableRow.depth > 0
                                ? 12 + tableRow.depth * 28
                                : undefined,
                          }}
                          {...editProps}
                        >
                          {edit ? (
                            edit.editor({
                              row,
                              rowKey: key,
                              column,
                              value: edit.valueOf
                                ? edit.valueOf(row, column)
                                : row[column.key],
                              disabled: Boolean(edit.isRowDisabled?.(row)),
                              onCommit: (next) => edit.onCellChange?.(row, column, next),
                              onBlur: () => edit.onCellBlur?.(row, column),
                            })
                          ) : (
                            <span
                              className="block min-w-0 truncate"
                              title={cellTitle(row, column)}
                            >
                              {renderTableCell(row, column)}
                            </span>
                          )}
                        </TableCell>
                      )
                    })}
                    {props.actions ? (
                      <TableActionsCell
                        density={density}
                        className="px-2 md:px-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {props.actions(row)}
                      </TableActionsCell>
                    ) : null}
                  </TableRow>
                )
                const rowError = edit?.rowError?.(row)
                if (rowError) {
                  return (
                    <Fragment key={key}>
                      <KContextMenu items={menuItems}>{dataRow}</KContextMenu>
                      <TableRow className="bg-[var(--kg-danger-bg)]/40">
                        <TableCell
                          colSpan={colSpan}
                          className="px-2 py-1 text-xs text-[var(--kg-danger)]"
                        >
                          {rowError}
                        </TableCell>
                      </TableRow>
                    </Fragment>
                  )
                }
                return (
                  <KContextMenu key={key} items={menuItems}>
                    {dataRow}
                  </KContextMenu>
                )
              })}
              {addRowPosition === 'end' ? renderAddRow() : null}
            </TableBody>
          </Table>
        </TableScrollArea>
      </TableContainer>
    </div>
  )
}
type Props = {
  query?: string
  model?: string
  emptyMessage?: string
  deletable?: boolean
  paginated?: boolean | KTablePaginationConfig
  searchable?: boolean | KTableSearchConfig
  onerror?: (message: string) => void
  className?: string
  class?: string
  refreshToken?: number
  type?: 'full' | 'compact' | 'simple'
  contextMenu?: boolean | KContextMenuOptions<ModelRecord>
}

export function KTable(props: Props) {
  const kq = useKQuery({
    query: props.query,
    model: props.model,
    paginated: props.paginated,
    searchable: props.searchable,
    refreshToken: props.refreshToken,
    onerror: props.onerror,
  })
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const rowContextMenuItems = useKModelRowContextMenu(kq, { contextMenu: props.contextMenu })
  const deletable = props.deletable ?? true
  const canDelete = deletable && Boolean(kq.deleteCommand?.trim())
  const className = props.className ?? props.class
  const defaultDensity: TableDensity = props.type === 'compact' ? 'compact' : 'default'
  const viewKey =
    kq.view?.name ?? (kq.modelRef ? `${kq.modelRef}:list` : props.query ?? props.model ?? 'ktable')
  const prefs = useTablePrefs(viewKey, defaultDensity)
  const columnAutoSize = useColumnAutoSize()
  const canAutoSize = props.type !== 'simple'
  const { formatValue, fieldValueLabel } = useFieldValueLabel({
    app: kq.app,
    items: kq.items,
    columns: kq.columns as Column<Record<string, unknown>>[],
    fields: kq.searchFields,
    tr,
    enabled: Boolean(kq.app),
  })

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set())
  const screenRecord = useScreenRecordOptional()
  const listRecordIds = useMemo(
    () => kq.items.map((row) => recordIdOf(row) ?? '').filter(Boolean),
    [kq.items],
  )
  const registerRecordList = screenRecord?.registerRecordList
  useEffect(() => {
    if (!registerRecordList || !kq.modelRef) return
    return registerRecordList(kq.modelRef, listRecordIds)
  }, [registerRecordList, kq.modelRef, listRecordIds])
  const keyOfRow = (row: ModelRecord) => recordIdOf(row) ?? String(row.id ?? '')
  const selectedRows = kq.items.filter((row) => selectedKeys.has(keyOfRow(row)))
  const selectedValid = new Set(selectedRows.map(keyOfRow))
  const visibleColumns = kq.columns.filter((column) => !prefs.hidden.has(column.key))
  const exportColumns = visibleColumns.length ? visibleColumns : kq.columns

  function exportRows(format: 'csv' | 'json', rows: ModelRecord[], suffix?: string) {
    if (!rows.length) return
    exportTableRows({
      format,
      filename: `${kq.modelRef || 'records'}${suffix ? `-${suffix}` : ''}`,
      columns: exportColumns,
      rows,
      formatRelation: (column, value) =>
        formatValue(column as Column<Record<string, unknown>>, value),
      tr,
    })
  }

  async function bulkDelete() {
    const ids = selectedRows.map((row) => String(row.id ?? '').trim()).filter(Boolean)
    if (!ids.length) return
    await kq.removeMany(ids)
    setSelectedKeys(new Set())
  }

  const selectedCount = selectedRows.length
  const selectedLabel = tr('k.table.selected_count', '{count} selected').replace(
    '{count}',
    String(selectedCount),
  )
  return (
    <KQueryShell
      query={kq}
      emptyMessage={props.emptyMessage}
      className={className}
      skeleton={
        <TableSkeletonRows
          columns={kq.columns.length + (canDelete ? 1 : 0)}
          ariaLabel={tr('k.table.loading', 'Loading records…')}
        />
      }
      toolbar={
        <div className="flex items-center justify-end">
          <KCollectionSettings
            columns={kq.columns}
            hidden={prefs.hidden}
            onToggleColumn={prefs.toggleColumn}
            density={prefs.density}
            onDensityChange={prefs.setDensity}
            onReset={() => {
              columnAutoSize.reset()
              prefs.reset()
            }}
            hasCustomizations={prefs.hasCustomizations}
            autoSizeNextMode={canAutoSize ? columnAutoSize.nextMode : undefined}
            onAutoSize={canAutoSize ? columnAutoSize.trigger : undefined}
            onExportCsv={kq.items.length ? () => exportRows('csv', kq.items) : undefined}
            onExportJson={kq.items.length ? () => exportRows('json', kq.items) : undefined}
          />
        </div>
      }
    >
      <>
        <KTableView
          type={props.type}
          columns={kq.columns}
          rows={kq.items}
          groupBy={kq.groupByFields}
          fieldLabel={(field) =>
            kq.searchFields.find((item) => item.key === field)?.label ?? field
          }
          sortable={kq.sortable}
          orderBy={kq.orderBy}
          onOrderByChange={kq.setOrderBy}
          prefs={{
            hidden: prefs.hidden,
            widths: prefs.widths,
            density: prefs.density,
            onColumnWidthChange: (columnKey, width) => {
              columnAutoSize.reset()
              prefs.setColumnWidth(columnKey, width)
            },
          }}
          autoSizeRequest={canAutoSize ? (columnAutoSize.request ?? undefined) : undefined}
          onAutoSize={
            canAutoSize
              ? (widths) => {
                  prefs.setColumnWidths(widths)
                  columnAutoSize.clear()
                }
              : undefined
          }
          selection={{
            selected: selectedValid,
            onChange: setSelectedKeys,
            selectRowLabel: tr('k.table.select_row', 'Select row'),
            selectAllLabel: tr('k.table.select_all', 'Select all rows on this page'),
          }}
          relationLabelOf={(column, value) =>
            formatValue(column as Column<Record<string, unknown>>, value)
          }
          fieldValueLabel={fieldValueLabel}
          rowContextMenuItems={rowContextMenuItems}
          actionsHeader={tr('k.table.actions', 'Actions')}
          actions={
            canDelete
              ? (row) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void kq.remove(String(row.id))}
                  >
                    {tr('k.context.delete', 'Delete')}
                  </Button>
                )
              : undefined
          }
        />
        {canDelete ? (
          <BulkActionBar
            count={selectedCount}
            label={selectedLabel}
            onClear={() => setSelectedKeys(new Set())}
            clearLabel={tr('k.table.clear_selection', 'Clear selection')}
          >
            <Button type="button" size="sm" variant="danger" onClick={() => void bulkDelete()}>
              {tr('k.table.delete_selected', 'Delete selected')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => exportRows('csv', selectedRows, 'selected')}
            >
              {tr('k.table.export_csv', 'Export CSV')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => exportRows('json', selectedRows, 'selected')}
            >
              {tr('k.table.export_json', 'Export JSON')}
            </Button>
          </BulkActionBar>
        ) : null}
      </>
    </KQueryShell>
  )
}
