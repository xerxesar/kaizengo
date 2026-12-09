import type { MouseEvent, ReactNode } from 'react'
import { StatCard, StatCardLink } from '@/components/ui/stat-card'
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

/** Compact count card with optional SPA link navigation. */
export function KStat(props: KStatProps) {
  if (props.href) {
    return (
      <StatCardLink
        href={props.href}
        label={props.label}
        value={props.value}
        hint={props.hint}
        className={cn('min-w-[10rem] flex-1', props.className)}
        onNavigateClick={(event) => {
          props.onClick?.(event)
          if (!event.defaultPrevented) onSpaLinkClick(event)
        }}
      />
    )
  }
  return (
    <StatCard
      label={props.label}
      value={props.value}
      hint={props.hint}
      accent="start-primary"
      className={cn('min-w-[10rem] flex-1', props.className)}
      onClick={props.onClick}
    />
  )
}