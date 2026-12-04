import { useMemo, useState, type ReactNode } from 'react'
import type { NavClick } from '@/lib/nav-click'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { ModelRecord } from '@/lib/model-client'
import { resolveFieldWidget } from '@/lib/field-widgets'
import './KStatus'
import { enumBadgeVariant, titleCase } from '@/lib/labels'
import type { Column } from '@/lib/types'
import { cn } from '@/lib/utils'
import { buildGroupedTableRows } from './group-by'
import { KQueryShell } from './KQueryShell'
import {
  useKQuery,
  type KQueryPaginationConfig,
  type KQuerySearchConfig,
} from './useKQuery'

export type KTablePaginationConfig = KQueryPaginationConfig
export type KTableSearchConfig = KQuerySearchConfig

export type KTableViewProps<T extends Record<string, unknown> = ModelRecord> = {
  columns: Column<T>[]
  rows: T[]
  /** Nested group fields (from KSearch groupBy order). */
  groupBy?: string[]
  fieldLabel?: (field: string) => string
  emptyMessage?: string
  actions?: (row: T) => ReactNode
  keyField?: string
  keyOf?: (row: T) => string
  onRowClick?: (row: T, event?: NavClick) => void
  selectedRowKey?: string
  className?: string
  /** full is the grid. compact tightens rows. simple is a title-and-meta list. */
  type?: 'full' | 'compact' | 'simple'
}

function compactColumn(col: { type?: string; key: string }): boolean {
  const kind = (col.type ?? '').toLowerCase()
  if (
    ['date', 'time', 'bool', 'boolean', 'int', 'float', 'number', 'enum', 'selection', 'monetary'].some(
      (token) => kind.includes(token),
    )
  ) {
    return true
  }
  const key = String(col.key).toLowerCase()
  return key.endsWith('_at') || key.endsWith('_date') || key === 'kind'
}

const GROUP_HEADER_TONES = [
  'bg-[var(--kg-surface-muted,var(--kg-field-hover))]',
  'bg-[var(--kg-surface)]',
] as const

