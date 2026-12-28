import type { OrchestrationEvent } from '../types/orchestration.ts'
import { stepOrder, type RunSteps, type Step } from './runSteps.ts'

type Owner = (step: Step) => string | null

/** The map is keyed for lookup, not ordered by execution (the plan can be
 * inserted last). Use graph order when a run has no per-step timings. */
export function lastOfficeSteps(steps: RunSteps, owner: Owner) {
  const latest = new Map<string, Step>()
  const order = stepOrder(steps, new Set(steps.phases.map(p => p.id)))
  const consider = (step: Step, listed: boolean) => {
    if (step.state === 'plan' || step.state === 'skip') return
    // A paused run also pauses its future goal check. It isn't the lead's last job.
    if ((step.state === 'rest' || step.state === 'hold') && step.startedAt === null && !step.incomplete) return
    const id = owner(step)
    if (!id) return
    const prev = latest.get(id)
    const at = step.endedAt ?? step.startedAt
    const then = prev?.endedAt ?? prev?.startedAt
    if (!prev || (at !== null && at > (then ?? -1)) || (listed && at === then)) latest.set(id, step)
  }
  for (const id of order) {
    const step = steps.all.get(id)
    if (step) consider(step, true)
  }
  // Some bookkeeping (e.g. acting on a team message) has no separate graph row.
  for (const step of steps.all.values()) consider(step, false)
  return latest
}

/** A change of owner along a real dependency. Never infer a handoff just because
 * two independent tasks appear next to each other or the page was reopened. */
export function officeHandoff(steps: RunSteps, previous: ReadonlySet<string>, owner: Owner) {
  for (const phase of steps.phases) {
    for (const [from, to] of phase.edges) {
      if (previous.has(to)) continue
      const source = steps.all.get(from)
      const target = steps.all.get(to)
      if (source?.state !== 'done' || target?.state !== 'run') continue
      const a = owner(source), b = owner(target)
      if (a && b && a !== b) return { from: a, to: b }
    }
  }
  return null
}

/** Even runs recorded before per-step timing have an event log. Events are
 * appended in record order. Do not copy free-form reports into the office. */
export function officeActivity(events: readonly OrchestrationEvent[], desk: string | null, limit = 5) {
  const recent: Pick<OrchestrationEvent, 'at' | 'kind' | 'persona' | 'phase'>[] = []
  for (let i = events.length - 1; i >= 0 && recent.length < limit; i--) {
    const { at, kind, persona, phase } = events[i]!
    if (desk && persona !== desk) continue
    recent.push({ at, kind, persona, phase })
  }
  return recent
}
