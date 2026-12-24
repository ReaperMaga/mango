import type { CiWait } from '../types/orchestration.ts'
import { MAX_CI_WAIT_MS } from './runRecord.ts'

/**
 * GitHub checks for one submitted commit (`checks` in `orchestrationWorkflow.ts`): a pure classifier of the check-runs
 * listing, and an optional bounded wait (`settings.ciWaitMs`) with backoff, an injected clock and cancellation.
 *
 * - The wait is progress, never authorization: a pass only lets the workflow go on to verify the branch, the remote head
 *   and the pull request again before it publishes anything.
 * - Its deadline is fixed when it starts and kept in the record (`PhaseDelivery.ci`), so a restart never extends it.
 * - Pending, missing and incomplete listings are polled until the deadline (checks register a little after a push);
 *   failed and changed-head results end it at once. Nothing here spends a model turn.
 */

export type CiResult = Pick<CiWait, 'state' | 'total' | 'pending' | 'failed'>

const FAILED_NAMES = 10
const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** One check-runs listing for `head`. Anything malformed or partial is `incomplete`, never a pass. */
export function classifyChecks(value: unknown, head: string): CiResult {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  const runs = v?.check_runs
  if (!v || !Array.isArray(runs) || !Number.isSafeInteger(v.total_count) || runs.length !== v.total_count ||
    runs.some(r => !r || typeof r !== 'object')) return { state: 'incomplete' }
  if (!runs.length) return { state: 'missing', total: 0 }
  const total = runs.length
  if (runs.some(r => r.head_sha !== head)) return { state: 'changed', total }
  const failed = runs.filter(r => r.status === 'completed' && r.conclusion !== 'success')
  if (failed.length) return { state: 'failed', total, failed: failed.slice(0, FAILED_NAMES).map(r => str(r.name).slice(0, 100) || 'unnamed check') }
  const pending = runs.filter(r => r.status !== 'completed').length
  return pending ? { state: 'pending', total, pending } : { state: 'passed', total }
}

/**
 * Whether a wait is on (`ciWaitMs` above zero, within the bound). Off: one read decides, as before, unless nobody is there
 * to resume the run once the checks are through (`unattended`): then the longest wait.
 */
export function ciWaitMs(settings: { ciWaitMs?: number; unattended?: boolean }): number {
  const ms = settings.ciWaitMs || (settings.unattended ? MAX_CI_WAIT_MS : 0)
  return Number.isSafeInteger(ms) && ms! > 0 ? Math.min(ms!, MAX_CI_WAIT_MS) : 0
}

/** A wait saved in the record, if it is one (for `restoreDelivery`). Unknown shapes are dropped. */
export function restoreCiWait(value: unknown): CiWait | undefined {
  const w = value as CiWait | undefined
  const states: CiWait['state'][] = ['pending', 'passed', 'failed', 'missing', 'incomplete', 'changed', 'timeout', 'cancelled']
  if (!w || typeof w !== 'object' || typeof w.head !== 'string' || !/^[a-f0-9]{40}$/.test(w.head) || !states.includes(w.state) ||
    !Number.isSafeInteger(w.startedAt) || !Number.isSafeInteger(w.deadline) || w.deadline < w.startedAt ||
    w.deadline - w.startedAt > MAX_CI_WAIT_MS) return
  const count = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= 10_000 ? n as number : undefined
  const out: CiWait = { head: w.head, state: w.state, startedAt: w.startedAt, deadline: w.deadline }
  if (Number.isSafeInteger(w.checkedAt)) out.checkedAt = w.checkedAt
  if (count(w.total) !== undefined) out.total = count(w.total)
  if (count(w.pending) !== undefined) out.pending = count(w.pending)
  if (Array.isArray(w.failed)) out.failed = w.failed.filter(x => typeof x === 'string').slice(0, FAILED_NAMES).map(x => x.slice(0, 100))
  return out
}

export interface CiWaitDeps {
  /** One live check-runs read for the head. */
  read(): Promise<unknown>
  now(): number
  /** Resolves after `ms`, or earlier once `cancelled()` holds. */
  sleep(ms: number): Promise<void>
  cancelled(): boolean
  /** Saves the wait's progress (the record's `PhaseDelivery.ci`). */
  progress(w: CiWait): void
}

