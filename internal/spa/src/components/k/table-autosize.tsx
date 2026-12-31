import { useCallback, useState } from 'react'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'

export const AUTO_SIZE_MODES = ['header', 'data', 'default'] as const
export type AutoSizeMode = (typeof AUTO_SIZE_MODES)[number]

export type AutoSizeRequest = {
  id: number
  mode: AutoSizeMode
}

let requestSequence = 0

function autoSizeLabel(mode: AutoSizeMode): string {
  const i18n = getI18n()
  switch (mode) {
    case 'header':
      return translateOr(
        i18n.t,
        ['k.table.autosize.header'],
        'Auto-size columns: fit to header and data',
      )
    case 'data':
      return translateOr(i18n.t, ['k.table.autosize.data'], 'Auto-size columns: fit to data only')
    default:
      return translateOr(
        i18n.t,
        ['k.table.autosize.default'],
        'Auto-size columns: restore default widths',
      )
  }
}

export function autoSizeActionLabel(mode: AutoSizeMode): string {
  return autoSizeLabel(mode)
}

export function autoSizeButtonLabel(): string {
  return translateOr(getI18n().t, ['k.table.autosize'], 'Auto size')
}

/** Cycles the three one-time column auto-size modes; manual resizing resets the cycle. */
export function useColumnAutoSize() {
  const [step, setStep] = useState(0)
  const [request, setRequest] = useState<AutoSizeRequest | null>(null)
  const nextMode = AUTO_SIZE_MODES[step] ?? AUTO_SIZE_MODES[0]

  const trigger = useCallback(() => {
    const mode = AUTO_SIZE_MODES[step] ?? AUTO_SIZE_MODES[0]
    requestSequence += 1
    setRequest({ id: requestSequence, mode })
    setStep((step + 1) % AUTO_SIZE_MODES.length)
  }, [step])

  const reset = useCallback(() => setStep(0), [])
  const clear = useCallback(() => setRequest(null), [])

  return { nextMode, request, trigger, reset, clear }
}
