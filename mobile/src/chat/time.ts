import { useEffect, useState } from 'react'
import { timeTexts } from '~/utils/timeText'
import { formatLocale, lookup } from '@/i18n'

/** The desktop's times and durations in the phone's language. */
export const { shortAgo, formatDuration, sameDay, dayLabel } = timeTexts(lookup, formatLocale)

/** The time of day, as a message and a reply end with it. */
export const clockOf = (at: number): string => new Date(at).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' })

/** A ticking "now", so relative times refresh (every 30s by default). */
export function useNow(interval = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(id)
  }, [interval])
  return now
}
