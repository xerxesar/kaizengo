import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { formatCalendarValue, useCalendarRuntime, zonedParts } from '@/lib/calendar-runtime'
import {
  addAdapterMonths,
  getCalendarAdapter,
  partsOfLocalDate,
  startOfAdapterMonth,
  startOfAdapterWeek,
  type CalendarAdapter,
} from '@/lib/calendar-adapter'

export type KCalendarViewMode = 'month' | 'week' | 'day' | 'agenda'

export type KCalendarEvent = {
  id: string
  title: string
  start: string | Date
  end?: string | Date
  allDay?: boolean
  color?: string
  subtitle?: string
  data?: unknown
}

export type KCalendarRange = {
  /** Inclusive range start. */
  start: Date
  /** Exclusive range end. */
  end: Date
}

export type KCalendarSlot = {
  start: Date
  end: Date
  allDay: boolean
}

export type KCalendarProps = {
  events: KCalendarEvent[]
  /** `panel` draws its own card frame; `bare` leaves framing to the parent (KCollection). */
  chrome?: 'panel' | 'bare' 
  /** Controlled or initial view mode. */
  view?: KCalendarViewMode
  defaultView?: KCalendarViewMode
  initialDate?: Date
  loading?: boolean
  className?: string
  onRangeChange?: (range: KCalendarRange) => void
  onEventClick?: (event: KCalendarEvent) => void
  onSlotClick?: (slot: KCalendarSlot) => void
}

const HOUR_HEIGHT = 48
const HOURS = 24
const DAY_MS = 24 * 60 * 60 * 1000
const MONTH_EVENT_LIMIT = 3
const DEFAULT_TIMED_MINUTES = 60
const SLOT_MINUTES = 30
const WEEK_STARTS_ON = 0
const AGENDA_DAYS = 30
const EVENT_COLORS = ['#2563eb', '#0d9488', '#9333ea', '#db2777', '#ea580c', '#65a30d', '#0891b2', '#c026d3']

