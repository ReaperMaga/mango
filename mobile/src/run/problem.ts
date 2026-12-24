import { redactCredentials } from '~/utils/runRedaction'
import type { Translate } from '@/i18n'
import { keyOfText } from '@/i18n/ofText'

/** An error as the person reads it: Mango's own in their language, anything else (a server's, git's) as it was said. */
export function problemText(error: string, t: Translate): string {
  const key = keyOfText(error)
  return key ? t(key) : redactCredentials(error)
}

/**
 * A question as the person reads it. Mango writes some itself, one reason to a line (`closureHolds` in
 * `~/utils/runDecisions`): those lines are in their language, everything else is as it was asked.
 */
export const questionText = (question: string, t: Translate): string => question.split('\n').map(line => problemText(line, t)).join('\n')
