import {
  forwardRef,
  type HTMLAttributes,
  type ReactNode,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
} from 'react'
import { ChevronRight } from 'lucide-react'
import { Progress } from '@/components/ui/progress'
import { EmptyState } from '@/components/ui/empty-state'
import { cn } from '@/lib/utils'

/** Row/cell vertical padding presets shared by `DataTable` and `KTableView`. */
export type TableDensity = 'default' | 'compact' | 'comfortable'

export function tableCellPadding(density: TableDensity = 'default'): string {
  switch (density) {
    case 'compact':
      return 'py-1.5'
    case 'comfortable':
      return 'py-3'
    default:
      return 'py-2.5'
  }
}

export function tableHeadPadding(density: TableDensity = 'default'): string {
  switch (density) {
    case 'compact':
      return 'py-1.5'
    case 'comfortable':
      return 'py-3'
    default:
      return 'py-2'
  }
}

/** Bordered surface wrapper for a data grid. */
export const TableContainer = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'overflow-hidden rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)]',
        className,
      )}
      {...props}
    />
  ),
)
TableContainer.displayName = 'TableContainer'

/** @deprecated prefer `TableContainer` */
export const TableFrame = TableContainer

export function TableScrollArea({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('overflow-x-auto', className)} {...props} />
}

/** @deprecated prefer `TableScrollArea` */
export const TableScroll = TableScrollArea

export const Table = forwardRef<HTMLTableElement, HTMLAttributes<HTMLTableElement>>(
  ({ className, ...props }, ref) => (
    <table ref={ref} className={cn('kg-table w-full border-collapse text-sm', className)} {...props} />
  ),
)
Table.displayName = 'Table'

export const TableHeader = forwardRef<HTMLTableSectionElement, HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <thead ref={ref} className={cn(className)} {...props} />
  ),
)
TableHeader.displayName = 'TableHeader'

export const TableBody = forwardRef<HTMLTableSectionElement, HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => <tbody ref={ref} className={cn(className)} {...props} />,
)
TableBody.displayName = 'TableBody'

export type TableRowProps = HTMLAttributes<HTMLTableRowElement> & {
  selected?: boolean
  interactive?: boolean
}

export const TableRow = forwardRef<HTMLTableRowElement, TableRowProps>(
  ({ className, selected, interactive, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn(
        'border-b border-[var(--kg-border)] last:border-b-0',
        interactive && 'cursor-pointer hover:bg-[var(--kg-surface-hover)]',
        selected && 'bg-[var(--kg-primary-subtle)]',
        className,
      )}
      {...props}
    />
  ),
)
TableRow.displayName = 'TableRow'

export type TableHeadProps = ThHTMLAttributes<HTMLTableCellElement> & {
  density?: TableDensity
  sticky?: boolean
  muted?: boolean
}

export const TableHead = forwardRef<HTMLTableCellElement, TableHeadProps>(
  ({ className, density = 'default', sticky, muted, ...props }, ref) => (
    <th
      ref={ref}
      className={cn(
        'px-3 text-left text-xs font-medium',
        tableHeadPadding(density),
        sticky && 'sticky top-0 bg-[var(--kg-surface-muted)]',
        muted !== false && 'text-[var(--kg-text-muted)]',
        className,
      )}
      {...props}
    />
  ),
)
TableHead.displayName = 'TableHead'

export const TableHeadRow = forwardRef<HTMLTableRowElement, HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn(
        'border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted,var(--kg-field-hover))]',
        className,
      )}
      {...props}
    />
  ),
)
TableHeadRow.displayName = 'TableHeadRow'

export type TableCellProps = TdHTMLAttributes<HTMLTableCellElement> & {
  density?: TableDensity
  mono?: boolean
  emphasize?: boolean
  truncate?: boolean
}

