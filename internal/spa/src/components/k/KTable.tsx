import { useMemo, useState, type ReactNode } from 'react'
import type { NavClick } from '@/lib/nav-click'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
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
  tableInteractiveRowProps,
} from '@/components/ui/table'
import type { ModelRecord } from '@/lib/model-client'
import { resolveFieldWidget } from '@/lib/field-widgets'
import './KStatus'
import './KContextRecords'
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
import {
  type KContextMenuItem,
  type KContextMenuOptions,
} from './context-menu'
import { KContextMenu } from './KContextMenu'
import { useKModelRowContextMenu } from './useKModelRowContextMenu'

export type KTablePaginationConfig = KQueryPaginationConfig
export type KTableSearchConfig = KQuerySearchConfig

export type KTableViewProps<T extends Record<string, unknown> = ModelRecord> = {
  columns: Column<T>[]
  rows: T[]
  groupBy?: string[]
  fieldLabel?: (field: string) => string
  emptyMessage?: string
  actions?: (row: T) => ReactNode
  keyField?: string
  keyOf?: (row: T) => string
  onRowClick?: (row: T, event?: NavClick) => void
  selectedRowKey?: string
  rowClassName?: (row: T) => string | undefined
  className?: string
  type?: 'full' | 'compact' | 'simple'
  rowContextMenuItems?: (row: T) => KContextMenuItem[]
}

export type { KContextMenuOptions, KContextMenuItem }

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

/** Kaizen table: field widgets, grouping, context menus — uses `@/components/ui/table`. */
export function KTableView<T extends Record<string, unknown>>(props: KTableViewProps<T>) {
  const groupBy = props.groupBy?.filter(Boolean) ?? []
  const labelOf = props.fieldLabel ?? ((field: string) => field)
  const density = props.type === 'compact' ? 'compact' : 'default'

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
      <TableEmptyState
        className={props.className}
        title={props.emptyMessage ?? 'No records found'}
        hint="Try another search or clear filters."
      />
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

  if (props.type === 'simple') {
    const [title, ...meta] = props.columns
    return (
      <SimpleList className={props.className}>
        {props.rows.map((row, index) => {
          const key = rowKey(row, index)
          const selected = props.selectedRowKey === key
          const menuItems = props.rowContextMenuItems?.(row) ?? []
          const rowButton = (
            <SimpleListItemButton
              selected={selected}
              interactive={Boolean(props.onRowClick)}
              className={props.rowClassName?.(row)}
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
            </SimpleListItemButton>
          )
          return (
            <li key={key}>
              <KContextMenu items={menuItems}>{rowButton}</KContextMenu>
            </li>
          )
        })}
      </SimpleList>
    )
  }

  return (
    <TableContainer className={props.className}>
      <TableScrollArea>
        <Table>
          <TableHeader>
            <TableHeadRow>
              {props.columns.map((col) => (
                <TableHead
                  key={col.key}
                  sticky
                  density={density}
                  style={{ width: col.width, textAlign: col.align ?? 'left' }}
                >
                  {col.label}
                </TableHead>
              ))}
              {props.actions ? <TableActionsHead density={density} /> : null}
            </TableHeadRow>
          </TableHeader>
          <TableBody>
            {visibleRows.map((entry) => {
              if (entry.kind === 'header') {
                return (
                  <TableGroupHeaderRow
                    key={entry.key}
                    colSpan={colSpan}
                    level={entry.level}
                    fieldLabel={entry.fieldLabel}
                    value={entry.value}
                    count={entry.count}
                    open={!collapsed.has(entry.key)}
                    onToggle={() => toggleGroup(entry.key)}
                  />
                )
              }
              const row = entry.data
              const key = entry.key
              const selected = Boolean(props.selectedRowKey && props.selectedRowKey === key)
              const menuItems = props.rowContextMenuItems?.(row) ?? []
              const dataRow = (
                <TableRow
                  selected={selected}
                  className={props.rowClassName?.(row)}
                  {...(props.onRowClick
                    ? tableInteractiveRowProps((e) => props.onRowClick?.(row, e))
                    : {})}
                >
                  {props.columns.map((col, colIndex) => (
                    <TableCell
                      key={col.key}
                      density={density}
                      emphasize={colIndex === 0}
                      mono={col.mono}
                      truncate={false}
                      className={cn(
                        !compactColumn(col) && 'max-w-[20rem]',
                        compactColumn(col) && 'whitespace-nowrap tabular-nums',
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
                    </TableCell>
                  ))}
                  {props.actions ? (
                    <TableActionsCell onClick={(e) => e.stopPropagation()}>
                      {props.actions(row)}
                    </TableActionsCell>
                  ) : null}
                </TableRow>
              )
              return (
                <KContextMenu key={entry.key} items={menuItems}>
                  {dataRow}
                </KContextMenu>
              )
            })}
          </TableBody>
        </Table>
      </TableScrollArea>
    </TableContainer>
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

  const rowContextMenuItems = useKModelRowContextMenu(kq, { contextMenu: props.contextMenu })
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
        rowContextMenuItems={rowContextMenuItems}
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