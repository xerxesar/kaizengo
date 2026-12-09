import type { MouseEvent, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type StatCardProps = {
  label: string
  value: ReactNode
  hint?: string
  icon?: ReactNode
  active?: boolean
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  className?: string
  /** Accent bar on the start edge (home dashboard style). */
  accent?: 'none' | 'start-primary'
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  active,
  onClick,
  className,
  accent = 'none',
}: StatCardProps) {
  const shellClass = cn(
    'rounded-[var(--kg-radius)] border bg-[var(--kg-surface)] text-left shadow-[var(--kg-shadow-sm)]',
    accent === 'start-primary' && 'border-s-[3px] border-s-[var(--kg-primary)]',
    active ? 'border-[var(--kg-primary)]' : 'border-[var(--kg-border)]',
    onClick && 'hover:bg-[var(--kg-surface-hover)]',
    accent === 'start-primary' ? 'px-4 py-3' : 'px-4 py-3',
    className,
  )

  const body = (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p
          className={cn(
            'text-xs font-medium text-[var(--kg-text-muted)]',
            accent === 'start-primary' && 'uppercase tracking-wide',
          )}
        >
          {label}
        </p>
        <p
          className={cn(
            'mt-1 font-semibold tabular-nums text-[var(--kg-text)]',
            accent === 'start-primary' ? 'text-2xl' : 'text-2xl',
          )}
        >
          {value}
        </p>
        {hint ? <p className="mt-1 text-xs text-[var(--kg-text-secondary)]">{hint}</p> : null}
      </div>
      {icon}
    </div>
  )

  if (onClick) {
    return (
      <button type="button" className={shellClass} aria-pressed={active} onClick={onClick}>
        {body}
      </button>
    )
  }
  return <div className={shellClass}>{body}</div>
}

export type StatCardLinkProps = StatCardProps & {
  href: string
  onNavigateClick?: (event: MouseEvent<HTMLAnchorElement>) => void
}

export function StatCardLink({ href, onNavigateClick, ...props }: StatCardLinkProps) {
  const shellClass = cn(
    'block min-w-[10rem] flex-1 rounded-[var(--kg-radius)] border border-[var(--kg-border)] border-s-[3px] border-s-[var(--kg-primary)] bg-[var(--kg-surface)] px-4 py-3 text-left no-underline shadow-[var(--kg-shadow-sm)] hover:bg-[var(--kg-surface-hover)]',
    props.className,
  )
  return (
    <a href={href} className={shellClass} onClick={onNavigateClick}>
      <span className="text-xs font-medium uppercase tracking-wide text-[var(--kg-text-muted)]">
        {props.label}
      </span>
      <span className="mt-1 block text-2xl font-semibold tabular-nums text-[var(--kg-text)]">
        {props.value}
      </span>
      {props.hint ? (
        <span className="mt-1 block text-sm text-[var(--kg-text-secondary)]">{props.hint}</span>
      ) : null}
    </a>
  )
}