import type { UsageWindow } from '~/agents/types'
import type { MessageLookup } from './chatTextRules.ts'

/**
 * How a plan's limits are called, in the language of the `t` given. Plain TypeScript for the desktop
 * (`usageSummary.ts`) and the phone (`mobile/src/screens/usageText.ts`).
 */
export function usageWords(t: MessageLookup) {
  /** "42m", "2h 36m", "2d 4h": time until a reset, at the two largest units. */
  function shortIn(ms: number): string {
    const mins = Math.max(1, Math.ceil(ms / 60_000))
    if (mins < 60) return t('common.time.m', { n: mins })
    const h = Math.floor(mins / 60)
    if (h < 24) return mins % 60 ? t('common.time.hm', { h, m: mins % 60 }) : t('common.time.h', { n: h })
    const d = Math.floor(h / 24)
    return h % 24 ? t('shell.usage.dh', { d, h: h % 24 }) : t('common.time.d', { n: d })
  }

  /** A window's name: "Weekly", "5-hour", "Weekly · Opus"; `inline` within a sentence: "weekly", "weekly · opus". */
  function limitLabel(w: Pick<UsageWindow, 'id' | 'label'>, inline = false): string {
    if (w.id === 'five-hour') return t('shell.usage.fiveHour')
    if (w.id === 'weekly') return inline ? t('shell.usage.weeklyInline') : t('shell.usage.weekly')
    if (w.id === 'rolling') return inline ? t('shell.usage.rollingInline') : t('shell.usage.rolling')
    if (w.id === 'monthly') return inline ? t('shell.usage.monthlyInline') : t('shell.usage.monthly')
    if (w.id.startsWith('weekly:')) {
      const model = w.label.split(' · ')[1] ?? w.id.slice('weekly:'.length)
      return inline ? t('shell.usage.weeklyModelInline', { model: model.toLowerCase() }) : t('shell.usage.weeklyModel', { model })
    }
    if (w.id.startsWith('budget:')) {
      const model = w.label.split(' · ')[1]
      return model
        ? (inline ? t('shell.usage.budgetModelInline', { model }) : t('shell.usage.budgetModel', { model }))
        : (inline ? t('shell.usage.budgetInline') : t('shell.usage.budget'))
    }
    const mins = Number(/^window:(\d+)$/.exec(w.id)?.[1])
    if (mins) return mins % 1440 === 0 ? t('shell.usage.days', mins / 1440) : mins % 60 === 0 ? t('shell.usage.hours', mins / 60) : t('shell.usage.minutes', mins)
    return inline ? w.label.toLowerCase() : w.label
  }

  return { shortIn, limitLabel }
}
