import type { Message } from '../types/chat.ts'
import type { Orchestration, Phase, PhaseTask, RunAttempt } from '../types/orchestration.ts'
import type { EngineDeps, TurnResult } from './orchestrationEngine.ts'
import { recordAttempt } from './runFacts.ts'
import { IntegrationDeferred } from './workerWorktrees.ts'

type Usage = Message['usage']
type End = Exclude<RunAttempt['status'], 'running'>
type Scope = Pick<RunAttempt, 'kind' | 'phase' | 'revision' | 'task' | 'dispatch' | 'round' | 'operation' | 'cycle' | 'before'>

/** Call only when taking ownership, never when projecting a remote snapshot.
 * The last heartbeat isn't an end time. */
export function interruptAttempts(o: Orchestration) {
  for (const row of o.attempts ?? []) if (row.status === 'running') row.status = 'interrupted'
}

export function attemptScope(phase?: Phase, task?: PhaseTask) {
  return phase ? { phase: phase.id, revision: phase.revision ?? 0, task: task?.id, dispatch: task?.dispatch } : {}
}

/** Called only after the inbox accepted an answer. Pending decisions already
 * carry their start time. Waits have no agent or token usage. */
export function observeAnswer(o: Orchestration, id: string) {
  const d = o.decisions?.find(x => x.id === id)
  if (!o.format || d?.status !== 'answered' || d.answeredAt === undefined) return
  if (!recordAttempt(o, { kind: 'decision', dispatch: d.id, revision: d.revision,
    phase: d.phase, task: d.task, wait: 'decision', startedAt: d.at, endedAt: d.answeredAt,
    status: 'finished' })) o.observationsPartial = true
}

/** The driver reports adapter dispatch, then its actual end (before
 * worktree collection). Neither reserving a worker nor preparing a tree counts. */
export interface TurnObserver {
  readonly scope?: Pick<RunAttempt, 'kind' | 'phase' | 'task' | 'round'>
  started(model?: string): void
  ended(status: TurnResult['status'], usage?: Usage): void
}

function begin(o: Orchestration, deps: EngineDeps, fields: Scope & Pick<RunAttempt, 'persona' | 'model'>, startedAt?: number) {
  if (!o.format) return
  const now = () => deps.now?.() ?? Date.now()
  if (!recordAttempt(o, { ...fields, startedAt: startedAt ?? now(), status: 'running' })) {
    o.observationsPartial = true
    return
  }
  // Read through the run so mutations also reach reactive desktop observers.
  const row = o.attempts!.at(-1)!
  deps.save()
  return (status: End, usage?: Usage) => {
    if (row.status !== 'running') return
    row.status = status
    const end = now()
    if (end >= row.startedAt && Number.isSafeInteger(end)) row.endedAt = end
    else {
      row.status = 'interrupted'
      o.observationsPartial = true
    }
    // trimAttempts reserves space for these bounded numeric fields at insertion.
    if (usage) {
      if (Number.isSafeInteger(usage.input) && usage.input >= 0) row.tokensIn = usage.input
      if (Number.isSafeInteger(usage.output) && usage.output >= 0) row.tokensOut = usage.output
      if (usage.costUsd !== undefined && Number.isFinite(usage.costUsd) && usage.costUsd >= 0) row.costUsd = usage.costUsd
    }
    return row
  }
}

/** Each call is one turn. Rejected replies can still have measured usage. */
export function observeTurns(o: Orchestration, deps: EngineDeps, scope: Scope) {
  let latest: RunAttempt | undefined
  let calls = 0
  function invalidate(status: End) {
    if (latest?.status === 'finished') latest.status = status
  }
  const run: EngineDeps['runTurn'] = async (persona, prompt, opts, current) => {
    const repair = ++calls > 1
    const dispatch = repair ? latest?.id : scope.dispatch
    latest = undefined
    let close: ReturnType<typeof begin>
    let settled = false
    const observer: TurnObserver = {
      scope: { kind: scope.kind, phase: scope.phase, task: scope.task, round: scope.round },
      started(model) {
        if (settled || close) return
        close = begin(o, deps, { ...scope, dispatch, kind: repair ? 'repair' : scope.kind,
          persona, model: model?.slice(0, 256) || undefined })
      },
      ended(status, usage) {
        if (settled) return
        settled = true
        latest = close?.(deps.control.stopping || status === 'stopped' ? 'interrupted' :
          status === 'error' ? 'failed' : 'finished', usage)
      },
    }
    try {
      const result = await deps.runTurn(persona, prompt, opts, current, observer)
      observer.ended(result.status)
      if (!close && o.format && !result.notStarted) o.observationsPartial = true
      if (deps.control.stopping || result.status === 'stopped') invalidate('interrupted')
      else if (result.status === 'error') invalidate('failed')
      else if (result.stoppedWork?.length) invalidate('unverified')
      return result
    } catch (error) {
      observer.ended('error')
      invalidate('failed')
      throw error
    }
  }
  return { run, invalidate }
}

/** Start the guarded operation before saving telemetry. A coordinator save can
 * itself detect lost ownership, so never insert it between a guard and a write.
 * The caller's next checkpoint includes the end of the operation. */
export async function observeOperation<T>(o: Orchestration, deps: EngineDeps, scope: Scope,
  execute: () => Promise<T>, result?: (value: T) => End): Promise<T> {
  const startedAt = o.format ? deps.now?.() ?? Date.now() : undefined
  let close: ReturnType<typeof begin>
  try {
    const pending = execute()
    close = begin(o, deps, scope, startedAt)
    const value = await pending
    close?.(deps.control.stopping ? 'interrupted' : result?.(value) ?? 'finished')
    return value
  } catch (error) {
    // A synchronous throw is also a measured failure.
    close ??= begin(o, deps, scope, startedAt)
    close?.(deps.control.stopping || deps.control.pausing ? 'interrupted' :
      error instanceof IntegrationDeferred ? 'superseded' : 'failed')
    throw error
  }
}
