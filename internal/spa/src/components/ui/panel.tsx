import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type PanePosition = 'left' | 'right'

/** Elevated section shell (forms, collections, and side panes). */
export function Panel({
  className,
  children,
  position,
}: {
  className?: string
  children: ReactNode
  /** Optional side-pane position; layout containers can align around it. */
  position?: PanePosition
}) {
  return (
    <section
      data-pane-position={position}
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