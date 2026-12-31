/**
 * Calendar adapters. Canonical values stay Gregorian UTC instants / ISO dates;
 * adapters translate civil dates, format displays and parse user input.
 */
export type CalendarParts = { year: number; month: number; day: number }

export type CalendarAdapter = {
  id: string
  name: string
  /** BCP 47 calendar identifier used by Intl (e.g. gregory, persian). */
  intlCalendar: string
  /** First day of the week in JS Date#getDay numbering (0=Sunday, 6=Saturday). */
  weekStart: number
  fromGregorian(parts: CalendarParts): CalendarParts
  toGregorian(parts: CalendarParts): CalendarParts
  daysInMonth(year: number, month: number): number
  monthName(year: number, month: number, locale: string): string
  monthNames(year: number, locale: string): string[]
  weekdayNames(locale: string, short?: boolean): string[]
  weekdaysForWeekStart(locale: string, short?: boolean): string[]
  formatInput(parts: CalendarParts): string
  parseInput(input: string): CalendarParts | null
  /** 6x7 month grid including leading/trailing days, starting at the adapter week start. */
  monthGrid(year: number, month: number): CalendarGridCell[]
}

export type CalendarGridCell = {
  parts: CalendarParts
  /** Gregorian civil date of this cell (local midnight). */
  date: Date
  inMonth: boolean
}

const GREGORIAN_MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const PERSIAN_MONTHS_EN = [
  'Farvardin', 'Ordibehesht', 'Khordad', 'Tir', 'Mordad', 'Shahrivar',
  'Mehr', 'Aban', 'Azar', 'Dey', 'Bahman', 'Esfand',
]
const PERSIAN_MONTHS_FA = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
]
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const WEEKDAYS_FA = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه']

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function normalizeDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
}

function gregorianIsLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

const gregorianMonthDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

function toJalali(gy: number, gm: number, gd: number): CalendarParts {
  const gy2 = gy - 1600
  const gm2 = gm - 1
  const gd2 = gd - 1
  let gDayNo = 365 * gy2 + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400)
  for (let i = 0; i < gm2; i++) gDayNo += gregorianMonthDays[i]
  if (gm2 > 1 && gregorianIsLeap(gy)) gDayNo++
  gDayNo += gd2
  let jDayNo = gDayNo - 79
  const jNp = Math.floor(jDayNo / 12053)
  jDayNo %= 12053
  let jy = 979 + 33 * jNp + 4 * Math.floor(jDayNo / 1461)
  jDayNo %= 1461
  if (jDayNo >= 366) {
    jy += Math.floor((jDayNo - 1) / 365)
    jDayNo = (jDayNo - 1) % 365
  }
  let i = 0
  for (; i < 11 && jDayNo >= (i < 6 ? 31 : 30); i++) {
    jDayNo -= i < 6 ? 31 : 30
  }
  return { year: jy, month: i + 1, day: jDayNo + 1 }
}

function persianIsLeap(jy: number): boolean {
  const rem = (((jy - 979) % 33) + 33) % 33
  return rem % 4 === 0 && rem !== 32
}

function toGregorian(jy: number, jm: number, jd: number): CalendarParts {
  const years = jy - 979
  const cycles = Math.floor(years / 33)
  const remYears = years - cycles * 33
  let days = cycles * 12053 + remYears * 365 + Math.floor((remYears + 3) / 4)
  for (let m = 1; m < jm; m++) days += m <= 6 ? 31 : 30
  days += jd - 1
  const ms = Date.UTC(1600, 0, 1) + (days + 79) * 86400000
  const d = new Date(ms)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }
}

function intlLocale(locale: string): string {
  if (!locale) return 'en-US'
  if (locale === 'fa') return 'fa-IR'
  return locale
}

function adapterMonthNames(year: number, month: number, locale: string, calName: string): string {
  const sample = toGregorianOrIdentity(year, month, 15, calName)
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), {
      calendar: calName,
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(sample.year, sample.month - 1, sample.day)))
  } catch {
    if (calName === 'persian') return locale.startsWith('fa') ? PERSIAN_MONTHS_FA[month - 1] : PERSIAN_MONTHS_EN[month - 1]
    return GREGORIAN_MONTHS_EN[month - 1]
  }
}

function toGregorianOrIdentity(year: number, month: number, day: number, calName: string): CalendarParts {
  return calName === 'persian' ? toGregorian(year, month, day) : { year, month, day }
}

function weekdayNames(locale: string, calName: string, short: boolean): string[] {
  const fa = locale.startsWith('fa')
  const names = fa ? WEEKDAYS_FA : WEEKDAYS_EN
  const formatter = (() => {
    try {
      return new Intl.DateTimeFormat(intlLocale(locale), {
        calendar: calName,
        weekday: short ? 'short' : 'long',
        timeZone: 'UTC',
      })
    } catch {
      return null
    }
  })()
  // 2024-01-07 is a Sunday.
  return names.map((fallback, index) => {
    if (!formatter) return short ? fallback.slice(0, 3) : fallback
    try {
      const label = formatter.format(new Date(Date.UTC(2024, 0, 7 + index)))
      return label
    } catch {
      return short ? fallback.slice(0, 3) : fallback
    }
  })
}