export const TableCell = forwardRef<HTMLTableCellElement, TableCellProps>(
  ({ className, density = 'default', mono, emphasize, truncate, children, ...props }, ref) => (
    <td
      ref={ref}
      className={cn(
        'px-3 text-[var(--kg-text)]',
        tableCellPadding(density),
        emphasize && 'font-medium',
        mono && 'font-mono text-xs font-normal',
        truncate && 'max-w-[20rem]',
        className,
      )}
      {...props}
    >
      {truncate ? (
        <span className="block truncate">{children}</span>
      ) : (
        children
      )}
    </td>
  ),
)
TableCell.displayName = 'TableCell'

export const TableActionsHead = forwardRef<HTMLTableCellElement, TableHeadProps>(
  ({ className, children = 'Actions', ...props }, ref) => (
    <TableHead
      ref={ref}
      className={cn('kg-table-actions-col', className)}
      {...props}
    >
      {children}
    </TableHead>
  ),
)
TableActionsHead.displayName = 'TableActionsHead'

export const TableActionsCell = forwardRef<HTMLTableCellElement, TableCellProps>(
  ({ className, density = 'default', ...props }, ref) => (
    <TableCell
      ref={ref}
      className={cn('kg-table-actions px-4', className)}
      density={density}
      {...props}
    />
  ),
)
TableActionsCell.displayName = 'TableActionsCell'

export type TableGroupHeaderRowProps = {
  colSpan: number
  level: number
  fieldLabel: string
  value: string
  count: number
  open: boolean
  onToggle: () => void
  toneClassName?: string
}

export function TableGroupHeaderRow({
  colSpan,
  level,
  fieldLabel,
  value,
  count,
  open,
  onToggle,
  toneClassName,
}: TableGroupHeaderRowProps) {
  const indent = 8 + level * 28
  const tone =
    toneClassName ??
    (level % 2 === 0
      ? 'bg-[var(--kg-surface-muted,var(--kg-field-hover))]'
      : 'bg-[var(--kg-surface)]')

  return (
    <TableRow className={tone}>
      <td colSpan={colSpan} className="p-0">
        <button
          type="button"
          className="flex w-full items-center gap-2 py-2 pr-4 text-left hover:bg-[var(--kg-surface-hover)]"
          style={{ paddingLeft: indent }}
          aria-expanded={open}
          onClick={onToggle}
        >
          <ChevronRight
            className={cn(
              'h-4 w-4 shrink-0 text-[var(--kg-text-muted)] transition-transform',
              open && 'rotate-90',
            )}
            aria-hidden
          />
          <span className="text-xs font-medium text-[var(--kg-text-muted)]">{fieldLabel}</span>
          <span className="font-medium text-[var(--kg-text)]">{value}</span>
          <span className="text-xs tabular-nums text-[var(--kg-text-muted)]">{count}</span>
        </button>
      </td>
    </TableRow>
  )
}

export type TableEmptyStateProps = {
  title: string
  hint?: string
  className?: string
}

export function TableEmptyState(props: TableEmptyStateProps) {
  return <EmptyState variant="dashed" {...props} />
}

export function TableLoadingState({ className }: { className?: string }) {
  return (
    <div
      className={cn('flex items-center justify-center py-8', className)}
      role="status"
      aria-label="Loading"
    >
      <Progress indeterminate className="w-48 max-w-full" />
    </div>
  )
}

export function tableInteractiveRowProps(
  onActivate: (e: React.MouseEvent<HTMLTableRowElement>) => void,
): Pick<TableRowProps, 'interactive' | 'onClick' | 'onAuxClick'> {
  return {
    interactive: true,
    onClick: (e) => {
      const target = e.target as HTMLElement
      if (target.closest('button, a, input, select, textarea, [role="button"]')) return
      onActivate(e)
    },
    onAuxClick: (e) => {
      const target = e.target as HTMLElement
      if (target.closest('button, a, input, select, textarea, [role="button"]')) return
      onActivate(e)
    },
  }
}