/**
 * Who rechecks after a fix (`utils/runReviewImpact.ts`, `dueReviewers`): finding owners always; with
 * `settings.recheckApprovers`, a reviewer who approved when the fix changed a file it approved, or when nobody can tell.
 * Within the configured rounds; an owed recheck with no round left holds with working advice. Off (the default): finding
 * owners only, and the run knowledge names approved files a fix changed.
 *
 *   node --test tests/runReviewImpact.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, RunChanges } from '../app/types/orchestration.ts'
import { applyBuild, applyFix, applyPlan, applyReview, dueReviewers, incompleteReview, newOrchestration, newPersona, nextJob, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import { changedSince, MAX_SCOPE_FILES, reviewScope } from '../app/utils/runReviewImpact.ts'
import { knowledgeLines, runKnowledge } from '../app/utils/runKnowledge.ts'
import { closureHolds } from '../app/utils/runDecisions.ts'
import { recoveryAdvice, resumable } from '../app/utils/orchestratorView.ts'
import { createControl, drive } from '../app/utils/orchestrationEngine.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'

const model = { agent: 'claude' as const, model: 'default' }
const section = (path: string, body: string) => `diff --git a/${path} b/${path}\nindex 1..2 100644\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+${body}\n`
function diff(files: Record<string, string>): RunChanges {
  return { base: 'a'.repeat(40), current: 'b'.repeat(40), files: Object.keys(files), patch: Object.entries(files).map(([p, b]) => section(p, b)).join('') }
}

/** Reviewer A raises a major finding, B approves; the lead fixes. `after` is the diff once the fix landed. */
function fixed(after: RunChanges | undefined, rounds = 3, recheck = true): Orchestration {
  const o = newOrchestration('/app', model)
  o.goal = 'Goal'
  o.settings.reviewRounds = rounds
  if (recheck) o.settings.recheckApprovers = true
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

test('drive: exact review turns per fix, and the approver is told which approved files changed', async () => {
  for (const [name, fixDiff, reviews, on] of [
    ['fix in an approved file', { 'src/a.ts': 'two', 'src/b.ts': 'one' }, 4, true],
    ['fix adds a file only', { 'src/a.ts': 'one', 'src/b.ts': 'one', 'src/c.ts': 'new' }, 3, true],
    ['no diff known', null, 4, true],
    // The default: finding owners only, whatever the fix changed.
    ['off: fix in an approved file', { 'src/a.ts': 'two', 'src/b.ts': 'one' }, 3, false],
    ['off: no diff known', null, 3, false],
  ] as const) {
    const o = newOrchestration('/app', model)
    o.goal = 'Goal'
    o.settings.reviewRounds = 2
    if (on) o.settings.recheckApprovers = true
    o.personas.push({ ...newPersona('reviewer', model), id: 'r-a', name: 'A' }, { ...newPersona('reviewer', model), id: 'r-b', name: 'B' })
    startRun(o)
    const turns: { persona: string; prompt: string }[] = []
    const end = await drive(o, { control: createControl(), save() {},
      async runTurn(persona, prompt, opts) {
        turns.push({ persona, prompt })
        const job = mockJobOf(prompt)
        const p = opts?.phase
        if (job === 'plan') return { status: 'done', text: '```mango-plan\n' + JSON.stringify({ phases: [{ title: 'One', goal: 'g' }] }) + '\n```' }
        // The snapshots a workspace driver takes after the lead's turns.
        if (p && job === 'build' && fixDiff) p.changes = diff({ 'src/a.ts': 'one', 'src/b.ts': 'one' })
        if (p && job === 'fix' && fixDiff) p.changes = diff(fixDiff)
        if (job === 'review' && persona === 'r-a' && !p?.rounds.length) {
          return { status: 'done', text: '```mango-review\n' + JSON.stringify({ verdict: 'changes', summary: 's', findings: [{ severity: 'major', title: 'Bug', detail: 'd', where: 'src/a.ts:1' }] }) + '\n```' }
        }
        if (job === 'review' && persona === 'r-a') {
          const id = p!.rounds[0]!.reviews.find(v => v.persona === 'r-a')!.findings[0]!.id
          return { status: 'done', text: '```mango-review\n' + JSON.stringify({ verdict: 'approve', summary: 'Fixed and verified', fixed: [id], findings: [] }) + '\n```' }
        }
        if (job === 'review') return { status: 'done', text: '```mango-review\n' + JSON.stringify({ verdict: 'approve', summary: 'Fine', fixed: [], findings: [] }) + '\n```' }
        return { status: 'done', text: mockTeamReply(prompt)! }
      },
    })
    assert.equal(end.kind, 'done', name + ': ' + o.note)
    const reviewTurns = turns.filter(t => mockJobOf(t.prompt) === 'review')
    assert.equal(reviewTurns.length, reviews, name)
    const recheck = reviewTurns.find((t, i) => i >= 2 && t.persona === 'r-b')
    if (name === 'fix in an approved file') assert.match(recheck!.prompt, /The fixes changed files you approved: src\/a\.ts\. Recheck/)
    if (name === 'no diff known') assert.match(recheck!.prompt, /cannot tell which files the fixes changed/)
    if (!on) assert.ok(!reviewTurns.some(t => /You approved this phase before/.test(t.prompt)), name)
    // Off, an approval a fix changed is named as a limit, never hidden; only for files Mango knows changed.
    const limit = /Fixes changed approved files without a recheck: src\/a\.ts \[phase 1, review\]/
    if (name === 'off: fix in an approved file') assert.match(knowledgeLines(runKnowledge(o, 1)), limit)
    else assert.doesNotMatch(knowledgeLines(runKnowledge(o, 1)), /without a recheck/, name)
  }
})

test('the setting is off by default, kept only as true, and off adds no recheck turn nor hold', () => {
  assert.equal(newOrchestration('/app', model).settings.recheckApprovers, undefined)
  for (const [value, kept] of [[true, true], [false, undefined], ['yes', undefined], [undefined, undefined]] as const) {
    const o = fixed(diff({ 'src/a.ts': 'two', 'src/b.ts': 'one' }), 3, false)
    ;(o.settings as { recheckApprovers?: unknown }).recheckApprovers = value
    assert.equal(normalizeOrchestration(JSON.parse(JSON.stringify(o)))!.settings.recheckApprovers, kept, String(value))
  }
  const o = fixed(diff({ 'src/a.ts': 'two', 'src/b.ts': 'one' }), 1, false)
  assert.deepEqual(dueReviewers(o, o.phases[0]!, 1), ['r-a'])
  assert.deepEqual(closureHolds(o, o.phases[0]!).filter(h => /Recheck/.test(h)), [])
  // The scope is still recorded: turning the setting on later has what it needs.
  assert.ok(o.phases[0]!.rounds[0]!.scope)
})

test('a recheck round opened by an incomplete review keeps what it saw, so an unaffected approver gets no extra turn', () => {
  const o = fixed(diff({ 'src/a.ts': 'one', 'src/b.ts': 'one' }))
  const p = o.phases[0]!
  assert.deepEqual(dueReviewers(o, p, 1), ['r-a'])
  // The finding owner's recheck was blocked (Daybreak): the round now exists with its first review.
  incompleteReview(o, 0, 1, 'r-a', Date.now())
  assert.ok(p.rounds[1]!.scope, 'the round records the diff it was opened on')
  assert.deepEqual(dueReviewers(o, p, 1), ['r-a'])
})
