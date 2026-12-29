import type { Orchestration } from '../../app/types/orchestration.ts'
import { domainExpert, leadOf, newOrchestration, newPersona, type Job } from '../../app/utils/orchestration.ts'
import { setWorkerGroups } from '../../app/utils/runWorkflow.ts'

/** Runs of the earlier kind for the tests: nothing in Mango makes a new one any more. */

/** A draft with a goal and a small team, nothing run yet. */
export function demoDraft(projectPath: string, now = Date.now()): Orchestration {
  const d = { agent: 'claude' as const, model: 'opus', effort: 'high' }
  const o = newOrchestration(projectPath, { ...d, mode: 'auto' }, now)
  o.title = 'Invoicing app'
  o.goal = 'A small invoicing app for freelancers: clients, invoices with line items and VAT, PDF export, and a dashboard of what is unpaid.'
  o.personas.push(newPersona('reviewer', { agent: 'claude', model: 'sonnet' }, 'ui-ux'), newPersona('reviewer', d, domainExpert('Accounting')))
  setWorkerGroups(o, [{ id: 'g-1', agent: 'codex', model: 'default', effort: 'medium', count: 2 }])
  return o
}

/** The personas a job runs in. */
export function jobPersonas(o: Orchestration, job: Job): string[] {
  switch (job.kind) {
    case 'work': return job.tasks.map(id => o.phases[job.phase]!.tasks!.find(t => t.id === id)!.persona)
    case 'review': return job.personas
    case 'hold': case 'close': case 'done': return []
    default: return [leadOf(o)!.id]
  }
}
