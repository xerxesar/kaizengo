import type { ReactNode } from 'react'

export function Hint({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <span className="group/hint relative inline-flex align-middle">
      <span
        tabIndex={0}
        className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] text-[10px] font-bold leading-none text-[var(--kg-text-muted)]"
        aria-label={text}
      >
        ?
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-[100] mb-1 hidden w-56 -translate-x-1/2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] px-2 py-1.5 text-[11px] font-normal leading-snug text-[var(--kg-text)] shadow-md group-focus-within/hint:block group-hover/hint:block"
      >
        {children ?? text}
      </span>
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