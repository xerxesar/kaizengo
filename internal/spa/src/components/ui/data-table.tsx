import type { ReactNode } from 'react'
import {
  Table,
  TableActionsCell,
  TableActionsHead,
  TableBody,
  TableCell,
  TableContainer,
  TableEmptyState,
  TableHead,
  TableHeader,
  TableHeadRow,
  TableLoadingState,
  TableRow,
  TableScrollArea,
  tableInteractiveRowProps,
  type TableDensity,
} from '@/components/ui/table'

export type DataTableColumn<T> = {
  key: string
  label: string
  width?: string
  align?: 'left' | 'center' | 'right'
  mono?: boolean
  render?: (row: T) => string
  cell?: (row: T) => ReactNode
}

export type DataTableProps<T extends Record<string, unknown>> = {
  columns: DataTableColumn<T>[]
  rows: T[]
  keyField?: string
  keyOf?: (row: T) => string
  loading?: boolean
  emptyMessage?: string
  emptyHint?: string
  onRowClick?: (row: T, event?: React.MouseEvent) => void
  rowClassName?: (row: T) => string | undefined
  actions?: (row: T) => ReactNode
  actionsHeader?: string
  className?: string
  density?: TableDensity
}

function cellContent<T extends Record<string, unknown>>(row: T, col: DataTableColumn<T>): ReactNode {
  if (col.cell) return col.cell(row)
  if (col.render) return col.render(row)
  const raw = row[col.key]
  return raw == null ? '' : String(raw)
}

export function DataTable<T extends Record<string, unknown>>({
  columns,
  rows,
  keyField = 'id',
  keyOf,
  loading,
  emptyMessage,
  emptyHint,
  onRowClick,
  rowClassName,
  actions,
  actionsHeader = 'Actions',
  className,
  density = 'comfortable',
}: DataTableProps<T>) {
  if (loading) return <TableLoadingState className={className} />

  if (!rows.length) {
    return <TableEmptyState title={emptyMessage ?? 'No records found'} hint={emptyHint} className={className} />
  }

  const headDensity: TableDensity = density === 'compact' ? 'compact' : 'comfortable'

  return (
    <TableContainer className={className}>
      <TableScrollArea>
        <Table>
          <TableHeader>
            <TableHeadRow>
              {columns.map((col) => (
                <TableHead
                  key={col.key}
                  density={headDensity}
                  sticky
                  align={col.align ?? 'left'}
                  muted={density === 'compact'}
                  className={density !== 'compact' ? 'px-4 font-semibold text-[var(--kg-text)]' : 'px-4'}
                  style={{ width: col.width }}
                >
                  {col.label}
                </TableHead>
              ))}
              {actions ? (
                <TableActionsHead density={headDensity} className="px-4">
                  {actionsHeader}
                </TableActionsHead>
              ) : null}
            </TableHeadRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => {
              const key = keyOf?.(row) ?? String(row[keyField] ?? index)
              return (
                <TableRow
                  key={key}
                  className={rowClassName?.(row)}
                  {...(onRowClick
                    ? tableInteractiveRowProps((e) => onRowClick(row, e))
                    : {})}
                >
                  {columns.map((col) => {
                    const content = cellContent(row, col)
                    const title = !col.cell && (typeof content === 'string' || typeof content === 'number')
                      ? String(content)
                      : undefined
                    return (
                      <TableCell
                        key={col.key}
                        density={headDensity}
                        mono={col.mono}
                        className="max-w-[28rem] px-4"
                        style={{ textAlign: col.align ?? 'left' }}
                      >
                        {col.cell ? (
                          content
                        ) : (
                          <span className="block truncate" title={title}>
                            {content}
                          </span>
                        )}
                      </TableCell>
                    )
                  })}
                  {actions ? (
                    <TableActionsCell density={headDensity} className="px-4">
                      {actions(row)}
                    </TableActionsCell>
                  ) : null}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableScrollArea>
    </TableContainer>
  )
}