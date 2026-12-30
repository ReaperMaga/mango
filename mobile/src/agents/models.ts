import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { AGENTS, type AgentId, type AgentModel } from '~/types/chat'
import { parseEnvPath, placeKey } from '~/utils/envPath'
import { providerOf } from '~/utils/modelGroups'
import { withKnownModels } from '~/utils/modelLists'
import { modelTitle } from '~/utils/modelNames'
import { backend } from '@/remote'
import { answered, pageMockState } from '@/remote/mockStates'
import { useNetwork } from '@/state/network'
import { modelsAcross } from '@/state/prefsModel'
import { adapters } from './adapters'

const FRESH_MS = 30 * 60 * 1000
const isFresh = (at?: number) => at != null && Date.now() - at < FRESH_MS

/** As on the desktop, the CLI and its account belong to an instance: its projects and worktrees share one list. It says nothing about defaults. */
interface SharedList {
  models: AgentModel[]
  fetchedAt?: number
  loading?: boolean
}
/** What the CLI said in one project or worktree, whose settings may name a model and an effort of their own. */
interface ProjectAnswer {
  /** "Default" as it is there. */
  standard?: AgentModel
  /** The effort each model runs at there when none is chosen, by its id. */
  efforts?: ReadonlyMap<string, string>
  fetchedAt?: number
  failed?: boolean
}
interface Catalogs {
  lists: Record<string, SharedList | undefined>
  projects: Record<string, ProjectAnswer | undefined>
}

const listKey = (agent: AgentId, path: string) => `${agent}\n${placeKey(path)}`
const projectKey = (agent: AgentId, path: string) => `${agent}\n${path}`

const useCatalogs = create<Catalogs>(() => ({ lists: {}, projects: {} }))
const keepList = (key: string, list: SharedList) => useCatalogs.setState(s => ({ lists: { ...s.lists, [key]: list } }))
const keepAnswer = (key: string, answer: ProjectAnswer) => useCatalogs.setState(s => ({ projects: { ...s.projects, [key]: answer } }))

/** The lookup each project waits for, and the last one in line for each instance's CLI. */
const inflight = new Map<string, Promise<void>>()
const lines = new Map<string, Promise<void>>()

/** The models Mango knows, without the effort it expects them to run at: a project may have set another. */
const BUILT_IN = Object.fromEntries(Object.entries(AGENTS).map(([id, a]) => [id, a.models.map(({ defaultEffort: _, ...m }) => m)])) as Record<AgentId, AgentModel[]>

/** An instance's list as one project has it. Where nobody asked, the defaults stay unknown. */
function modelsIn(models: AgentModel[], answer: ProjectAnswer | undefined): AgentModel[] {
  if (!answer?.fetchedAt) return models
  return models.map((m) => {
    if (m.id === 'default') return answer.standard ?? m
    const defaultEffort = answer.efforts?.get(m.id)
    return defaultEffort ? { ...m, defaultEffort } : m
  })
}

/** What is known for the project at `path`. `fetchedAt`: when its instance's list was read, in whichever project. */
export function cachedCatalog(agent: AgentId, path: string) {
  const { lists, projects } = useCatalogs.getState()
  const list = lists[listKey(agent, path)]
  const answer = projects[projectKey(agent, path)]
  return { models: modelsIn(list?.models ?? BUILT_IN[agent], answer), fetchedAt: list?.fetchedAt, loading: list?.loading, failed: answer?.failed }
}

export function modelLabel(name: string): string {
  return modelTitle(name.replace(/^gpt(?=-)/, 'GPT'))
}

/**
 * Ask the CLI in the project at `path`, without a turn, unless it lately answered there. An instance's CLI is asked by one
 * project at a time, the others wait for their turn. A failed lookup leaves the previous answer usable.
 */
