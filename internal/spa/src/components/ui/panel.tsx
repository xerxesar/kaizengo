import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Elevated section shell (forms, collections). */
export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] shadow-[var(--kg-shadow-sm)] mb-4',
        className,
      )}
    >
      {children}
    </section>
  )
}

export function PanelHeader({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <header
      className={cn(
        'flex min-h-10 flex-wrap items-center gap-1.5 border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)] px-3 py-1.5',
        className,
      )}
    >
      {children}
    </header>
  )
}

export function PanelBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('flex min-w-0 flex-col gap-2 p-3', className)}>{children}</div>
}