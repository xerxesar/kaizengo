import type { Column } from '@/lib/types'
import { formatFieldValue, titleCase } from '@/lib/labels'
import { exportRowsCsv, exportRowsJson, type ExportColumn } from '@/lib/export'

function isNumericType(type?: string): boolean {
  return ['int', 'number', 'float', 'decimal', 'monetary'].includes((type ?? '').toLowerCase())
}

function isBoolType(type?: string): boolean {
  return (type ?? '').toLowerCase() === 'bool' || (type ?? '').toLowerCase() === 'boolean'
}

export function buildExportColumns<T extends Record<string, unknown>>(
  columns: Column<T>[],
  formatRelation: (column: Column<Record<string, unknown>>, value: unknown) => string | null,
  tr: (key: string, fallback: string) => string,
): ExportColumn<T>[] {
  return columns.map((column) => ({
    key: column.key,
    label: column.label || column.key,
    format: (row: T) => {
      const value = row[column.key]
      const relationLabel = formatRelation(
        column as unknown as Column<Record<string, unknown>>,
        value,
      )
      if (relationLabel != null) return relationLabel
      if (isBoolType(column.type)) {
        if (value == null) return ''
        return value === true || value === 'true' || value === 1 || value === '1'
          ? tr('k.table.yes', 'Yes')
          : tr('k.table.no', 'No')
      }
      if ((column.type ?? '').toLowerCase() === 'enum') {
        return value == null || value === '' ? '' : titleCase(String(value))
      }
      if (isNumericType(column.type) && value !== '' && value != null) {
        const num = Number(value)
        if (Number.isFinite(num)) return String(num)
      }
      if (column.render) return column.render(row)
      return formatFieldValue(column.key, value, column.type)
    },
  }))
}

export function exportTableRows<T extends Record<string, unknown>>(options: {
  format: 'csv' | 'json'
  filename: string
  columns: Column<T>[]
  rows: T[]
  formatRelation: (column: Column<Record<string, unknown>>, value: unknown) => string | null
  tr: (key: string, fallback: string) => string
}) {
  const exportColumns = buildExportColumns(
    options.columns,
    options.formatRelation,
    options.tr,
  )
  if (options.format === 'csv') {
    exportRowsCsv(options.filename, exportColumns, options.rows)
  } else {
    exportRowsJson(options.filename, exportColumns, options.rows)
  }
}
