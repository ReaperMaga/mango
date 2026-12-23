import type { Orchestration, Phase, PhaseTask, RunChanges, TaskWorkspace } from '../types/orchestration.ts'
import { waitingMessages } from './orchestration.ts'
import { awaitingPlan } from './runDecisions.ts'

/** Only IDs and expected scope cross the boundary. A saved path or diff is never an instruction to Git. */
export interface WorkspaceRequest {
  op: 'preflight' | 'open' | 'collect' | 'integrate' | 'snapshot'
  run: string
  phase: string
  task?: string
  writes?: string[]
  reads?: string[]
  /** Phase still under way when this independent task starts. */
  alongside?: string
  expectedResult?: string
  /** The tree the person inspected after resolving a conflict in the project folder. */
  acceptCurrent?: string
  /** `snapshot`: right after a turn that worked in the project folder. What it holds now is how the run left it. */
  turn?: boolean
  /**
   * `open` and `integrate`: workers of this phase have worked in the project folder itself (hybrid), also one that failed
   * or was cut off before its changes were recorded. Uncommitted changes there are the run's, not someone else's.
   */
  shared?: boolean
  /**
   * `snapshot` and `collect`: check commands (the fixed grammar of `observedTestCommand`, never run) whose verification
   * identity (`coordinator/verificationContext.ts`) to compute for the folder's content now. Read-only.
   */
  verify?: string[]
}
export interface WorkspaceResult {
  workspace?: TaskWorkspace
  changes?: RunChanges
  /** For `verify`: each command's identity, only those that could be proven. */
  identities?: Record<string, string>
  /** From `integrate`: the phase's changes as a `snapshot` right after would answer them (the lead folder's tree was read once). */
  phase?: RunChanges
}
/**
 * `authorize`, given with `open` and `integrate`, is process-local and synchronous: it throws when the mutation is no longer
 * allowed. A driver that waits (a queue, a lock, a save) calls it again right before it changes a folder; it never crosses a
 * process boundary and is never saved.
 */
export type WorkspaceDriver = (request: WorkspaceRequest, authorize?: () => void) => Promise<WorkspaceResult>

/**
 * An integration that no longer applies when its turn in the serialized queue came: the run was paused, stopped or taken
 * over, the plan changed, the person's message waits, or the phase or task is not the one asked for. Nothing was changed in
 * the checkout; the task stays as it was, so the engine asks again (`nextJob`) once the run goes on.
 */
export class IntegrationDeferred extends Error {
  constructor(why: string) {
    super(`Integration deferred: ${why}.`)
    this.name = 'IntegrationDeferred'
  }
}

/**
 * A task workspace that was not opened because its launch no longer applies: the run was paused, stopped or taken over,
 * the plan changed, or the task was re-dispatched. No folder was touched; the engine treats the turn as never started.
 */
export class WorkspaceDeferred extends Error {
  constructor(why: string) {
    super(`Workspace deferred: ${why}.`)
    this.name = 'WorkspaceDeferred'
  }
}

/** Capture the launch before any wait: an `open` is for exactly this dispatch of this task. */
function launchGuard(o: Orchestration, phase: Phase, task: PhaseTask) {
  const identity = () => JSON.stringify([o.id, o.plan?.revision, o.plan?.approved, o.policy, phase.id, phase.revision,
    task.id, task.dispatch, task.persona, task.assigned, task.writes, task.reads, task.isolated])
  const asked = identity()
  return () => o.status === 'running' && !awaitingPlan(o) && !o.plan?.request && !waitingMessages(o).length && o.phases.includes(phase) &&
    phase.status !== 'done' && !!phase.tasks?.includes(task) && task.status === 'working' && (!o.format || !!task.dispatch) && identity() === asked
}

