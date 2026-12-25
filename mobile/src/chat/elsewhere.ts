import { t } from '@/i18n'
import { ELSEWHERE_QUIET_MS, type ElsewhereRun } from '@/state/threadModel'

/*
 * What the phone says about a run another computer has going in a chat (the desktop, usually).
 * The phone only watches: it cannot answer that computer's approvals or stop its run.
 */

/** The line under the activity in an open chat: where it runs, and how stale the news is. */
export function elsewhereCaption(run: ElsewhereRun, now: number): string {
  const quiet = now - run.at
  if (run.at <= 0 || quiet <= ELSEWHERE_QUIET_MS) return t('m.chat.elsewhere')
  const min = Math.floor(quiet / 60000)
  return t('m.chat.elsewhereQuiet', { time: min < 60 ? t('common.time.m', { n: min }) : t('common.time.h', { n: Math.floor(min / 60) }) })
}

/** The second line of a chat's row in a list. */
export function elsewhereSubtitle(run: ElsewhereRun): string {
  return t(run.status === 'waiting' ? 'm.chat.elsewhereWaiting' : 'm.chat.elsewhereWorking')
}
