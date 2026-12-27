/** When something happened, as people say it. The browser knows the words. */

import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

/** "now", "5 minutes ago", "yesterday"; after a week the day itself. */
export function ago(at: number, now: number): string {
  const past = Math.max(0, now - at)
  if (past < MINUTE) return relative.format(0, 'second')
  if (past < HOUR) return relative.format(-Math.floor(past / MINUTE), 'minute')
  if (past < DAY) return relative.format(-Math.floor(past / HOUR), 'hour')
  if (past < 7 * DAY) return relative.format(-Math.floor(past / DAY), 'day')
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear()
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

/** Where it leads its line. */
export function agoFirst(at: number, now: number): string {
  const text = ago(at, now)
  return text.charAt(0).toLocaleUpperCase() + text.slice(1)
}

export const exactly = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })

export function useNow(): Ref<number> {
  const now = ref(Date.now())
  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 30_000) })
  onBeforeUnmount(() => clearInterval(timer))
  return now
}
