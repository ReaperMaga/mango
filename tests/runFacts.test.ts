import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, RunAttempt } from '../app/types/orchestration.ts'
import { applyPlan, newOrchestration, newPersona, nextJob, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import { recordAttempt, runOutcome } from '../app/utils/runFacts.ts'
import { MAX_ATTEMPTS, MAX_CI_WAIT_MS } from '../app/utils/runRecord.ts'
import { ENVIRONMENT, historyTip, putDecision, sharedRunView, unwrapRun, wrapRun } from '../app/utils/sharedRuns.ts'

const env = { hostId: 'host', instance: 'dev' }
function run() {
  const o = newOrchestration('env://host/dev/home/agent/app', { agent: 'codex', model: 'default' }, 1)
  o.settings.where = 'environment'
  o.goal = 'Make the tests pass'
  startRun(o, 2)
  applyPlan(o, { phases: [{ title: 'Build', goal: o.goal }] }, 3)
  return o
}
function restored(o: Orchestration) {
  const shared = wrapRun(JSON.stringify(o), ENVIRONMENT, env)
  assert.equal(JSON.parse(shared).v, o.format ?? 1)
  const decoded = unwrapRun(shared, env)
  assert.equal(decoded?.driver, ENVIRONMENT)
  const saved = normalizeOrchestration(decoded.raw)
  assert.ok(saved)
  assert.equal(saved.settings.where, 'environment')
  assert.deepEqual(nextJob(saved), nextJob(o))
  return saved
}

test('absent observations stay unknown in both envelope versions', () => {
  const o = run()
  for (const format of [2, undefined] as const) {
    const saved = restored({ ...o, format })
    assert.equal(saved.format, format)
    assert.equal(saved.attempts, undefined)
    assert.equal(saved.outcome, undefined)
    assert.equal(saved.settings.ciWaitMs, undefined)
    assert.equal(runOutcome(saved), 'interrupted')
  }
})

test('foreign views keep the history tip, assignments and approval gate across read and recovery', () => {
  for (const format of [undefined, 2] as const) {
    const o = run()
    o.format = format
    const worker = newPersona('worker', { agent: 'codex', model: 'default' })
    o.personas.push(worker)
    const task = { id: 'writer', title: 'Write', brief: 'Edit', status: 'pending', persona: worker.id } as const
    o.phases[0]!.tasks = [task]
    if (format) {
      o.settings.planFirst = true
      o.plan = { revision: 3, history: [] }
      o.decisions = [{ id: 'd', kind: 'plan', question: 'Approve?', revision: 3, at: 4, status: 'pending' }]
    }
    const tip = historyTip(o)
    const job = nextJob(o)
    assert.equal(job.kind, format ? 'hold' : 'work')
    assert.equal(recordAttempt(o, { id: 'a', kind: 'plan', status: 'finished', startedAt: 2, endedAt: 3 }), !!format)
    for (const driver of [ENVIRONMENT, 'another-desktop']) {
      const copy = unwrapRun(wrapRun(JSON.stringify(o), driver, env), env)!
      const foreign = sharedRunView(copy, true)!
      assert.equal(foreign.status, 'running')
      assert.equal(putDecision(foreign, { driving: false, handing: false, meta: { driver: copy.driver, running: true }, tip, me: 'here' }), 'foreign')
      const recovered = sharedRunView(copy, false)!
      assert.equal(runOutcome(recovered), 'interrupted')
      for (const view of [foreign, recovered]) {
        assert.deepEqual(nextJob(view), job)
        assert.equal(historyTip(view), tip)
        assert.equal(view.phases[0]!.tasks![0]!.persona, worker.id)
        assert.deepEqual(view.plan, o.plan)
        assert.deepEqual(view.decisions, o.decisions)
        assert.deepEqual(view.attempts, o.attempts)
      }
    }
  }
})

test('historical format 2 records missing counters keep the reader defaults without claiming verification', () => {
  const o = run()
  o.phases[0]!.status = 'done'
  const saved = normalizeOrchestration({ ...o, status: 'done', lastCheck: 'complete', checks: undefined,
    settings: { ...o.settings, reviewRounds: undefined } })!
  assert.equal(saved.checks, 0)
  assert.equal(saved.settings.reviewRounds, 2)
  assert.equal(runOutcome(saved), 'unverified')
  assert.equal(nextJob(saved).kind, 'check')
})

test('observations retain historical dispatch and model across reload without changing the next job', () => {
  const o = run()
  const p = o.phases[0]!
  const before = nextJob(o)
  const attempt: RunAttempt = { id: 'a', phase: p.id, task: 'old-task', dispatch: 'd', round: 0,
    persona: o.personas[0]!.id, model: 'old-model', kind: 'work', status: 'finished',
    startedAt: 4, endedAt: 6, tokensIn: 40, tokensOut: 0, costUsd: 0 }
  assert.ok(recordAttempt(o, attempt))
  assert.equal(recordAttempt(o, attempt), false)
  o.settings.ciWaitMs = MAX_CI_WAIT_MS
  p.evidence = [{ id: 'e', actor: 'lead', at: 6, source: 'tool', revision: 0, summary: 'ok', command: 'pnpm test',
    exit: 0, observation: { attempt: 'a', state: 'exited', durationMs: 1, fingerprint: 'a'.repeat(64) } }]
  const saved = restored(o)
  assert.deepEqual(nextJob(saved), before)
  assert.deepEqual(saved.attempts, [attempt])
  assert.equal(saved.settings.ciWaitMs, MAX_CI_WAIT_MS)
  assert.deepEqual(saved.phases[0]!.evidence, p.evidence)
  p.revision = 1
  assert.equal(restored(o).phases[0]!.evidence![0]!.stale, true)
  p.evidence[0]!.observation!.state = 'interrupted'
  assert.equal(normalizeOrchestration(o), null)
  delete p.evidence[0]!.exit
  assert.equal(restored(o).phases[0]!.evidence![0]!.exit, undefined)
})

test('bounded history preserves live attempts and drops malformed observations without blocking recovery', () => {
  const o = run()
  const active: RunAttempt = { id: 'live', kind: 'plan', status: 'running', startedAt: 1 }
  assert.equal(recordAttempt(o, { ...active, id: 'bad id' }), false)
  assert.equal(recordAttempt(o, { ...active, model: 'a'.repeat(257) }), false)
  assert.equal(recordAttempt(o, { ...active, endedAt: 2 }), false)
  recordAttempt(o, active)
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    recordAttempt(o, { ...active, id: 'a' + i, status: 'finished', endedAt: 2 })
  }
  const saved = restored(o)
  assert.equal(saved.attemptsTruncated, true)
  assert.equal(saved.attempts?.length, MAX_ATTEMPTS)
  assert.deepEqual(saved.attempts?.[0], active)
  assert.equal(saved.attempts?.[1]?.id, 'a1')
  for (const attempts of [[active, active], [{ ...active, startedAt: -1 }], [{ ...active, private: 'discard' }],
    [...o.attempts!, active]]) {
    const damaged = restored({ ...o, attempts, attemptsTruncated: undefined })
    assert.equal(damaged.attemptsTruncated, true)
    assert.equal(damaged.attempts, undefined)
  }
})

