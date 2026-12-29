/**
 * Orchestrator runs kept in a remote project's environment (`app/utils/sharedRuns.ts`, `envShared.ts`): what is written,
 * the `env://@` substitution, who drives a run and when that computer counts as gone. Plain Node:
 *
 *   node --test tests/sharedRuns.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { envOf, fromShared, insideEnv, toShared } from '../app/utils/envShared.ts'
import {
  ENVIRONMENT, RUN_STALE_MS, asRunningElsewhere, coordinatorGone, drivenElsewhere, finishedResult, historyTip, lostTo, nextSeen,
  sharedOutcome, sharedRunView, unwrapRun, wrapRun,
} from '../app/utils/sharedRuns.ts'
import { MAX_CHECKS, applyPlan, newOrchestration, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import type { Orchestration } from '../app/types/orchestration.ts'
import type { SliceRun } from '../app/types/slices.ts'
import { startRun as startSlices } from '../app/slices/apply.ts'
import { LIMITS } from '../app/slices/contract.ts'
import { newRun } from '../app/slices/record.ts'
import { copyDecision, holdsSliceTip, needsFetch, putDecision, sliceTip, unwrapSlices, wrapSlices } from '../app/utils/sharedRuns.ts'

const env = { hostId: 'h1', instance: 'dev' }
const project = 'env://h1/dev/home/agent/shop'
/** The same environment as another computer names it (a joined environment has a server id of its own). */
const other = { hostId: 'joined-7', instance: 'dev' }

const run = () => newOrchestration(project, { agent: 'claude', model: 'default', effort: null, mode: 'ask' })

test('the place is written as env://@ and each computer puts its own back', () => {
  const json = JSON.stringify({ projectPath: project, chats: { lead: 't-1' }, note: `see ${project}/src` })
  const shared = toShared(json, env)
  assert.ok(!shared.includes('env://h1/') && shared.includes('"env://@/home/agent/shop"'))
  assert.equal(fromShared(shared, env), json)
  assert.ok(fromShared(shared, other).includes('"env://joined-7/dev/home/agent/shop"'))
  assert.deepEqual(envOf(project), env)
  assert.equal(envOf('/home/me/shop'), null)
  assert.ok(insideEnv(project, env) && !insideEnv('/home/me/shop', env) && !insideEnv('env://h1/other/x', env))
})

test('a run goes in an envelope naming its driver, and only a run of that environment comes back', () => {
  const o = run()
  const text = wrapRun(JSON.stringify(o), 'computer-a', env)
  assert.ok(text.startsWith('{"mango":"orchestration-v2","v":2,"driver":"computer-a","run":{'))
  assert.equal(unwrapRun(text.replace('"v":2', '"v":3'), env), null)
  assert.equal(unwrapRun(text.replace('"format":2', '"format":3'), env), null)
  const legacy = wrapRun(JSON.stringify({ ...o, format: undefined }), 'computer-a', env)
  assert.equal(JSON.parse(legacy).mango, 'orchestration')
  assert.equal(unwrapRun(legacy, env)?.raw.id, o.id)
  assert.ok(!text.includes('env://h1/'))
  const back = unwrapRun(text, env)!
  assert.equal(back.driver, 'computer-a')
  assert.equal(back.raw.id, o.id)
  assert.equal(back.raw.projectPath, project)
  // Read by a computer that names the environment otherwise: the run is in its place there.
  assert.equal(unwrapRun(text, other)!.raw.projectPath, 'env://joined-7/dev/home/agent/shop')
  assert.equal(unwrapRun(wrapRun(JSON.stringify(o), null, env), env)!.driver, null)
  // Anything else is refused, never thrown: not JSON, not an envelope, a run that points outside the environment.
  for (const bad of ['', '{', '{"mango":"chat"}', '{"mango":"orchestration","run":{"id":"x","projectPath":"/home/me/shop"}}',
    '{"mango":"orchestration","run":{"id":"x","projectPath":"env://h1/elsewhere/x"}}', '{"mango":"orchestration","run":{"projectPath":"env://@/x"}}']) {
    assert.equal(unwrapRun(bad, env), null, bad)
  }
})

test('freshness is measured on this computer\'s clock, from when the revision last moved', () => {
  const first = nextSeen(undefined, 1000, 5000)
  assert.deepEqual(first, { rev: 1000, at: 1000 })
  // A writer whose clock runs ahead never counts as fresher than now.
  assert.deepEqual(nextSeen(undefined, 9000, 5000), { rev: 9000, at: 5000 })
  assert.equal(nextSeen(first, 1000, 8000), first)
  assert.deepEqual(nextSeen(first, 1200, 8000), { rev: 1200, at: 8000 })
})

