import type { UsageWindow } from '~/agents/types'
import { usageWords } from '~/utils/usageWords'
import { formatLocale, lookup, t } from '@/i18n'

/**
 * The words for an agent's plan limits (the desktop's `UsageList.vue` and `utils/usageSummary.ts`), in the language
 * shown when they are asked for.
 */

/** How full a usage window is: its bar and number take a colour at 80% and another when it is used up. */
export type UsageLevel = 'ok' | 'high' | 'full'
export const usageLevel = (percent: number): UsageLevel => (percent >= 100 ? 'full' : percent >= 80 ? 'high' : 'ok')

/** "84%", "84 %". */
export const percentText = (percent: number): string => t('m.usage.percent', { n: Math.round(percent) })

/** A window's name: "5-hour", "Weekly", "Weekly · Opus". One the desktop has no word for keeps the CLI's. */
export const { limitLabel, shortIn } = usageWords(lookup)

/** "Resets in 2 h 36 min", "Resets Wed 21:00", "Resets 16 Dec". */
export function resetText(at: number | null, now = Date.now()): string {
  if (at === null) return ''
  const mins = Math.ceil((at - now) / 60_000)
  if (mins <= 0) return t('shell.usage.resetting')
  if (mins < 60) return t('shell.usage.resetsMin', { n: mins })
  if (mins < 24 * 60) return t('shell.usage.resetsHours', { h: Math.floor(mins / 60), m: mins % 60 })
  const locale = formatLocale()
  const date = new Date(at)
  const when = mins < 6 * 24 * 60
    ? `${date.toLocaleDateString(locale, { weekday: 'short' })} ${date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`
    : date.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
  return t('shell.usage.resetsAt', { when })
}

/** The fullest limit in a few words, as the desktop's list of agents says it: "84% weekly", "Limit · back in 6h". Empty without one. */
export function fullestLimit(windows: readonly UsageWindow[], now = Date.now()): string {
  const w = windows.reduce<UsageWindow | null>((best, x) => (!best || x.percent > best.percent ? x : best), null)
  if (!w) return ''
  if (usageLevel(w.percent) !== 'full') return t('shell.usage.short', { percent: Math.max(0, Math.round(w.percent)), window: limitLabel(w, true) })
  return w.resetsAt !== null && w.resetsAt > now ? t('shell.usage.backIn', { left: shortIn(w.resetsAt - now) }) : t('shell.usage.reached')
}

/** A plan as its vendor writes it: the CLIs say "max", people say "Max". */
export const planName = (plan: string): string => plan.charAt(0).toUpperCase() + plan.slice(1)
