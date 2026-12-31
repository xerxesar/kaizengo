import { useSyncExternalStore } from 'react'
import {
  getCalendarAdapter,
  resolveCalendarId,
  type CalendarAdapter,
} from './calendar-adapter'

export type CalendarRuntimeState = {
  calendarId: string
  timezone: string
  locale: string
}

let state: CalendarRuntimeState = {
  calendarId: 'gregorian',
  timezone: safeTimezone(),
  locale: typeof document !== 'undefined' ? document.documentElement.lang || 'en' : 'en',
}

const listeners = new Set<() => void>()

function safeTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function emit() {
  for (const listener of listeners) listener()
}

export function getCalendarRuntime(): CalendarRuntimeState {
  return state
}

export function getCalendarAdapterCurrent(): CalendarAdapter {
  return getCalendarAdapter(state.calendarId)
}

export function setCalendarRuntime(next: Partial<CalendarRuntimeState>): void {
  const calendarId = next.calendarId ? resolveCalendarId(next.calendarId) : state.calendarId
  const timezone = next.timezone?.trim() || state.timezone
  const locale = next.locale || state.locale
  if (calendarId === state.calendarId && timezone === state.timezone && locale === state.locale) return
  state = { calendarId, timezone, locale }
  emit()
}

export function subscribeCalendarRuntime(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export type CalendarRuntimeView = CalendarRuntimeState & { adapter: CalendarAdapter }

export function useCalendarRuntime(): CalendarRuntimeView {
  const snapshot = useSyncExternalStore(subscribeCalendarRuntime, getCalendarRuntime, getCalendarRuntime)
  return { ...snapshot, adapter: getCalendarAdapter(snapshot.calendarId) }
}

function intlLocale(locale: string): string {
  if (!locale) return 'en-US'
  if (locale === 'fa') return 'fa-IR'
  return locale
}

function intlCalendar(adapter: CalendarAdapter): string {
  return adapter.intlCalendar || (adapter.id === 'gregorian' ? 'gregory' : adapter.id)
}

export type CalendarFormatOptions = {
  locale?: string
  timezone?: string
  calendarId?: string
  dateStyle?: 'full' | 'long' | 'medium' | 'short'
  timeStyle?: 'full' | 'long' | 'medium' | 'short'
  year?: 'numeric' | '2-digit'
  month?: 'numeric' | '2-digit' | 'long' | 'short' | 'narrow'
  day?: 'numeric' | '2-digit'
  hour?: 'numeric' | '2-digit'
  minute?: '2-digit'
  weekday?: 'long' | 'short' | 'narrow'
}

/** True for bare ISO civil dates (YYYY-MM-DD) that must not shift by timezone. */
export function isCivilDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
}

export function formatCalendarValue(
  value: string | number | Date,
  opts: CalendarFormatOptions = {},
): string {
  const rt = getCalendarRuntime()
  const locale = opts.locale ?? rt.locale
  const adapter = getCalendarAdapter(opts.calendarId ?? rt.calendarId)
  const raw = value instanceof Date ? value : typeof value === 'number' ? new Date(value) : String(value).trim()
  if (raw === '') return '—'
  let date: Date
  let timeZone = opts.timezone ?? rt.timezone
  if (typeof raw === 'string' && isCivilDateString(raw)) {
    const [y, m, d] = raw.split('-').map(Number)
    date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
    timeZone = 'UTC'
  } else if (raw instanceof Date) {
    date = raw
  } else if (typeof raw === 'number') {
    date = new Date(raw)
  } else {
    const parsed = parseCanonicalInstant(raw, timeZone)
    date = parsed ?? new Date(raw)
    if (Number.isNaN(date.getTime())) return String(value)
  }
  const options: Intl.DateTimeFormatOptions = {
    calendar: intlCalendar(adapter),
    timeZone,
  }
  if (opts.dateStyle || opts.timeStyle) {
    if (opts.dateStyle) options.dateStyle = opts.dateStyle
    if (opts.timeStyle) options.timeStyle = opts.timeStyle
  } else {
    options.year = opts.year ?? 'numeric'
    options.month = opts.month ?? 'short'
    options.day = opts.day ?? 'numeric'
    if (opts.weekday) options.weekday = opts.weekday
    if (opts.hour) {
      options.hour = opts.hour
      options.minute = opts.minute ?? '2-digit'
    }
  }
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), options).format(date)
  } catch {
    try {
      return new Intl.DateTimeFormat(undefined, options).format(date)
    } catch {
      return String(value)
    }
  }
}

