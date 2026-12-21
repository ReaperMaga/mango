import { shallowReactive, toRaw } from 'vue'
import type { Orchestration } from '../types/orchestration.ts'
import type { Thread } from '../types/chat.ts'

// Window-only invalidation. Do not retain replaced records, serialize these signals or use them to drive jobs.
const revisions = shallowReactive(new WeakMap<Orchestration, number>())
export function runRevision(run: Orchestration) {
  return revisions.get(toRaw(run)) ?? 0
}

export function signalRunSave(run: Orchestration) {
  revisions.set(toRaw(run), runRevision(run) + 1)
}

type JobChat = Pick<Thread, 'id' | 'team' | 'projectPath' | 'status'>
interface Dispatch { chat: JobChat; persona: string }
const turns = shallowReactive(new WeakMap<Orchestration, Dispatch[]>())

/** Legacy drivers have no attempt journal. Only _turn's adapter dispatch creates a binding.
 * Release that exact binding on settlement, including throws, without removing a later turn. */
export function observeLegacyDispatch(run: Orchestration, persona: string, chat: JobChat) {
  const key = toRaw(run)
  const entry = { chat, persona }
  turns.set(key, [...turns.get(key) ?? [], entry])
  return () => {
    const remaining = turns.get(key)?.filter(item => item !== entry)
    if (remaining?.length) turns.set(key, remaining)
    else turns.delete(key)
  }
}

export function runningLegacyJobs(run: Orchestration, byId: (id: string) => JobChat | null) {
  if (run.format || run.archived || run.status !== 'running') return []
  return (turns.get(toRaw(run)) ?? []).filter(({ chat, persona }) =>
    run.chats[persona] === chat.id && byId(chat.id) === chat && chat.projectPath === run.projectPath &&
    chat.team?.run === run.id && chat.team.persona === persona && (chat.status === 'running' || chat.status === 'waiting'),
  ).map(entry => entry.persona)
}