function makeAdapter(
  id: string,
  name: string,
  calName: string,
  weekStart: number,
  convertFrom: (p: CalendarParts) => CalendarParts,
  convertTo: (p: CalendarParts) => CalendarParts,
  daysInMonth: (y: number, m: number) => number,
): CalendarAdapter {
  return {
    id,
    name,
    intlCalendar: calName,
    weekStart,
    fromGregorian: convertFrom,
    toGregorian: convertTo,
    daysInMonth,
    monthName(year, month, locale) {
      return adapterMonthNames(year, month, locale, calName)
    },
    monthNames(year, locale) {
      return Array.from({ length: 12 }, (_, i) => adapterMonthNames(year, i + 1, locale, calName))
    },
    weekdayNames(locale, short = false) {
      return weekdayNames(locale, calName, short)
    },
    weekdaysForWeekStart(locale, short = false) {
      const all = weekdayNames(locale, calName, short)
      return Array.from({ length: 7 }, (_, i) => all[(weekStart + i) % 7])
    },
    formatInput(parts) {
      return `${parts.year}/${pad2(parts.month)}/${pad2(parts.day)}`
    },
    parseInput(input) {
      const cleaned = normalizeDigits(input.trim()).replace(/[.\-]/g, '/')
      const match = cleaned.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/)
      if (!match) return null
      const parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
      if (parts.month < 1 || parts.month > 12) return null
      if (parts.day < 1 || parts.day > daysInMonth(parts.year, parts.month)) return null
      return parts
    },
    monthGrid(year, month) {
      const first = convertTo({ year, month, day: 1 })
      const firstDate = new Date(first.year, first.month - 1, first.day)
      const offset = (firstDate.getDay() - weekStart + 7) % 7
      const cells: CalendarGridCell[] = []
      for (let i = 0; i < 42; i++) {
        const cellDate = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate() + (i - offset))
        const p = convertFrom({
          year: cellDate.getFullYear(),
          month: cellDate.getMonth() + 1,
          day: cellDate.getDate(),
        })
        cells.push({ parts: p, date: cellDate, inMonth: p.year === year && p.month === month })
      }
      return cells
    },
  }
}

export const gregorianAdapter = makeAdapter(
  'gregorian',
  'Gregorian',
  'gregory',
  0,
  (p) => p,
  (p) => p,
  (y, m) => (m === 2 && gregorianIsLeap(y) ? 29 : gregorianMonthDays[m - 1]),
)

export const persianAdapter = makeAdapter(
  'persian',
  'Persian (Jalali)',
  'persian',
  6,
  (p) => toJalali(p.year, p.month, p.day),
  (p) => toGregorian(p.year, p.month, p.day),
  (y, m) => (m <= 6 ? 31 : m <= 11 ? 30 : persianIsLeap(y) ? 30 : 29),
)

const adapters = new Map<string, CalendarAdapter>([
  [gregorianAdapter.id, gregorianAdapter],
  [persianAdapter.id, persianAdapter],
])
const aliases: Record<string, string> = { jalali: 'persian', shamsi: 'persian' }

export function registerCalendarAdapter(adapter: CalendarAdapter): void {
  adapters.set(adapter.id, adapter)
}

export function resolveCalendarId(id: string): string {
  const key = (id || '').trim().toLowerCase()
  return aliases[key] ?? key
}

export function getCalendarAdapter(id: string): CalendarAdapter {
  return adapters.get(resolveCalendarId(id)) ?? gregorianAdapter
}

export function listCalendarAdapters(): CalendarAdapter[] {
  return [...adapters.values()].sort((a, b) => a.id.localeCompare(b.id))
}

// ---- civil-date helpers (operate on local calendar days, not instants) ----

export function partsOfLocalDate(date: Date): CalendarParts {
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() }
}

export function localDateOfParts(parts: CalendarParts): Date {
  return new Date(parts.year, parts.month - 1, parts.day)
}

export function dateKeyOf(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

export function sameCivilDay(a: Date, b: Date): boolean {
  return dateKeyOf(a) === dateKeyOf(b)
}

export function addCivilDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  next.setDate(next.getDate() + days)
  return next
}

/** First Gregorian date of the adapter month containing `date`. */
export function startOfAdapterMonth(date: Date, adapter: CalendarAdapter): Date {
  const p = adapter.fromGregorian(partsOfLocalDate(date))
  return localDateOfParts(adapter.toGregorian({ year: p.year, month: p.month, day: 1 }))
}

/** First Gregorian date of the adapter month `months` away from `date`. */
export function addAdapterMonths(date: Date, months: number, adapter: CalendarAdapter): Date {
  const p = adapter.fromGregorian(partsOfLocalDate(date))
  let year = p.year
  let month = p.month + months
  while (month > 12) {
    month -= 12
    year++
  }
  while (month < 1) {
    month += 12
    year--
  }
  return localDateOfParts(adapter.toGregorian({ year, month, day: 1 }))
}

/** First day of the calendar week containing `date` for the adapter's week start. */
export function startOfAdapterWeek(date: Date, adapter: CalendarAdapter): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const diff = (day.getDay() - adapter.weekStart + 7) % 7
  return addCivilDays(day, -diff)
}
