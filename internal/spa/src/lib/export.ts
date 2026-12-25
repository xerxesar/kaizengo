export type ExportColumn<T extends Record<string, unknown> = Record<string, unknown>> = {
  key: string
  label: string
  format?: (row: T) => string
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return cleaned || 'export'
}

function cellText<T extends Record<string, unknown>>(
  row: T,
  column: ExportColumn<T>,
): string {
  if (column.format) return column.format(row)
  const raw = row[column.key]
  if (raw == null) return ''
  if (Array.isArray(raw)) return raw.map((item) => String(item)).join(', ')
  return String(raw)
}

function escapeCsv(value: string): string {
  if (/[",\r\n]/.test(value) || /^\s|\s$/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

export function downloadText(filename: string, mime: string, content: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function exportRowsCsv<T extends Record<string, unknown>>(
  filename: string,
  columns: ExportColumn<T>[],
  rows: T[],
) {
  if (!columns.length || !rows.length) return
  const header = columns.map((col) => escapeCsv(col.label)).join(',')
  const lines = rows.map((row) => columns.map((col) => escapeCsv(cellText(row, col))).join(','))
  // UTF-8 BOM keeps non-Latin labels readable in spreadsheet tools.
  const content = `\uFEFF${[header, ...lines].join('\r\n')}\r\n`
  const safe = sanitizeFilename(filename)
  downloadText(safe.toLowerCase().endsWith('.csv') ? safe : `${safe}.csv`, 'text/csv;charset=utf-8', content)
}

export function exportRowsJson<T extends Record<string, unknown>>(
  filename: string,
  columns: ExportColumn<T>[],
  rows: T[],
) {
  if (!columns.length || !rows.length) return
  const payload = rows.map((row) => {
    const item: Record<string, string> = {}
    for (const column of columns) item[column.label || column.key] = cellText(row, column)
    return item
  })
  const safe = sanitizeFilename(filename)
  downloadText(
    safe.toLowerCase().endsWith('.json') ? safe : `${safe}.json`,
    'application/json;charset=utf-8',
    JSON.stringify(payload, null, 2),
  )
}