test('a run another computer drives is left alone until it goes quiet past the bound', () => {
  const seen = { rev: 1, at: 100_000 }
  const theirs = { driver: 'computer-b', running: true }
  assert.equal(drivenElsewhere(theirs, seen, 'computer-a', 100_000 + RUN_STALE_MS - 1), true)
  assert.equal(drivenElsewhere(theirs, seen, 'computer-a', 100_000 + RUN_STALE_MS), false)
  // This computer's own, a paused one, or one nobody drives: anyone may take it up.
  assert.equal(drivenElsewhere(theirs, seen, 'computer-b', 100_000), false)
  assert.equal(drivenElsewhere({ driver: 'computer-b', running: false }, seen, 'computer-a', 100_000), false)
  assert.equal(drivenElsewhere({ driver: null, running: true }, seen, 'computer-a', 100_000), false)
  assert.equal(drivenElsewhere(undefined, seen, 'computer-a', 100_000), false)
})

test('a computer still driving learns that another took the run over', () => {
  const o = run()
  startRun(o)
  const taken = unwrapRun(wrapRun(JSON.stringify(o), 'computer-b', env), env)!
  assert.equal(lostTo(taken, 'computer-a'), true)
  assert.equal(lostTo(taken, 'computer-b'), false)
  o.status = 'paused'
  assert.equal(lostTo(unwrapRun(wrapRun(JSON.stringify(o), null, env), env)!, 'computer-a'), false)
})

test('a run driven elsewhere shows as running; once abandoned it loads paused, ready to resume', () => {
  const o = run()
  startRun(o)
  const raw = JSON.parse(JSON.stringify(o)) as Record<string, unknown>
  const normalized = normalizeOrchestration(raw)!
  assert.equal(normalized.status, 'paused')
  assert.equal(normalized.noteCode?.code, 'closed')
  const shown = asRunningElsewhere(normalized, raw)
  assert.equal(shown.status, 'running')
  assert.equal(shown.note, undefined)
  assert.equal(shown.noteCode, undefined)
  assert.equal(shown.runningSince, o.runningSince)
  // The bound passed: the copy kept here is paused again, as a run is after a restart.
  assert.equal(normalizeOrchestration(JSON.parse(JSON.stringify(shown)))!.status, 'paused')
})

// ---- Outcomes in the mirror: what a run ended as reads the same on every computer, after any number of reloads.

function ended(over: Partial<Orchestration> = {}, legacy = false): Orchestration {
  const o = run()
  o.goal = 'Ship it'
  startRun(o, 2)
  applyPlan(o, { phases: [{ title: 'Build', goal: 'Build it' }] }, 3)
  o.status = 'done'
  o.phases[0]!.status = 'done'
  o.checks = 1
  o.lastCheck = 'complete'
  o.summary = 'Shipped'
  o.events.push({ at: 9, kind: 'done', text: 'goal met' })
  if (legacy) delete o.format
  return Object.assign(o, over)
}

/** Through the envelope and back as another computer reads it, then saved and read again there. */
function mirrored(o: Orchestration, driver: string | null = null, elsewhere = false): Orchestration {
  const shared = unwrapRun(wrapRun(JSON.stringify(o), driver, env), other)!
  const view = sharedRunView(shared, elsewhere)!
  return elsewhere ? view : normalizeOrchestration(JSON.parse(JSON.stringify(view)))!
}

test('every outcome stays distinct through the mirror and a reload, with its recorded reasons', () => {
  const cases: [string, Orchestration, string][] = [
    ['complete', ended({ outcome: { kind: 'complete', at: 9 } }), 'complete'],
    ['negative check, nothing added', ended({ lastCheck: 'stuck', outcome: { kind: 'incomplete', at: 9, reason: 'noProgress', detail: 'Tests still fail.' } }), 'incomplete'],
    ['check limit after added work', ended({ checks: MAX_CHECKS, lastCheck: 'added', outcome: { kind: 'incomplete', at: 9, reason: 'checkLimit' } }), 'incomplete'],
    ['incomplete and paused for the person', ended({ status: 'paused', outcome: { kind: 'incomplete', at: 9, reason: 'noProgress' } }), 'incomplete'],
    ['unverified', ended({ outcome: { kind: 'unverified', at: 9, reason: 'verification' } }), 'unverified'],
    ['paused', ended({ status: 'paused', note: 'Paused.', noteCode: { code: 'paused' } as Orchestration['noteCode'] }), 'paused'],
    ['stopped', ended({ status: 'paused', note: 'Stopped.', noteCode: { code: 'stopped' } }), 'stopped'],
    ['failed', ended({ status: 'failed', note: 'The lead failed.' }), 'failed'],
  ]
  const skipped = ended({ outcome: { kind: 'exceptions', at: 9, reason: 'exception' } })
  skipped.phases.push({ ...skipped.phases[0]!, id: 'skipped', title: 'Optional', skipped: true })
  cases.push(['accepted exception', skipped, 'exceptions'])
  for (const [name, o, want] of cases) {
    const first = mirrored(o)
    const again = mirrored(first, null)
    for (const view of [first, again]) {
      const seen = sharedOutcome(view)
      assert.equal(seen.result, want, name)
      assert.equal(seen.remote, false, name)
      assert.equal(finishedResult(seen.result), want === 'complete' || want === 'exceptions', name)
      if (o.outcome && o.outcome.kind === want && want !== 'complete') {
        assert.equal(seen.reason, o.outcome.reason, name)
        assert.equal(seen.detail, o.outcome.detail, name)
      } else assert.equal(seen.reason, undefined, name)
      assert.equal(historyTip(view), historyTip(o), name)
    }
  }
})

