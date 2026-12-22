import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, Review, RunAttempt } from '../app/types/orchestration.ts'
import { MAX_REVIEW_ROUNDS, applyPlan, newOrchestration, newPersona, nextJob, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import { recordAttempt, runOutcome } from '../app/utils/runFacts.ts'
import { workflowFor } from '../app/utils/orchestrationWorkflow.ts'
import { MAX_ATTEMPT_BYTES, MAX_ATTEMPTS, MAX_CI_WAIT_MS } from '../app/utils/runRecord.ts'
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
    assert.equal(recordAttempt(o, { id: 'a0', kind: 'plan', status: 'finished', startedAt: 2, endedAt: 3 }), !!format)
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
  assert.equal(nextJob(saved).kind, 'hold')
})

test('malformed check data cannot manufacture completion in either record format', () => {
  const o = run()
  o.status = 'done'
  o.phases[0]!.status = 'done'
  o.summary = 'Finished'
  o.checks = 1
  o.lastCheck = 'complete'
  o.outcome = { kind: 'complete', at: 4 }
  const countOnly = restored({ ...o, format: undefined, checks: 2, lastCheck: undefined })
  assert.equal(nextJob(countOnly).kind, 'hold')
  assert.equal(runOutcome(countOnly), 'unverified')
  for (const format of [undefined, 2]) {
    for (const bad of [{ checks: 3 }, { checks: 1.5 }, { checks: '1' }, { checks: -1 }, { checks: null },
      { lastCheck: 'damaged' }, { lastCheck: null }]) {
      const saved = restored(normalizeOrchestration({ ...o, format, ...bad })!)
      assert.equal(saved.checks, 'lastCheck' in bad ? 1 : 0)
      assert.equal(saved.lastCheck, undefined)
      assert.equal(runOutcome(saved), 'unverified')
      assert.equal(nextJob(saved).kind, 'hold')
      if (format) assert.equal(saved.observationsPartial, true)
    }
  }
})

test('observations retain historical dispatch and model across reload without changing the next job', () => {
  const o = run()
  const p = o.phases[0]!
  const before = nextJob(o)
  const attempt: RunAttempt = { id: 'a0', phase: p.id, task: 'old-task', dispatch: 'd', round: 0,
    persona: o.personas[0]!.id, model: 'old-model', kind: 'work', status: 'finished',
    startedAt: 4, endedAt: 6, tokensIn: 40, tokensOut: 0, costUsd: 0 }
  assert.ok(recordAttempt(o, attempt))
  assert.equal(recordAttempt(o, attempt), false)
  o.settings.ciWaitMs = MAX_CI_WAIT_MS
  p.evidence = [{ id: 'e', actor: 'lead', at: 6, source: 'tool', revision: 0, summary: 'ok', command: 'pnpm test',
    exit: 0, observation: { attempt: 'a0', state: 'exited', durationMs: 1, fingerprint: 'a'.repeat(64) } }]
  const saved = restored(o)
  assert.deepEqual(nextJob(saved), before)
  assert.deepEqual(saved.attempts, [attempt])
  assert.equal(saved.settings.ciWaitMs, MAX_CI_WAIT_MS)
  assert.deepEqual(saved.phases[0]!.evidence, p.evidence)
  p.revision = 1
  assert.equal(restored(o).phases[0]!.evidence![0]!.stale, true)
  p.evidence[0]!.observation!.state = 'interrupted'
  assert.equal(restored(o).phases[0]!.evidence![0]!.exit, undefined)
  delete p.evidence[0]!.exit
  assert.equal(restored(o).phases[0]!.evidence![0]!.exit, undefined)
})

