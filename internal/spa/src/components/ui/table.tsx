import {
  forwardRef,
  useRef,
  type HTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
} from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from 'lucide-react'
import { Progress } from '@/components/ui/progress'
import { EmptyState } from '@/components/ui/empty-state'
import { cn } from '@/lib/utils'

const MIN_COLUMN_WIDTH_PX = 64
const KEYBOARD_RESIZE_STEP_PX = 16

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
        'relative overflow-hidden rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] shadow-[var(--kg-shadow-sm,0_1px_2px_rgba(16,18,28,0.04))]',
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
  return (
    <div
      className={cn('overflow-x-auto overscroll-x-contain [scrollbar-width:thin]', className)}
      {...props}
    />
  )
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
        'group border-b border-[var(--kg-border)] bg-[var(--kg-surface)] transition-colors last:border-b-0',
        'hover:bg-[var(--kg-surface-hover)]',
        interactive && 'cursor-pointer',
        selected &&
          'bg-[var(--kg-primary-subtle)] hover:bg-[var(--kg-primary-subtle)]',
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
  /** Text alignment for the header and its sort control. */
  align?: 'left' | 'center' | 'right'
  /** Column sort state. */
  sortable?: boolean
  sortDirection?: 'asc' | 'desc'
  /** 1-based index when multiple columns are sorted. */
  sortIndex?: number
  onSort?: (options: { additive: boolean }) => void
  /** Show a drag/keyboard resize handle at the inline end. */
  resizable?: boolean
  onResize?: (widthPx: number) => void
  onResetWidth?: () => void
  minWidth?: number
  resizeLabel?: string
}

export const TableHead = forwardRef<HTMLTableCellElement, TableHeadProps>(
  (
    {
      className,
      density = 'default',
      sticky,
      muted,
      align,
      sortable,
      sortDirection,
      sortIndex,
      onSort,
      resizable,
      onResize,
      onResetWidth,
      minWidth = MIN_COLUMN_WIDTH_PX,
      resizeLabel,
      children,
      style,
      ...props
    },
    ref,
  ) => {
    const localRef = useRef<HTMLTableCellElement | null>(null)
    const resize = useRef<{ startX: number; startWidth: number; rtl: boolean } | null>(null)

    function assignRef(node: HTMLTableCellElement | null) {
      localRef.current = node
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    }

    function stepWidth(delta: number) {
      const rect = localRef.current?.getBoundingClientRect()
      if (!rect || !onResize) return
      const rtl = getComputedStyle(localRef.current!).direction === 'rtl'
      const base = rect.width
      const next = Math.max(minWidth, Math.round(base + (rtl ? -delta : delta)))
      onResize(next)
    }

    function endResize(e?: PointerEvent<HTMLButtonElement>) {
      if (!resize.current) return
      resize.current = null
      document.documentElement.classList.remove('kg-col-resizing')
      if (!e) return
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }

    function onPointerDown(e: PointerEvent<HTMLButtonElement>) {
      if (!onResize) return
      const rect = localRef.current?.getBoundingClientRect()
      if (!rect) return
      e.preventDefault()
      e.stopPropagation()
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      resize.current = {
        startX: e.clientX,
        startWidth: rect.width,
        rtl: getComputedStyle(localRef.current!).direction === 'rtl',
      }
      document.documentElement.classList.add('kg-col-resizing')
    }

    function onPointerMove(e: PointerEvent<HTMLButtonElement>) {
      const state = resize.current
      if (!state || !onResize) return
      const delta = state.rtl ? state.startX - e.clientX : e.clientX - state.startX
      const next = Math.max(minWidth, Math.round(state.startWidth + delta))
      // Update the column immediately so the handle tracks the pointer without React lag.
      if (localRef.current) {
        localRef.current.style.width = `${next}px`
        localRef.current.style.minWidth = `${next}px`
        localRef.current.style.maxWidth = `${next}px`
      }
      onResize(next)
    }

    function onHandleKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      e.stopPropagation()
      stepWidth(e.key === 'ArrowRight' ? KEYBOARD_RESIZE_STEP_PX : -KEYBOARD_RESIZE_STEP_PX)
    }

    const ariaSort = sortable
      ? sortDirection === 'asc'
        ? 'ascending'
        : sortDirection === 'desc'
          ? 'descending'
          : 'none'
      : undefined

    const justify =
      align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start'
    const title = typeof children === 'string' ? children : undefined

    return (
      <th
        ref={assignRef}
        aria-sort={ariaSort}
        className={cn(
          'group/th px-3 text-start text-xs font-semibold',
          tableHeadPadding(density),
          sticky && 'sticky top-0 z-[2] bg-[var(--kg-surface-muted)]',
          !sticky && resizable && 'relative',
          sticky && resizable && 'sticky top-0 z-[2]',
          muted !== false && 'text-[var(--kg-text-muted)]',
          className,
        )}
        style={align ? { textAlign: align, ...style } : style}
        {...props}
      >
        {sortable && onSort ? (
          <button
            type="button"
            title={title}
            className={cn(
              'inline-flex w-full min-w-0 items-center gap-1.5 rounded-[var(--kg-radius-sm)] text-start font-semibold text-[var(--kg-text-secondary)] transition-colors hover:text-[var(--kg-text)]',
              justify,
            )}
            onClick={(e) => onSort({ additive: e.shiftKey })}
          >
            <span className="min-w-0 truncate">{children}</span>
            {sortDirection ? (
              sortDirection === 'asc' ? (
                <ArrowUp className="size-3.5 shrink-0 text-[var(--kg-primary)]" aria-hidden />
              ) : (
                <ArrowDown className="size-3.5 shrink-0 text-[var(--kg-primary)]" aria-hidden />
              )
            ) : (
              <ArrowUpDown className="size-3.5 shrink-0 opacity-35 transition-opacity group-hover/th:opacity-70" aria-hidden />
            )}
            {sortIndex != null && sortIndex >= 0 ? (
              <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-[var(--kg-surface-hover)] text-[10px] font-semibold tabular-nums text-[var(--kg-text-secondary)]">
                {sortIndex + 1}
              </span>
            ) : null}
          </button>
        ) : (
          children
        )}
        {resizable && onResize ? (
          <button
            type="button"
            aria-label={resizeLabel ?? 'Resize column'}
            className="kg-col-resize-handle absolute inset-y-0 end-[-4px] z-10 w-2 cursor-col-resize touch-none select-none border-0 bg-transparent p-0 hover:bg-[var(--kg-primary)]/40 focus-visible:bg-[var(--kg-primary)]/40"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endResize}
            onPointerCancel={endResize}
            onLostPointerCapture={() => endResize()}
            onDoubleClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              onResetWidth?.()
            }}
            onKeyDown={onHandleKeyDown}
          />
        ) : null}
      </th>
    )
  },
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
        'overflow-hidden px-3 align-middle text-[var(--kg-text)]',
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
      align="center"
      className={cn(
        'kg-table-actions-col sticky end-0 z-[3] bg-[var(--kg-surface-muted,var(--kg-field-hover))] text-center',
        className,
      )}
      {...props}
    >
      {children}
    </TableHead>
  ),
)
TableActionsHead.displayName = 'TableActionsHead'

