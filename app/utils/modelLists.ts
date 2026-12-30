import type { AgentModel } from '~/types/chat'
import { compareVersions, versionOf } from './modelOrder.ts'

/**
 * A CLI's own model list with the models Mango knows that the list lacks. A model can be missing
 * because the installed CLI is older than the model (its catalog predates it), its cached catalog
 * has not caught up, or the CLI no longer lists it. The CLI's entries and their order win; a known
 * one goes where its version belongs, after the last model that is not older. One newer than all
 * of them, or without a version to go by, stands on top, right after "Default".
 *
 * Plain TypeScript (tests run in Node).
 */
export function withKnownModels(live: AgentModel[], known: AgentModel[]): AgentModel[] {
  if (!live.length) return known
  const ids = new Set(live.map(m => m.id))
  const added = known.filter(m => m.id !== 'default' && !ids.has(m.id))
  if (!added.length) return live
  const all = [...live]
  /** Where the list begins, and where the next one without a version goes. */
  let top = live.findIndex(m => m.id === 'default') + 1
  for (const m of added) {
    const version = versionOf(m)
    if (!version) { all.splice(top++, 0, m); continue }
    const above = all.findLastIndex((x) => {
      const v = versionOf(x)
      return !!v && compareVersions(v, version) >= 0
    })
    all.splice(above < 0 ? top : above + 1, 0, m)
  }
  return all
}

/**
 * Several places' lists as one, each model once and as the first place has it. A model only a later
 * place lists goes after the one it follows there, so the newest stay first.
 */
export function mergeModels(lists: ReadonlyArray<readonly AgentModel[]>): AgentModel[] {
  const all: AgentModel[] = []
  for (const list of lists) {
    let at = 0
    for (const m of list) {
      const i = all.findIndex(x => x.id === m.id)
      if (i < 0) all.splice(at++, 0, m)
      else at = i + 1
    }
  }
  return all
}
