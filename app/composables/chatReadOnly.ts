import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'

/**
 * Nobody writes in this chat here: it belongs to a run of the Orchestrator, of either kind, that is driven somewhere else, or
 * whose agent takes no words (a reviewer, a slice that is over).
 */
export const chatReadOnly = (threadId: string): boolean =>
  useOrchestrator().chatReadOnly(threadId) || useSlices().chatReadOnly(threadId)
