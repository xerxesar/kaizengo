import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type EmptyStateProps = {
  title: string
  hint?: string
  className?: string
  children?: ReactNode
  variant?: 'dashed' | 'plain'
}

export function EmptyState({ title, hint, className, children, variant = 'dashed' }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-[var(--kg-radius-lg)] bg-[var(--kg-surface)] px-6 py-12 text-center',
        variant === 'dashed' && 'border border-dashed border-[var(--kg-border)]',
        variant === 'plain' && 'border border-[var(--kg-border)]',
        className,
      )}
    >
      <p className="text-sm font-medium text-[var(--kg-text)]">{title}</p>
      {hint ? <p className="mt-1 text-sm text-[var(--kg-text-muted)]">{hint}</p> : null}
      {children}
    </div>
  )
}