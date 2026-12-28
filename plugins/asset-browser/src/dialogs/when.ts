/** When something happened, as people say it. The browser knows the words. */

import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { formatTag } from '../i18n/language.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** Made once for each language: it costs more than using it. */
const made = new Map<string, Intl.RelativeTimeFormat>()
function relative(): Intl.RelativeTimeFormat {
  const tag = formatTag()
  let format = made.get(tag)
  if (!format) made.set(tag, format = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' }))
  return format
}

/** "now", "5 minutes ago", "yesterday"; after a week the day itself. */
export function ago(at: number, now: number): string {
  const past = Math.max(0, now - at)
  if (past < MINUTE) return relative().format(0, 'second')
  if (past < HOUR) return relative().format(-Math.floor(past / MINUTE), 'minute')
  if (past < DAY) return relative().format(-Math.floor(past / HOUR), 'hour')
  if (past < 7 * DAY) return relative().format(-Math.floor(past / DAY), 'day')
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear()
  return new Date(at).toLocaleDateString(formatTag(), { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

/** Where it leads its line. */
export function agoFirst(at: number, now: number): string {
  const text = ago(at, now)
  return text.charAt(0).toLocaleUpperCase() + text.slice(1)
}

export const exactly = (at: number) => new Date(at).toLocaleString(formatTag(), { dateStyle: 'full', timeStyle: 'short' })

export function useNow(): Ref<number> {
  const now = ref(Date.now())
  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 30_000) })
  onBeforeUnmount(() => clearInterval(timer))
  return now
}