type DaySegment = {
  event: KCalendarEvent
  start: Date
  end: Date
  left: number
  width: number
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1)
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function startOfWeek(date: Date): Date {
  const day = startOfDay(date)
  const diff = (day.getDay() - WEEK_STARTS_ON + 7) % 7
  return addDays(day, -diff)
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

function asDate(value: string | Date | undefined, fallback?: Date): Date {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? fallback ?? new Date(0) : value
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return fallback ?? new Date(0)
}

function eventEnd(event: KCalendarEvent): Date {
  const start = asDate(event.start)
  const end = event.end ? asDate(event.end, start) : start
  if (end.getTime() <= start.getTime()) {
    return new Date(start.getTime() + DEFAULT_TIMED_MINUTES * 60_000)
  }
  return end
}

function civilOrdinal(parts: { year: number; month: number; day: number }): number {
  return Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS
}

function eventOverlapsDay(event: KCalendarEvent, day: Date, timezone: string): boolean {
  const target = civilOrdinal({ year: day.getFullYear(), month: day.getMonth() + 1, day: day.getDate() })
  const start = asDate(event.start)
  const end = eventEnd(event)
  const startOrder = event.allDay
    ? civilOrdinal({ year: start.getFullYear(), month: start.getMonth() + 1, day: start.getDate() })
    : civilOrdinal(zonedParts(start, timezone))
  const endInstant = event.allDay ? end : new Date(Math.max(start.getTime(), end.getTime() - 1))
  const endParts = event.allDay
    ? { year: endInstant.getFullYear(), month: endInstant.getMonth() + 1, day: endInstant.getDate() }
    : zonedParts(endInstant, timezone)
  const endOrder = civilOrdinal(endParts)
  return target >= startOrder && target <= Math.max(startOrder, endOrder)
}

function todayInTimezone(timezone: string): Date {
  const parts = zonedParts(new Date(), timezone)
  return new Date(parts.year, parts.month - 1, parts.day)
}

export function calendarViewRange(
  view: KCalendarViewMode,
  date: Date,
  adapter: CalendarAdapter = getCalendarAdapter('gregorian'),
): KCalendarRange {
  if (view === 'day') {
    const start = startOfDay(date)
    return { start, end: addDays(start, 1) }
  }
  if (view === 'week') {
    const start = startOfAdapterWeek(date, adapter)
    return { start, end: addDays(start, 7) }
  }
  if (view === 'agenda') {
    const start = startOfDay(date)
    return { start, end: addDays(start, AGENDA_DAYS) }
  }
  const first = startOfAdapterMonth(date, adapter)
  const start = startOfAdapterWeek(first, adapter)
  const monthEnd = addAdapterMonths(first, 1, adapter)
  const calendarDays =
    (Date.UTC(monthEnd.getFullYear(), monthEnd.getMonth(), monthEnd.getDate()) -
      Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) /
    DAY_MS
  const weeks = Math.max(5, Math.ceil(calendarDays / 7))
  return { start, end: addDays(start, weeks * 7) }
}

function adapterParts(date: Date, adapter: CalendarAdapter) {
  return adapter.fromGregorian(partsOfLocalDate(date))
}

function sameAdapterMonth(a: Date, b: Date, adapter: CalendarAdapter): boolean {
  const pa = adapterParts(a, adapter)
  const pb = adapterParts(b, adapter)
  return pa.year === pb.year && pa.month === pb.month
}

function adapterDay(date: Date, adapter: CalendarAdapter): number {
  return adapterParts(date, adapter).day
}

function daysInRange(range: KCalendarRange): Date[] {
  const out: Date[] = []
  const days = Math.round((range.end.getTime() - range.start.getTime()) / DAY_MS)
  for (let i = 0; i < days; i++) out.push(addDays(range.start, i))
  return out
}

function intlLocale(locale: string): string | undefined {
  if (!locale) return undefined
  if (locale === 'fa') return 'fa-IR'
  return locale
}

function formatMonthYear(date: Date, locale: string): string {
  return formatCalendarValue(date, { month: 'long', year: 'numeric', locale })
}

function formatDayLong(date: Date, locale: string): string {
  return formatCalendarValue(date, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    locale,
  })
}

function formatShortDate(date: Date, locale: string): string {
  return formatCalendarValue(date, { month: 'short', day: 'numeric', locale })
}

function formatTime(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { hour: 'numeric', minute: '2-digit' }).format(date)
}

function weekdayLabels(locale: string): string[] {
  const formatter = new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short' })
  const sunday = new Date(2024, 0, 7)
  const labels: string[] = []
  for (let i = 0; i < 7; i++) labels.push(formatter.format(addDays(sunday, i)))
  return labels
}

export function calendarColorFor(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0
  return EVENT_COLORS[Math.abs(hash) % EVENT_COLORS.length]
}

function eventColor(event: KCalendarEvent): string {
  if (event.color?.trim()) return event.color.trim()
  return calendarColorFor(event.id || event.title)
}

function softColor(color: string, alpha: number): string {
  const hex = color.trim().replace('#', '')
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  return color
}

function eventPillStyle(event: KCalendarEvent): CSSProperties {
  const color = eventColor(event)
  return {
    backgroundColor: softColor(color, 0.16),
    borderLeftColor: color,
  }
}

function eventRangeLabel(event: KCalendarEvent, locale: string): string {
  const start = asDate(event.start)
  const end = eventEnd(event)
  if (event.allDay) {
    if (sameDay(start, end) || sameDay(start, addDays(end, -1))) {
      return formatCalendarValue(start, { dateStyle: 'medium', locale })
    }
    return `${formatShortDate(start, locale)} – ${formatShortDate(end, locale)}`
  }
  return `${formatTime(start, locale)} – ${formatTime(end, locale)}`
}

