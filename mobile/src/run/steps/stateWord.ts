import type { StepState } from '~/utils/runSteps'
import type { Translate } from '@/i18n'

const WORDS = {
  done: 'finished', run: 'running', wait: 'waiting', fail: 'failed', hold: 'waiting', plan: 'planned', rest: 'paused', skip: 'skipped',
} as const satisfies Record<StepState, string>

/** What a step's dot shows, for who cannot see it. */
export const stateWord = (state: StepState, t: Translate) => t(`graphUI.status.${WORDS[state]}`)
