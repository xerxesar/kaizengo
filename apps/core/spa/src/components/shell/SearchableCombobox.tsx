import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export type ComboboxOption = {
  value: string
  label: string
}

type Props = {
  options: ComboboxOption[]
  value?: string
  onChange?: (value: string) => void
  placeholder?: string
  className?: string
  disabled?: boolean
  /** Keep typed text when it is not in the option list (e.g. $.input paths). */
  allowCustom?: boolean
}

export function SearchableCombobox({
  options,
  value = '',
  onChange,
  placeholder = 'Search…',
  className,
  disabled,
  allowCustom,
}: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLDivElement>(null)
  const [menuRect, setMenuRect] = useState<{ top: number; left: number; width: number } | null>(null)

  const selected = options.find((o) => o.value === value)
  const displayValue = selected?.label ?? (value.trim() ? value : '')
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q),
    )
  }, [options, query])

  useLayoutEffect(() => {
    if (!open || !anchorRef.current) {
      setMenuRect(null)
      return
    }
    function place() {
      const el = anchorRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      setMenuRect({ top: r.bottom + 4, left: r.left, width: r.width })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  const menu =
    open && menuRect
      ? createPortal(
          <div
            className="max-h-64 overflow-auto rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-elevated)] shadow-[var(--kg-shadow-lg)]"
            style={{
              position: 'fixed',
              top: menuRect.top,
              left: menuRect.left,
              width: menuRect.width,
              zIndex: 9999,
            }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-sm text-[var(--kg-text-muted)]">No matches</div>
            ) : (
              filtered.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={cn(
                    'flex w-full px-3 py-2 text-left text-sm hover:bg-[var(--kg-surface-hover)]',
                    opt.value === value && 'bg-[var(--kg-field)] font-medium',
                  )}
                  onClick={() => {
                    onChange?.(opt.value)
                    setOpen(false)
                    setQuery('')
                  }}
                >
                  {opt.label}
                </button>
              ))
            )}
          </div>,
          document.body,
        )
      : null

  return (
    <div ref={anchorRef} className={cn('relative', className)}>
      <Input
        disabled={disabled}
        value={open ? query : displayValue}
        placeholder={placeholder}
        onFocus={() => {
          setOpen(true)
          setQuery(displayValue)
        }}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onBlur={() => {
          window.setTimeout(() => {
            if (allowCustom && query.trim()) {
              onChange?.(query.trim())
            }
            setOpen(false)
          }, 150)
        }}
      />
      {menu}
    </div>
  )
}