export const TableActionsCell = forwardRef<HTMLTableCellElement, TableCellProps>(
  ({ className, density = 'default', children, ...props }, ref) => (
    <TableCell
      ref={ref}
      className={cn(
        'kg-table-actions sticky end-0 z-[1] overflow-visible bg-inherit px-3 text-end',
        className,
      )}
      density={density}
      {...props}
    >
      <div className="flex min-w-0 items-center justify-end gap-1">{children}</div>
    </TableCell>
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
          className="flex w-full items-center gap-2 pe-4 py-2.5 text-start transition-colors hover:bg-[var(--kg-surface-hover)] focus-visible:bg-[var(--kg-surface-hover)] focus-visible:outline-none"
          style={{ paddingInlineStart: indent }}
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
          <span className="text-[11px] font-semibold text-[var(--kg-text-muted)]">
            {fieldLabel}
          </span>
          <span className="min-w-0 truncate text-sm font-semibold text-[var(--kg-text)]">
            {value}
          </span>
          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-[var(--kg-border-subtle,var(--kg-border))] bg-[var(--kg-surface)] px-1.5 text-[11px] font-medium tabular-nums text-[var(--kg-text-muted)]">
            {count}
          </span>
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

export type TableSkeletonRowsProps = {
  columns?: number
  rows?: number
  className?: string
  ariaLabel?: string
}

/** Layout-preserving placeholder while the first page of rows loads. */
export function TableSkeletonRows({
  columns = 4,
  rows = 6,
  className,
  ariaLabel,
}: TableSkeletonRowsProps) {
  const cols = Math.max(1, columns)
  const count = Math.max(1, rows)
  return (
    <TableContainer className={className}>
      <div className="animate-pulse" role="status" aria-label={ariaLabel ?? 'Loading records'}>
        <div className="flex gap-4 border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)] px-4 py-2.5">
          {Array.from({ length: cols }).map((_, i) => (
            <div key={i} className="h-3 flex-1 rounded bg-[var(--kg-border)]" />
          ))}
        </div>
        {Array.from({ length: count }).map((_, r) => (
          <div key={r} className="flex gap-4 border-b border-[var(--kg-border)] px-4 py-3 last:border-b-0">
            {Array.from({ length: cols }).map((_, c) => (
              <div
                key={c}
                className={cn(
                  'h-3 flex-1 rounded bg-[var(--kg-surface-muted)]',
                  c === 0 && 'max-w-[28%]',
                )}
              />
            ))}
          </div>
        ))}
      </div>
    </TableContainer>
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