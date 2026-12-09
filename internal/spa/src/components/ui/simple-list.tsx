import type { ReactElement, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function SimpleList({ className, children }: { className?: string; children: ReactNode }) {
  return <ul className={cn('divide-y divide-[var(--kg-border)]', className)}>{children}</ul>
}

export type SimpleListItemProps = {
  selected?: boolean
  interactive?: boolean
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void
  onAuxClick?: (e: React.MouseEvent<HTMLButtonElement>) => void
  children: ReactNode
  className?: string
}

export function SimpleListItemButton({
  selected,
  interactive,
  onClick,
  onAuxClick,
  children,
  className,
}: SimpleListItemProps) {
  return (
    <button
      type="button"
      className={cn(
        'flex w-full flex-col gap-0.5 px-1 py-2.5 text-left',
        interactive && 'hover:bg-[var(--kg-surface-hover)]',
        selected && 'bg-[var(--kg-primary-subtle)]',
        className,
      )}
      onClick={onClick}
      onAuxClick={onAuxClick}
    >
      {children}
    </button>
  )
}

export function SimpleListItem({
  menu,
  children,
}: {
  menu?: ReactElement
  children: ReactElement
}) {
  return <li>{menu ?? children}</li>
}