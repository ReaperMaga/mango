import type { AgentId, AgentModel } from '~/types/chat'

/** What the model menu (components/model/ModelPicker.vue) is given. */
export interface ModelPickerProps {
  /** Where the agents run: a project, an environment, or null for this computer. Their CLI there says which models there are. */
  where: string | null
  /** The agents to offer, in order. */
  agents: AgentId[]
  agent: AgentId
  model: string
  /** The agent's models, where not all of them are offered. */
  list?: (agent: AgentId) => AgentModel[]
  /** "Default" keeps a row of its own: in settings it means whatever the agent will use by itself, not today's model. */
  ownDefault?: boolean
  /** What an agent's "Default" row stands for here, when a setting further up decides it (with `ownDefault`). */
  defaults?: (agent: AgentId) => { model: string; effort: string | null } | null
  /** The model an agent keeps for later, marked in its list. */
  kept?: (agent: AgentId) => string | undefined
  /** Ask the agent's CLI for its models, which somebody opens; left out: the store does, where `where` says. */
  refresh?: (agent: AgentId) => Promise<void> | void
  /** Leaving agent, model and effort to the defaults is a choice too: what it is called ("Default"), what they are now, and whether it is chosen. */
  follow?: { name?: string; now: string; on: boolean } | null
  /** What picking a model of this agent means: a line under its models. */
  note?: (agent: AgentId) => string | undefined
  /** Why this agent's models can't be picked now. */
  blocked?: (agent: AgentId) => string | undefined
  /** No way to Settings from here. */
  noSettings?: boolean
}

/** The field for it in settings (ModelField.vue), with the effort beside the model. */
export interface ModelFieldProps extends ModelPickerProps {
  /** null: the model's own level. */
  effort?: string | null
  /** There is no effort to choose here. */
  noEffort?: boolean
}
