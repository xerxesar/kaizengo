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
  } else {
    date = raw instanceof Date ? raw : new Date(raw)
    if (Number.isNaN(date.getTime())) return String(value)
  }
  const options: Intl.DateTimeFormatOptions = {
    calendar: intlCalendar(adapter),
    timeZone,
  }
  if (opts.dateStyle) {
    options.dateStyle = opts.dateStyle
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
