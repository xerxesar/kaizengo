import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { KEYMAP_ID_ATTR } from '@/lib/keymap/types'
import { cn } from '@/lib/utils'
import type { RecordNav } from './k-screen-record'

export type KRecordPagerProps = {
  nav: RecordNav | null
  onNavigate: (id: string) => void
  className?: string
}

/** Compact `< 3 / 42 >` record navigator for forms opened from a collection. */
export function KRecordPager({ nav, onNavigate, className }: KRecordPagerProps) {
  if (!nav || nav.total <= 1) return null
  const i18n = getI18n()
  const prevLabel = translateOr(i18n.t, ['k.form.prev_record'], 'Previous record')
  const nextLabel = translateOr(i18n.t, ['k.form.next_record'], 'Next record')

  return (
    <div className={cn('inline-flex shrink-0 items-center gap-0.5', className)}>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 w-7 p-0"
        disabled={!nav.prevId}
        aria-label={prevLabel}
        title={prevLabel}
        {...{ [KEYMAP_ID_ATTR]: 'k-record-prev' }}
        onClick={() => {
          if (nav.prevId) onNavigate(nav.prevId)
        }}
      >
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
      </Button>
      <span
        className="min-w-[3.5rem] text-center text-xs tabular-nums text-[var(--kg-text-muted)]"
        aria-live="polite"
      >
        {nav.index + 1} / {nav.total}
      </span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 w-7 p-0"
        disabled={!nav.nextId}
        aria-label={nextLabel}
        title={nextLabel}
        {...{ [KEYMAP_ID_ATTR]: 'k-record-next' }}
        onClick={() => {
          if (nav.nextId) onNavigate(nav.nextId)
        }}
      >
        <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
      </Button>
    </div>
  )
}
