import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import {
  formatCalendarInputValue,
  parseCalendarInputValue,
  parseCanonicalInstant,
  useCalendarRuntime,
  wallTimeToUtc,
  zonedParts,
} from '@/lib/calendar-runtime'
import type { CalendarAdapter, CalendarParts } from '@/lib/calendar-adapter'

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

type Selection = { parts: CalendarParts; hour: number; minute: number }

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function readSelection(
  raw: string,
  type: 'date' | 'datetime',
  adapter: CalendarAdapter,
  timezone: string,
): Selection | null {
  const value = raw.trim()
  if (!value) return null
  if (type === 'date') {
    const match = value.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (!match) return null
    return {
      parts: adapter.fromGregorian({
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
      }),
      hour: 0,
      minute: 0,
    }
  }
  const instant = parseCanonicalInstant(value, timezone)
  if (!instant) return null
  const zoned = zonedParts(instant, timezone)
  return {
    parts: adapter.fromGregorian({ year: zoned.year, month: zoned.month, day: zoned.day }),
    hour: zoned.hour,
    minute: zoned.minute,
  }
}

function todaySelection(adapter: CalendarAdapter, timezone: string): Selection {
  const zoned = zonedParts(new Date(), timezone)
  return {
    parts: adapter.fromGregorian({ year: zoned.year, month: zoned.month, day: zoned.day }),
    hour: 0,
    minute: 0,
  }
}

function selectionValue(
  selection: Selection,
  type: 'date' | 'datetime',
  adapter: CalendarAdapter,
  timezone: string,
): string {
  const g = adapter.toGregorian(selection.parts)
  if (type === 'date') return `${g.year}-${pad2(g.month)}-${pad2(g.day)}`
  return wallTimeToUtc(
    { year: g.year, month: g.month, day: g.day, hour: selection.hour, minute: selection.minute },
    timezone,
  ).toISOString()
}

/**
 * Calendar- and timezone-aware date/datetime picker. The adapter supplies the
 * calendar data (month/weekday names, month grid, conversion, parsing); this
 * component only renders the picker UI and converts the chosen wall time to a
 * canonical ISO value.
 */
