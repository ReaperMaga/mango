import type { Orchestration } from '~/types/orchestration'
import { graphTitle } from '~/utils/runGraph'
import { redactCredentials } from '~/utils/runRedaction'
import type { Step } from '~/utils/runSteps'
import type { Translate } from '@/i18n'
import { sayText } from '@/i18n/ofText'

/** An error as the person reads it: Mango's own words in their language, anything else (a server's, git's) as it was said, without its secrets. */
export const problemText = (error: string, t: Translate): string => sayText(error, t, redactCredentials)

/** The same for what was thrown. */
export const problemOf = (e: unknown, t: Translate) => problemText((e instanceof Error ? e.message : String(e)).trim(), t)

/**
 * A question as the person reads it. Mango writes some itself, one reason to a line (`closureHolds` in
 * `~/utils/runDecisions`): those lines are in their language, everything else is as it was asked.
 */
export const questionText = (question: string, t: Translate): string => question.split('\n').map(line => problemText(line, t)).join('\n')

/** The name of the step a question is, for Mango's own ones in the person's language; null for every other step. */
export function questionTitle(run: Orchestration, step: Step, t: Translate): string | null {
  const asked = step.kind === 'question' ? run.decisions?.find(d => d.id === step.decision) : undefined
  return asked ? graphTitle(questionText(asked.question, t)) : null
}
