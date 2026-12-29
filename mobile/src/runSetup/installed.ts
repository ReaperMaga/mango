import type { AgentId } from '~/types/chat'
import type { CoordinatorCheck } from '~/types/ipc'

/** The agents a run in the environment can use; null until they are known. */
export const installedIn = (check: CoordinatorCheck | null): AgentId[] | null =>
  check && (['claude', 'codex', 'opencode'] as const).filter(agent => check.clis[agent])