function dayRangeLabel(range: KCalendarRange, view: KCalendarViewMode, date: Date, locale: string): string {
  if (view === 'month') return formatMonthYear(date, locale)
  if (view === 'day') return formatDayLong(date, locale)
  if (view === 'agenda') {
    const last = addDays(range.end, -1)
    return `${formatShortDate(range.start, locale)} – ${formatShortDate(last, locale)}`
  }
  const last = addDays(range.end, -1)
  return `${formatShortDate(range.start, locale)} – ${formatShortDate(last, locale)}`
}

function layoutTimedEvents(events: KCalendarEvent[], day: Date): DaySegment[] {
  const dayStart = startOfDay(day)
  const dayStartMs = dayStart.getTime()
  const items = events
    .map((event) => {
      const start = asDate(event.start)
      const end = eventEnd(event)
      const clippedStart = Math.max(start.getTime(), dayStartMs)
      const clippedEnd = Math.min(end.getTime(), dayStartMs + DAY_MS)
      const startMin = Math.max(0, Math.min((clippedStart - dayStartMs) / 60_000, HOURS * 60))
      const endMin = Math.max(startMin + 15, Math.min((clippedEnd - dayStartMs) / 60_000, HOURS * 60))
      return { event, startMin, endMin }
    })
    .filter((item) => item.endMin > 0 && item.startMin < HOURS * 60)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)

  const out: DaySegment[] = []
  let cluster: typeof items = []
  let clusterEnd = -1

  const flush = () => {
    if (!cluster.length) return
    const columns: number[] = []
    const placed = cluster.map((item) => {
      let col = columns.findIndex((end) => end <= item.startMin)
      if (col < 0) {
        col = columns.length
        columns.push(item.endMin)
      } else {
        columns[col] = item.endMin
      }
      return { ...item, col }
    })
    const cols = Math.max(1, columns.length)
    for (const item of placed) {
      const start = new Date(dayStartMs + item.startMin * 60_000)
      const end = new Date(dayStartMs + item.endMin * 60_000)
      out.push({
        event: item.event,
        start,
        end,
        left: (item.col / cols) * 100,
        width: (1 / cols) * 100,
      })
    }
    cluster = []
    clusterEnd = -1
  }

  for (const item of items) {
    if (cluster.length && item.startMin >= clusterEnd) flush()
    cluster.push(item)
    clusterEnd = Math.max(clusterEnd, item.endMin)
  }
  flush()
  return out
}

