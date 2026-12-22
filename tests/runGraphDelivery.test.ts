import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { graphNodeId } from '../app/types/runGraph.ts'
import { stepState } from '../app/utils/runSteps.ts'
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

test('the CI node and the delivery details show the saved wait for the current commit', async () => {
  const { ciWaitView, checksCi } = await import('../app/utils/orchestratorView.ts')
  const head = 'b'.repeat(40)
  const states: [NonNullable<NonNullable<ReturnType<typeof published>['phases'][0]['delivery']>['ci']>['state'], string, string | undefined][] = [
    // Only a pending wait reads as waiting for CI; an ended one never does.
    ['pending', 'waiting', 'ci'], ['failed', 'failed', undefined], ['timeout', 'failed', 'timeout'], ['missing', 'unverified', 'unverified'],
    ['incomplete', 'unverified', 'unverified'], ['changed', 'superseded', 'changed-input'], ['cancelled', 'interrupted', undefined],
  ]
  for (const [state, status, reason] of states) {
    const o = published()
    o.policy!.ci = true
    o.status = 'running'
    const p = o.phases[0]!
    p.status = 'working'
    p.delivery!.ci = { head, state, startedAt: 1000, deadline: 1000 + 600_000, checkedAt: 61_000, total: 3, pending: 1, failed: ['unit (ubuntu)', 'lint password=CANARY'] }
    assert.equal(checksCi(o), true)
    const { live } = projectRun(o, local)
    const node = live.nodes.get(graphNodeId('ci', p.id, null, null))
    assert.equal(node?.status, status, state)
    assert.equal(node?.reason && 'code' in node.reason ? node.reason.code : undefined, reason, state)
  }
  // A wait for an earlier commit says nothing about the current one.
  const o = published()
  o.policy!.ci = true
  const p = o.phases[0]!
  p.delivery!.ci = { head: 'c'.repeat(40), state: 'failed', startedAt: 1000, deadline: 61_000, failed: ['unit'] }
  assert.notEqual(projectRun(o, local).live.nodes.get(graphNodeId('ci', p.id, null, null))?.status, 'failed')
  const view = ciWaitView(p.delivery, 5000)!
  assert.equal(view.current, false)
  assert.equal(view.head, 'cccccccccccc')
  // The clock stops at the deadline; failed names are redacted.
  const pending = ciWaitView({ head, ci: { head, state: 'pending', startedAt: 1000, deadline: 61_000, failed: ['lint password=CANARY'] } }, 500_000)!
  assert.equal(pending.elapsedMs, 60_000)
  assert.equal(pending.limitMs, 60_000)
  assert.doesNotMatch(pending.failed.join(), /CANARY/)
  assert.equal(ciWaitView({ head }, 0), null)
  // A draft offers the wait only when its goal asks for CI.
  assert.equal(checksCi({ status: 'draft', goal: 'Fix the bug.\nGitHub checks must pass.', policy: undefined }), true)
  assert.equal(checksCi({ status: 'draft', goal: 'Fix the bug', policy: undefined }), false)
})

test('settings offer the CI wait only where the run checks CI, and delivery details and the panels show it', async () => {

  const { CI_WAIT_MINUTES } = await import('../app/utils/orchestratorView.ts')
  const read = (name: string) => readFileSync(new URL('../app/components/orchestrator/' + name + '.vue', import.meta.url), 'utf8')
  assert.deepEqual([...CI_WAIT_MINUTES], [0, 5, 10, 20, 30])
  const settings = read('OrchestratorSettings')
  assert.match(settings, /v-if="[^"]*run\.format && checksCi\(run\)"/)
  assert.match(settings, /@update:model-value="\w+ => set\(\{ ciWaitMs(?:: \w+)? \}\)"/)
  assert.match(settings, /t\('setupUI\.ciWaitHint'\)/)
  for (const panel of ['OrchestratorPhasePanel', 'OrchestratorStepPanel']) assert.match(read(panel), /<OrchestratorCiWait :delivery="phase\.delivery" \/>/)
})

test('a step that ran never reads as planned, yet to start', () => {
  for (const status of ['finished', 'unverified', 'failed', 'incomplete', 'interrupted', 'stopped', 'running'] as const) {
    assert.notEqual(stepState({ status, reason: null, personaId: null, model: null, measurements: null }), 'plan', status)
  }
  assert.equal(stepState(undefined), 'plan')
})

test('an ended CI attempt is never shown as waiting for CI', () => {
  for (const [status, reason] of [['failed', undefined], ['unverified', 'unverified']] as const) {
    const o = published()
    o.policy!.ci = true
    o.status = 'running'
    const p = o.phases[0]!
    p.status = 'working'
    o.attempts = [{ id: 'a-ci', phase: p.id, kind: 'ci', startedAt: 1000, endedAt: 2000, status }]
    const node = projectRun(o, local).live.nodes.get(graphNodeId('ci', p.id, null, null))
    assert.equal(node?.reason && 'code' in node.reason ? node.reason.code : undefined, reason, status)
  }
})

test('the CI inspector records a failed or cancelled wait for the current commit, never a pass from the wait alone', async () => {
  const { inspectRunNode } = await import('../app/utils/runGraphInspector.ts')
  for (const [state, result] of [['failed', 'observed-fail'], ['cancelled', 'interrupted'], ['passed', 'unknown'], ['timeout', 'unknown']] as const) {
    const o = published()
    o.policy!.ci = true
    const p = o.phases[0]!
    p.delivery!.ci = { head: p.delivery!.head!, state, startedAt: 1000, deadline: 61_000 }
    const { graph } = projectRun(o, local)
    const entry = inspectRunNode(o, graph, graphNodeId('ci', p.id, null, null)).entries.find(e => e.kind === 'evidence')
    assert.equal(entry && 'result' in entry ? entry.result : undefined, result, state)
  }
})