export function formatCurrentDate(value: string | number | Date): string {
  return formatCalendarValue(value, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function formatCurrentDateTime(value: string | number | Date): string {
  return formatCalendarValue(value, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export type ZonedParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

/** Wall-clock parts of an instant in an IANA timezone. */
export function zonedParts(date: Date, timezone: string): ZonedParts {
  const zone = timezone || 'UTC'
  let formatter: Intl.DateTimeFormat
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
  } catch {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
  }
  const out: Record<string, number> = {}
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') out[part.type] = Number(part.value)
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    hour: out.hour ?? 0,
    minute: out.minute ?? 0,
    second: out.second ?? 0,
  }
}

/** Convert a wall-clock time in an IANA timezone to the corresponding UTC instant. */
export function wallTimeToUtc(
  parts: { year: number; month: number; day: number; hour?: number; minute?: number; second?: number },
  timezone: string,
): Date {
  const desired = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour ?? 0,
    parts.minute ?? 0,
    parts.second ?? 0,
  )
  let guess = desired
  for (let i = 0; i < 3; i++) {
    const actual = zonedParts(new Date(guess), timezone || 'UTC')
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
    )
    const diff = desired - actualAsUtc
    if (diff === 0) break
    guess += diff
  }
  return new Date(guess)
}

/** Parse a stored canonical value (ISO, datetime-local, or civil date) to an instant. */
export function parseCanonicalInstant(
  value: string,
  timezone: string,
  dateOnlyAsUtc = false,
): Date | null {
  const raw = value.trim()
  if (!raw) return null
  if (isCivilDateString(raw)) {
    return dateOnlyAsUtc ? new Date(`${raw}T12:00:00Z`) : null
  }
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const parsed = new Date(raw)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/)
  if (!match) return null
  return wallTimeToUtc(
    {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
      hour: Number(match[4] ?? 0),
      minute: Number(match[5] ?? 0),
      second: Number(match[6] ?? 0),
    },
    timezone,
  )
}

/** Format a canonical value for editing in the active calendar + timezone. */
export function formatCalendarInputValue(
  value: string | null | undefined,
  type: 'date' | 'datetime',
  opts: { timezone?: string; calendarId?: string } = {},
): string {
  const raw = (value ?? '').trim()
  if (!raw) return ''
  const rt = getCalendarRuntime()
  const timezone = opts.timezone ?? rt.timezone
  const adapter = getCalendarAdapter(opts.calendarId ?? rt.calendarId)
  if (type === 'date' || isCivilDateString(raw)) {
    const dateOnly = raw.slice(0, 10)
    const match = dateOnly.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (!match) return raw
    const parts = adapter.fromGregorian({
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
    })
    return adapter.formatInput(parts)
  }
  const instant = parseCanonicalInstant(raw, timezone)
  if (!instant) return raw
  const zoned = zonedParts(instant, timezone)
  const parts = adapter.fromGregorian({ year: zoned.year, month: zoned.month, day: zoned.day })
  return `${adapter.formatInput(parts)} ${pad2(zoned.hour)}:${pad2(zoned.minute)}`
}

/** Parse editable calendar input into canonical ISO (date) or UTC instant ISO. */
export function parseCalendarInputValue(
  text: string,
  type: 'date' | 'datetime',
  opts: { timezone?: string; calendarId?: string } = {},
): string | null {
  const trimmed = text.trim()
  if (!trimmed) return ''
  const rt = getCalendarRuntime()
  const timezone = opts.timezone ?? rt.timezone
  const adapter = getCalendarAdapter(opts.calendarId ?? rt.calendarId)
  const [datePart, timePart] = trimmed.split(/[ T]/)
  const parsed = adapter.parseInput(datePart)
  if (!parsed) return null
  const g = adapter.toGregorian(parsed)
  if (type === 'date') return `${g.year}-${pad2(g.month)}-${pad2(g.day)}`
  const match = (timePart || '').match(/^(\d{1,2}):(\d{2})/)
  const hour = match ? Number(match[1]) : 0
  const minute = match ? Number(match[2]) : 0
  if (hour > 23 || minute > 59) return null
  return wallTimeToUtc({ ...g, hour, minute }, timezone).toISOString()
}

/** Whether a timezone matches the browser's own timezone. */
export function isBrowserTimezone(timezone: string): boolean {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone === timezone
  } catch {
    return false
  }
}
