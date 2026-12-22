/**
 * GitHub checks for a submitted commit (`app/utils/runCi.ts`): the classifier, the bounded wait on a fake clock, and the
 * wait inside the real delivery workflow (`orchestrationWorkflow.ts`) driven by the engine with simulated GitHub.
 *
 *   node --test tests/runCi.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { CiWait, Orchestration } from '../app/types/orchestration.ts'
import { CI_FIRST_POLL_MS, CI_MAX_POLL_MS, ciWaitMs, classifyChecks, restoreCiWait, waitForChecks } from '../app/utils/runCi.ts'
import { MAX_CI_WAIT_MS } from '../app/utils/runRecord.ts'
import { restoreDelivery } from '../app/utils/executionPolicy.ts'
import { mockRepository } from '../app/utils/mockWorkflow.ts'
import type { Workflow, WorkflowAction } from '../app/utils/orchestrationWorkflow.ts'
import { addMessage, newOrchestration, newPersona, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import type { IssueThread, TrackerDeps } from '../app/utils/orchestrationTracker.ts'

const H = 'a'.repeat(40)
const run = (status: string, conclusion: string | null = null, head = H, name = 'build') => ({ name, head_sha: head, status, conclusion })
const listing = (...runs: object[]) => ({ total_count: runs.length, check_runs: runs })

test('the classifier tells pending, passed, failed, missing, incomplete and changed apart', () => {
  assert.deepEqual(classifyChecks(listing(run('completed', 'success'), run('completed', 'success', H, 'lint')), H), { state: 'passed', total: 2 })
  assert.deepEqual(classifyChecks(listing(run('completed', 'success'), run('in_progress')), H), { state: 'pending', total: 2, pending: 1 })
  assert.deepEqual(classifyChecks(listing(run('queued'), run('completed', 'failure', H, 'test')), H), { state: 'failed', total: 2, failed: ['test'] })
  // Anything but success is not a pass.
  for (const c of ['neutral', 'skipped', 'cancelled', 'timed_out', 'action_required']) assert.equal(classifyChecks(listing(run('completed', c)), H).state, 'failed', c)
  assert.deepEqual(classifyChecks(listing(), H), { state: 'missing', total: 0 })
  assert.equal(classifyChecks(listing(run('completed', 'success', 'b'.repeat(40))), H).state, 'changed')
  // Malformed or partial listings are never a pass.
  for (const v of [null, [], 'x', {}, { total_count: 3, check_runs: [run('completed', 'success')] }, { total_count: 1, check_runs: [null] },
    { total_count: '1', check_runs: [run('completed', 'success')] }]) assert.equal(classifyChecks(v, H).state, 'incomplete', JSON.stringify(v))
})

test('the setting is off unless positive, and capped', () => {
  assert.equal(ciWaitMs({}), 0)
  assert.equal(ciWaitMs({ ciWaitMs: 0 }), 0)
  assert.equal(ciWaitMs({ ciWaitMs: -5 }), 0)
  assert.equal(ciWaitMs({ ciWaitMs: 1.5 }), 0)
  assert.equal(ciWaitMs({ ciWaitMs: MAX_CI_WAIT_MS * 2 }), MAX_CI_WAIT_MS)
  assert.equal(ciWaitMs({ ciWaitMs: 60_000 }), 60_000)
})

/** A fake clock: sleeping advances it; `answers` are the listings read in turn (a function throws). */
function clock(answers: Array<unknown | (() => never)>, opts: { cancelAt?: number; start?: number } = {}) {
  let t = opts.start ?? 1_000_000
  const sleeps: number[] = []
  const saved: CiWait[] = []
  let reads = 0
  const deps = {
    now: () => t,
    async sleep(ms: number) { sleeps.push(ms); t += ms },
    cancelled: () => opts.cancelAt !== undefined && reads >= opts.cancelAt,
    async read() {
      const a = answers[Math.min(reads++, answers.length - 1)]
      if (typeof a === 'function') (a as () => never)()
      return a
    },
    progress: (w: CiWait) => { saved.push(w) },
  }
  return { deps, sleeps, saved, get reads() { return reads }, get now() { return t } }
}