/** Presentational table — no fetching. */
export function KTableView<T extends Record<string, unknown>>(props: KTableViewProps<T>) {
  const groupBy = props.groupBy?.filter(Boolean) ?? []
  const labelOf = props.fieldLabel ?? ((field: string) => field)

  function rowKey(row: T, index: number): string {
    return props.keyOf?.(row) ?? String(row[props.keyField ?? 'id'] ?? index)
  }

  const groupedRows = useMemo(
    () => buildGroupedTableRows(props.rows, groupBy, labelOf, rowKey),
    [props.rows, groupBy, labelOf, props.keyField, props.keyOf],
  )
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())

  function toggleGroup(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const visibleRows = useMemo(() => {
    const stack: { key: string; level: number }[] = []
    const out: typeof groupedRows = []
    for (const entry of groupedRows) {
      while (stack.length && stack[stack.length - 1].level >= entry.level) stack.pop()
      const hidden = stack.some((frame) => collapsed.has(frame.key))
      if (entry.kind === 'header') stack.push({ key: entry.key, level: entry.level })
      if (!hidden) out.push(entry)
    }
    return out
  }, [groupedRows, collapsed])

  if (!props.rows.length) {
    return (
      <div className="overflow-hidden rounded-[var(--kg-radius-lg)] border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-6 py-12 text-center">
        <p className="text-sm font-medium text-[var(--kg-text)]">
          {props.emptyMessage ?? 'No records found'}
        </p>
        <p className="mt-1 text-sm text-[var(--kg-text-muted)]">Try another search or clear filters.</p>
      </div>
    )
  }

  function cellText(row: T, col: Column<T>): string {
    if (col.render) return col.render(row)
    const val = row[col.key]
    return val == null ? '' : String(val)
  }

  function renderTableCell(row: T, col: Column<T>): ReactNode {
    const Widget = resolveFieldWidget(col.widget)
    if (Widget) {
      return (
        <Widget
          value={row[col.key]}
          record={row}
          field={{ key: col.key, label: col.label, type: col.type, values: col.values }}
          surface="collection"
          readOnly
        />
      )
    }
    if (col.cell) return col.cell(row)
    const kind = (col.type ?? '').toLowerCase()
    if (kind === 'enum') {
      const raw = row[col.key]
      if (raw == null || raw === '') return ''
      const text = titleCase(String(raw))
      return <Badge variant={enumBadgeVariant(String(raw))}>{text}</Badge>
    }
    return cellText(row, col)
  }

  const colSpan = props.columns.length + (props.actions ? 1 : 0)
  const density = props.type ?? 'full'

  if (density === 'simple') {
    const [title, ...meta] = props.columns
    return (
      <ul className={cn('divide-y divide-[var(--kg-border)]', props.className)}>
        {props.rows.map((row, index) => {
          const key = rowKey(row, index)
          const selected = props.selectedRowKey === key
          return (
            <li key={key}>
              <button
                type="button"
                className={cn(
                  'flex w-full flex-col gap-0.5 px-1 py-2.5 text-left',
                  props.onRowClick && 'hover:bg-[var(--kg-surface-hover)]',
                  selected && 'bg-[var(--kg-primary-subtle)]',
                )}
                onClick={(e) => props.onRowClick?.(row, e)}
                onAuxClick={(e) => props.onRowClick?.(row, e)}
              >
                {title ? (
                  <span className="truncate text-sm font-medium text-[var(--kg-text)]">
                    {renderTableCell(row, title)}
                  </span>
                ) : null}
                {meta.length ? (
                  <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--kg-text-muted)]">
                    {meta.map((col) => (
                      <span key={col.key} className="truncate">
                        {renderTableCell(row, col)}
                      </span>
                    ))}
                  </span>
                ) : null}
              </button>
            </li>
          )
        })}
      </ul>
    )
  }

  const cellY = density === 'compact' ? 'py-1.5' : 'py-2.5'
  const headY = density === 'compact' ? 'py-1.5' : 'py-2'

  return (
    <div
      className={cn(
        'overflow-hidden rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)]',
        props.className,
      )}
    >
      <div className="overflow-x-auto">
      <table className="kg-table w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted,var(--kg-field-hover))]">
            {props.columns.map((col) => (
              <th
                key={col.key}
                className={cn(
                  'sticky top-0 bg-[var(--kg-surface-muted)] px-3 text-left text-xs font-medium text-[var(--kg-text-muted)]',
                  headY,
                )}
                style={{ width: col.width, textAlign: col.align ?? 'left' }}
              >
                {col.label}
              </th>
            ))}
            {props.actions ? (
              <th
                className={cn(
                  'kg-table-actions-col sticky top-0 bg-[var(--kg-surface-muted)] px-3 text-left text-xs font-medium text-[var(--kg-text-muted)]',
                  headY,
                )}
              >
                Actions
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((entry) => {
            if (entry.kind === 'header') {
              const tone = GROUP_HEADER_TONES[entry.level % GROUP_HEADER_TONES.length]
              const indent = 8 + entry.level * 28
              const open = !collapsed.has(entry.key)
              return (
                <tr key={entry.key} className={cn('border-b border-[var(--kg-border)] last:border-b-0', tone)}>
                  <td colSpan={colSpan} className="p-0">
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 py-2 pr-4 text-left hover:bg-[var(--kg-surface-hover)]"
                      style={{ paddingLeft: indent }}
                      aria-expanded={open}
                      onClick={() => toggleGroup(entry.key)}
                    >
                      <ChevronRight
                        className={cn('h-4 w-4 shrink-0 text-[var(--kg-text-muted)] transition-transform', open && 'rotate-90')}
                        aria-hidden
                      />
                      <span className="text-xs font-medium text-[var(--kg-text-muted)]">{entry.fieldLabel}</span>
                      <span className="font-medium text-[var(--kg-text)]">{entry.value}</span>
                      <span className="text-xs tabular-nums text-[var(--kg-text-muted)]">{entry.count}</span>
                    </button>
                  </td>
                </tr>
              )
            }
            const row = entry.data
            const key = entry.key
            const clickable = Boolean(props.onRowClick)
            const selected = Boolean(props.selectedRowKey && props.selectedRowKey === key)
            return (
              <tr
                key={entry.key}
                className={cn(
                  'border-b border-[var(--kg-border)] last:border-b-0',
                  clickable && 'cursor-pointer hover:bg-[var(--kg-surface-hover)]',
                  selected && 'bg-[var(--kg-primary-subtle)]',
                )}
                onClick={
                  clickable
                    ? (e) => {
                        const target = e.target as HTMLElement
                        if (target.closest('button, a, input, select, textarea, [role="button"]')) {
                          return
                        }
                        props.onRowClick?.(row, e)
                      }
                    : undefined
                }
                onAuxClick={
                  clickable
                    ? (e) => {
                        const target = e.target as HTMLElement
                        if (target.closest('button, a, input, select, textarea, [role="button"]')) {
                          return
                        }
                        props.onRowClick?.(row, e)
                      }
                    : undefined
                }
              >
                {props.columns.map((col, colIndex) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-3 text-[var(--kg-text)]',
                      cellY,
                      colIndex === 0 && 'font-medium',
                      col.mono && 'font-mono text-xs font-normal',
                      compactColumn(col) ? 'whitespace-nowrap tabular-nums' : 'max-w-[20rem]',
                    )}
                    style={{
                      textAlign: col.align ?? 'left',
                      paddingLeft: colIndex === 0 ? 12 + entry.level * 28 : undefined,
                    }}
                  >
                    {compactColumn(col) ? (
                      renderTableCell(row, col)
                    ) : (
                      <span className="block truncate" title={cellText(row, col)}>
                        {renderTableCell(row, col)}
                      </span>
                    )}
                  </td>
                ))}
                {props.actions ? (
                  <td
                    className="kg-table-actions px-4 py-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {props.actions(row)}
                  </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
    </div>
  )
}

type Props = {
  query?: string
  model?: string
  emptyMessage?: string
  deletable?: boolean
  /** Server-side pagination via useKQuery. */
  paginated?: boolean | KTablePaginationConfig
  /** Server-side KSearch via useKQuery. */
  searchable?: boolean | KTableSearchConfig
  onerror?: (message: string) => void
  className?: string
  /** @deprecated use className */
  class?: string
  refreshToken?: number
  type?: 'full' | 'compact' | 'simple'
}

/**
 * Query-backed table. Fetches via useKQuery; owns KSearch / KPagination when enabled.
 */
export function KTable(props: Props) {
  const kq = useKQuery({
    query: props.query,
    model: props.model,
    paginated: props.paginated,
    searchable: props.searchable,
    refreshToken: props.refreshToken,
    onerror: props.onerror,
  })

  const deletable = props.deletable ?? true
  const className = props.className ?? props.class

  return (
    <KQueryShell query={kq} emptyMessage={props.emptyMessage} className={className}>
      <KTableView
        type={props.type}
        columns={kq.columns}
        rows={kq.items}
        groupBy={kq.groupByFields}
        fieldLabel={(field) =>
          kq.searchFields.find((f) => f.key === field)?.label ?? field
        }
        actions={
          deletable
            ? (row) => (
                <Button variant="ghost" size="sm" onClick={() => void kq.remove(String(row.id))}>
                  Delete
                </Button>
              )
            : undefined
        }
      />
    </KQueryShell>
  )
}