test('a full set of open attempts cannot evict a live attempt and interruption time stays unknown', () => {
  const o = run()
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    assert.ok(recordAttempt(o, { id: 'a' + i, kind: 'work', status: 'running', startedAt: 1 }))
  }
  assert.equal(recordAttempt(o, { id: 'extra', kind: 'work', status: 'running', startedAt: 1 }), false)
  assert.equal(o.attemptsTruncated, true)
  o.attempts![0]!.status = 'interrupted'
  const saved = restored(o)
  assert.deepEqual(saved.attempts, o.attempts)
  assert.equal(saved.attempts![0]!.endedAt, undefined)
})

test('an outcome label cannot override pending work, incomplete reviews or a deferred Strict major', () => {
  const o = run()
  o.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  o.outcome = { kind: 'complete', at: 8 }
  const p = o.phases[0]!
  p.status = 'done'
  const reviewer = newPersona('reviewer', { agent: 'codex', model: 'default' })
  reviewer.strictness = 3
  o.personas.push(reviewer)
  assert.equal(runOutcome(restored(o)), 'unverified')
  p.rounds = [{ reviews: [{ persona: reviewer.id, at: 6, verdict: 'approve', summary: 'OK',
    findings: [{ id: 'f', severity: 'major', title: 'Failure', detail: 'Details', status: 'deferred' }] }] }]
  assert.equal(runOutcome(restored(o)), 'unverified')
  p.rounds[0]!.reviews[0]!.findings = []
  p.rounds[0]!.reviews[0]!.verdict = 'incomplete'
  assert.equal(runOutcome(restored(o)), 'unverified')
  p.rounds[0]!.reviews[0]!.verdict = 'approve'
  assert.equal(runOutcome(restored(o)), 'complete')
  p.tasks = [{ id: 'w', persona: o.personas[0]!.id, title: 'Work', brief: 'Check',
    status: 'done', isolated: true, integration: 'integrating' }]
  assert.equal(runOutcome(restored(o)), 'incomplete')
})

