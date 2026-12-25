import type { ThreadStatus } from '~/types/chat'
import type { Step, StepState } from '~/utils/runSteps'
import { runStepWords, runWords, stepRipeness, type RunLookup, type StepSaid } from '~/utils/runWords'
import { modelLabel, useModelsAcross } from '@/agents/models'
import { useT, type Key } from '@/i18n'
import type { TextTone } from '@/ui'
import type { RunData } from './data'
import { workerName } from './memberName'
import { questionTitle } from './problem'

/** The ink of what a step says about itself. */
export const SAID: Record<NonNullable<StepSaid['tone']>, Extract<TextTone, 'running' | 'waiting' | 'error' | 'done'>> = {
  'is-run': 'running', 'is-wait': 'waiting', 'is-fail': 'error', 'is-done': 'done',
}
/** The ripeness a step shows. */
export const stepDot: (s: StepState) => ThreadStatus | 'idle' = stepRipeness

/** The Orchestrator's words for one run, in the phone's language: the desktop's own (`~/utils/runWords`). */
export function useRunWords(data: RunData) {
  const t = useT()
  // Only what is known already: nothing here asks a CLI for its models.
  const models = useModelsAcross('claude', [data.path], false)
  const lookup: RunLookup = (key, values, count) => t(key as Key, values, count)
  const words = runWords({
    t: lookup,
    modelLabel: (agent, model) => models.of(agent).models.find(m => m.id === model)?.label ?? modelLabel(model),
    workerName: workerName(t),
  })
  const steps = runStepWords({ t: lookup, words, source: () => data, chatOf: (_, persona) => data.chats[persona] })
  return {
    t,
    ...words,
    ...steps,
    title: (s: Step) => questionTitle(data.run, s, t) ?? steps.title(s),
    fullTitle: (s: Step) => questionTitle(data.run, s, t) ?? steps.fullTitle(s),
  }
}
export type PhoneRunWords = ReturnType<typeof useRunWords>