/** Google-Calendar-style month/week/day/agenda calendar. Presentational and backend-agnostic. */
export function KCalendar({
  events,
  chrome = 'panel',
  view: controlledView,
  defaultView = 'month',
  initialDate,
  loading = false,
  className,
  onRangeChange,
  onEventClick,
  onSlotClick,
}: KCalendarProps) {
  const i18n = getI18n()
  const locale = i18n.translator.locale
  const cal = useCalendarRuntime()
  const adapter = cal.adapter
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const [internalView, setInternalView] = useState<KCalendarViewMode>(defaultView)
  const view = controlledView ?? internalView
  const [current, setCurrent] = useState<Date>(() => startOfDay(initialDate ?? new Date()))
  const scrollRef = useRef<HTMLDivElement>(null)

  const range = useMemo(() => calendarViewRange(view, current, adapter), [view, current, adapter])

  useEffect(() => {
    onRangeChange?.(range)
  }, [range, onRangeChange])

  useEffect(() => {
    if (view !== 'week' && view !== 'day') return
    const node = scrollRef.current
    if (node) node.scrollTop = 8 * HOUR_HEIGHT
  }, [view])

  const changeView = useCallback(
    (next: KCalendarViewMode) => {
      if (controlledView === undefined) setInternalView(next)
    },
    [controlledView],
  )

  const navigate = useCallback(
    (direction: -1 | 1) => {
      setCurrent((prev) => {
        if (view === 'day') return addDays(prev, direction)
        if (view === 'week') return addDays(prev, 7 * direction)
        if (view === 'agenda') return addDays(prev, AGENDA_DAYS * direction)
        return addAdapterMonths(prev, direction, adapter)
      })
    },
    [view, adapter],
  )

  const weekdays = useMemo(() => adapter.weekdaysForWeekStart(locale, true), [adapter, locale])
  const viewOptions: KCalendarViewMode[] = ['month', 'week', 'day', 'agenda']
  const viewLabel: Record<KCalendarViewMode, string> = {
    month: tr('k.calendar.month', 'Month'),
    week: tr('k.calendar.week', 'Week'),
    day: tr('k.calendar.day', 'Day'),
    agenda: tr('k.calendar.agenda', 'Agenda'),
  }

  const title = dayRangeLabel(range, view, current, locale)

  return (
    <section
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        chrome === 'panel' &&
          'rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] shadow-[var(--kg-shadow-sm)]',
        className,
      )}
      aria-label={tr('k.calendar.title', 'Calendar')}
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)] px-3 py-2">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            aria-label={tr('k.calendar.previous', 'Previous')}
            title={tr('k.calendar.previous', 'Previous')}
            onClick={() => navigate(-1)}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setCurrent(startOfDay(new Date()))}
          >
            {tr('k.calendar.today', 'Today')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            aria-label={tr('k.calendar.next', 'Next')}
            title={tr('k.calendar.next', 'Next')}
            onClick={() => navigate(1)}
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Button>
        </div>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--kg-text)]">
          {title}
          {loading ? (
            <Loader2 className="ms-2 inline h-3.5 w-3.5 animate-spin text-[var(--kg-text-muted)]" aria-hidden />
          ) : null}
        </h2>
        <div className="flex items-center gap-1 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-0.5">
          {viewOptions.map((option) => (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={view === option ? 'primary' : 'ghost'}
              className="h-7 px-2.5 text-xs"
              onClick={() => changeView(option)}
            >
              {viewLabel[option]}
            </Button>
          ))}
        </div>
      </header>

      {view === 'month' ? (
        <MonthView
          range={range}
          events={events}
          weekdays={weekdays}
          locale={locale}
          current={current}
          adapter={adapter}
          onEventClick={onEventClick}
          onSlotClick={onSlotClick}
          onOpenDay={(day) => {
            setCurrent(startOfDay(day))
            changeView('day')
          }}
        />
      ) : view === 'agenda' ? (
        <AgendaView
          range={range}
          events={events}
          locale={locale}
          emptyLabel={tr('k.calendar.no_events', 'No scheduled events')}
          onEventClick={onEventClick}
        />
      ) : (
        <TimeGridView
          view={view}
          range={range}
          events={events}
          weekdays={weekdays}
          locale={locale}
          current={current}
          adapter={adapter}
          scrollRef={scrollRef}
          allDayLabel={tr('k.calendar.all_day', 'All day')}
          onEventClick={onEventClick}
          onSlotClick={onSlotClick}
        />
      )}
    </section>
  )
}

