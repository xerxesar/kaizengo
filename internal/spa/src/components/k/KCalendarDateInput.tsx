import { useState } from 'react'
import { Input } from '@/components/ui/input'
import {
  formatCalendarInputValue,
  formatCalendarValue,
  isBrowserTimezone,
  parseCalendarInputValue,
  useCalendarRuntime,
} from '@/lib/calendar-runtime'

type Props = {
  /** Canonical value: YYYY-MM-DD for date, ISO/datetime-local for datetime. */
  value: string
  type: 'date' | 'datetime'
  onChange: (next: string) => void
  placeholder?: string
  readOnly?: boolean
  invalid?: boolean
  ariaDescribedBy?: string
  ariaLabel?: string
}

/**
 * Calendar- and timezone-aware date/datetime input. Native pickers are used
 * only when they match the active calendar and timezone; otherwise the user
 * types the civil date in the selected calendar and it is converted back to
 * canonical ISO on commit.
 */
export function KCalendarDateInput(props: Props) {
  const rt = useCalendarRuntime()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const raw = props.value ?? ''
  const nativeDate = props.type === 'date' && rt.adapter.id === 'gregorian'
  const nativeDateTime =
    props.type === 'datetime' && rt.adapter.id === 'gregorian' && isBrowserTimezone(rt.timezone)

  if (nativeDate || nativeDateTime) {
    return (
      <Input
        type={nativeDate ? 'date' : 'datetime-local'}
        readOnly={props.readOnly}
        placeholder={props.placeholder}
        aria-invalid={props.invalid || undefined}
        aria-describedby={props.ariaDescribedBy}
        aria-label={props.ariaLabel}
        value={props.type === 'datetime' ? raw.slice(0, 16) : raw}
        onChange={(e) => props.onChange(e.target.value)}
      />
    )
  }

  const shown = formatCalendarInputValue(raw, props.type)
  const placeholder =
    props.placeholder ||
    (props.type === 'date'
      ? rt.adapter.formatInput({ year: 1405, month: 10, day: 10 })
      : `${rt.adapter.formatInput({ year: 1405, month: 10, day: 10 })} 14:30`)

  function commit(text: string) {
    const next = parseCalendarInputValue(text, props.type)
    if (next === null) {
      setEditing(false)
      return
    }
    props.onChange(next)
    setEditing(false)
  }

  return (
    <Input
      type="text"
      readOnly={props.readOnly}
      placeholder={placeholder}
      dir="ltr"
      aria-invalid={props.invalid || undefined}
      aria-describedby={props.ariaDescribedBy}
      aria-label={props.ariaLabel}
      value={editing ? draft : shown}
      title={
        raw
          ? formatCalendarValue(
              raw,
              props.type === 'date'
                ? { dateStyle: 'medium' }
                : { dateStyle: 'medium', timeStyle: 'short' },
            )
          : undefined
      }
      onFocus={() => {
        setDraft(shown)
        setEditing(true)
      }}
      onBlur={() => commit(draft)}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit(draft)
        if (e.key === 'Escape') setEditing(false)
      }}
    />
  )
}