/** First pause between reads, and the longest; each pause doubles. */
export const CI_FIRST_POLL_MS = 15_000
export const CI_MAX_POLL_MS = 2 * 60_000
/** Reads that throw in a row before the wait gives up with that error. */
const READ_FAILURES = 3

/**
 * Waits up to `limitMs` for the checks of `head`. A pending wait in `prior` for the same head keeps its deadline (a
 * restart or Resume never extends it); any other prior state starts a new bounded wait. Ends `passed`, `failed`,
 * `changed`, `missing`, `incomplete`, `timeout` or `cancelled`; throws only when reads keep failing.
 */
export async function waitForChecks(head: string, limitMs: number, prior: CiWait | undefined, deps: CiWaitDeps): Promise<CiWait> {
  const start = deps.now()
  const resumed = prior?.head === head && (prior.state === 'pending' || prior.state === 'cancelled') ? prior : undefined
  const w: CiWait = { head, state: 'pending', startedAt: resumed?.startedAt ?? start, deadline: resumed?.deadline ?? start + limitMs }
  let pause = CI_FIRST_POLL_MS
  let failures = 0
  for (;;) {
    if (deps.cancelled()) return end('cancelled')
    let value: unknown
    try {
      value = await deps.read()
      failures = 0
    } catch (e) {
      if (++failures >= READ_FAILURES || deps.now() >= w.deadline) throw e
      value = undefined
    }
    if (deps.cancelled()) return end('cancelled')
    const now = deps.now()
    const result = value === undefined ? { state: 'incomplete' as const } : classifyChecks(value, head)
    Object.assign(w, { checkedAt: now, state: result.state })
    for (const k of ['total', 'pending', 'failed'] as const) {
      if (result[k] === undefined) delete w[k]
      else (w as unknown as Record<string, unknown>)[k] = result[k]
    }
    if (result.state === 'passed' || result.state === 'failed' || result.state === 'changed') return end(result.state)
    if (now >= w.deadline) return end(result.state === 'pending' ? 'timeout' : result.state)
    w.state = 'pending'
    deps.progress({ ...w })
    await deps.sleep(Math.min(pause, w.deadline - now))
    pause = Math.min(pause * 2, CI_MAX_POLL_MS)
  }
  function end(state: CiWait['state']) {
    w.state = state
    deps.progress({ ...w })
    return w
  }
}

/** A sleep that wakes early once `cancelled()` holds (checked every `stepMs`). */
export function cancellableSleep(cancelled: () => boolean, stepMs = 250) {
  return (ms: number) => new Promise<void>((resolve) => {
    const until = Date.now() + ms
    const step = () => {
      if (cancelled() || Date.now() >= until) return resolve()
      setTimeout(step, Math.min(stepMs, until - Date.now()))
    }
    step()
  })
}

/** What a person reads when the checks do not pass. */
export function ciProblem(w: CiWait): string {
  switch (w.state) {
    case 'failed': return 'GitHub checks failed on ' + w.head.slice(0, 7) + ': ' + (w.failed?.join(', ') || 'unnamed check') + '. Fix them, then Resume.'
    case 'missing': return 'No GitHub checks reported for ' + w.head.slice(0, 7) + ' before the wait ended. Check the CI configuration, then Resume.'
    case 'incomplete': return 'GitHub returned an incomplete check listing for ' + w.head.slice(0, 7) + '. Resume to read it again.'
    case 'changed': return 'The GitHub checks belong to another commit than the submitted ' + w.head.slice(0, 7) + '. Resume to verify the current commit.'
    case 'timeout': return 'GitHub checks were still pending on ' + w.head.slice(0, 7) + ' when the wait ended. Resume after they finish.'
    case 'cancelled': return 'The wait for GitHub checks was interrupted. Resume to go on waiting until its deadline.'
    default: return 'Required GitHub checks are missing, pending or failed. Resume after they pass.'
  }
}
