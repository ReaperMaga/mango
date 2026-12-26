import type { AgentId, AgentModel } from '~/types/chat'

/** What the model picker (components/model/ModelPicker.vue) and the field that opens it (ModelField.vue) are given. */
export interface ModelPickerProps {
  /** Where the agents run: a project, an environment, or null for this computer. Their CLI there says which models there are. */
  where: string | null
  /** The agents to offer, in order. */
  agents: AgentId[]
  agent: AgentId
  model: string
  /** null: the model's own level. */
  effort?: string | null
  /** The agent's models, where not all of them are offered. */
  list?: (agent: AgentId) => AgentModel[]
  /** There is no effort to choose here. */
  noEffort?: boolean
  /** What an agent's "Default" row stands for here, when a setting further up decides it. */
  defaults?: (agent: AgentId) => { model: string; effort: string | null } | null
  /** The model an agent keeps for later, marked in its list. */
  kept?: (agent: AgentId) => string | undefined
  /** Ask the agent's CLI for its models again; left out: the store does, where `where` says. */
  refresh?: (agent: AgentId) => Promise<void> | void
  /** Leaving agent, model and effort to the defaults is a choice too: what they are now, and whether it is chosen. */
  follow?: { now: string; on: boolean } | null
  /** What picking this agent means, under its name. */
  note?: (agent: AgentId) => string | undefined
  /** Why this agent's models can't be picked now. */
  blocked?: (agent: AgentId) => string | undefined
  /** Offers "Ask another agent…". */
  asks?: boolean
  /** The context reading, for a composer too narrow to show it. */
  context?: string | null
  /** No way to Settings from here. */
  noSettings?: boolean
}
