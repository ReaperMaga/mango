import type { UsageWindow } from '~/agents/types'
import { t } from '../i18n/index.ts'
import { usageWords } from './usageWords.ts'

/**
 * The one usage reading the sidebar footer shows for an agent: its tightest plan window.
 * Pure, so `tests/usageSummary.test.ts` runs it in plain Node.
 */

export type UsageTone = 'calm' | 'high' | 'full'

export interface UsageSummary {
  /** 0..100, rounded */
  percent: number
  tone: UsageTone
  /** "84% weekly", or "Limit · back in 42m" once a window is used up */
  text: string
  /** The sentence for the tooltip and screen readers. */
  long: string
}

/** The window with the highest percent; the first one wins a tie (the CLIs list the shortest first). */
export function tightest(windows: readonly UsageWindow[]): UsageWindow | null {
  let best: UsageWindow | null = null
  for (const w of windows) {
    if (typeof w.percent === 'number' && (!best || w.percent > best.percent)) best = w
  }
  return best
}

export const { shortIn, limitLabel } = usageWords(t)

export function summarize(windows: readonly UsageWindow[], now: number): UsageSummary | null {
  const w = tightest(windows)
  if (!w) return null
  const percent = Math.max(0, Math.min(100, Math.round(w.percent)))
  const tone: UsageTone = percent >= 100 ? 'full' : percent >= 80 ? 'high' : 'calm'
  const left = w.resetsAt !== null && w.resetsAt > now ? shortIn(w.resetsAt - now) : null
  if (tone === 'full') {
    return {
      percent,
      tone,
      text: left ? t('shell.usage.backIn', { left }) : t('shell.usage.reached'),
      long: left ? t('shell.usage.windowReachedResets', { window: limitLabel(w), left }) : t('shell.usage.windowReached', { window: limitLabel(w) }),
    }
  }
  const window = limitLabel(w, true)
  return {
    percent,
    tone,
    text: t('shell.usage.short', { percent, window }),
    long: left ? t('shell.usage.usedResets', { percent, window, left }) : t('shell.usage.used', { percent, window }),
  }
}