test('bounded history preserves live attempts and drops malformed observations without blocking recovery', () => {
  const o = run()
  const active: RunAttempt = { id: 'a0', kind: 'plan', status: 'running', startedAt: 1 }
  assert.equal(recordAttempt(o, { ...active, id: 'bad id' }), false)
  assert.equal(recordAttempt(o, { ...active, model: 'a'.repeat(257) }), false)
  assert.equal(recordAttempt(o, { ...active, endedAt: 2 }), false)
  recordAttempt(o, active)
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    recordAttempt(o, { ...active, id: 'a' + (i + 1), status: 'finished', endedAt: 2 })
  }
  const saved = restored(o)
  assert.equal(saved.attemptsTruncated, true)
  assert.equal(saved.attempts?.length, MAX_ATTEMPTS)
  assert.deepEqual(saved.attempts?.[0], active)
  assert.equal(saved.attempts?.[1]?.id, 'a2')
  for (const attempts of [[active, active], [{ ...active, startedAt: -1 }], [{ ...active, private: 'discard' }],
    Array(MAX_ATTEMPTS * 3).fill(active)]) {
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
  assert.equal(recordAttempt(o, { kind: 'work', status: 'running', startedAt: 1 }), false)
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

test('an all-skipped run cannot prove completion through an old summary or a new saved label', () => {
  const o = run()
  o.status = 'done'
  o.phases[0]!.status = 'done'
  o.phases[0]!.skipped = true
  o.summary = 'Finished'
  o.checks = 1
  o.lastCheck = 'complete'
  o.outcome = { kind: 'complete', at: 9 }
  for (const format of [undefined, 2] as const) assert.equal(runOutcome(restored({ ...o, format })), 'unverified')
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

function delivered() {
  const o = run()
  o.settings.commit = false
  o.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  o.outcome = { kind: 'complete', at: 10 }
  o.policy = { original: o.goal, issues: false, branches: true, pullRequests: false,
    merge: false, validation: false, ci: false, review: false }
  const p = o.phases[0]!
  p.status = 'done'
  p.delivery = { branch: 'feat/mango-' + p.id, base: 'main', start: 'a'.repeat(40), head: 'b'.repeat(40) }
  return o
}

test('an omitted phase with pending assignments is an exception only in an ordinary run', () => {
  const o = delivered()
  const p = o.phases[0]!
  const w = newPersona('worker', { agent: 'codex', model: 'default' })
  o.personas.push(w)
  o.phases.push({ ...p, id: 'later', skipped: true, delivery: { ...p.delivery!, branch: 'feat/mango-later' },
    tasks: [{ id: 'unused', title: 'Unused', brief: 'Deferred', status: 'pending', persona: w.id }] })
  assert.equal(runOutcome(restored(o)), 'unverified')
  delete o.policy
  for (const format of [undefined, 2] as const) {
    const saved = restored({ ...o, format })
    assert.equal(saved.phases[1]!.tasks![0]!.status, 'pending')
    assert.equal(runOutcome(saved), 'exceptions')
  }
})

test('PR history requires the implementation branch for the actual issue', () => {
  const o = delivered()
  o.policy!.pullRequests = o.policy!.issues = true
  o.tracker = { kind: 'github', repo: 'team/app' }
  const p = o.phases[0]!
  p.issue = { number: 7, url: 'https://github.com/team/app/issues/7' }
  const d = p.delivery!
  d.pushed = d.head
  d.pull = { number: 8, url: 'https://github.com/team/app/pull/8' }
  d.branch = 'feat/mango-8'
  assert.equal(runOutcome(restored(o)), 'unverified')
  d.branch = 'feat/mango-7'
  assert.equal(runOutcome(restored(o)), 'complete')
})

test('a saved fixed flag cannot substitute for a later recheck by the same reviewer', () => {
  const o = delivered()
  const p = o.phases[0]!
  const reviewer = newPersona('reviewer', { agent: 'codex', model: 'default' })
  o.personas.push(reviewer)
  const f = { id: 'f', severity: 'major', title: 'Bug', detail: 'Details', status: 'fixed',
    recheck: { at: 9, round: 1, note: 'Verified' } } as const
  p.rounds = [{ fixed: 'Repaired', reviews: [{ persona: reviewer.id, at: 6, verdict: 'changes', summary: 'Bug', findings: [f] }] },
    { reviews: [{ persona: reviewer.id, at: 9, verdict: 'approve', summary: 'Verified', findings: [] }] }]
  assert.equal(runOutcome(restored(o)), 'complete')
  p.rounds[1]!.reviews[0]!.persona = o.personas[0]!.id
  const recovered = normalizeOrchestration(o)!
  assert.equal(recovered.phases[0]!.rounds[0]!.reviews[0]!.findings[0]!.status, 'open')
  assert.equal(runOutcome(restored(recovered)), 'unverified')
})

test('managed history and the live gate require each latest approval and a recheck after repairs', async () => {
  const o = delivered()
  o.policy!.review = true
  function approval(id: string): Review {
    o.personas.push({ ...newPersona('reviewer', { agent: 'codex', model: 'default' }), id })
    return { persona: id, at: 6, verdict: 'approve', summary: 'OK', findings: [] }
  }
  const a = approval('a'), b = approval('b')
  const p = o.phases[0]!
  p.closure = { revision: 0, at: 7, exception: 'Local checks waived' }
  const compare = async (ok: boolean) => {
    const saved = restored(o)
    const workflow = workflowFor(saved, undefined, null, () => {}, () => false)
    const live = workflow.verifyCompleted(saved.phases[0]!)
    if (ok) await live
    else await assert.rejects(live, /Review is incomplete/)
    assert.equal(runOutcome(saved), ok ? 'exceptions' : 'unverified')
  }
  p.rounds = [{ reviews: [a, { ...b, verdict: 'changes' }] }]
  await compare(false)
  p.rounds[0]!.fixed = 'Repaired'
  await compare(false)
  p.rounds.push({ reviews: [a] }) // B never approved.
  await compare(false)
  p.rounds[1]!.reviews = [b]
  await compare(true)
  p.rounds[1]!.fixed = 'Another repair'
  await compare(false)
})

test('push and CI require the exact published head and a successful observed check for that head', async () => {
  for (const ci of [false, true]) {
    const o = delivered()
    o.policy!.ci = ci
    o.policy!.push = !ci
    const d = o.phases[0]!.delivery!
    for (const pushed of [undefined, d.start]) {
      d.pushed = pushed
      d.ciPassedHead = d.head
      assert.equal(runOutcome(restored(o)), 'unverified')
    }
    d.pushed = d.head
    delete d.ciPassedHead
    assert.equal(runOutcome(restored(o)), ci ? 'unverified' : 'complete')
    if (!ci) continue
    d.ciPassedHead = d.start
    assert.equal(runOutcome(restored(o)), 'unverified')
    const verify = (heads: string[]) => workflowFor(o, async (_, action) => {
      assert.deepEqual(action, { kind: 'checks', head: d.head })
      return { total_count: heads.length, check_runs: heads.map(head_sha => ({ head_sha, status: 'completed', conclusion: 'success' })) }
    }, null, () => {}, () => false).verifyCompleted(o.phases[0]!)
    for (const heads of [[], [d.start]]) {
      await verify([d.head!])
      assert.equal(runOutcome(restored(o)), 'complete')
      await assert.rejects(verify(heads), /checks are missing/)
      assert.equal(runOutcome(restored(o)), 'unverified')
    }
  }
})

test('tool provenance cannot be attached to agent reports or incomplete observations with an exit code', () => {
  const o = run()
  const p = o.phases[0]!
  const report = { id: 'tool', at: 5, revision: 0, actor: 'lead', summary: 'OK', command: 'pnpm test' }
  const observation = { attempt: 'a0', state: 'exited', durationMs: 1 } as const
  const tool = { ...report, source: 'tool', exit: 0, observation } as const
  for (const bad of [{ ...tool, observation: null }, { ...tool, source: 'agent' }, { ...tool, exit: undefined },
    { ...tool, observation: { ...observation, durationMs: -1 } },
    { ...tool, observation: { ...observation, state: 'unknown' } },
    { ...tool, observation: { ...observation, reusedFrom: 'other' } },
    { ...tool, observation: { ...observation, rawOutput: 'never retained' } },
    { ...tool, observation: { ...observation, fingerprint: 'not a digest' } }]) {
    const recovered = normalizeOrchestration({ ...o, phases: [{ ...p, evidence: [bad] }] })!
    assert.equal(recovered.observationsPartial, true)
    const result = restored(recovered).phases[0]!.evidence![0]!
    assert.equal(result.exit, undefined)
    assert.equal(result.observation, undefined)
  }
  p.evidence = [{ ...report, source: 'tool', observation: { attempt: 'a0', state: 'unknown' } }]
  assert.deepEqual(restored(o).phases[0]!.evidence, p.evidence)
})

test('malformed current evidence cannot keep a required test passed after reload', () => {
  const o = run()
  o.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  const p = o.phases[0]!
  p.status = 'done'
  p.criteria = [{ id: 'test', description: 'pnpm test', method: 'test', required: true, result: 'passed' }]
  p.evidence = [{ id: 'e', criterion: 'test', command: 'pnpm test', exit: 0, summary: 'OK', source: 'tool',
    actor: 'lead', at: 5, revision: 0, observation: { attempt: 'a0', state: 'interrupted' } }]
  const saved = restored(normalizeOrchestration(o)!)
  assert.equal(saved.phases[0]!.criteria![0]!.result, 'unverified')
  assert.equal(runOutcome(saved), 'unverified')
})

test('discarding interrupted observations cannot satisfy required tests through another criterion', () => {
  const o = run()
  o.settings.requireTests = true
  const p = o.phases[0]!
  p.summary = 'Built'
  p.criteria = [{ id: 'label', description: 'Check label', method: 'manual', required: false, result: 'pending' }]
  for (const criterion of [undefined, 'label', 'unknown']) {
    p.evidence = [{ id: 'e', command: 'pnpm test', criterion, exit: 0, summary: 'Interrupted', source: 'tool',
      actor: 'lead', at: 5, revision: 0, observation: { attempt: 'a0', state: 'interrupted' } }]
    assert.equal(nextJob(o).kind, 'hold')
    assert.equal(nextJob(restored(normalizeOrchestration(o)!)).kind, 'hold')
  }
})

test('future and damaged metadata stays partial after remote reload without losing the run', () => {
  const o = run()
  o.status = 'done'
  o.phases[0]!.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  for (const outcome of [null, { kind: 'new', at: 5 }, { kind: 'complete', at: 5, extra: true },
    { at: 5, kind: 'incomplete', reason: 'ciTimeout' }, { at: 5, kind: 'incomplete', detail: 'x'.repeat(2001) }]) {
    const saved = restored(normalizeOrchestration({ ...o, outcome })!)
    assert.equal(saved.observationsPartial, true)
    assert.equal(runOutcome(saved), 'unverified')
  }
  for (const ciWaitMs of [null, -1, MAX_CI_WAIT_MS + 1, '1']) {
    const saved = restored(normalizeOrchestration({ ...o, settings: { ...o.settings, ciWaitMs } })!)
    assert.equal(saved.settings.ciWaitMs, undefined)
    assert.equal(saved.observationsPartial, true)
  }
  for (const [reviewRounds, expected] of [[-1, 2], [0.2, 2], ['0', 2], [0, 0], [9, MAX_REVIEW_ROUNDS], ['2', 2]]) {
    const saved = normalizeOrchestration({ ...o, settings: { ...o.settings, reviewRounds } })!
    assert.equal(saved.settings.reviewRounds, expected)
  }
})

test('old evidence cannot resolve to a new interval after eviction and reload', () => {
  const o = run()
  const phase = o.phases[0]!
  const row = { kind: 'verification', status: 'finished', startedAt: 1, endedAt: 2 } as const
  assert.ok(recordAttempt(o, { ...row, id: 'a0' }))
  phase.evidence = [{ id: 'test', actor: 'lead', at: 2, source: 'tool', revision: 0, summary: 'ok',
    command: 'pnpm test', exit: 0, observation: { attempt: 'a0', state: 'exited' } }]
  phase.revision = 1
  for (let i = 0; i < MAX_ATTEMPTS; i++) assert.ok(recordAttempt(o, row))
  const saved = restored(o)
  const review = { kind: 'review', status: 'running', startedAt: 3 } as const
  assert.equal(recordAttempt(saved, { ...review, id: 'a0' }), false)
  assert.ok(recordAttempt(saved, review))
  const again = restored(saved)
  assert.equal(again.attempts!.at(-1)!.id, 'a' + (MAX_ATTEMPTS + 1))
  const e = again.phases[0]!.evidence![0]!
  assert.equal(e.stale, true)
  assert.equal(e.observation!.attempt, 'a0')
  assert.ok(!again.attempts!.some(a => a.id === e.observation!.attempt))
  for (const attemptSequence of [undefined, 0, null]) {
    const damaged = normalizeOrchestration({ ...saved, attemptSequence })!
    assert.equal(recordAttempt(damaged, review), false)
    assert.deepEqual(nextJob(damaged), nextJob(o))
  }
})

test('large multi-phase runs preserve early history and live rows within the byte budget', () => {
  const o = run()
  assert.ok(recordAttempt(o, { kind: 'plan', status: 'running', startedAt: 0 }))
  for (let i = 0; i < 11; i++) for (let j = 0; j < 60; j++) {
    assert.ok(recordAttempt(o, { kind: 'review', phase: 'p' + i, model: '測'.repeat(200),
      round: MAX_REVIEW_ROUNDS - 1, status: 'finished', startedAt: j, endedAt: j + 1 }))
  }
  const saved = restored(o)
  assert.equal(saved.attemptsTruncated, true)
  assert.ok(Buffer.byteLength(JSON.stringify(saved.attempts)) <= MAX_ATTEMPT_BYTES)
  assert.equal(saved.attempts![0]!.status, 'running')
  assert.equal(new Set(saved.attempts!.map(a => a.phase)).size, 12)
  const invalid = { ...saved.attempts![1]!, round: MAX_REVIEW_ROUNDS, id: 'a661' }
  assert.equal(recordAttempt(saved, invalid), false)
  const mixed = restored({ ...saved, attempts: [...saved.attempts!, invalid] })
  assert.deepEqual(mixed.attempts, saved.attempts)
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

test('a finished run whose only test observation was interrupted is not complete (f-mxwtqx0g3ulc)', () => {
  for (const criterion of [undefined, 'label', 'unknown']) {
    const o = delivered()
    o.settings.requireTests = true
    const p = o.phases[0]!
    p.summary = 'Built'
    p.criteria = [{ id: 'label', description: 'Check label', method: 'manual', required: false, result: 'pending' }]
    p.evidence = [{ id: 'e', command: 'pnpm test', criterion, exit: 0, summary: 'Interrupted', source: 'tool',
      actor: 'lead', at: 5, revision: 0, observation: { attempt: 'a0', state: 'interrupted' } }]
    assert.notEqual(runOutcome(restored(o)), 'complete', String(criterion))
  }
})
