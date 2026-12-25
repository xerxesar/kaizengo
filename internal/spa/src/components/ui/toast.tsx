import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type ToastVariant = 'success' | 'info' | 'warning' | 'danger'

type ToastEventDetail = { message: string; variant?: ToastVariant }

type ToastItem = {
  id: number
  message: string
  variant: ToastVariant
}

export const TOAST_EVENT = 'kaizengo:toast'
const TOAST_DURATION_MS = 3500
const MAX_VISIBLE_TOASTS = 3
let toastSequence = 0

/** Fire a transient notification picked up by `<ToastHost />`. */
export function showToast(message: string, variant: ToastVariant = 'success') {
  const text = message.trim()
  if (!text) return
  window.dispatchEvent(
    new CustomEvent<ToastEventDetail>(TOAST_EVENT, {
      detail: { message: text, variant },
    }),
  )
}

const variantClasses: Record<ToastVariant, string> = {
  success: 'border-[var(--kg-success-border)] bg-[var(--kg-success-bg)] text-[var(--kg-success)]',
  info: 'border-[var(--kg-info-border)] bg-[var(--kg-info-bg)] text-[var(--kg-info)]',
  warning: 'border-[var(--kg-warning-border)] bg-[var(--kg-warning-bg)] text-[var(--kg-warning)]',
  danger: 'border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] text-[var(--kg-danger)]',
}

function ToastIcon({ variant }: { variant: ToastVariant }) {
  if (variant === 'success') return <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
  if (variant === 'danger' || variant === 'warning') {
    return <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
  }
  return <Info className="h-4 w-4 shrink-0" aria-hidden />
}

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(item.id), TOAST_DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [item.id, onDismiss])

  return (
    <div
      className={cn(
        'pointer-events-auto flex items-start gap-2 rounded-[var(--kg-radius)] border px-3 py-2 text-sm shadow-[var(--kg-shadow-lg)]',
        variantClasses[item.variant],
      )}
    >
      <span className="mt-0.5">
        <ToastIcon variant={item.variant} />
      </span>
      <span className="min-w-0 flex-1 break-words text-[var(--kg-text)]">{item.message}</span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-6 w-6 shrink-0 p-0 text-current"
        aria-label="Dismiss"
        onClick={() => onDismiss(item.id)}
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </Button>
    </div>
  )
}

/** Shell-level toast region; listens for `showToast()` events. */
export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([])

  useEffect(() => {
    function onToast(event: Event) {
      const detail = (event as CustomEvent<ToastEventDetail>).detail
      if (!detail?.message?.trim()) return
      toastSequence += 1
      const item: ToastItem = {
        id: toastSequence,
        message: detail.message.trim(),
        variant: detail.variant ?? 'success',
      }
      setItems((prev) => [...prev.slice(-(MAX_VISIBLE_TOASTS - 1)), item])
    }
    window.addEventListener(TOAST_EVENT, onToast)
    return () => window.removeEventListener(TOAST_EVENT, onToast)
  }, [])

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  if (!items.length) return null

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed end-4 top-4 z-[9500] flex w-full max-w-sm flex-col gap-2"
    >
      {items.map((item) => (
        <ToastCard key={item.id} item={item} onDismiss={dismiss} />
      ))}
    </div>
  )
}
