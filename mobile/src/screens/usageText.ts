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
export const { limitLabel } = usageWords(lookup)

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

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "you@example.com · Max · claude.ai": what the CLI says about the account, in the order a person looks for it. */
export function accountLine(a: { account: string | null; organization: string | null; plan: string | null; method: string | null }): string {
  return [a.account, a.organization, a.plan ? cap(a.plan) : null, a.method].filter(Boolean).join(' · ')
}
