import type { MouseEvent, ReactNode } from 'react'
import { DataTable as UiDataTable } from '@/components/ui/data-table'
import type { DataTableColumn } from '@/components/ui/data-table'
import type { Column } from '@/lib/types'
import { cn } from '@/lib/utils'

export function Card({
  title,
  actions,
  className,
  children,
}: {
  title?: string
  actions?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <section className={cn('rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] shadow-[var(--kg-shadow-sm)] mb-4', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-[var(--kg-border)] px-5 py-4">
          {title ? <h3 className="text-sm font-semibold text-[var(--kg-text)]">{title}</h3> : <span />}
          {actions}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  )
}

export function Toolbar({
  start,
  end,
  children,
}: {
  start?: ReactNode
  end?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">{start ?? children}</div>
      {end ? <div className="flex flex-wrap items-center gap-2">{end}</div> : null}
    </div>
  )
}

export { StatCard } from '@/components/ui/stat-card'

export function FormActions({ children }: { children?: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3 pt-2">{children}</div>
}

export function FormSection({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-semibold text-[var(--kg-text)]">{title}</h3>
        {description ? <p className="text-sm text-[var(--kg-text-muted)]">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

export function DataTable<T extends Record<string, unknown>>(props: {
  columns: Column<T>[]
  rows: T[]
  keyField?: string
  keyOf?: (row: T) => string
  loading?: boolean
  emptyMessage?: string
  onRowClick?: (row: T, event?: MouseEvent) => void
  rowClassName?: (row: T) => string | undefined
  actions?: (row: T) => ReactNode
  className?: string
}) {
  return (
    <UiDataTable
      {...props}
      columns={props.columns as DataTableColumn<T>[]}
    />
  )
}
