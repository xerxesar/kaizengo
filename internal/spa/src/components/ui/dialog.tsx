import * as React from 'react'
import { cn } from '@/lib/utils'

type DialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  children?: React.ReactNode
  /** Panel width/layout (default `max-w-lg`). */
  className?: string
}

const dialogEscapeStack: Array<() => void> = []

export function Dialog({ open, onOpenChange, children, className }: DialogProps) {
  React.useEffect(() => {
    if (!open) return
    const close = () => onOpenChange(false)
    dialogEscapeStack.push(close)
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (dialogEscapeStack[dialogEscapeStack.length - 1] !== close) return
      const target = event.target
      if (
        target instanceof Element &&
        target.closest('[data-radix-select-content], [data-radix-dropdown-menu-content], [role="listbox"]')
      ) {
        return
      }
      event.preventDefault()
      onOpenChange(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      const i = dialogEscapeStack.lastIndexOf(close)
      if (i >= 0) dialogEscapeStack.splice(i, 1)
    }
  }, [open, onOpenChange])

  if (!open) return null
  return (
    <div className="kg-dialog-root fixed inset-0 z-[9000] flex items-center justify-center p-4">
      <button
        type="button"
        className="absolute inset-0 bg-black/50"
        aria-label="Close"
        onClick={() => onOpenChange(false)}
      />
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          'kg-dialog-panel relative z-[9001] flex max-h-[min(90vh,40rem)] w-full max-w-lg flex-col overflow-hidden rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] shadow-[var(--kg-shadow-lg)] outline-none',
          className,
        )}
      >
        {children}
      </div>
    </div>
  )
}

export function DialogContent({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('flex max-h-[90vh] w-full flex-col overflow-auto', className)} {...props}>
      {children}
    </div>
  )
}

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('shrink-0 border-b border-[var(--kg-border)] px-5 py-3', className)}
      {...props}
    />
  )
}

export function DialogTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('text-base font-semibold text-[var(--kg-text)]', className)} {...props} />
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'kg-dialog-footer flex flex-wrap items-center justify-end gap-2 border-t border-[var(--kg-border)] px-5 py-4 sm:gap-3',
        className,
      )}
      {...props}
    />
  )
}
