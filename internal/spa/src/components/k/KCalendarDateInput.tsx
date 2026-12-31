import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { useCalendarRuntime } from '@/lib/calendar-runtime'
import {
  formatCalendarValue,
  isCivilDateString,
} from '@/lib/calendar-runtime'
import { partsOfLocalDate } from '@/lib/calendar-adapter'

type Props = {
  /** Canonical value: YYYY-MM-DD for date, datetime-local/ISO for datetime. */
  value: string
  type: 'date' | 'datetime'
  onChange: (next: string) => void
  placeholder?: string
  readOnly?: boolean
  invalid?: boolean
  ariaDescribedBy?: string
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/**
 * Calendar-aware date/datetime input. Gregorian keeps the native picker;
 * other enabled calendars edit the civil date in that calendar and convert
 * back to canonical Gregorian ISO before updating the form draft.
 */
export function KCalendarDateInput(props: Props) {
  const rt = useCalendarRuntime()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const gregorian = rt.adapter.id === 'gregorian'
  const raw = props.value ?? ''

  if (gregorian) {
    return (
      <Input
        type={props.type === 'date' ? 'date' : 'datetime-local'}
        readOnly={props.readOnly}
        placeholder={props.placeholder}
        aria-invalid={props.invalid || undefined}
        aria-describedby={props.ariaDescribedBy}
        value={raw}
        onChange={(e) => props.onChange(e.target.value)}
      />
    )
  }

  function toDisplay(): string {
    if (!raw) return ''
    try {
      let date: Date
      if (props.type === 'date' || isCivilDateString(raw)) {
        const [y, m, d] = raw.slice(0, 10).split('-').map(Number)
        date = new Date(y, m - 1, d)
      } else {
        date = new Date(raw)
      }
      if (Number.isNaN(date.getTime())) return raw
      const parts = rt.adapter.fromGregorian(partsOfLocalDate(date))
      let out = rt.adapter.formatInput(parts)
      if (props.type === 'datetime') {
        out += ` ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
      }
      return out
    } catch {
      return raw
    }
  }

  function commit(text: string) {
    const trimmed = text.trim()
    if (!trimmed) {
      props.onChange('')
      return
    }
    const [datePart, timePart] = trimmed.split(/[ T]/)
    const parsed = rt.adapter.parseInput(datePart)
    if (!parsed) return
    const g = rt.adapter.toGregorian(parsed)
    const dateOnly = `${g.year}-${pad2(g.month)}-${pad2(g.day)}`
    if (props.type === 'date') {
      props.onChange(dateOnly)
      return
    }
    const time = (timePart || '00:00').match(/^(\d{1,2}):(\d{2})/)
    if (!time) return
    props.onChange(`${dateOnly}T${pad2(Number(time[1]))}:${time[2]}`)
  }

  return (
    <Input
      type="text"
      readOnly={props.readOnly}
      placeholder={props.placeholder || (props.type === 'date' ? '1405/10/10' : '1405/10/10 14:30')}
      dir="ltr"
      aria-invalid={props.invalid || undefined}
      aria-describedby={props.ariaDescribedBy}
      value={editing ? draft : toDisplay()}
      title={raw ? formatCalendarValue(raw, props.type === 'date' ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' }) : undefined}
      onFocus={() => {
        setDraft(toDisplay())
        setEditing(true)
      }}
      onBlur={() => {
        commit(draft)
        setEditing(false)
      }}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit(draft)
          setEditing(false)
        }
      }}
    />
  )
}
