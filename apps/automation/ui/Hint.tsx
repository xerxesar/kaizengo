import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'

/** Above modal dialogs (`z-[9001]`) and aligned with portaled overlays. */
const TOOLTIP_Z_CLASS = 'z-[10050]'

function TooltipBubble({
  anchor,
  text,
  children,
}: {
  anchor: HTMLElement
  text: string
  children?: ReactNode
}) {
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' })

  const update = useCallback(() => {
    const rect = anchor.getBoundingClientRect()
    setStyle({
      position: 'fixed',
      top: rect.top - 6,
      left: rect.left + rect.width / 2,
      transform: 'translate(-50%, -100%)',
    })
  }, [anchor])

  useEffect(() => {
    update()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [update])

  return createPortal(
    <span
      role="tooltip"
      className={cn(
        'pointer-events-none w-56 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] px-2 py-1.5 text-[11px] font-normal leading-snug text-[var(--kg-text)] shadow-md',
        TOOLTIP_Z_CLASS,
      )}
      style={style}
    >
      {children ?? text}
    </span>,
    document.body,
  )
}

export function Hint({ text, children }: { text: string; children?: ReactNode }) {
  const anchorRef = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)

  return (
    <span className="relative inline-flex align-middle">
      <span
        ref={anchorRef}
        tabIndex={0}
        className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] text-[10px] font-bold leading-none text-[var(--kg-text-muted)]"
        aria-label={text}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        ?
      </span>
      {open && anchorRef.current ? (
        <TooltipBubble anchor={anchorRef.current} text={text}>
          {children}
        </TooltipBubble>
      ) : null}
    </span>
  )
}

export function LabelWithHint({ label, hint }: { label: string; hint?: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span>{label}</span>
      {hint ? <Hint text={hint} /> : null}
    </span>
  )
}