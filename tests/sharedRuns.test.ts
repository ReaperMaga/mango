/**
 * Orchestrator runs kept in a remote project's environment (`app/utils/sharedRuns.ts`, `envShared.ts`): what is written,
 * the `env://@` substitution, who drives a run and when that computer counts as gone. Plain Node:
 *
 *   node --test tests/sharedRuns.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { envOf, fromShared, insideEnv, toShared } from '../app/utils/envShared.ts'
import { RUN_STALE_MS, asRunningElsewhere, drivenElsewhere, lostTo, nextSeen, unwrapRun, wrapRun } from '../app/utils/sharedRuns.ts'
import { newOrchestration, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'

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
