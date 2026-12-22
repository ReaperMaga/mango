import { shallowReactive, toRaw } from 'vue'
import type { Orchestration, RunAttempt } from '../types/orchestration.ts'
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
/** The job a turn was dispatched for, by the driver's own scope (`observeTurns`): ids and a round, never text. */
export type LegacyBinding = Pick<RunAttempt, 'kind' | 'phase' | 'task' | 'round'>
interface Dispatch { chat: JobChat; persona: string; job?: LegacyBinding }
const turns = shallowReactive(new WeakMap<Orchestration, Dispatch[]>())

function binding(job: LegacyBinding | undefined): LegacyBinding | undefined {
  if (!job || typeof job.kind !== 'string') return
  const id = (x: unknown) => typeof x === 'string' && x.length <= 200 ? x : undefined
  const phase = id(job.phase), task = id(job.task)
  const round = Number.isSafeInteger(job.round) && job.round! >= 0 ? job.round : undefined
  return { kind: job.kind, ...(phase ? { phase } : {}), ...(task ? { task } : {}), ...(round !== undefined ? { round } : {}) }
}

/** Legacy drivers have no attempt journal. Only _turn's adapter dispatch creates a binding.
 * Release that exact binding on settlement, including throws, without removing a later turn.
 * `job` (optional, older callers omit it) binds the turn to the job and phase it was dispatched for, so a
 * message queued during the turn cannot move its activity to the steering step. */
export function observeLegacyDispatch(run: Orchestration, persona: string, chat: JobChat, job?: LegacyBinding) {
  const key = toRaw(run)
  const bound = binding(job)
  const entry: Dispatch = { chat, persona, ...(bound ? { job: bound } : {}) }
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

/** Persona -> the job its newest live legacy dispatch was bound to. Only `runningLegacyJobs` says a turn is live. */
export function legacyBindings(run: Orchestration): ReadonlyMap<string, LegacyBinding> {
  const out = new Map<string, LegacyBinding>()
  if (run.format) return out
  for (const { persona, job } of turns.get(toRaw(run)) ?? []) {
    if (job) out.set(persona, job)
    else out.delete(persona)
  }
  return out
}
