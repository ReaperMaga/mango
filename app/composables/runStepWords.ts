import type { Orchestration } from '~/types/orchestration'
import type { Capture } from '~/utils/runWorkspace'
import type { RunSteps } from '~/utils/runSteps'
import { runStepWords, stepRipeness, type StepSaid } from '~/utils/runWords'
import { useThreads } from '~/stores/threads'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

export type Said = StepSaid

/** The ripeness each step shows. */
export const stepDot = stepRipeness

/** How the steps of a run read (`utils/runWords.ts`), beside the Orchestrator's other words. */
export function useStepWords(source: () => { run: Orchestration; steps: RunSteps; taken: Map<string, Capture[]> }) {
  const words = useOrchestratorWords()
  const threads = useThreads()
  return { ...words, ...runStepWords({
    t: words.lookup, words, source,
    chatOf: (run, persona) => { const chat = threads.byId(run.chats[persona]); return chat && threads.shown(chat) },
  }) }
}