/** Capture the assignment before waiting on either the engine or the serialized checkout queue. */
export function integrationGuard(o: Orchestration, phase: Phase, task: PhaseTask) {
  const identity = () => JSON.stringify([o.id, o.plan?.revision, o.plan?.approved, o.policy, phase.id, phase.revision,
    task.id, task.workspace?.result, task.dispatch, task.persona, task.title, task.brief, task.revision, task.assigned, task.writes, task.reads, task.resolvedTree])
  const asked = identity()
  return () => o.status === 'running' && !awaitingPlan(o) && !o.plan?.request && !waitingMessages(o).length &&
    o.phases.find(p => p.status !== 'done') === phase && phase.tasks?.includes(task) &&
    task.isolated && task.status === 'done' && task.integration === 'integrating' && identity() === asked
}

/**
 * `cancelled`: the driver's own Pause, Stop and ownership, read again after every wait and right before a mutation.
 * The record's gates (plan approval, the person's waiting messages, which phase and task are current) are read here.
 */
export function workspaceSession(o: Orchestration, driver: WorkspaceDriver, checkpoint: () => Promise<void>, cancelled: () => boolean = () => false) {
  const phaseOp = (p: Phase, task?: PhaseTask) => ({ run: o.id, phase: p.id, ...(task ? { task: task.id, writes: task.writes ?? [] } : {}) })
  /** Whether a worker has started in the project folder itself in this phase. From the record, so a restart knows it too. */
  const shared = (p: Phase) => (p.tasks?.some(t => !t.isolated && t.startedAt !== undefined) ? { shared: true } : {})
  const allowed = () => !o.workflow?.readOnly && o.settings.mode !== 'plan' &&
    (!o.settings.planFirst || !!o.plan && o.plan.approved === o.plan.revision)
  let pending = Promise.resolve()
  /** The last thing queued, when it is a phase snapshot that has not started: a later ask for the same phase joins it. */
  let waiting: { phase: Phase; verify: Set<string>; turn: boolean; read: Promise<Record<string, string> | undefined> } | undefined
  const serial = <T>(fn: () => Promise<T>) => {
    waiting = undefined
    const next = pending.then(fn)
    pending = next.then(() => {}, () => {})
    return next
  }
  /**
   * A shared-folder snapshot: asks waiting back to back for the same phase are one read, which starts after all of them
   * were made (so it sees at least what each would have). Never across another operation, never more than ten checks.
   */
  function queuedSnapshot(p: Phase, verify: string[] = [], turn = false) {
    if (waiting?.phase === p && new Set([...waiting.verify, ...verify]).size <= 10) {
      for (const c of verify) waiting.verify.add(c)
      waiting.turn ||= turn
      return waiting.read
    }
    const entry = { phase: p, verify: new Set(verify), turn } as NonNullable<typeof waiting>
    entry.read = serial(() => {
      if (waiting === entry) waiting = undefined
      return snapshot(p, [...entry.verify], entry.turn)
    })
    waiting = entry
    return entry.read
  }
  /** `verify`: check commands whose identities to answer for the content now (`WorkspaceRequest.verify`). `turn`: see there. */
  async function snapshot(p: Phase, verify?: string[], turn?: boolean) {
    // Shared runs can also work in non-Git projects. No inferred changes if there is no trustworthy baseline.
    if (!o.format || !allowed()) return
    const result = await driver({ op: 'snapshot', ...phaseOp(p), ...(verify?.length ? { verify } : {}), ...(turn ? { turn } : {}) }).catch(() => null)
    if (result?.changes) p.changes = result.changes
    else {
      // A later snapshot may establish a new baseline, but cannot recover
      // changes omitted before that baseline was taken.
      delete p.changes
      p.incompleteDiff = true
    }
    return result?.identities
  }
  return {
    before: (phase?: Phase, task?: PhaseTask) => {
      const launch = phase && task?.isolated ? launchGuard(o, phase, task) : undefined
      return serial(async () => {
        if (!phase) return
        const prior = o.phases[o.phases.indexOf(phase) - 1]
        const alongside = phase.independent && prior && prior.status !== 'done' ? prior.id : undefined
        // An early task is based on the current checkout. Its phase diff starts only at integration.
        if (!alongside && !phase.changes) await snapshot(phase)
        if (!launch && !task?.isolated) return
        if (!task?.isolated || !launch) throw new WorkspaceDeferred('the workspace mode changed')
        const check = () => {
          if (cancelled() || !allowed() || !launch()) throw new WorkspaceDeferred('the run or assignment changed')
        }
        check()
        await checkpoint()
        check()
        const { workspace } = await driver({ op: 'open', ...phaseOp(phase, task), ...shared(phase), alongside, reads: task.reads }, check)
        if (!workspace) throw new Error('The task workspace could not be opened.')
        // A launch replaced while the driver worked never receives the folder. Its key opens the same one again.
        check()
        task.workspace = workspace
        await checkpoint()
        return workspace
      })
    },
    /** After a turn: the phase's or task's changes, and the identities of `verify` (checks) for the content now. */
    after: (phase?: Phase, task?: PhaseTask, verify?: string[]): Promise<Record<string, string> | undefined> => {
      if (!phase) return serial(async () => undefined)
      if (!task?.isolated) return queuedSnapshot(phase, verify, true)
      return serial(async () => {
        const { changes, workspace, identities } = await driver({ op: 'collect', ...phaseOp(phase, task), ...(verify?.length ? { verify } : {}) })
        task.changes = changes
        task.workspace = workspace
        await checkpoint()
        return identities
      })
    },
    /** Before a shared-folder job: the identities of `verify` for the phase's content now (a snapshot, read-only). */
    verify: (phase: Phase, verify: string[]) => (verify.length ? queuedSnapshot(phase, verify) : Promise.resolve(undefined)),
    integrate: (phase: Phase, task: PhaseTask, observe: (execute: () => Promise<void>) => Promise<void> = execute => execute()) => {
      const current = integrationGuard(o, phase, task)
      const expectedResult = task.workspace?.result
      const check = () => {
        if (o.workflow?.readOnly || o.settings.mode === 'plan') throw new Error('Workspace changes require edit permission and approval of the current plan.')
        if (cancelled() || !allowed() || !current()) throw new IntegrationDeferred('the run or assignment changed')
      }
      return serial(async () => {
        if (!expectedResult) throw new Error('The worker change is unavailable.')
        check()
        await checkpoint()
        check()
        if (!phase.changes) {
          await snapshot(phase)
          check()
        }
        let after: RunChanges | undefined
        await observe(async () => {
          check()
          const result = await driver({ op: 'integrate', ...phaseOp(phase, task), ...shared(phase), expectedResult, acceptCurrent: task.resolvedTree }, check)
          if (result.workspace?.result !== expectedResult) throw new Error('The worker change has moved.')
          after = result.phase
        })
        // An older driver answers no phase changes: read them, as before.
        if (after) phase.changes = after
        else await snapshot(phase)
        // No checkpoint here: the engine saves and checkpoints the integrated task next, on every path that gets here
        // (`tests/workspaceIntegrate.test.ts`). A crash before that asks again, and the protocol acknowledges the applied tree.
      })
    },
  }
}

/** The preview exercises the binding without touching a real folder. */
export function previewWorkspace(path: string, r: WorkspaceRequest): WorkspaceResult {
  const key = [r.run, r.phase, r.task].join('-')
  // The preview has no actual checkout mutations. An empty diff must agree
  // with its tree ids so it can establish disjointness for planned tasks.
  const changes = { base: 'a'.repeat(40), current: 'a'.repeat(40), patch: '', files: [] }
  if (!r.task) return { changes }
  return { changes, workspace: { key, path: `${path}-${key}`, branch: `feat/${key}`, head: 'preview', base: 'preview', result: 'preview' } }
}
