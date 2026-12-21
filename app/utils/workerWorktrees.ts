import type { Orchestration, Phase, PhaseTask, RunChanges, TaskWorkspace } from '../types/orchestration.ts'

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
}
export interface WorkspaceResult { workspace?: TaskWorkspace; changes?: RunChanges }
export type WorkspaceDriver = (request: WorkspaceRequest) => Promise<WorkspaceResult>

export function workspaceSession(o: Orchestration, driver: WorkspaceDriver, checkpoint: () => Promise<void>) {
  const phaseOp = (p: Phase, task?: PhaseTask) => ({ run: o.id, phase: p.id, ...(task ? { task: task.id, writes: task.writes ?? [] } : {}) })
  const allowed = () => !o.workflow?.readOnly && o.settings.mode !== 'plan' &&
    (!o.settings.planFirst || !!o.plan && o.plan.approved === o.plan.revision)
  let pending = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>) => {
    const next = pending.then(fn)
    pending = next.then(() => {}, () => {})
    return next
  }
  async function snapshot(p: Phase) {
    // Shared runs can also work in non-Git projects. No inferred changes if there is no trustworthy baseline.
    if (!o.format || !allowed()) return
    const result = await driver({ op: 'snapshot', ...phaseOp(p) }).catch(() => null)
    if (result?.changes) p.changes = result.changes
  }
  return {
    before: (phase?: Phase, task?: PhaseTask) => serial(async () => {
      if (!phase) return
      const prior = o.phases[o.phases.indexOf(phase) - 1]
      const alongside = phase.independent && prior && prior.status !== 'done' ? prior.id : undefined
      // An early task is based on the current checkout. Its phase diff starts only at integration.
      if (!alongside && !phase.changes) await snapshot(phase)
      if (!task?.isolated) return
      if (!allowed()) throw new Error('Workspace changes require edit permission and approval of the current plan.')
      await checkpoint()
      const { workspace } = await driver({ op: 'open', ...phaseOp(phase, task), alongside, reads: task.reads })
      if (!workspace) throw new Error('The task workspace could not be opened.')
      task.workspace = workspace
      await checkpoint()
      return workspace
    }),
    after: (phase?: Phase, task?: PhaseTask) => serial(async () => {
      if (!phase) return
      if (!task?.isolated) return snapshot(phase)
      const { changes, workspace } = await driver({ op: 'collect', ...phaseOp(phase, task) })
      task.changes = changes
      task.workspace = workspace
      await checkpoint()
    }),
    integrate: (phase: Phase, task: PhaseTask) => serial(async () => {
      if (!task.isolated || !task.workspace?.result) throw new Error('The worker change is unavailable.')
      await checkpoint()
      if (!allowed()) throw new Error('Workspace changes require edit permission and approval of the current plan.')
      if (!phase.changes) await snapshot(phase)
      const result = await driver({ op: 'integrate', ...phaseOp(phase, task), expectedResult: task.workspace.result,
        acceptCurrent: task.resolvedTree })
      if (result.workspace?.result !== task.workspace.result) throw new Error('The worker change has moved.')
      await snapshot(phase)
      await checkpoint()
    }),
  }
}

/** The preview exercises the binding without touching a real folder. */
export function previewWorkspace(path: string, r: WorkspaceRequest): WorkspaceResult {
  const key = [r.run, r.phase, r.task].join('-')
  const changes = { base: 'a'.repeat(40), current: 'b'.repeat(40), patch: '', files: [] }
  if (!r.task) return { changes }
  return { changes, workspace: { key, path: `${path}-${key}`, branch: `feat/${key}`, head: 'preview', base: 'preview', result: 'preview' } }
}