function MonthView({
  range,
  events,
  weekdays,
  locale,
  current,
  adapter,
  onEventClick,
  onSlotClick,
  onOpenDay,
}: {
  range: KCalendarRange
  events: KCalendarEvent[]
  weekdays: string[]
  locale: string
  current: Date
  adapter: CalendarAdapter
  onEventClick?: (event: KCalendarEvent) => void
  onSlotClick?: (slot: KCalendarSlot) => void
  onOpenDay: (day: Date) => void
}) {
  const days = useMemo(() => daysInRange(range), [range])
  const today = todayInTimezone(useCalendarRuntime().timezone)
  const timezone = useCalendarRuntime().timezone
  const weeks: Date[][] = []
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7))

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="grid grid-cols-7 border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)]/60">
        {weekdays.map((label) => (
          <div
            key={label}
            className="px-2 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]"
          >
            {label}
          </div>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {weeks.map((week, weekIndex) => (
          <div key={weekIndex} className="grid min-h-[6.5rem] flex-1 grid-cols-7 border-b border-[var(--kg-border)] last:border-b-0">
            {week.map((day) => {
              const dayEvents = events
                .filter((event) => eventOverlapsDay(event, day, timezone))
                .sort((a, b) => {
                  if (Boolean(a.allDay) !== Boolean(b.allDay)) return a.allDay ? -1 : 1
                  return asDate(a.start).getTime() - asDate(b.start).getTime()
                })
              const inMonth = sameAdapterMonth(day, current, adapter)
              const isToday = sameDay(day, today)
              const hiddenCount = Math.max(0, dayEvents.length - MONTH_EVENT_LIMIT)
              return (
                <div
                  key={dateKey(day)}
                  className={cn(
                    'group flex min-w-0 cursor-pointer flex-col gap-0.5 border-r border-[var(--kg-border)] p-1.5 text-left last:border-r-0 hover:bg-[var(--kg-surface-hover)]/60',
                    !inMonth && 'bg-[var(--kg-surface-muted)]/35',
                  )}
                  onClick={() =>
                    onSlotClick?.({
                      start: startOfDay(day),
                      end: addDays(startOfDay(day), 1),
                      allDay: true,
                    })
                  }
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        'inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium',
                        isToday
                          ? 'bg-[var(--kg-primary)] text-[var(--kg-text-on-color)]'
                          : inMonth
                            ? 'text-[var(--kg-text)]'
                            : 'text-[var(--kg-text-muted)]',
                      )}
                    >
                      {adapterDay(day, adapter)}
                    </span>
                  </div>
                  {dayEvents.slice(0, MONTH_EVENT_LIMIT).map((event) => (
                    <button
                      key={`${event.id}-${dateKey(day)}`}
                      type="button"
                      className="flex w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-[var(--kg-radius-sm)] border-l-[3px] px-1.5 py-0.5 text-left text-[11px] leading-4 text-[var(--kg-text)] hover:brightness-95"
                      style={eventPillStyle(event)}
                      title={`${event.title}${event.subtitle ? ` · ${event.subtitle}` : ''}`}
                      onClick={(click) => {
                        click.stopPropagation()
                        onEventClick?.(event)
                      }}
                    >
                      {event.allDay ? null : (
                        <span className="shrink-0 text-[10px] text-[var(--kg-text-muted)]">
                          {formatTime(asDate(event.start), locale)}
                        </span>
                      )}
                      <span className="truncate font-medium">{event.title}</span>
                    </button>
                  ))}
                  {hiddenCount > 0 ? (
                    <button
                      type="button"
                      className="w-fit rounded px-1 text-left text-[11px] font-medium text-[var(--kg-text-muted)] hover:text-[var(--kg-primary)]"
                      onClick={(click) => {
                        click.stopPropagation()
                        onOpenDay(day)
                      }}
                    >
                      +{hiddenCount} more
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

function TimeGridView({
  view,
  range,
  events,
  weekdays,
  locale,
  current,
  adapter,
  scrollRef,
  allDayLabel,
  onEventClick,
  onSlotClick,
}: {
  view: 'week' | 'day'
  range: KCalendarRange
  events: KCalendarEvent[]
  weekdays: string[]
  locale: string
  current: Date
  adapter: CalendarAdapter
  scrollRef: RefObject<HTMLDivElement | null>
  allDayLabel: string
  onEventClick?: (event: KCalendarEvent) => void
  onSlotClick?: (slot: KCalendarSlot) => void
}) {
  const days = useMemo(() => daysInRange(range), [range])
  const timezone = useCalendarRuntime().timezone
  const today = todayInTimezone(timezone)
  const hours = Array.from({ length: HOURS }, (_, index) => index)
  const weekStart = range.start.getDay()

  const createTimedSlot = (day: Date, clientY: number, target: HTMLElement) => {
    const rect = target.getBoundingClientRect()
    const offset = Math.max(0, Math.min(clientY - rect.top, rect.height))
    const rawMinutes = (offset / rect.height) * HOURS * 60
    const snapped = Math.round(rawMinutes / SLOT_MINUTES) * SLOT_MINUTES
    const minutes = Math.max(0, Math.min(snapped, HOURS * 60 - SLOT_MINUTES))
    const start = new Date(startOfDay(day).getTime() + minutes * 60_000)
    const end = new Date(start.getTime() + DEFAULT_TIMED_MINUTES * 60_000)
    onSlotClick?.({ start, end, allDay: false })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 border-b border-[var(--kg-border)]">
        <div className="w-14 shrink-0 border-r border-[var(--kg-border)] px-1 py-1 text-right text-[10px] text-[var(--kg-text-muted)]">
          {allDayLabel}
        </div>
        <div className="grid min-w-0 flex-1" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
          {days.map((day, index) => {
            const allDayEvents = events.filter((event) => event.allDay && eventOverlapsDay(event, day, timezone))
            const dayIndex = (day.getDay() - adapter.weekStart + 7) % 7
            return (
              <div key={dateKey(day)} className="min-w-0 border-r border-[var(--kg-border)] last:border-r-0">
                <div className="border-b border-[var(--kg-border)] px-2 py-1 text-center">
                  <div className="text-[10px] uppercase text-[var(--kg-text-muted)]">{weekdays[dayIndex]}</div>
                  <div
                    className={cn(
                      'mx-auto mt-0.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold',
                      sameDay(day, today)
                        ? 'bg-[var(--kg-primary)] text-[var(--kg-text-on-color)]'
                        : 'text-[var(--kg-text)]',
                    )}
                  >
                    {adapterDay(day, adapter)}
                  </div>
                </div>
                <div
                  className="flex min-h-8 cursor-pointer flex-col gap-0.5 p-1 hover:bg-[var(--kg-surface-hover)]/60"
                  onClick={() =>
                    onSlotClick?.({
                      start: startOfDay(day),
                      end: addDays(startOfDay(day), 1),
                      allDay: true,
                    })
                  }
                >
                  {allDayEvents.map((event) => (
                    <button
                      key={`${event.id}-${dateKey(day)}`}
                      type="button"
                      className="truncate rounded-[var(--kg-radius-sm)] border-l-[3px] px-1.5 py-0.5 text-left text-[11px] font-medium text-[var(--kg-text)]"
                      style={eventPillStyle(event)}
                      title={event.title}
                      onClick={(click) => {
                        click.stopPropagation()
                        onEventClick?.(event)
                      }}
                    >
                      {event.title}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        <div className="flex">
          <div className="w-14 shrink-0 border-r border-[var(--kg-border)]">
            {hours.map((hour) => (
              <div
                key={hour}
                className="relative border-b border-[var(--kg-border)]/70 px-1 text-right text-[10px] text-[var(--kg-text-muted)]"
                style={{ height: HOUR_HEIGHT }}
              >
                <span className="absolute end-1 -top-2 bg-[var(--kg-surface)] px-0.5">
                  {new Intl.DateTimeFormat(intlLocale(locale), { hour: 'numeric' }).format(
                    new Date(2024, 0, 1, hour),
                  )}
                </span>
              </div>
            ))}
          </div>
          <div
            className="grid min-w-0 flex-1"
            style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
          >
            {days.map((day) => {
              const timed = events.filter((event) => !event.allDay && eventOverlapsDay(event, day, timezone))
              const segments = layoutTimedEvents(timed, day)
              return (
                <div
                  key={dateKey(day)}
                  className="relative min-w-0 cursor-pointer border-r border-[var(--kg-border)] last:border-r-0"
                  style={{ height: HOURS * HOUR_HEIGHT }}
                  onClick={(click) => createTimedSlot(day, click.clientY, click.currentTarget)}
                >
                  {hours.map((hour) => (
                    <div
                      key={hour}
                      className="pointer-events-none border-b border-[var(--kg-border)]/70"
                      style={{ height: HOUR_HEIGHT }}
                    />
                  ))}
                  {segments.map((segment) => {
                    const topMinutes = (segment.start.getTime() - startOfDay(day).getTime()) / 60_000
                    const heightMinutes = Math.max(
                      15,
                      (segment.end.getTime() - segment.start.getTime()) / 60_000,
                    )
                    return (
                      <button
                        key={`${segment.event.id}-${dateKey(day)}`}
                        type="button"
                        className="absolute z-10 overflow-hidden rounded-[var(--kg-radius-sm)] border-l-[3px] px-1.5 py-0.5 text-left text-[11px] leading-4 text-[var(--kg-text)] shadow-sm hover:z-20"
                        style={{
                          ...eventPillStyle(segment.event),
                          top: (topMinutes / 60) * HOUR_HEIGHT,
                          height: Math.max(18, (heightMinutes / 60) * HOUR_HEIGHT - 2),
                          left: `calc(${segment.left}% + 2px)`,
                          width: `calc(${segment.width}% - 4px)`,
                        }}
                        title={`${segment.event.title} · ${eventRangeLabel(segment.event, locale)}`}
                        onClick={(click) => {
                          click.stopPropagation()
                          onEventClick?.(segment.event)
                        }}
                      >
                        <span className="block truncate font-medium">{segment.event.title}</span>
                        <span className="block truncate text-[10px] text-[var(--kg-text-muted)]">
                          {formatTime(segment.start, locale)}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

function AgendaView({
  range,
  events,
  locale,
  emptyLabel,
  onEventClick,
}: {
  range: KCalendarRange
  events: KCalendarEvent[]
  locale: string
  emptyLabel: string
  onEventClick?: (event: KCalendarEvent) => void
}) {
  const grouped = useMemo(() => {
    const visible = events
      .filter((event) => {
        const start = asDate(event.start)
        const end = eventEnd(event)
        return start < range.end && end > range.start
      })
      .sort((a, b) => asDate(a.start).getTime() - asDate(b.start).getTime())
    const groups: Array<{ day: Date; events: KCalendarEvent[] }> = []
    for (const event of visible) {
      const day = startOfDay(asDate(event.start))
      const last = groups[groups.length - 1]
      if (last && sameDay(last.day, day)) last.events.push(event)
      else groups.push({ day, events: [event] })
    }
    return groups
  }, [events, range])

  if (!grouped.length) {
    return (
      <div className="flex min-h-40 flex-1 items-center justify-center p-6 text-sm text-[var(--kg-text-muted)]">
        {emptyLabel}
      </div>
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <div className="flex flex-col gap-4">
        {grouped.map((group) => (
          <div key={dateKey(group.day)}>
            <div className="mb-1.5 text-xs font-semibold text-[var(--kg-text-secondary)]">
              {formatDayLong(group.day, locale)}
            </div>
            <div className="flex flex-col gap-1">
              {group.events.map((event) => (
                <button
                  key={event.id}
                  type="button"
                  className="flex min-w-0 items-start gap-3 rounded-[var(--kg-radius)] border border-[var(--kg-border)] border-l-[3px] bg-[var(--kg-surface)] px-3 py-2 text-left hover:bg-[var(--kg-surface-hover)]"
                  style={eventPillStyle(event)}
                  onClick={() => onEventClick?.(event)}
                >
                  <span className="w-28 shrink-0 text-xs text-[var(--kg-text-muted)]">
                    {event.allDay ? '' : eventRangeLabel(event, locale)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[var(--kg-text)]">
                      {event.title}
                    </span>
                    {event.subtitle ? (
                      <span className="block truncate text-xs text-[var(--kg-text-muted)]">
                        {event.subtitle}
                      </span>
                    ) : null}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
