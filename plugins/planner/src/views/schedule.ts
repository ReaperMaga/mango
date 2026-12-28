import { addDays, localDate, type DateValue } from '../model.ts'
import { moment } from '../values/dates.ts'

export function shiftMonth(day: string, delta: number): string {
  const d = moment(day)
  d.setDate(1)
  d.setMonth(d.getMonth() + delta)
  return localDate(d.getTime())
}

/** Timeline uses the exact month. Calendar fills in complete Monday–Sunday weeks. */
export function monthDays(day: string, calendar: boolean): string[] {
  const first = shiftMonth(day, 0)
  const last = addDays(shiftMonth(day, 1), -1)
  const start = calendar ? addDays(first, -((moment(first).getDay() + 6) % 7)) : first
  const days = Number(last.slice(-2))
  const length = calendar ? Math.ceil((days + (moment(first).getDay() + 6) % 7) / 7) * 7 : days
  return Array.from({ length }, (_, i) => addDays(start, i))
}

/** Inclusive day range clipped to the visible window, zero-based. */
export function span(date: DateValue, days: readonly string[]): [number, number] | null {
  const start = date.start.slice(0, 10)
  const end = (date.end ?? date.start).slice(0, 10)
  if (!days.length || start > days.at(-1)! || end < days[0]!) return null
  return [days.findIndex(d => d >= start), days.findLastIndex(d => d <= end)]
}
