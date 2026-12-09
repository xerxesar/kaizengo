import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type PaginationBarProps = {
  summary: ReactNode
  className?: string
  children: ReactNode
}

export function PaginationBar({ summary, className, children }: PaginationBarProps) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border border-[var(--kg-border)] bg-[var(--kg-surface)] px-3 py-2',
        className,
      )}
      role="navigation"
      aria-label="Pagination"
    >
      <p className="text-xs tabular-nums text-[var(--kg-text-muted)]">{summary}</p>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}