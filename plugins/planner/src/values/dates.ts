/** Dates as people read and type them. */

import { formatTag } from '../i18n/language.ts'
import { addDays, localDate, localDateTime, parseDate, type DateValue } from '../model.ts'

/** A date string as a local moment. */
export function moment(date: string): Date {
  const [d, t] = date.split('T') as [string, string?]
  const [y, m, day] = d.split('-').map(Number) as [number, number, number]
  const [h, min] = (t ?? '0:0').split(':').map(Number) as [number, number]
  const out = new Date(2000, 0, 1, h, min)
  // Years before 100 are not the 1900s.
  out.setFullYear(y, m - 1, day)
  return out
}

const formats = new Map<string, Intl.DateTimeFormat>()
function format(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const locale = formatTag()
  const key = `${locale}${JSON.stringify(options)}`
  let f = formats.get(key)
  if (!f) formats.set(key, (f = new Intl.DateTimeFormat(locale, options)))
  return f
}

const DAY: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
const DAY_YEAR: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }
const TIME: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }

function one(date: string, now: number, withYear: boolean): string {
  const d = moment(date)
  const year = withYear || d.getFullYear() !== new Date(now).getFullYear()
  const day = format(year ? DAY_YEAR : DAY).format(d)
  return date.includes('T') ? `${day}, ${format(TIME).format(d)}` : day
}

/** `Mar 1`, `Mar 1, 2027, 09:30`, `Mar 1 – Mar 4`. */
export function dateText(value: DateValue, now: number): string {
  if (!value.end) return one(value.start, now, false)
  const years = value.start.slice(0, 4) !== value.end.slice(0, 4)
  return `${one(value.start, now, years)} – ${one(value.end, now, years)}`
}

const capital = (s: string) => s.charAt(0).toLocaleUpperCase(formatTag()) + s.slice(1)

/** As `dateText`, with yesterday, today and tomorrow by name. */
export function nearDateText(value: DateValue, now: number): string {
  const today = localDate(now), day = value.start.slice(0, 10)
  const away = value.end ? undefined : [-1, 0, 1].find(n => addDays(today, n) === day)
  if (away === undefined) return dateText(value, now)
  const name = capital(new Intl.RelativeTimeFormat(formatTag(), { numeric: 'auto' }).format(away, 'day'))
  return value.start.includes('T') ? `${name}, ${format(TIME).format(moment(value.start))}` : name
}

export const monthText = (month: string) => capital(format({ month: 'long', year: 'numeric' }).format(moment(`${month}-01`)))
export const fullDate = (date: string) => format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(moment(date))

/** 0 Sunday … 6 Saturday, as this language's calendars start. */
export function firstWeekday(): number {
  try {
    const l = new Intl.Locale(formatTag()) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } }
    return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7
  } catch {
    return 1
  }
}

/** Short names, starting with that day. */
export function weekdayNames(first: number): string[] {
  // 2023-01-01 was a Sunday.
  return Array.from({ length: 7 }, (_, i) => format({ weekday: 'short' }).format(new Date(2023, 0, 1 + first + i)))
}

/** The month some months later: `2026-03`. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}

/** The same day some months later, or that month's last. */
export function sameDayIn(date: string, n: number): string {
  const month = addMonths(date.slice(0, 7), n)
  const last = addDays(`${addMonths(month, 1)}-01`, -1)
  const day = `${month}-${date.slice(8, 10)}`
  return day > last ? last : day
}

/** Days from today, in every language whichever shows. */
const DAYS = new Map([
  ['today', 0], ['tomorrow', 1], ['yesterday', -1],
  ['heute', 0], ['morgen', 1], ['gestern', -1], ['übermorgen', 2], ['vorgestern', -2],
  ['сегодня', 0], ['завтра', 1], ['вчера', -1], ['послезавтра', 2], ['позавчера', -2],
])
const NOW = new Set(['now', 'jetzt', 'сейчас'])
const AHEAD = /^([+-]\d{1,4})\s*(?:(?:d|days?|t|tage?n?|д|дн|день|дня|дней)|(w|weeks?|wo|wochen?|н|нед|недел[яюиь]))?\.?$/

/** `24.12.2026`, `24.12.26` and `24.12.` (this year's) as ISO: the day first, as German and Russian write it. */
function dotted(text: string, today: string): string {
  return text.replace(/(?<![\d.])(\d{1,2})\.(\d{1,2})(?:\.(\d{4}|\d{2}))?\.?(?![\d.])/g, (_, d: string, m: string, y: string | undefined) => {
    const year = !y ? today.slice(0, 4) : y.length === 2 ? `20${y}` : y
    return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  })
}

/** ISO dates, dates with dots, and the few words people use: today, tomorrow, yesterday, now, +3, +2w. */
export function readDate(text: string, now: number): DateValue | null {
  const t = text.trim().toLowerCase()
  const today = localDate(now)
  if (NOW.has(t)) return { start: localDateTime(now) }
  const away = DAYS.get(t)
  if (away !== undefined) return { start: addDays(today, away) }
  const rel = AHEAD.exec(t)
  if (rel) return { start: addDays(today, Number(rel[1]) * (rel[2] ? 7 : 1)) }
  const iso = text.trim().replace(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?!\d)/, (_, y: string, m: string, d: string) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)
  return parseDate(dotted(iso, today).replace(/\s+(?:bis|по|до)\s+/i, ' to ').replace(/([ T])(\d:\d\d)/g, (_, a: string, b: string) => `${a}0${b}`))
}
