/**
 * Who rechecks after a fix (`utils/runReviewImpact.ts`, `dueReviewers`): finding owners always; a reviewer who approved
 * when the fix changed a file it approved, or when nobody can tell. Within the configured rounds; an owed recheck with
 * no round left holds with working advice.
 *
 *   node --test tests/runReviewImpact.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, RunChanges } from '../app/types/orchestration.ts'
import { applyBuild, applyFix, applyPlan, applyReview, dueReviewers, newOrchestration, newPersona, nextJob, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import { changedSince, MAX_SCOPE_FILES, reviewScope } from '../app/utils/runReviewImpact.ts'
import { closureHolds } from '../app/utils/runDecisions.ts'
import { recoveryAdvice, resumable } from '../app/utils/orchestratorView.ts'

const model = { agent: 'claude' as const, model: 'default' }
const section = (path: string, body: string) => `diff --git a/${path} b/${path}\nindex 1..2 100644\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+${body}\n`
function diff(files: Record<string, string>): RunChanges {
  return { base: 'a'.repeat(40), current: 'b'.repeat(40), files: Object.keys(files), patch: Object.entries(files).map(([p, b]) => section(p, b)).join('') }
}

/** Reviewer A raises a major finding, B approves; the lead fixes. `after` is the diff once the fix landed. */
function fixed(after: RunChanges | undefined, rounds = 3): Orchestration {
  const o = newOrchestration('/app', model)
  o.goal = 'Goal'
  o.settings.reviewRounds = rounds
  const a = { ...newPersona('reviewer', model), id: 'r-a', name: 'A' }
  const b = { ...newPersona('reviewer', model), id: 'r-b', name: 'B' }
  o.personas.push(a, b)
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Phase', goal: 'Goal' }] })
  const p = o.phases[0]!
  p.changes = diff({ 'src/a.ts': 'one', 'src/b.ts': 'one' })
  applyBuild(o, 0, 'Built')
  applyReview(o, 0, 0, a.id, { verdict: 'changes', summary: 'Overflow', fixed: [], findings: [{ severity: 'major', title: 'Totals overflow', detail: 'x', where: 'src/a.ts:3' }] })
  applyReview(o, 0, 0, b.id, { verdict: 'approve', summary: 'Fine', fixed: [], findings: [] })
  assert.ok(p.rounds[0]!.scope, 'the reviewed diff is kept per round')
  applyFix(o, 0, 0, 'Fixed the overflow')
  assert.notEqual(p.rounds[0]!.fixed, undefined)
  if (after) p.changes = after
  else delete p.changes
  return o
}

test('scopes: per-file hashes, and uncertain when the diff cannot tell', () => {
  const p = { changes: diff({ 'a.ts': '1', 'b.ts': '2' }) } as Parameters<typeof reviewScope>[0]
  const s = reviewScope(p)!
  assert.deepEqual(s.files.map(f => f.path), ['a.ts', 'b.ts'])
  assert.deepEqual(changedSince(s, reviewScope({ changes: diff({ 'a.ts': '1', 'b.ts': '2' }) } as typeof p)), [])
  assert.deepEqual(changedSince(s, reviewScope({ changes: diff({ 'a.ts': '9', 'b.ts': '2' }) } as typeof p)), ['a.ts'])
  assert.deepEqual(changedSince(s, reviewScope({ changes: diff({ 'b.ts': '2' }) } as typeof p)), ['a.ts'], 'removed')
  assert.deepEqual(changedSince(s, reviewScope({ changes: diff({ 'a.ts': '1', 'b.ts': '2', 'c.ts': 'new' }) } as typeof p)), [], 'only added')
  // Renamed: the old path is gone.
  const renamed = { ...diff({ 'b.ts': '2' }), files: ['b.ts', 'z.ts'] }
  renamed.patch += 'diff --git a/a.ts b/z.ts\nsimilarity index 90%\nrename from a.ts\nrename to z.ts\n'
  assert.deepEqual(changedSince(s, reviewScope({ changes: renamed } as typeof p)), ['a.ts'])
  // Uncertain: truncated, binary, incomplete, too large, missing.
  assert.equal(reviewScope({ changes: { ...diff({ 'a.ts': '1' }), files: ['a.ts', 'cut.ts'] } } as typeof p), undefined)
  assert.equal(reviewScope({ changes: { ...diff({}), files: ['logo.png'], patch: 'diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n' } } as typeof p), undefined)
  assert.equal(reviewScope({ changes: diff({ 'a.ts': '1' }), incompleteDiff: true } as typeof p), undefined)
  const many = Object.fromEntries(Array.from({ length: MAX_SCOPE_FILES + 1 }, (_, i) => ['f' + i, 'x']))
  assert.equal(reviewScope({ changes: diff(many) } as typeof p), undefined)
  assert.equal(reviewScope({} as typeof p), undefined)
  assert.equal(changedSince(undefined, s), null)
})

test('an approver whose approved file the fix changed rechecks; an unchanged scope adds no turn', () => {
  const cases: [string, RunChanges | undefined, string[]][] = [
    ['fix in an approved file', diff({ 'src/a.ts': 'two', 'src/b.ts': 'one' }), ['r-a', 'r-b']],
    ['fix only adds a file', diff({ 'src/a.ts': 'one', 'src/b.ts': 'one', 'src/c.ts': 'new' }), ['r-a']],
    ['nothing changed', diff({ 'src/a.ts': 'one', 'src/b.ts': 'one' }), ['r-a']],
    ['diff unknown', undefined, ['r-a', 'r-b']],
  ]
  for (const [name, after, due] of cases) {
    const o = fixed(after)
    assert.deepEqual(dueReviewers(o, o.phases[0]!, 1), due, name)
    assert.deepEqual(nextJob(o), { kind: 'review', phase: 0, round: 1, personas: due }, name)
    // Reloaded, the decision is the same.
    const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
    assert.deepEqual(saved.phases[0]!.rounds[0]!.scope, o.phases[0]!.rounds[0]!.scope, name)
    assert.deepEqual(dueReviewers(saved, saved.phases[0]!, 1), due, name)
  }
})

test('the recheck round records what it saw, so its due list does not move with later changes', () => {
  const o = fixed(diff({ 'src/a.ts': 'two', 'src/b.ts': 'one' }))
  const p = o.phases[0]!
  applyReview(o, 0, 1, 'r-b', { verdict: 'approve', summary: 'Still fine', fixed: [], findings: [] })
  assert.ok(p.rounds[1]!.scope)
  p.changes = diff({ 'src/a.ts': 'two', 'src/b.ts': 'one' })
  assert.deepEqual(dueReviewers(o, p, 1), ['r-a', 'r-b'])
})

test('a recheck owed with no round left holds with working advice; raising the limit gives the review', () => {
  const o = fixed(diff({ 'src/a.ts': 'two', 'src/b.ts': 'one' }))
  // The person lowered the limit after the fix.
  o.settings.reviewRounds = 1
  const job = nextJob(o)
  assert.equal(job.kind, 'hold')
  assert.match(closureHolds(o, o.phases[0]!).join('\n'), /Recheck required/)
  o.status = 'paused'
  assert.equal(recoveryAdvice(o, job), 'reviewLimit')
  assert.equal(resumable(o, job), false)
  o.settings.reviewRounds = 2
  assert.deepEqual(nextJob(o), { kind: 'review', phase: 0, round: 1, personas: ['r-a', 'r-b'] })
})