export function KCalendarDateInput(props: Props) {
  const rt = useCalendarRuntime()
  const adapter = rt.adapter
  const raw = props.value ?? ''
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  const selection = useMemo(
    () => readSelection(raw, props.type, adapter, rt.timezone),
    [raw, props.type, adapter, rt.timezone],
  )
  const fallback = useMemo(() => todaySelection(adapter, rt.timezone), [adapter, rt.timezone])
  const [view, setView] = useState<{ year: number; month: number }>(() => ({
    year: (selection ?? fallback).parts.year,
    month: (selection ?? fallback).parts.month,
  }))

  useEffect(() => {
    if (!open) return
    const anchor = selection ?? fallback
    setView({ year: anchor.parts.year, month: anchor.parts.month })
  }, [open, selection, fallback])

  useEffect(() => {
    if (!open) return
    function onDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const shown = formatCalendarInputValue(raw, props.type)
  const placeholder =
    props.placeholder ||
    (props.type === 'date'
      ? adapter.formatInput({ year: fallback.parts.year, month: 1, day: 1 })
      : `${adapter.formatInput({ year: fallback.parts.year, month: 1, day: 1 })} 09:00`)

  const grid = useMemo(() => adapter.monthGrid(view.year, view.month), [adapter, view.year, view.month])
  const weekdays = useMemo(() => adapter.weekdayNames(rt.locale, true), [adapter, rt.locale])
  const weekColumns = useMemo(() => {
    const ordered: string[] = []
    for (let i = 0; i < 7; i++) ordered.push(weekdays[(adapter.weekStart + i) % 7] ?? '')
    return ordered
  }, [weekdays, adapter.weekStart])
  const monthTitle = `${adapter.monthName(view.year, view.month, rt.locale)} ${view.year}`

  function shiftMonth(delta: number) {
    setView((prev) => {
      let month = prev.month + delta
      let year = prev.year
      while (month > 12) {
        month -= 12
        year++
      }
      while (month < 1) {
        month += 12
        year--
      }
      return { year, month }
    })
  }

  function commit(text: string) {
    const next = parseCalendarInputValue(text, props.type)
    setEditing(false)
    if (next === null) return
    props.onChange(next)
  }

  function apply(next: Selection) {
    props.onChange(selectionValue(next, props.type, adapter, rt.timezone))
  }

  function pickDay(parts: CalendarParts) {
    const base = selection ?? fallback
    apply({ parts, hour: base.hour, minute: base.minute })
    setView({ year: parts.year, month: parts.month })
    if (props.type === 'date') setOpen(false)
  }

  function setTime(hour: number, minute: number) {
    const base = selection ?? fallback
    apply({ parts: base.parts, hour, minute })
  }

  const active = selection ?? fallback
  const sameParts = (a: CalendarParts, b: CalendarParts) =>
    a.year === b.year && a.month === b.month && a.day === b.day

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <Input
        type="text"
        readOnly={props.readOnly}
        placeholder={placeholder}
        dir="ltr"
        aria-invalid={props.invalid || undefined}
        aria-describedby={props.ariaDescribedBy}
        aria-label={props.ariaLabel}
        value={editing ? draft : shown}
        onFocus={(e) => {
          if (props.readOnly) return
          setDraft(shown)
          setEditing(true)
        }}
        onBlur={() => {
          if (editing) commit(draft)
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(draft)
          if (e.key === 'Escape') setOpen(false)
        }}
      />
      <button
        type="button"
        disabled={props.readOnly}
        aria-label={props.ariaLabel || 'Choose date'}
        className="absolute end-1 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-[var(--kg-radius-sm)] text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)] disabled:opacity-50"
        onClick={() => setOpen((v) => !v)}
      >
        <CalendarDays className="h-4 w-4" aria-hidden />
      </button>

      {open && !props.readOnly ? (
        <div
          className="absolute z-50 mt-1 w-[17.5rem] rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-2 shadow-[var(--kg-shadow)]"
          role="dialog"
          aria-label={props.ariaLabel || 'Calendar'}
        >
          <div className="mb-2 flex items-center justify-between gap-1">
            <button
              type="button"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--kg-radius-sm)] hover:bg-[var(--kg-surface-hover)]"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </button>
            <div className="truncate text-sm font-semibold text-[var(--kg-text)]">{monthTitle}</div>
            <button
              type="button"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--kg-radius-sm)] hover:bg-[var(--kg-surface-hover)]"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
            >
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5">
            {weekColumns.map((label, index) => (
              <div
                key={`${label}-${index}`}
                className="py-1 text-center text-[10px] font-semibold uppercase text-[var(--kg-text-muted)]"
              >
                {label}
              </div>
            ))}
            {grid.map((cell) => {
              const isSelected = selection ? sameParts(cell.parts, selection.parts) : false
              const isToday = sameParts(cell.parts, fallback.parts)
              return (
                <button
                  key={`${cell.parts.year}-${cell.parts.month}-${cell.parts.day}`}
                  type="button"
                  className={cn(
                    'inline-flex h-8 w-8 items-center justify-center rounded-full text-xs',
                    isSelected
                      ? 'bg-[var(--kg-primary)] text-[var(--kg-text-on-color)]'
                      : isToday
                        ? 'bg-[var(--kg-surface-muted)] font-semibold text-[var(--kg-text)]'
                        : cell.inMonth
                          ? 'text-[var(--kg-text)] hover:bg-[var(--kg-surface-hover)]'
                          : 'text-[var(--kg-text-muted)] opacity-60 hover:bg-[var(--kg-surface-hover)]',
                  )}
                  onClick={() => pickDay(cell.parts)}
                >
                  {cell.parts.day}
                </button>
              )
            })}
          </div>

          {props.type === 'datetime' ? (
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--kg-border)] pt-2">
              <span className="text-xs text-[var(--kg-text-muted)]">Time</span>
              <div className="flex items-center gap-1" dir="ltr">
                <select
                  className="h-7 rounded-[var(--kg-radius-sm)] border border-[var(--kg-border)] bg-[var(--kg-surface)] px-1 text-xs"
                  value={active.hour}
                  onChange={(e) => setTime(Number(e.target.value), active.minute)}
                >
                  {Array.from({ length: 24 }, (_, hour) => (
                    <option key={hour} value={hour}>
                      {pad2(hour)}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-[var(--kg-text-muted)]">:</span>
                <select
                  className="h-7 rounded-[var(--kg-radius-sm)] border border-[var(--kg-border)] bg-[var(--kg-surface)] px-1 text-xs"
                  value={active.minute}
                  onChange={(e) => setTime(active.hour, Number(e.target.value))}
                >
                  {Array.from({ length: 60 }, (_, minute) => (
                    <option key={minute} value={minute}>
                      {pad2(minute)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          <div className="mt-2 flex items-center justify-between border-t border-[var(--kg-border)] pt-2">
            <button
              type="button"
              className="rounded px-2 py-1 text-xs text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]"
              onClick={() => {
                props.onChange('')
                setOpen(false)
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className="rounded px-2 py-1 text-xs font-medium text-[var(--kg-primary)] hover:bg-[var(--kg-surface-hover)]"
              onClick={() => {
                const today = todaySelection(adapter, rt.timezone)
                const base = selection ?? today
                apply({
                  parts: today.parts,
                  hour: props.type === 'datetime' ? base.hour : 0,
                  minute: props.type === 'datetime' ? base.minute : 0,
                })
                setView({ year: today.parts.year, month: today.parts.month })
                if (props.type === 'date') setOpen(false)
              }}
            >
              Today
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