test('a known incomplete copy never reads finished, nor wakes or restarts when its coordinator is gone', () => {
  const o = ended({ status: 'running', waiting: true, lastCheck: 'stuck' })
  delete o.outcome
  // The coordinator saves a run sleeping on a decision as running; it died there.
  const gone = sharedRunView(unwrapRun(wrapRun(JSON.stringify(o), ENVIRONMENT, env), env)!, false)!
  assert.equal(gone.status, 'paused')
  assert.equal(gone.waiting, undefined)
  assert.equal(gone.noteCode?.code, 'coordinatorGone')
  assert.equal(sharedOutcome(gone).result, 'interrupted')
  // Saved again (a desktop's adopt) and read on a third computer: still not finished, still waiting for a Resume.
  const reread = mirrored(gone)
  assert.equal(reread.status, 'paused')
  assert.equal(reread.waiting, undefined)
  assert.ok(!finishedResult(sharedOutcome(reread).result))
  // The coordinatorGone helper keeps a recorded incomplete outcome as it was written.
  const stated = coordinatorGone(normalizeOrchestration(JSON.parse(JSON.stringify(ended({ status: 'paused', waiting: true,
    outcome: { kind: 'incomplete', at: 9, reason: 'checkLimit' } }))))!)
  assert.deepEqual(stated.outcome, { kind: 'incomplete', at: 9, reason: 'checkLimit' })
  assert.equal(stated.waiting, undefined)
  assert.equal(sharedOutcome(stated).reason, 'checkLimit')
  // A copy said done after a negative check (an older build's wrap) is incomplete on every computer.
  const legacyDone = ended({ lastCheck: 'stuck' }, true)
  delete legacyDone.outcome
  const legacy = wrapRun(JSON.stringify(legacyDone), null, env)
  assert.equal(JSON.parse(legacy).mango, 'orchestration')
  assert.equal(sharedOutcome(sharedRunView(unwrapRun(legacy, other)!, false)!).result, 'incomplete')
})

test('a copy driven elsewhere is shown as remote and running, never with an old outcome', () => {
  const o = ended({ status: 'running', outcome: { kind: 'incomplete', at: 9, reason: 'noProgress' } })
  const shown = mirrored(o, 'computer-b', true)
  const seen = sharedOutcome(shown, 'computer-b')
  assert.equal(seen.result, 'running')
  assert.equal(seen.remote, true)
  assert.equal(seen.reason, undefined)
  // Once its driver is taken as gone, the copy kept here loads paused (as after a restart) and reads interrupted.
  const left = normalizeOrchestration(JSON.parse(JSON.stringify(shown)))!
  assert.equal(left.status, 'paused')
  assert.equal(sharedOutcome(left).result, 'interrupted')
})

test('legacy runs and missing observations: older records read truthfully, gaps are flagged and never filled in', () => {
  // A legacy run that wrapped after its last check added work, with no checks left.
  const limit = mirrored(ended({ checks: MAX_CHECKS, lastCheck: 'added' }, true))
  assert.equal(limit.format, undefined)
  assert.equal(sharedOutcome(limit).result, 'incomplete')
  assert.equal(sharedOutcome(limit).reason, undefined)
  // A legacy run that met its goal stays complete, with nothing partial about it.
  const met = sharedOutcome(mirrored(ended({}, true)))
  assert.deepEqual(met, { result: 'complete', remote: false, partial: false })
  // A v2 copy whose outcome is unreadable cannot claim completion: unverified, and marked partial.
  const damaged = JSON.parse(JSON.stringify(ended())) as Record<string, unknown>
  damaged.outcome = { kind: 'complete', at: 'yesterday' }
  const view = mirrored(damaged as unknown as Orchestration)
  assert.equal(sharedOutcome(view).result, 'unverified')
  assert.equal(sharedOutcome(view).partial, true)
  // Attempts cut short on the way: partial, the result itself unchanged.
  const trimmed = mirrored(ended({ outcome: { kind: 'complete', at: 9 }, attemptsTruncated: true }))
  assert.deepEqual(sharedOutcome(trimmed), { result: 'complete', remote: false, partial: true })
  // No recorded outcome at all on a v2 copy: no reason is invented.
  const bare = ended({ lastCheck: 'stuck' })
  delete bare.outcome
  assert.deepEqual(sharedOutcome(mirrored(bare)), { result: 'incomplete', remote: false, partial: false })
})

