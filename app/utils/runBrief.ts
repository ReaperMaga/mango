import type { Orchestration, Phase, PhaseTask } from '../types/orchestration.ts'
import type { OrchestrationStats } from './orchestration.ts'
import { runState } from './orchestratorView.ts'
import { taskComplete } from './runTasks.ts'

/** One snapshot for the chat and the run tab. Independent phases may have work in flight together. */
export function runBrief(run: Orchestration, stats: OrchestrationStats, pausing = false) {
  const state = runState(run, stats, pausing)
  const running = run.status === 'running'
  const active: PhaseTask[] = []
  const waiting = new Set(stats.personas.filter(p => p.state === 'waiting').map(p => p.id))
  let latest: Phase | PhaseTask | undefined
  let next: Phase | PhaseTask | undefined
  const completed = (item: Phase | PhaseTask) => {
    if (!latest || (item.endedAt ?? 0) >= (latest.endedAt ?? 0)) latest = item
  }
  for (const phase of run.phases) {
    if (phase.skipped) continue
    if (phase.status === 'done') {
      completed(phase)
      continue
    }
    for (const task of phase.tasks ?? []) {
      if (taskComplete(task)) completed(task)
      if (running && task.status === 'working') active.push(task)
      if (!next && task.status === 'pending') next = task
    }
    if (!next && phase.status === 'pending' && !phase.tasks?.length &&
        (!running || !('phase' in stats.job) || run.phases[stats.job.phase] !== phase)) next = phase
  }
  // An old run can be marked done without meeting the current completion checks.
  const verified = state.key === 'done' || state.key === 'exceptions'
  const percent = verified ? 100 : stats.progress === 1 ? null : Math.min(99, Math.round(stats.progress * 100))
  return { state, percent, latest, active, waiting, next: running ? next : undefined }
}
