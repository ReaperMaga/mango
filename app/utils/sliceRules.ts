import type { AgentId } from '~/types/chat'
import type { GitBranchList } from '~/types/ipc'
import type { Choice, RunAction, SliceRun } from '~/types/slices'
import { LAST, LIMITS, PLAN } from '../slices/contract.ts'
import { isSettled, sliceOf } from '../slices/record.ts'

/** Small decisions of `stores/slices.ts` about a run, plain so that `tests/slicesStore.test.ts` can ask them. */

/** A draft nobody wrote anything in. It is only this computer's: made as soon as a tab opens, it must not hide a run elsewhere. */
export const isBlank = (run: SliceRun): boolean =>
  run.status === 'draft' && !run.goal.trim() && !run.title.trim() && !run.attachments?.length && !run.source && !run.chatContext

/** Something of it works, or it waits for the person. */
export const isUnfinished = (run: SliceRun): boolean => run.status === 'running' || run.status === 'waiting'

/** What a chat of a run is for the person. */
export type ChatPart =
  /** What they write there goes to the whole run, or to this slice's builder. */
  | { writes: true; slice?: string }
  /** The reviewer's, the last look's, one of a slice that is over: to read. */
  | { writes: false }

export function chatPart(run: SliceRun, who: string): ChatPart {
  if (run.archived || run.status === 'draft') return { writes: false }
  if (who === PLAN) return { writes: true }
  const s = who === LAST ? undefined : sliceOf(run, who)
  return s && !isSettled(s) ? { writes: true, slice: s.id } : { writes: false }
}

/** Another model than the builder's: another agent's that can be used, else another of the same agent, else the same. */
export function reviewerFor(builder: Choice, agents: readonly AgentId[], models: (agent: AgentId) => readonly { id: string }[]): Choice {
  for (const agent of agents) {
    const model = agent !== builder.agent && models(agent)[0]?.id
    if (model) return { agent, model, effort: null }
  }
  const other = models(builder.agent).find(m => m.id !== builder.model && m.id !== 'default')
  return other ? { agent: builder.agent, model: other.id, effort: null } : { ...builder }
}

/** The project's main branch, which pull requests go into, by its name: here or on a remote. Null: none is known. */
export function mainBranch(list: Pick<GitBranchList, 'local' | 'remote'>): string | null {
  const names = [...list.remote.map(b => b.name.slice(b.remote.length + 1)), ...list.local.map(b => b.name)]
  return ['main', 'master', 'trunk', 'develop'].find(name => names.includes(name)) ?? null
}

/** What stands beside an action in the coordinator's inbox, for a build that does not know it: never empty. */
export function actionText(action: RunAction): string {
  const text = action.kind === 'say' ? action.text.trim() || (action.attachments ?? []).map(a => a.name).join(', ') : ''
  return (text || action.kind).slice(0, LIMITS.words)
}
