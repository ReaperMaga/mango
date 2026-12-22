import test from 'node:test'
import assert from 'node:assert/strict'
import type { Evidence } from '../app/types/orchestration.ts'
import { applyPlan, checkLine, newOrchestration, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import { closureHolds } from '../app/utils/runDecisions.ts'
import { runOutcome } from '../app/utils/runFacts.ts'
import { observedChecks } from '../app/utils/runInbox.ts'
import { phaseBranch } from '../app/utils/orchestrationWorkflow.ts'

function finished() {
  const o = newOrchestration('/work/repo', { agent: 'codex', model: 'default' }, 1)
  o.goal = 'Verify the change'
  o.settings.requireTests = true
  startRun(o, 2)
  applyPlan(o, { phases: [{ title: 'Verify', goal: o.goal, checks: ['pnpm test'] }] }, 3)
  const p = o.phases[0]!
  const c = p.criteria![0]!
  c.result = 'passed'
  p.status = 'done'
  p.evidence = [{ id: 'e', command: c.description, criterion: c.id, exit: 0, summary: 'OK', source: 'tool',
    actor: 'lead', at: 5, revision: 0 }]
  o.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  return o
}

test('a saved pass cannot bypass the closure gate with missing, interrupted or mismatched evidence', () => {
  const cases: Partial<Evidence>[] = [
    { command: undefined }, { command: 'pnpm test other' }, { stale: true }, { revision: 1 }, { exit: 1 },
    { summary: 'partial output' }, { summary: 'in background' },
    { observation: { attempt: 'a0', state: 'interrupted' } },
    { observation: { attempt: 'a0', state: 'unknown' } },
    { observation: { attempt: 'a0', state: 'exited', durationMs: -1 } },
  ]
  for (const change of cases) {
    const o = finished()
    assert.equal(runOutcome(o), 'complete')
    Object.assign(o.phases[0]!.evidence![0]!, change)
    const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
    for (const run of [o, saved]) {
      assert.ok(closureHolds(run, run.phases[0]!).length, JSON.stringify(change))
      assert.equal(runOutcome(run), 'unverified')
    }
    assert.equal(saved.phases[0]!.criteria![0]!.result, 'unverified')
  }
})

test('a stray tool pass linked to an orphan or a manual criterion cannot satisfy requireTests', () => {
  const o = finished()
  const p = o.phases[0]!
  p.criteria = [{ id: 'manual', method: 'manual', required: false, description: 'Inspect', result: 'pending' }]
  for (const criterion of ['manual', 'orphan']) {
    p.evidence![0]!.criterion = criterion
    for (const run of [o, normalizeOrchestration(o)!]) {
      assert.ok(closureHolds(run, run.phases[0]!).length)
      assert.equal(runOutcome(run), 'unverified')
    }
  }
})

test('PR history checks the same repository, number and dedicated branch identity as live delivery', () => {
  const o = finished()
  o.policy = { original: o.goal, issues: true, branches: true, pullRequests: true,
    merge: false, validation: false, ci: false, review: false }
  o.tracker = { kind: 'github', repo: 'team/app' }
  const p = o.phases[0]!
  p.issue = { number: 7, url: 'https://github.com/team/app/issues/7' }
  const head = 'b'.repeat(40)
  const pull = { number: 8, url: 'https://github.com/team/app/pull/8' }
  p.delivery = { branch: phaseBranch(p), base: 'main', start: 'a'.repeat(40), head, pushed: head, pull }
  assert.equal(runOutcome(normalizeOrchestration(o)!), 'complete')
  for (const url of ['https://github.com/team/app/pull/9', 'https://github.com/other/app/pull/8']) {
    pull.url = url
    assert.equal(runOutcome(normalizeOrchestration(o)!), 'unverified')
  }
})

test('unlinked required tests use the observed command grammar before and after reload', () => {
  for (const command of ['git status', 'echo pass', 'pnpm test && echo ok', 'node --test --help',
    'pnpm test', 'go test ./...', 'python -m pytest']) {
    const o = finished()
    const p = o.phases[0]!
    p.criteria = []
    p.checks = []
    delete p.evidence![0]!.criterion
    p.evidence![0]!.command = command
    const valid = ['pnpm test', 'go test ./...', 'python -m pytest'].includes(command)
    for (const run of [o, normalizeOrchestration(JSON.parse(JSON.stringify(o)))!]) {
      assert.equal(closureHolds(run, run.phases[0]!).length === 0, valid, command)
      assert.equal(runOutcome(run), valid ? 'complete' : 'unverified')
    }
  }
})

test('the lead is told how a required check counts, matching what the driver keeps', () => {
  const o = finished()
  const p = o.phases[0]!
  assert.match(checkLine(o, p), /checks: `pnpm test`\. .*own foreground command.*so commit first\.$/)
  o.settings.commit = false
  assert.doesNotMatch(checkLine(o, p), /commit first/)
  // Codex starts every command in the project; Claude Code's shell may be elsewhere.
  assert.doesNotMatch(checkLine(o, p), /First run/)
  o.personas[0]!.agent = 'claude'
  assert.match(checkLine(o, p), /First run `cd "\/work\/repo"` on its own\./)
  // Nothing is due: no line. A required test without a command of the counted kind cannot be asked for literally.
  p.criteria![0]!.required = false
  o.settings.requireTests = false
  assert.equal(checkLine(o, p), '')
  p.criteria = []
  assert.equal(checkLine(o, p), '')
  o.settings.requireTests = true
  assert.match(checkLine(o, p), /the required test run/)

  // What the line promises: only the last, unchained commands of the turn are kept.
  const row = (target: string, exitCode = 0) => ({ type: 'tool', tool: 'bash', id: 'b' + target.length, target, status: 'ok', exitCode })
  const kept = (...targets: string[]) => observedChecks(p, [{ id: 'm', role: 'agent', createdAt: 1, parts: targets.map(x => row(x)) } as never]).map(c => c.command)
  assert.deepEqual(kept('git commit -m x', 'pnpm test'), ['pnpm test'])
  assert.deepEqual(kept('pnpm test', 'git commit -m x'), [])
  assert.deepEqual(kept('cd app && pnpm test'), [])
})
