import { Fragment, type ReactNode } from 'react'
import { EmptyState } from '@/components/ui/empty-state'
import { cn } from '@/lib/utils'

export type KanbanColumnDef = {
  id: string
  label: string
}

export type KanbanBoardProps<T> = {
  columns: KanbanColumnDef[]
  renderColumn: (column: KanbanColumnDef) => ReactNode
  emptyMessage?: string
  className?: string
  isEmpty?: boolean
}

export function KanbanBoard<T>({
  columns,
  renderColumn,
  emptyMessage,
  className,
  isEmpty,
}: KanbanBoardProps<T>) {
  if (isEmpty) {
    return (
      <EmptyState
        title={emptyMessage ?? 'No records found'}
        className={className}
        variant="dashed"
      />
    )
  }

  return (
    <div
      className={cn(
        'kg-kanban-board grid max-w-[fit-content] min-w-0 snap-x snap-mandatory auto-cols-[minmax(15rem,82vw)] grid-flow-col gap-4 overflow-x-auto pb-2 sm:auto-cols-[minmax(16rem,1fr)]',
        className,
      )}
    >
      {columns.map((col) => (
        <Fragment key={col.id}>{renderColumn(col)}</Fragment>
      ))}
    </div>
  )
}

export function KanbanColumn({
  title,
  count,
  children,
  className,
}: {
  title: string
  count?: number
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        'flex min-h-[12rem] w-full snap-start flex-col overflow-hidden rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted,var(--kg-field-hover))]',
        className,
      )}
    >
      <header className="flex items-center justify-between gap-2 border-b border-[var(--kg-border)] px-4 py-3">
        <h3 className="text-sm font-semibold text-[var(--kg-text)]">{title}</h3>
        {count != null ? (
          <span className="text-xs tabular-nums text-[var(--kg-text-muted)]">{count}</span>
        ) : null}
      </header>
      {children}
    </section>
  )
}

export function KanbanCardGrid({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'grid flex-1 auto-rows-auto grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] content-start gap-3 p-3',
        className,
      )}
    >
      {children}
    </div>
  )
}

export type KanbanCardProps = {
  selected?: boolean
  interactive?: boolean
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void
  onAuxClick?: (e: React.MouseEvent<HTMLDivElement>) => void
  children: ReactNode
  className?: string
  'data-kanban-card'?: string
}

export function KanbanCard({
  selected,
  interactive,
  onClick,
  onAuxClick,
  children,
  className,
  'data-kanban-card': dataKey,
}: KanbanCardProps) {
  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      data-kanban-card={dataKey}
      className={cn(
        'h-full min-h-0 min-w-0 overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-2.5 shadow-sm [&_:is(h1,h2,h3,h4,h5,h6)]:truncate [&_p]:line-clamp-2',
        interactive &&
          'cursor-pointer transition-colors hover:border-[var(--kg-border-strong)] hover:bg-[var(--kg-surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--kg-primary)]',
        selected && 'border-[var(--kg-primary)] bg-[var(--kg-primary-subtle)]',
        className,
      )}
      onClick={onClick}
      onAuxClick={onAuxClick}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onClick?.(e as unknown as React.MouseEvent<HTMLDivElement>)
              }
            }
          : undefined
      }
    >
      <div className="h-full min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

export function KanbanSubGroup({
  title,
  count,
  children,
}: {
  title: string
  count: number
  children: ReactNode
}) {
  return (
    <div className="rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)]/60 p-2">
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">{title}</h4>
        <span className="text-xxs tabular-nums text-[var(--kg-text-muted)]">{count}</span>
      </div>
      <KanbanCardGrid>{children}</KanbanCardGrid>
    </div>
  )
}