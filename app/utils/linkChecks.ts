import type { GhCheck, GhItem } from '~/types/ipc'

/**
 * A pull request's checks (a GitLab merge request's pipeline jobs) as the Pull requests window shows
 * them: the ones that need a look first, and one line for all of them. Plain functions, so they run
 * in Node tests.
 */

export type CheckState = GhCheck['state']
/** Failed first, then cancelled, running, passed; neutral and skipped last. */
export const CHECK_ORDER: CheckState[] = ['failure', 'cancelled', 'pending', 'success', 'neutral', 'skipped']

export const sortChecks = (runs: readonly GhCheck[]): GhCheck[] =>
  [...runs].sort((a, b) => CHECK_ORDER.indexOf(a.state) - CHECK_ORDER.indexOf(b.state))

export interface CheckSummary {
  tone: 'success' | 'failure' | 'pending'
  text: string
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- vue-i18n's `t` and its overloads
type Translate = (key: string, ...args: any[]) => string

/** One line for all of them: what failed first, then what runs, then what passed. Null when there are none. */
export function checkSummary(item: Pick<GhItem, 'checks' | 'checkRuns'>, t: Translate): CheckSummary | null {
  const all = item.checkRuns
  if (!all.length) return item.checks ? { tone: item.checks, text: t(`links.run.${item.checks}`) } : null
  const n = (s: CheckState) => all.filter(c => c.state === s).length
  const [failed, cancelled, running, passed, skipped] = [n('failure'), n('cancelled'), n('pending'), n('success'), n('skipped') + n('neutral')]
  if (!failed && !cancelled && !running) {
    return { tone: 'success', text: skipped ? t('links.item.passedSkipped', { passed, skipped }) : t('links.item.allPassed', passed) }
  }
  const parts = [
    failed && t('links.item.nFailed', { n: failed }),
    cancelled && t('links.item.nCancelled', { n: cancelled }),
    running && t('links.item.nRunning', { n: running }),
    passed && t('links.item.nPassed', { n: passed }),
  ].filter(Boolean)
  return { tone: failed || cancelled ? 'failure' : 'pending', text: parts.join(', ') }
}
