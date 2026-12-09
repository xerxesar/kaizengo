import type { MouseEvent, ReactNode } from 'react'
import { onSpaLinkClick } from '@/lib/menu-route'
import { cn } from '@/lib/utils'

export type KStatProps = {
  label: string
  value: ReactNode
  hint?: string
  href?: string
  onClick?: (event: MouseEvent) => void
  className?: string
}

/** Compact count card. Renders a link when href or onClick is set. */
export function KStat(props: KStatProps) {
  const body = (
    <>
      <span className="text-xs font-medium uppercase tracking-wide text-[var(--kg-text-muted)]">
        {props.label}
      </span>
      <span className="mt-1 block text-2xl font-semibold tabular-nums text-[var(--kg-text)]">
        {props.value}
      </span>
      {props.hint ? (
        <span className="mt-1 block text-sm text-[var(--kg-text-secondary)]">{props.hint}</span>
      ) : null}
    </>
  )
  const className = cn(
    'block min-w-[10rem] flex-1 rounded-[var(--kg-radius)] border border-[var(--kg-border)] border-s-[3px] border-s-[var(--kg-primary)] bg-[var(--kg-surface)] px-4 py-3 text-left shadow-[var(--kg-shadow-sm)]',
    (props.href || props.onClick) && 'no-underline hover:bg-[var(--kg-surface-hover)]',
    props.className,
  )
  if (props.href) {
    return (
      <a
        href={props.href}
        className={className}
        onClick={(event) => {
          props.onClick?.(event)
          if (!event.defaultPrevented) onSpaLinkClick(event)
        }}
      >
        {body}
      </a>
    )
  }
  if (props.onClick) {
    return (
      <button type="button" className={className} onClick={props.onClick}>
        {body}
      </button>
    )
  }
  return <div className={className}>{body}</div>
}
