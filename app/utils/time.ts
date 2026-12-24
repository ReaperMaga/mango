import { formatLocale, t } from '../i18n/index.ts'
import { timeTexts } from './timeText.ts'

/** Times and durations in the interface language (`timeText.ts`). */
export const { shortAgo, formatDuration, sameDay, dayLabel, longAgo, fullDateTime } =
  timeTexts((key, values) => (typeof values === 'number' ? t(key, values) : t(key, values ?? {})), formatLocale)

/** A ticking "now" so relative times refresh every 30s. */
export function useNow(interval = 30_000) {
  const now = ref(Date.now())
  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => { timer = setInterval(() => (now.value = Date.now()), interval) })
  onBeforeUnmount(() => clearInterval(timer))
  return now
}