export function refreshAgentModels(agent: AgentId, path: string, force = false): Promise<void> {
  const list = adapters[agent]?.listModels
  const loc = parseEnvPath(path)
  if (!list || !loc || useNetwork.getState().online === false) return Promise.resolve()
  const [shared, own] = [listKey(agent, path), projectKey(agent, path)]
  const running = inflight.get(own)
  if (running) return running
  const { lists, projects } = useCatalogs.getState()
  const previous = projects[own]
  if (!force && !previous?.failed && isFresh(previous?.fetchedAt)) return Promise.resolve()

  const known = BUILT_IN[agent]
  keepList(shared, { models: known, ...lists[shared], loading: true })
  if (previous?.failed) keepAnswer(own, { ...previous, failed: false })
  const job = (lines.get(shared) ?? Promise.resolve())
    .then(() => answered(pageMockState, () => list(backend.spawnFor(agent, path), loc.dir)))
    .then((live) => {
      if (!live.length) throw new Error('Empty model list')
      const fetchedAt = Date.now()
      const standard = live.find(m => m.id === 'default')
      // OpenCode's names leave out the provider, and two may sell the same model: the row says it below the name.
      const named = live.filter(m => m !== standard).map(({ defaultEffort: _, ...m }) =>
        ({ ...m, label: modelLabel(m.label), ...(agent === 'opencode' && m.id.includes('/') ? { hint: providerOf(m.id) } : {}) }))
      // Of this project's "Default" the others get only the levels to choose from.
      const unknown = { ...known[0]!, ...(standard?.efforts?.length ? { efforts: standard.efforts } : {}) }
      keepList(shared, { models: withKnownModels([unknown, ...named], known), fetchedAt, loading: true })
      keepAnswer(own, { standard, efforts: new Map(live.flatMap(m => (m.defaultEffort ? [[m.id, m.defaultEffort] as const] : []))), fetchedAt })
    })
    .catch(() => keepAnswer(own, { ...useCatalogs.getState().projects[own], failed: true }))
    .finally(() => {
      inflight.delete(own)
      if (lines.get(shared) !== job) return
      lines.delete(shared)
      keepList(shared, { ...useCatalogs.getState().lists[shared]!, loading: false })
    })
  inflight.set(own, job)
  lines.set(shared, job)
  return job
}

/** Only the list, for names and levels: what any project of the instance was answered will do, so looking at another one starts no CLI. */
export async function readModelList(agent: AgentId, path: string): Promise<void> {
  const shared = listKey(agent, path)
  while (lines.has(shared)) await lines.get(shared)
  const { lists, projects } = useCatalogs.getState()
  if (projects[projectKey(agent, path)]?.failed || !isFresh(lists[shared]?.fetchedAt)) await refreshAgentModels(agent, path)
}

/** The CLI at `path` was installed or signed in again: what it said in the projects of that instance may no longer hold. */
export function forgetProjectAnswers(agent: AgentId, path: string) {
  const here = `${listKey(agent, path)}/`
  useCatalogs.setState(s => ({ projects: Object.fromEntries(Object.entries(s.projects).filter(([key]) => !key.startsWith(here))) }))
}

/** What several places list for one agent, as one: every model any of them has, once, and nothing about a project's defaults. */
export function catalogAcross(agent: AgentId, paths: readonly string[], { lists, projects } = useCatalogs.getState()) {
  const asked = paths.flatMap((p) => {
    const list = lists[listKey(agent, p)]
    return list ? [{ ...list, failed: !!projects[projectKey(agent, p)]?.failed }] : []
  })
  return {
    models: modelsAcross(asked.filter(c => c.fetchedAt).map(c => c.models), BUILT_IN[agent]),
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
    if (open && canRefresh) for (const p of where.split('\n')) void readModelList(agent, p)
  }, [open, agent, where, canRefresh])
  return {
    of: (a: AgentId) => catalogAcross(a, paths, catalogs),
    refresh: canRefresh ? () => { for (const p of paths) void refreshAgentModels(agent, p, true) } : undefined,
  }
}

/** The models of the project at `path`, for the picker and Mission Control, with the version behind an alias. While `open`, that project is asked. */
export function useAgentModels(agent: AgentId, path: string | null | undefined, model: string, open = false) {
  const list = useCatalogs(s => path ? s.lists[listKey(agent, path)] : undefined)
  const answer = useCatalogs(s => path ? s.projects[projectKey(agent, path)] : undefined)
  const offline = useNetwork(s => s.online === false)
  // Resolve short aliases on sight. Other models can wait until the picker opens.
  const alias = agent === 'claude' && model !== 'default' && AGENTS.claude.models.some(m => m.id === model)
  const canRefresh = !!path && !!adapters[agent]?.listModels && !offline
  useEffect(() => {
    if (alias && canRefresh && path) void readModelList(agent, path)
  }, [alias, agent, path, canRefresh])
  useEffect(() => {
    if (open && canRefresh && path) void refreshAgentModels(agent, path)
  }, [open, agent, path, canRefresh])
  const shared = list?.models ?? BUILT_IN[agent]
  const models = useMemo(() => modelsIn(shared, answer), [shared, answer])
  const current = models.find(m => m.id === model)
  return {
    models, current, label: current?.label ?? modelLabel(model),
    loading: list?.loading,
    failed: answer?.failed || offline,
    refresh: canRefresh && path ? () => refreshAgentModels(agent, path, true) : undefined,
  }
}