test('pending then passing: backoff doubles, the deadline is fixed, progress is saved', async () => {
  const c = clock([listing(run('queued')), listing(run('in_progress')), listing(run('in_progress')), listing(run('completed', 'success'))])
  const w = await waitForChecks(H, 10 * 60_000, undefined, c.deps)
  assert.equal(w.state, 'passed')
  assert.equal(w.deadline, w.startedAt + 10 * 60_000)
  assert.deepEqual(c.sleeps, [CI_FIRST_POLL_MS, CI_FIRST_POLL_MS * 2, CI_FIRST_POLL_MS * 4])
  assert.equal(c.saved.at(-1)!.state, 'passed')
  assert.ok(c.saved.slice(0, -1).every(x => x.state === 'pending' && x.deadline === w.deadline))
})

test('a permanent pending ends as a timeout at the deadline, with bounded reads', async () => {
  const c = clock([listing(run('queued'))])
  const w = await waitForChecks(H, MAX_CI_WAIT_MS, undefined, c.deps)
  assert.equal(w.state, 'timeout')
  assert.equal(c.now, w.deadline)
  assert.ok(c.sleeps.every(ms => ms <= CI_MAX_POLL_MS))
  assert.ok(c.reads <= 20, String(c.reads))
})

test('missing and incomplete listings are polled until the deadline, then reported as such', async () => {
  for (const [answer, state] of [[listing(), 'missing'], [{ total_count: 2, check_runs: [run('queued')] }, 'incomplete']] as const) {
    const c = clock([answer])
    assert.equal((await waitForChecks(H, 60_000, undefined, c.deps)).state, state)
    assert.ok(c.reads > 1)
  }
  // Checks that register late still pass.
  const late = clock([listing(), listing(run('completed', 'success'))])
  assert.equal((await waitForChecks(H, 60_000, undefined, late.deps)).state, 'passed')
})

test('failed and changed heads end the wait at once', async () => {
  for (const [answer, state] of [[listing(run('completed', 'failure')), 'failed'], [listing(run('queued', null, 'c'.repeat(40))), 'changed']] as const) {
    const c = clock([answer])
    assert.equal((await waitForChecks(H, 60_000, undefined, c.deps)).state, state)
    assert.equal(c.reads, 1)
    assert.deepEqual(c.sleeps, [])
  }
})

test('cancellation ends the wait before the next read; a resumed wait keeps its deadline', async () => {
  const c = clock([listing(run('queued'))], { cancelAt: 2 })
  const w = await waitForChecks(H, 10 * 60_000, undefined, c.deps)
  assert.equal(w.state, 'cancelled')
  assert.equal(c.reads, 2)
  // Restarted later: the original deadline stands.
  const later = clock([listing(run('queued'))], { start: w.deadline - 1000 })
  const again = await waitForChecks(H, 10 * 60_000, restoreCiWait(JSON.parse(JSON.stringify(w))), later.deps)
  assert.equal(again.state, 'timeout')
  assert.equal(again.deadline, w.deadline)
  assert.equal(later.now, w.deadline)
  // A finished wait, or another head, starts a new bounded one.
  const fresh = clock([listing(run('completed', 'success'))], { start: w.deadline + 5000 })
  assert.equal((await waitForChecks(H, 60_000, { ...w, state: 'timeout' }, fresh.deps)).deadline, w.deadline + 5000 + 60_000)
  assert.equal((await waitForChecks(H, 60_000, { ...w, head: 'b'.repeat(40) }, fresh.deps)).startedAt, fresh.now)
})

test('transient read failures are retried; persistent ones throw', async () => {
  const fail = () => { throw new Error('HTTP 502') }
  const c = clock([fail, fail, listing(run('completed', 'success'))])
  assert.equal((await waitForChecks(H, 10 * 60_000, undefined, c.deps)).state, 'passed')
  await assert.rejects(waitForChecks(H, 10 * 60_000, undefined, clock([fail]).deps), /502/)
})

