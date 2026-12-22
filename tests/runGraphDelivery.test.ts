import test from 'node:test'
import assert from 'node:assert/strict'
import { graphNodeId } from '../app/types/runGraph.ts'
import { applyPlan, newOrchestration, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import { phaseBranch } from '../app/utils/orchestrationWorkflow.ts'
import { runOutcome } from '../app/utils/runFacts.ts'
import { projectRun } from '../app/utils/runGraph.ts'

/* Delivery in the graph agrees with the saved outcome: a publication is finished only for the run's own pull request. */

function published() {
  const o = newOrchestration('/work/repo', { agent: 'codex', model: 'default' }, 1)
  o.goal = 'Verify the change'
  o.settings.requireTests = true
  startRun(o, 2)
  applyPlan(o, { phases: [{ title: 'Verify', goal: o.goal, checks: ['pnpm test'] }] }, 3)
  const p = o.phases[0]!
  const c = p.criteria![0]!
  c.result = 'passed'
  p.status = 'done'
  p.evidence = [{ id: 'e', command: c.description, criterion: c.id, exit: 0, summary: 'OK', source: 'tool', actor: 'lead', at: 5, revision: 0 }]
  o.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  o.policy = { original: o.goal, issues: true, branches: true, pullRequests: true, merge: false, validation: false, ci: false, review: false }
  o.tracker = { kind: 'github', repo: 'team/app' }
  p.issue = { number: 7, url: 'https://github.com/team/app/issues/7' }
  const head = 'b'.repeat(40)
  p.delivery = { branch: phaseBranch(p), base: 'main', start: 'a'.repeat(40), head, pushed: head, pull: { number: 8, url: 'https://github.com/team/app/pull/8' } }
  return o
}

const local = { now: 10_000, freshness: 'local' as const, observedAt: 10_000 }

test('publication and phase are not finished for a pull request of another repository, number or branch (f-mxxsrn31r7er)', () => {
  const good = normalizeOrchestration(published())!
  assert.equal(runOutcome(good), 'complete')
  const nodes = (o: typeof good) => ({ publication: graphNodeId('publication', o.phases[0]!.id, null, null), phase: graphNodeId('phase', o.phases[0]!.id, null, null) })
  assert.equal(projectRun(good, local).live.nodes.get(nodes(good).publication)?.status, 'finished')
  for (const change of [
    (d: NonNullable<ReturnType<typeof published>['phases'][0]['delivery']>) => { d.pull!.url = 'https://github.com/other/app/pull/8' },
    (d: NonNullable<ReturnType<typeof published>['phases'][0]['delivery']>) => { d.pull!.url = 'https://github.com/team/app/pull/9' },
    (d: NonNullable<ReturnType<typeof published>['phases'][0]['delivery']>) => { d.branch = 'main-copy' },
  ]) {
    const o = published()
    change(o.phases[0]!.delivery!)
    const saved = normalizeOrchestration(o)!
    assert.equal(runOutcome(saved), 'unverified')
    const { live } = projectRun(saved, local)
    const { publication, phase } = nodes(saved)
    assert.equal(live.nodes.get(publication)?.status, 'unverified')
    assert.deepEqual(live.nodes.get(publication)?.reason, { code: 'unverified' })
    assert.notEqual(live.nodes.get(phase)?.status, 'finished')
  }
})
