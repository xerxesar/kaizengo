import { X } from 'lucide-react'
import { cn, menubarLinkClass } from '@/lib'

export type ClosableTab = {
  key: string
  label: string
}

type Props = {
  tabs: ClosableTab[]
  activeKey: string | null
  onSelect: (key: string) => void
  onClose: (key: string) => void
}

/** Document-style tabs with close buttons; apps compose these in bespoke editors. */
export function ClosableTabBar({ tabs, activeKey, onSelect, onClose }: Props) {
  if (!tabs.length) return null
  return (
    <div
      className="flex min-h-9 min-w-0 shrink-0 border-b border-[var(--kg-border)] bg-[var(--kg-surface)]"
      role="tablist"
    >
      <div className="flex min-w-0 flex-1 overflow-x-auto">
        {tabs.map((tab) => {
          const active = tab.key === activeKey
          return (
            <div
              key={tab.key}
              className={cn(
                'group inline-flex max-w-[14rem] shrink-0 items-stretch border-r border-[var(--kg-border)]',
                active && 'bg-[var(--kg-surface-muted)]',
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className={cn(
                  menubarLinkClass,
                  'h-9 max-w-full min-w-0 truncate border-b-0 px-3',
                  active && 'border-[var(--kg-tab-indicator)] font-semibold text-[var(--kg-text)]',
                )}
                title={tab.label}
                onClick={() => onSelect(tab.key)}
              >
                {tab.label}
              </button>
              <button
                type="button"
                className="inline-flex w-7 shrink-0 items-center justify-center text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]"
                aria-label="Close tab"
                onClick={(e) => {
                  e.stopPropagation()
                  onClose(tab.key)
                }}
              >
                <X size={14} />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}