test('restoring a saved wait keeps only a valid, bounded shape', () => {
  const w: CiWait = { head: H, state: 'pending', startedAt: 10, deadline: 10 + 60_000, checkedAt: 20, total: 2, pending: 1 }
  assert.deepEqual(restoreCiWait(JSON.parse(JSON.stringify(w))), w)
  for (const bad of [null, { ...w, head: 'x' }, { ...w, state: 'done' }, { ...w, deadline: 5 }, { ...w, deadline: 10 + MAX_CI_WAIT_MS + 1 }]) {
    assert.equal(restoreCiWait(bad), undefined, JSON.stringify(bad))
  }
  assert.deepEqual(restoreCiWait({ ...w, failed: ['a', 3, 'b'.repeat(500)] })!.failed, ['a', 'b'.repeat(100)])
})

// ---------- In the delivery workflow, through the engine.

const D = { agent: 'claude' as const, model: 'opus', effort: 'high' }
const GOAL = ['Build the Discord Bot.', 'Create GitHub Issues before committing changes.', 'Divide all work into individual issues.',
  'Commit and push all completed changes.', 'Always create Pull Requests.', 'CI must pass. Automatically merge PRs.'].join('\n')

function fakeGithub(): TrackerDeps {
  const issues = new Map<number, IssueThread>()
  let next = 1
  return {
    async create(title, body) {
      const number = next++
      const url = `https://github.com/you/p/issues/${number}`
      issues.set(number, { number, url, title, body, state: 'open', comments: [] })
      return { number, url }
    },
    async comment(n, body) { issues.get(n)!.comments.push({ author: 'you', association: 'OWNER', body, createdAt: '' }) },
    async close(n) { issues.get(n)!.state = 'closed' },
    async edit(n, body) { issues.get(n)!.body = body },
    async read(n) { return JSON.parse(JSON.stringify(issues.get(n))) },
  }
}

function deliveryRun(ciWaitMs?: number) {
  const o = newOrchestration('/p', { ...D, mode: 'auto' }, 1000)
  o.goal = GOAL
  o.personas[0]!.id = 'lead'
  o.personas.push({ ...newPersona('reviewer', D), id: 'r0', name: 'Reviewer', focus: 'things' })
  o.settings.commit = false
  if (ciWaitMs !== undefined) o.settings.ciWaitMs = ciWaitMs
  startRun(o)
  if (o.tracker) o.tracker.repo = 'you/p'
  const git = mockRepository()
  const calls: WorkflowAction[] = []
  const turns: string[] = []
  const control = createControl()
  let during: ((action: WorkflowAction) => void) | undefined
  const workflow: Workflow = async (repo, action) => {
    calls.push(action)
    const answer = git.run(repo ?? null, action)
    if (action.kind === 'checks') during?.(action)
    return answer
  }
  const runTurn = async (persona: string, prompt: string): Promise<TurnResult> => {
    const job = mockJobOf(prompt)
    turns.push(String(job))
    if ((job === 'build' || job === 'fix' && !mockTeamReply(prompt)?.includes('mango-fixes')) && o.settings.commit) git.commit()
    await new Promise(r => setTimeout(r, 0))
    return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
  }
  return {
    o, git, calls, turns, control,
    set during(f: (action: WorkflowAction) => void) { during = f },
    drive: () => drive(o, { runTurn, save() {}, control, tracker: fakeGithub(), workflow }),
  }
}
const pendingThenPass = (passOn: number) => (head: string, reads: number) => reads < passOn ? listing(run('in_progress', null, head)) : listing(run('completed', 'success', head))
const count = (calls: WorkflowAction[], kind: string) => calls.filter(a => a.kind === kind).length

test('off by default: a pending check pauses at once after one read, as before', async () => {
  const r = deliveryRun()
  r.git.checks(pendingThenPass(2))
  assert.equal((await r.drive()).kind, 'paused')
  assert.match(r.o.note!, /missing, pending or failed/)
  assert.equal(count(r.calls, 'checks'), 1)
  assert.equal(count(r.calls, 'merge'), 0)
  assert.equal(r.o.phases[0]!.delivery!.ci, undefined)
})

