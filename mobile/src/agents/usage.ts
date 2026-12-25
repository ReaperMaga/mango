import type { AgentUsage } from '~/agents/types'
import type { AgentId } from '~/types/chat'
import { envPath } from '~/utils/envPath'
import { backend } from '@/remote'
import { answered, pageMockState } from '@/remote/mockStates'
import { AGENT_HOME } from '@/remote/shell'
import { t } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { adapters } from './adapters'

/** OpenCode reports the OpenCode Go allowance and Console budgets once its account is connected. */
export const hasUsage = (agent: AgentId): boolean => !!adapters[agent]?.readUsage

/** Plausible numbers for the web preview, which has no CLI to ask (labelled as simulated where shown). */
function sampleUsage(agent: AgentId): AgentUsage {
  const now = Date.now()
  const h = 60 * 60 * 1000
  return agent === 'claude'
    ? {
        plan: 'Max',
        windows: [
          { id: 'five-hour', label: '5-hour', percent: 38, resetsAt: now + 2.6 * h },
          { id: 'weekly', label: 'Weekly', percent: 84, resetsAt: now + 52 * h },
          { id: 'weekly:opus', label: 'Weekly · Opus', percent: 41, resetsAt: now + 52 * h },
        ],
      }
    : agent === 'opencode'
    ? {
        plan: null,
        windows: [
          { id: 'rolling', label: 'Rolling', percent: 24, resetsAt: now + 3.2 * h },
          { id: 'weekly', label: 'Weekly', percent: 61, resetsAt: now + 54 * h },
          { id: 'monthly', label: 'Monthly', percent: 18, resetsAt: now + 22 * 24 * h },
        ],
      }
    : {
        plan: 'Plus',
        windows: [
          { id: 'five-hour', label: '5-hour', percent: 12, resetsAt: now + 4.1 * h },
          { id: 'weekly', label: 'Weekly', percent: 100, resetsAt: now + 30 * h },
        ],
      }
}

/**
 * The plan limits `agent`'s CLI reports in an environment's instance, read without running a turn
 * (the desktop's `readAgentUsage`: the CLI starts in the agent's home). Rejects with a message a
 * person can act on. Its `note` is the adapter's English: it comes back in the person's language.
 */
export async function readUsage(agent: AgentId, hostId: string, instance: string): Promise<AgentUsage> {
  if (!backend.real) return answered(pageMockState, () => new Promise(r => setTimeout(() => r(sampleUsage(agent)), 450)))
  const read = adapters[agent]?.readUsage
  if (!read) throw new Error(`${agent} cannot report its usage.`)
  const usage = await read(backend.spawnFor(agent, envPath({ hostId, instance, dir: AGENT_HOME })))
  return usage.note ? { ...usage, note: sayText(usage.note, t) } : usage
}
