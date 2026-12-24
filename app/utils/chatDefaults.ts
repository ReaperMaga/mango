import type { AgentId } from '~/types/chat'

/**
 * What new chats start with, and where that choice can come from: a project (Settings > Projects),
 * its environment (the environment's page), or Mango's own defaults (Settings > Chats: an agent, and a
 * model and effort for each). A model and an effort belong to one agent, so a layer only supplies them
 * for the agent that actually runs.
 *
 * Plain functions with type-only imports, so `tests/` can run them in Node.
 */

/** A layer's choice. Anything missing follows the layer below it. */
export interface ChatDefaultsPrefs {
  agent?: AgentId
  model?: string
  effort?: string | null
}

/** The model and effort one agent's new chats start with (Settings > Chats). */
export type AgentDefaults = Pick<ChatDefaultsPrefs, 'model' | 'effort'>

/** A model as the agent's CLI lists it (`stores/models.ts`). */
export interface ChatDefaultsModel {
  id: string
  efforts?: string[]
}

export interface ChatDefaults {
  agent: AgentId
  model: string
  effort: string | null
}

/**
 * The agent, model and effort a new chat starts with. The project's choice comes first, then its
 * environment's, then Mango's default agent; `pick` is an agent the caller already chose (an empty
 * chat's own), and `only` an agent that must run here (a remote environment never runs a provider).
 *
 * An unset model is the agent's first. A model named beside its own agent is trusted (the CLI may
 * simply not have listed it yet); one named alone is used only while the agent offers it. An effort
 * the model does not take is dropped, so the CLI picks its own.
 *
 * `own` holds Mango's defaults per agent, used when no layer names a model. An environment that chose the
 * agent without a model wants the agent's own default there, so it does not take them. Their effort goes
 * only with their model. With `remote`, their model must be one the environment's CLI offers.
 */
export function resolveChatDefaults(opts: {
  project?: ChatDefaultsPrefs | null
  environment?: ChatDefaultsPrefs | null
  defaultAgent: AgentId
  own?: Partial<Record<AgentId, AgentDefaults>>
  remote?: boolean
  pick?: AgentId | null
  only?: AgentId | null
  /** The models the agent offers where it runs. */
  models: (agent: AgentId) => ChatDefaultsModel[]
}): ChatDefaults {
  const layers = [opts.project, opts.environment].filter((l): l is ChatDefaultsPrefs => !!l)
  const agent = opts.only ?? opts.pick ?? layers.find(l => l.agent)?.agent ?? opts.defaultAgent
  const list = opts.models(agent)
  /** A layer's choice counts for the agent that runs: none, or the same one. */
  const forAgent = (l: ChatDefaultsPrefs) => !l.agent || l.agent === agent

  const modelLayer = layers.find(l => (l.model ?? '').trim() && forAgent(l))
  const own = modelLayer || opts.environment?.agent === agent ? undefined : opts.own?.[agent]
  const named = (modelLayer?.model ?? own?.model ?? '').trim()
  const trusted = modelLayer ? modelLayer.agent === agent : !opts.remote
  const model = !named ? (list[0]?.id ?? 'default')
    : trusted || list.some(m => m.id === named) ? named
      : (list[0]?.id ?? named)

  const wantedEffort = layers.find(l => l.effort && forAgent(l))?.effort
    ?? (own && (!named || model === named) ? own.effort : null) ?? null
  const entry = list.find(m => m.id === model)
  const effort = wantedEffort && (!entry?.efforts?.length || entry.efforts.includes(wantedEffort)) ? wantedEffort : null

  return { agent, model, effort }
}
