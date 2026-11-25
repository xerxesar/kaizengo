import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { KEYMAP_ID_ATTR } from '@/lib/keymap/types'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'

type Props = {
  onClick: () => void
  loading?: boolean
  disabled?: boolean
  className?: string
}

export function KDataRefreshButton(props: Props) {
  const i18n = getI18n()
  const label = translateOr(i18n.t, ['k.form.refresh'], 'Refresh')
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn('px-2', props.className)}
      disabled={props.disabled || props.loading}
      aria-label={label}
      title={label}
      onClick={props.onClick}
      {...{ [KEYMAP_ID_ATTR]: 'k-data-refresh' }}
    >
      <RefreshCw className={cn('h-4 w-4', props.loading && 'animate-spin')} />
    </Button>
  )
}
