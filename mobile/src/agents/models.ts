import { useEffect } from 'react'
import { create } from 'zustand'
import { AGENTS, type AgentId, type AgentModel } from '~/types/chat'
import { parseEnvPath, placeKey } from '~/utils/envPath'
import { withKnownModels } from '~/utils/modelLists'
import { modelTitle } from '~/utils/modelNames'
import { backend } from '@/remote'
import { answered, pageMockState } from '@/remote/mockStates'
import { useNetwork } from '@/state/network'
import { modelsAcross } from '@/state/prefsModel'
import { adapters } from './adapters'

/** As on the desktop, the CLI and its account belong to an instance, across projects and worktrees. */
const FRESH_MS = 30 * 60 * 1000
const keyOf = (agent: AgentId, path: string) => `${agent}\n${placeKey(path)}`

interface Catalog {
  models: AgentModel[]
  fetchedAt?: number
  loading?: boolean
  failed?: boolean
}

const useCatalogs = create<Record<string, Catalog | undefined>>(() => ({}))
const inflight = new Map<string, Promise<void>>()

export function cachedCatalog(agent: AgentId, path: string): Catalog {
  return useCatalogs.getState()[keyOf(agent, path)] ?? { models: AGENTS[agent].models }
}

export function modelLabel(name: string): string {
  return modelTitle(name.replace(/^gpt(?=-)/, 'GPT'))
}

/** Read the catalog without a turn. A failed refresh leaves the previous answer usable. */
export function refreshAgentModels(agent: AgentId, path: string, force = false): Promise<void> {
  const list = adapters[agent]?.listModels
  const loc = parseEnvPath(path)
  if (!list || !loc || useNetwork.getState().online === false) return Promise.resolve()
  const key = keyOf(agent, path)
  const running = inflight.get(key)
  if (running) return running
  const previous = cachedCatalog(agent, path)
  if (!force && !previous.failed && previous.fetchedAt != null && Date.now() - previous.fetchedAt < FRESH_MS) return Promise.resolve()

  useCatalogs.setState({ [key]: { ...previous, loading: true, failed: false } })
  const job = Promise.resolve()
    .then(() => answered(pageMockState, () => list(backend.spawnFor(agent, path), loc.dir)))
    .then(live => {
      if (!live.length) throw new Error('Empty model list')
      const known = AGENTS[agent].models
      const named = live.map(m => ({ ...m, label: modelLabel(m.label) }))
      if (!named.some(m => m.id === 'default')) named.unshift(known[0]!)
      const models = withKnownModels(named, known)
      useCatalogs.setState({ [key]: { models, fetchedAt: Date.now() } })
    })
    .catch(() => useCatalogs.setState({ [key]: { ...previous, failed: true } }))
    .finally(() => inflight.delete(key))
  inflight.set(key, job)
  return job
}

/** What several places answered for one agent, as one: every model any of them lists, once. */
export function catalogAcross(agent: AgentId, paths: readonly string[], catalogs = useCatalogs.getState()) {
  const asked = paths.map(p => catalogs[keyOf(agent, p)]).filter(c => c != null)
  return {
    models: modelsAcross(asked.filter(c => c.fetchedAt).map(c => c.models), AGENTS[agent].models),
    loading: asked.some(c => c.loading),
    // A place without this agent is no news while another one answers.
    failed: asked.length > 0 && asked.every(c => c.failed),
  }
}

/** The models new chats can start with (Settings > Chats). While `open`, `agent`'s are read in every place, unless they were lately. */
export function useModelsAcross(agent: AgentId, paths: readonly string[], open: boolean) {
  const catalogs = useCatalogs()
  const offline = useNetwork(s => s.online === false)
  const where = paths.join('\n')
  const canRefresh = paths.length > 0 && !!adapters[agent]?.listModels && !offline
  useEffect(() => {
    if (open && canRefresh) for (const p of where.split('\n')) void refreshAgentModels(agent, p)
  }, [open, agent, where, canRefresh])
  return {
    of: (a: AgentId) => catalogAcross(a, paths, catalogs),
    refresh: canRefresh ? () => { for (const p of paths) void refreshAgentModels(agent, p, true) } : undefined,
  }
}

/** The picker and Mission Control share the same answer, including any version behind an alias. */
export function useAgentModels(agent: AgentId, path: string | null | undefined, model: string, open = false) {
  const key = path ? keyOf(agent, path) : null
  const catalog = useCatalogs(s => key ? s[key] : undefined)
  const offline = useNetwork(s => s.online === false)
  // Resolve short aliases on sight. Other models can wait until the picker opens.
  const alias = agent === 'claude' && model !== 'default' && AGENTS.claude.models.some(m => m.id === model)
  const canRefresh = !!path && !!adapters[agent]?.listModels && !offline
  useEffect(() => {
    if (alias && canRefresh && path) void refreshAgentModels(agent, path)
  }, [alias, agent, path, canRefresh])
  useEffect(() => {
    if (open && canRefresh && path) void refreshAgentModels(agent, path)
  }, [open, agent, path, canRefresh])
  const models = catalog?.models ?? AGENTS[agent].models
  const current = models.find(m => m.id === model)
  return {
    models, current, label: current?.label ?? modelLabel(model),
    loading: catalog?.loading,
    failed: catalog?.failed || offline,
    refresh: canRefresh && path ? () => refreshAgentModels(agent, path, true) : undefined,
  }
}
