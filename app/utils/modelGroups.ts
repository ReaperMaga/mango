import type { AgentId, AgentModel } from '~/types/chat'

/**
 * A model list as its menus show it. OpenCode names every model `provider/model`: repeated on each row, the
 * provider takes the room the name needs. So its models stand under their provider's name, OpenCode Go first
 * (the plan people have it for), and a row says only the model.
 *
 * Plain TypeScript (tests run in Node).
 */
export interface ListedModel {
  model: AgentModel
  /** What the row says. */
  name: string
  /** Whose model it is, for a search result that stands without its heading. */
  provider?: string
  /** The heading over this row: the first of its provider. */
  head?: string
}

/** More models than this are searched rather than read: their menu shows a search field. */
const MANY = 12
export const manyModels = (n: number) => n > MANY

/** OpenCode's own providers by the names it sells them under; any other goes by its id. */
const PROVIDERS: Record<string, string> = { 'opencode-go': 'OpenCode Go', 'opencode': 'OpenCode Zen' }

export function listedModels(agent: AgentId, models: AgentModel[]): ListedModel[] {
  if (agent !== 'opencode') return models.map(model => ({ model, name: model.label }))
  const plain: ListedModel[] = []
  const groups = new Map<string, ListedModel[]>()
  for (const model of models) {
    const cut = model.id.indexOf('/')
    if (cut < 1) { plain.push({ model, name: model.label }); continue }
    const id = model.id.slice(0, cut)
    const provider = PROVIDERS[id] ?? id
    // A name of its own (not the id) is shown as it is.
    const name = model.label === model.id ? model.id.slice(cut + 1) : model.label
    const group = groups.get(id)
    if (group) group.push({ model, name, provider })
    else groups.set(id, [{ model, name, provider, head: provider }])
  }
  const go = groups.get('opencode-go') ?? []
  groups.delete('opencode-go')
  return [...plain, ...go, ...[...groups.values()].flat()]
}