test('managed runs with missing delivery evidence stay unverified despite a positive completion check', () => {
  const o = run()
  o.status = 'done'
  o.phases[0]!.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  o.policy = { original: 'Always create Pull Requests.', issues: true, branches: true, pullRequests: true,
    merge: false, validation: false, ci: false, review: false }
  assert.equal(runOutcome(restored(o)), 'unverified')
})

test('tool provenance cannot be attached to agent reports or incomplete observations with an exit code', () => {
  const o = run()
  const p = o.phases[0]!
  const report = { id: 'tool', at: 5, revision: 0, actor: 'lead', summary: 'OK', command: 'pnpm test' }
  const observation = { attempt: 'a', state: 'exited', durationMs: 1 } as const
  const tool = { ...report, source: 'tool', exit: 0, observation } as const
  for (const bad of [{ ...tool, source: 'agent' }, { ...tool, exit: undefined },
    { ...tool, observation: { ...observation, durationMs: -1 } },
    { ...tool, observation: { ...observation, state: 'unknown' } },
    { ...tool, observation: { ...observation, reusedFrom: 'other' } },
    { ...tool, observation: { ...observation, rawOutput: 'never retained' } },
    { ...tool, observation: { ...observation, fingerprint: 'not a digest' } }]) {
    assert.equal(normalizeOrchestration({ ...o, phases: [{ ...p, evidence: [bad] }] }), null)
  }
  p.evidence = [{ ...report, source: 'tool', observation: { attempt: 'a', state: 'unknown' } }]
  assert.deepEqual(restored(o).phases[0]!.evidence, p.evidence)
})

test('rejects corrupt completion, review and CI gates instead of defaulting to success', () => {
  const o = run()
  for (const bad of [{ lastCheck: 'yes' }, { checks: 3 }, { checks: -1 },
    { outcome: { at: 5, kind: 'complete' } },
    { outcome: { at: 5, kind: 'incomplete', detail: 'x'.repeat(2001) } }]) {
    assert.equal(normalizeOrchestration({ ...o, ...bad }), null)
  }
  for (const bad of [{ ciWaitMs: -1 }, { ciWaitMs: MAX_CI_WAIT_MS + 1 }, { ciWaitMs: '1' }, { reviewRounds: -1 }]) {
    assert.equal(normalizeOrchestration({ ...o, settings: { ...o.settings, ...bad } }), null)
  }
})

test('result distinguishes interruption, stop, failure, missing verification, negative checks and exceptions', () => {
  const o = run()
  assert.equal(runOutcome(o), 'running')
  assert.equal(runOutcome({ ...o, status: 'paused' }), 'paused')
  assert.equal(runOutcome({ ...o, status: 'paused', noteCode: { code: 'stopped' } }), 'stopped')
  assert.equal(runOutcome({ ...o, status: 'failed' }), 'failed')
  o.status = 'done'
  const p = o.phases[0]!
  p.status = 'done'
  o.summary = 'Finished'
  assert.equal(runOutcome(o), 'unverified')
  o.checks = 2
  for (const lastCheck of ['stuck', 'added'] as const) {
    o.lastCheck = lastCheck
    assert.equal(runOutcome({ ...o, format: undefined }), 'incomplete')
    const outcome = { kind: 'incomplete', at: 50, reason: 'checkLimit', detail: 'No positive check' } as const
    const saved = restored({ ...o, outcome })
    assert.deepEqual(saved.outcome, outcome)
    assert.equal(runOutcome(saved), 'incomplete')
  }
  o.lastCheck = 'complete'
  assert.equal(runOutcome(o), 'complete')
  o.settings.requireTests = true
  assert.equal(runOutcome(o), 'unverified')
  p.closure = { revision: 0, at: 51, exception: 'Tests unavailable offline' }
  o.outcome = { kind: 'exceptions', at: 52, reason: 'exception' }
  assert.equal(runOutcome(restored(o)), 'exceptions')
  p.revision = 1
  assert.equal(runOutcome(o), 'unverified')
})
