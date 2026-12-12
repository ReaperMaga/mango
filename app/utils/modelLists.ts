import type { AgentModel } from '~/types/chat'

/**
 * A CLI's own model list with the models Mango knows that the list lacks. A model can be missing
 * because the installed CLI is older than the model (its catalog predates it) or its cached catalog
 * has not caught up. The CLI's entries and their order win; the known ones go right after "Default",
 * where a newer model belongs, so they are seen without scrolling.
 *
 * Plain TypeScript (tests run in Node).
 */
export function withKnownModels(live: AgentModel[], known: AgentModel[]): AgentModel[] {
  if (!live.length) return known
  const ids = new Set(live.map(m => m.id))
  const added = known.filter(m => m.id !== 'default' && !ids.has(m.id))
  if (!added.length) return live
  const at = live.findIndex(m => m.id === 'default') + 1
  return [...live.slice(0, at), ...added, ...live.slice(at)]
}
