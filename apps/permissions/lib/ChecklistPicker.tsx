import { useMemo, useState } from 'react'
import { Input } from '@/components/ui/input'

export type PickerOption = { value: string; label: string }

/** In-flow checkbox list. Stays inside dialogs that clip popovers. */
export function ChecklistPicker({
  options,
  value,
  onChange,
  placeholder,
  emptyLabel,
}: {
  options: PickerOption[]
  value: string[]
  onChange: (value: string[]) => void
  placeholder: string
  emptyLabel: string
}) {
  const [query, setQuery] = useState('')
  const selected = new Set(value)
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (option) => option.label.toLowerCase().includes(q) || option.value.toLowerCase().includes(q),
    )
  }, [options, query])

  function toggle(id: string) {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onChange([...next])
  }

  return (
    <div>
      <Input value={query} placeholder={placeholder} onChange={(event) => setQuery(event.target.value)} />
      <div className="mt-2 max-h-48 overflow-auto border border-[var(--kg-border)]">
        {filtered.length === 0 ? (
          <p className="m-0 px-3 py-2 text-sm text-[var(--kg-text-muted)]">{emptyLabel}</p>
        ) : (
          filtered.map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-[var(--kg-surface-hover)]"
            >
              <input type="checkbox" checked={selected.has(option.value)} onChange={() => toggle(option.value)} />
              <span className="min-w-0">{option.label}</span>
            </label>
          ))
        )}
      </div>
    </div>
  )
}
