import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type BulkActionBarProps = {
  /** Number of selected records. */
  count: number
  /** Selection summary (localized). */
  label: ReactNode
  onClear: () => void
  clearLabel?: string
  children?: ReactNode
  className?: string
}

/** Floating action bar shown when a table/collection has selected rows. */
export function BulkActionBar({
  count,
  label,
  onClear,
  clearLabel,
  children,
  className,
}: BulkActionBarProps) {
  if (count <= 0) return null

  return (
    <div
      role="region"
      aria-label={typeof label === 'string' ? label : 'Bulk actions'}
      className={cn(
        'fixed bottom-5 left-1/2 z-[80] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-elevated)] px-3 py-2 shadow-[var(--kg-shadow-lg)]',
        className,
      )}
    >
      <span className="shrink-0 text-sm font-medium text-[var(--kg-text)]">{label}</span>
      {children ? <div className="flex flex-wrap items-center gap-1.5">{children}</div> : null}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-8 w-8 shrink-0 p-0"
        aria-label={clearLabel ?? 'Clear selection'}
        onClick={onClear}
      >
        <X className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  )
}