test('on: pending then passing waits, verifies the branch and PR again, then merges, with no extra model turn', { timeout: 20_000 }, async () => {
  const baseline = deliveryRun()
  assert.equal((await baseline.drive()).kind, 'done', baseline.o.note)
  const r = deliveryRun(300)
  r.git.checks(pendingThenPass(2))
  assert.equal((await r.drive()).kind, 'done', r.o.note)
  assert.ok(count(r.calls, 'checks') > count(baseline.calls, 'checks'))
  assert.equal(count(r.calls, 'merge'), count(baseline.calls, 'merge'))
  assert.deepEqual(r.turns, baseline.turns, 'waiting on CI spends no model turn')
  const d = r.o.phases[0]!.delivery!
  assert.equal(d.ci?.state, 'passed')
  assert.equal(d.ciPassedHead, d.head)
  // After a wait: the branch head and the pull request were read again before the merge.
  const firstMerge = r.calls.findIndex(a => a.kind === 'merge')
  const lastWait = r.calls.slice(0, firstMerge).findLastIndex(a => a.kind === 'checks')
  assert.deepEqual(r.calls.slice(lastWait + 1, firstMerge).map(a => a.kind), ['branch', 'pull'])
})

for (const [name, answer, note] of [
  ['permanent pending', (head: string) => listing(run('queued', null, head)), /still pending/],
  ['failed', (head: string) => listing(run('completed', 'failure', head, 'unit tests')), /failed.*unit tests/],
  ['missing', () => listing(), /No GitHub checks reported/],
  ['changed head', () => listing(run('completed', 'success', 'f'.repeat(40))), /another commit/],
] as const) {
  test(`on: ${name} pauses with its own reason and never merges`, { timeout: 20_000 }, async () => {
    const r = deliveryRun(150)
    r.git.checks(answer)
    assert.equal((await r.drive()).kind, 'paused')
    assert.match(r.o.note!, note)
    assert.equal(count(r.calls, 'merge'), 0)
    assert.notEqual(r.o.phases[0]!.delivery!.ciPassedHead, r.o.phases[0]!.delivery!.head)
  })
}

test('on: a branch moved while CI ran is caught before the merge', { timeout: 20_000 }, async () => {
  const r = deliveryRun(300)
  r.git.checks(pendingThenPass(2))
  r.during = (a) => { if (a.kind === 'checks') r.git.move(r.o.phases[0]!.delivery!.branch, 'e'.repeat(40)) }
  assert.equal((await r.drive()).kind, 'paused')
  assert.match(r.o.note!, /moved while GitHub checks ran/)
  assert.equal(count(r.calls, 'merge'), 0)
})

for (const what of ['pause', 'stop', 'message'] as const) {
  test(`on: ${what} during the wait ends it at once without publishing`, { timeout: 20_000 }, async () => {
    const r = deliveryRun(60_000)
    r.git.checks(head => listing(run('queued', null, head)))
    r.during = () => {
      if (what === 'pause') r.control.pause()
      else if (what === 'stop') r.control.stop()
      else addMessage(r.o, 'Please also check the README')
    }
    const started = Date.now()
    const end = await r.drive()
    assert.ok(Date.now() - started < 5000, 'the one-minute wait did not run out')
    assert.equal(end.kind, what === 'stop' ? 'stopped' : 'paused')
    assert.equal(count(r.calls, 'checks'), 1)
    assert.equal(count(r.calls, 'merge'), 0)
    assert.equal(r.o.phases[0]!.delivery!.ci?.state, 'cancelled')
  })
}

test('a saved delivery keeps its wait and deadline, and drops one it cannot read', () => {
  const ci: CiWait = { head: H, state: 'pending', startedAt: 1000, deadline: 61_000, checkedAt: 2000, total: 2, pending: 1 }
  const saved = { branch: 'feat/p1', base: 'main', start: 'c'.repeat(40), head: H, ci }
  assert.deepEqual(restoreDelivery(JSON.parse(JSON.stringify(saved)))!.ci, ci)
  assert.equal(restoreDelivery({ ...saved, ci: { ...ci, deadline: 1000 + MAX_CI_WAIT_MS + 1 } })!.ci, undefined)
})
