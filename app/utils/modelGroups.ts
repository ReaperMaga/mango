import type { AgentId, AgentModel } from '~/types/chat'
import { readableModel } from './modelNames.ts'

/**
 * A model list as the model menu shows it (components/model/ModelPicker.vue): in groups, with names to read. OpenCode
 * names each model `provider/model`, so its models stand under their provider's name, OpenCode Go first (the plan
 * people have it for). Claude Code's pinned versions stand apart from its aliases, as older ones. The order inside a
 * group is the list's own, newest first.
 *
 * Plain TypeScript (tests run in Node).
 */
export interface ListedModel {
  model: AgentModel
  /** What the row says. */
  name: string
  /** OpenCode's provider. */
  provider?: string
  /** Who makes it, where the provider resells several (`openrouter/z-ai/glm-5.4`). */
  vendor?: string
  free?: boolean
}
export interface ModelGroup {
  /** The heading over the group. */
  head?: string
  /** Earlier versions of the models before them: the heading says so, and a row needs no second line. */
  older?: true
  models: ListedModel[]
}

/** More models than this are searched rather than read: their list shows the search field from the start. */
const MANY = 12
export const manyModels = (n: number) => n > MANY

/** OpenCode's own providers by the names it sells them under; any other goes by its id. */
const PROVIDERS: Record<string, string> = { 'opencode-go': 'OpenCode Go', 'opencode': 'OpenCode Zen' }

/** The provider in a `provider/model` id of OpenCode's, by its name. */
export function providerOf(id: string): string {
  const provider = id.slice(0, id.indexOf('/'))
  return PROVIDERS[provider] ?? provider
}

function fromOpenCode(model: AgentModel, cut: number): ListedModel {
  const rest = model.id.slice(cut + 1)
  const slash = rest.lastIndexOf('/')
  const free = /[-:]free$/i.test(rest)
  // The row says "Free" at its end: said in the name too, as OpenCode has it, it would be there twice. A button has only
  // the name, so there it stays: the same model may be sold as well.
  const label = model.label === model.id ? readableModel(rest) : model.label
  const name = free ? label.replace(/[\s:-]*\(?\bfree\)?$/i, '') || label : label
  return { model, name, provider: providerOf(model.id), ...(slash > 0 ? { vendor: rest.slice(0, slash) } : {}), ...(free ? { free } : {}) }
}

/** `first`: the model that stands before every provider's (the one the agent runs by itself). */
export function modelGroups(agent: AgentId, models: AgentModel[], first?: string): ModelGroup[] {
  const plain: ListedModel[] = []
  const apart: ListedModel[] = []
  const groups = new Map<string, ListedModel[]>()
  for (const model of models) {
    const cut = agent === 'opencode' ? model.id.indexOf('/') : -1
    if (cut < 1) {
      (agent === 'claude' && model.id.startsWith('claude-') ? apart : plain).push({ model, name: model.label })
      continue
    }
    const listed = fromOpenCode(model, cut)
    if (model.id === first) { plain.unshift(listed); continue }
    const id = model.id.slice(0, cut)
    const group = groups.get(id)
    if (group) group.push(listed)
    else groups.set(id, [listed])
  }
  const named = [...groups].sort(([a], [b]) => Number(b === 'opencode-go') - Number(a === 'opencode-go'))
    .map(([, list]) => ({ head: list[0]!.provider, models: list }))
  return [{ models: plain }, { older: true as const, models: apart }, ...named].filter(g => g.models.length)
}

const words = (query: string) => query.trim().toLowerCase().split(/\s+/).filter(Boolean)

/** Whether every word of `query` is in the model's name, id, provider or maker. Nothing typed: every model. */
export function modelMatches({ name, model, provider, vendor }: ListedModel, query: string): boolean {
  const hay = [name, model.id, provider, vendor].filter(Boolean).join(' ').toLowerCase()
  return words(query).every(w => hay.includes(w))
}
