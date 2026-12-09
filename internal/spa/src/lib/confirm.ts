import { t } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'

export type ConfirmRequest = {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
}

const REQUEST = 'kg:confirm-request'
const RESULT = 'kg:confirm-result'

export function requestConfirm(req: ConfirmRequest): Promise<boolean> {
  return new Promise((resolve) => {
    function onResult(event: Event) {
      const detail = (event as CustomEvent<{ accepted: boolean }>).detail
      window.removeEventListener(RESULT, onResult)
      resolve(Boolean(detail?.accepted))
    }
    window.addEventListener(RESULT, onResult)
    window.dispatchEvent(new CustomEvent(REQUEST, { detail: req }))
  })
}

/** Platform delete confirmation (modal). Resolves true when the user confirms. */
export function confirmDelete(subject?: string): Promise<boolean> {
  const title = translateOr(t, ['k.confirm.delete_title'], 'Delete record?')
  const message = subject?.trim()
    ? translateOr(
        t,
        ['k.confirm.delete_named'],
        `Delete “${subject.trim()}”? This cannot be undone.`,
      ).replace('{name}', subject.trim())
    : translateOr(t, ['k.confirm.delete_message'], 'This cannot be undone.')
  const confirmLabel = translateOr(t, ['k.confirm.delete_confirm'], 'Delete')
  const cancelLabel = translateOr(t, ['k.form.cancel'], 'Cancel')
  return requestConfirm({ title, message, confirmLabel, cancelLabel, destructive: true })
}