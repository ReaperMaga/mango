import { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentUsage } from '~/agents/types'
import type { AgentId } from '~/types/chat'
import { readUsage } from '@/agents/usage'
import { freshUsage, planUsageKey, planUsageTarget } from './planUsage'

export interface PlanUsageState {
  /** Nothing to read for this chat (a provider, or no environment). */
  unavailable: boolean
  loading: boolean
  usage: AgentUsage | null
  /** As it was thrown: put it in words (`sayText`) where it is shown. */
  error: string | null
  reload: () => void
}

const cache = new Map<string, { at: number; usage: AgentUsage }>()

/**
 * The plan limits of a chat's agent, read from its CLI in the chat's environment while `active`
 * (the sheet is open). Reading spends no quota; a reading under a minute old is reused.
 */
export function usePlanUsage(agent: AgentId, projectPath: string, active: boolean): PlanUsageState {
  const target = planUsageTarget(agent, projectPath)
  const key = target ? planUsageKey(agent, target) : null
  const [state, setState] = useState<{ loading: boolean; usage: AgentUsage | null; error: string | null }>({ loading: false, usage: null, error: null })
  const latest = useRef(0)

  const load = useCallback((force: boolean) => {
    if (!target || !key) return
    const hit = force ? null : freshUsage(cache.get(key))
    if (hit) { setState({ loading: false, usage: hit, error: null }); return }
    const run = ++latest.current
    setState(s => ({ loading: true, usage: s.usage, error: null }))
    readUsage(agent, target.hostId, target.instance).then(
      (usage) => {
        cache.set(key, { at: Date.now(), usage })
        if (run === latest.current) setState({ loading: false, usage, error: null })
      },
      (e) => { if (run === latest.current) setState({ loading: false, usage: null, error: e instanceof Error ? e.message : String(e) }) },
    )
    // `target` is derived from the agent and path, which are the real dependencies.
  }, [key, agent]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (active) load(false) }, [active, load])
  const reload = useCallback(() => load(true), [load])
  return { unavailable: !target, ...state, reload }
}