/* ---------- runs of slices beside the older ones ---------- */

const part = (more: Partial<SliceRun> = {}): SliceRun => ({
  ...newRun({ id: 'o-part', projectPath: project, goal: 'Pay by card', settings: { builder: { agent: 'claude', model: 'opus', effort: null }, reviewer: { agent: 'codex', model: 'x', effort: null }, planner: null, atOnce: 2, askFirst: true, newBranch: null, mode: 'auto' } }, 1000), ...more,
})

test('each kind of run is read only by its own reader', () => {
  const text = wrapSlices(JSON.stringify(part({ status: 'waiting', seq: 7 })), true, env)
  assert.ok(text.includes('"env://@/home/agent/shop"'))
  assert.equal(unwrapRun(text, env), null)
  const shared = unwrapSlices(text, other)!
  assert.equal(shared.run.projectPath, 'env://joined-7/dev/home/agent/shop')
  assert.ok(shared.held, 'a coordinator stays with a run that waits')
  assert.equal(unwrapSlices(wrapRun(JSON.stringify(run()), null, env), env), null)
  assert.equal(unwrapSlices(wrapSlices(JSON.stringify(part({ projectPath: '/home/me/secret' })), false, env), env), null, 'never a folder of this computer')
  assert.equal(unwrapSlices('{', env), null)
})

test('a run of slices that is held or behind is never sent', () => {
  const none = { driving: false, handing: false, tip: undefined, meta: undefined, me: 'me' }
  const meta = { driver: ENVIRONMENT, running: true }
  const may = (seq: number, more: Partial<typeof none & { tip: string; meta: typeof meta; handing: boolean }>) => putDecision(part({ seq }), { ...none, ...more }, holdsSliceTip)
  assert.equal(may(3, {}), 'send')
  assert.equal(may(3, { meta }), 'foreign')
  assert.equal(may(3, { tip: '4' }), 'behind')
  assert.equal(may(3, { tip: '4', handing: true }), 'behind')
  assert.equal(may(4, { tip: '4', meta, handing: true }), 'send')
  assert.ok(needsFetch(part({ seq: 3 }), 5, 5, '4', holdsSliceTip))
  assert.ok(!needsFetch(part({ seq: 4 }), 5, 5, '4', holdsSliceTip))
  const there = part({ seq: 4 })
  assert.equal(copyDecision(part({ seq: 5 }), there, false), 'keep')
  assert.equal(copyDecision(part({ seq: 5 }), there, true), 'take')
  assert.equal(copyDecision(part({ seq: 4 }), there, false), 'take')
  assert.equal(copyDecision(null, there, false), 'take')
})

test('a copy that does not know what happened there never replaces it, however often it was changed', () => {
  const draft = part()
  // Finished in the environment. Here the old draft was typed in all the while.
  const done = part({ seq: 40 })
  startSlices(done, 2000)
  done.events.push({ at: 3000, kind: 'done' })
  const typed = { ...structuredClone(draft), seq: 900 }
  const none = { driving: false, handing: false, meta: undefined, me: 'me' }
  assert.equal(copyDecision(typed, done, false), 'take')
  assert.equal(putDecision(typed, { ...none, tip: sliceTip(done) }, holdsSliceTip), 'behind')
  assert.ok(needsFetch(typed, 5, 5, sliceTip(done), holdsSliceTip))
  // What goes on from it is newer.
  const next = structuredClone(done)
  next.seq++
  assert.equal(copyDecision(next, done, false), 'keep')
  assert.equal(putDecision(next, { ...none, tip: sliceTip(done) }, holdsSliceTip), 'send')
  // Also when the event it is told by has left its log since.
  const long = { ...next, events: Array.from({ length: LIMITS.events }, (_, i) => ({ at: 4000 + i, kind: 'resumed' as const })) }
  assert.ok(holdsSliceTip(long, sliceTip(done)))
  // A copy sent by an earlier version is told by its number alone.
  assert.ok(holdsSliceTip(done, String(done.seq)) && !holdsSliceTip(done, String(done.seq + 1)))
})
