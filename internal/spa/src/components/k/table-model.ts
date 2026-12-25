import {
  columnGroupingFeature,
  columnVisibilityFeature,
  createGroupedRowModel,
  createSortedRowModel,
  rowSelectionFeature,
  rowSortingFeature,
  tableFeatures,
  type ColumnDef,
  type Row,
  type RowData,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table'
import type { Column } from '@/lib/types'
import { formatOrderBy, parseOrderBy, type SortTerm } from './table-sort'

/** Grid features used by Kaizen list tables (TanStack Table v9). */
export const K_TABLE_FEATURES = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  columnVisibilityFeature,
  rowSelectionFeature,
  columnGroupingFeature,
  groupedRowModel: createGroupedRowModel(),
})

export type KTableFeatures = typeof K_TABLE_FEATURES
export type KTableColumnDef<T extends RowData> = ColumnDef<KTableFeatures, T>

const EMPTY_STRING = ''

function normalizeSortValue(value: unknown): unknown {
  if (value == null || value === EMPTY_STRING) return undefined
  return value
}

function compareTableValues(left: unknown, right: unknown): number {
  if (typeof left === 'number' && typeof right === 'number') return left - right
  return String(left).localeCompare(String(right), undefined, {
    numeric: true,
    sensitivity: 'base',
  })
}

function compareRows<T extends RowData>(
  rowA: Row<KTableFeatures, T>,
  rowB: Row<KTableFeatures, T>,
  columnId: string,
): number {
  return compareTableValues(rowA.getValue(columnId), rowB.getValue(columnId))
}

export function toTableColumnDef<T extends Record<string, unknown>>(
  column: Column<T>,
  sortable: boolean,
): KTableColumnDef<T> {
  return {
    id: column.key,
    accessorFn: (row) => normalizeSortValue(row[column.key]),
    header: column.label,
    enableSorting: sortable,
    enableGrouping: true,
    sortUndefined: 'last',
    sortFn: compareRows<T>,
    getGroupingValue: (row) => row[column.key] ?? EMPTY_STRING,
  }
}

function toGroupColumnDef<T extends Record<string, unknown>>(
  field: string,
): KTableColumnDef<T> {
  return {
    id: field,
    accessorFn: (row) => normalizeSortValue(row[field]),
    enableSorting: false,
    enableGrouping: true,
    sortUndefined: 'last',
    getGroupingValue: (row) => row[field] ?? EMPTY_STRING,
  }
}

/** Builds TanStack column defs for visible columns plus hidden grouping-only fields. */
export function buildTableColumnDefs<T extends Record<string, unknown>>(
  columns: Column<T>[],
  groupBy: string[],
  sortable: boolean,
): KTableColumnDef<T>[] {
  const known = new Set(columns.map((column) => column.key))
  const groupOnly = groupBy.filter((field) => !known.has(field))
  return [
    ...columns.map((column) => toTableColumnDef(column, sortable)),
    ...groupOnly.map((field) => toGroupColumnDef<T>(field)),
  ]
}

/** Maps persisted hidden-column prefs onto TanStack's visibility state. */
export function buildColumnVisibility<T extends Record<string, unknown>>(
  columns: Column<T>[],
  hidden: Set<string> | undefined,
  groupBy: string[],
): Record<string, boolean> {
  const visibility: Record<string, boolean> = {}
  const hiddenSet = hidden ?? new Set<string>()
  const anyVisible = columns.some((column) => !hiddenSet.has(column.key))

  columns.forEach((column, index) => {
    visibility[column.key] = anyVisible ? !hiddenSet.has(column.key) : index === 0
  })

  const known = new Set(columns.map((column) => column.key))
  for (const field of groupBy) {
    if (!known.has(field)) visibility[field] = false
  }

  return visibility
}

export function orderByToSorting(orderBy?: string[] | null): SortingState {
  return parseOrderBy(orderBy).map((term) => ({ id: term.field, desc: term.desc }))
}

export function sortingToOrderBy(sorting: SortingState): string[] {
  const terms: SortTerm[] = sorting.map((term) => ({
    field: term.id,
    direction: term.desc ? 'desc' : 'asc',
    desc: term.desc,
  }))
  return formatOrderBy(terms)
}

export function selectionToRowSelection(selected: Set<string> | undefined): RowSelectionState {
  if (!selected?.size) return {}
  const state: RowSelectionState = {}
  for (const key of selected) state[key] = true
  return state
}

/** Flattens grouped/sorted rows to leaf row ids in display order. */
export function collectLeafRowIds<T extends RowData>(
  rows: Row<KTableFeatures, T>[],
): string[] {
  const ids: string[] = []
  const visit = (row: Row<KTableFeatures, T>) => {
    if (!row.subRows.length) {
      ids.push(row.id)
      return
    }
    for (const child of row.subRows) visit(child)
  }
  for (const row of rows) visit(row)
  return ids
}

/** Flattens grouped rows into render order, skipping children of collapsed groups. */
export function flattenVisibleRows<T extends RowData>(
  rows: Row<KTableFeatures, T>[],
  collapsed: Set<string>,
): Row<KTableFeatures, T>[] {
  const visible: Row<KTableFeatures, T>[] = []
  const visit = (row: Row<KTableFeatures, T>) => {
    visible.push(row)
    if (!row.getIsGrouped() || collapsed.has(row.id)) return
    for (const child of row.subRows) visit(child)
  }
  for (const row of rows) visit(row)
  return visible
}
