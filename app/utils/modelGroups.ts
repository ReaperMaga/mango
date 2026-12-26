import type { AgentId, AgentModel } from '~/types/chat'
import { readableModel } from './modelNames.ts'

/**
 * A model list as the model picker shows it (components/model/ModelPicker.vue): in groups, with names to read, and
 * searched over every agent. OpenCode names each model `provider/model`, so its models stand under their provider's
 * name, OpenCode Go first (the plan people have it for). Claude Code's pinned versions stand apart from its aliases.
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
  /** The heading over the group; none: only a line sets it apart. */
  head?: string
  models: ListedModel[]
}

/** More models than this are searched rather than read: their list shows the search field from the start. */
const MANY = 12
export const manyModels = (n: number) => n > MANY

/** OpenCode's own providers by the names it sells them under; any other goes by its id. */
const PROVIDERS: Record<string, string> = { 'opencode-go': 'OpenCode Go', 'opencode': 'OpenCode Zen' }

function fromOpenCode(model: AgentModel, cut: number): ListedModel {
  const id = model.id.slice(0, cut)
  const rest = model.id.slice(cut + 1)
  const slash = rest.lastIndexOf('/')
  const free = /[-:]free$/i.test(rest)
  // A name of its own (not the id) is shown as it is.
  const name = model.label === model.id ? readableModel(free ? rest.slice(0, -5) : rest) : model.label
  return { model, name, provider: PROVIDERS[id] ?? id, ...(slash > 0 ? { vendor: rest.slice(0, slash) } : {}), ...(free ? { free } : {}) }
}

export function modelGroups(agent: AgentId, models: AgentModel[]): ModelGroup[] {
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
    const id = model.id.slice(0, cut)
    const group = groups.get(id)
    if (group) group.push(listed)
    else groups.set(id, [listed])
  }
  const named = [...groups].sort(([a], [b]) => Number(b === 'opencode-go') - Number(a === 'opencode-go'))
    .map(([, list]) => ({ head: list[0]!.provider, models: list }))
  return [{ models: plain }, { models: apart }, ...named].filter(g => g.models.length)
}

const words = (query: string) => query.trim().toLowerCase().split(/\s+/).filter(Boolean)

/** The models that hold every word of `query` in their name, id, hint, provider or agent; those named so come first. */
export function findModels(agentName: string, groups: ModelGroup[], query: string): ListedModel[] {
  const w = words(query)
  if (!w.length) return []
  const holds = (...text: Array<string | undefined>) => {
    const hay = text.filter(Boolean).join(' ').toLowerCase()
    return w.every(x => hay.includes(x))
  }
  const hits = groups.flatMap(g => g.models).filter(m => holds(m.name, m.model.id, m.model.hint, m.provider, agentName))
  const byName = (m: ListedModel) => Number(!holds(m.name, m.model.id))
  return hits.sort((a, b) => byName(a) - byName(b))
}

/** `text` in pieces, the parts that match a word of `query` marked. */
export function markWords(text: string, query: string): Array<{ s: string; hit: boolean }> {
  const w = words(query).sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!w.length) return [{ s: text, hit: false }]
  return text.split(new RegExp(`(${w.join('|')})`, 'gi')).map((s, i) => ({ s, hit: i % 2 === 1 })).filter(p => p.s)
}
