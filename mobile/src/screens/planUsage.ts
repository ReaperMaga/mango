import type { AgentUsage } from '~/agents/types'
import { cliOf, isProvider, type AgentId } from '~/types/chat'
import { parseEnvPath } from '~/utils/envPath'

/** How long a plan-limits reading is reused: opening the sheet again soon does not ask the environment again. */
export const PLAN_USAGE_TTL_MS = 60_000

/**
 * Where an agent's plan limits are read for a chat: the environment and instance its project is in.
 * Null when there is nothing to ask: a provider and OpenCode have no plan limits to read here, and a path that is
 * not in an environment has no CLI of the phone's to start.
 */
export function planUsageTarget(agent: AgentId, projectPath: string): { hostId: string; instance: string } | null {
  if (isProvider(agent)) return null
  // OpenCode has no plan windows.
  if (cliOf(agent) === 'opencode') return null
  const loc = parseEnvPath(projectPath)
  return loc ? { hostId: loc.hostId, instance: loc.instance } : null
}

export const planUsageKey = (agent: AgentId, t: { hostId: string; instance: string }) => `${agent}|${t.hostId}|${t.instance}`

/** A reading to reuse (young enough), or null. */
export function freshUsage(entry: { at: number; usage: AgentUsage } | undefined, now = Date.now()): AgentUsage | null {
  return entry && now - entry.at < PLAN_USAGE_TTL_MS ? entry.usage : null
}
