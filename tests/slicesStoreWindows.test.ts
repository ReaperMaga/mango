/**
 * The store of runs as it is (`app/stores/slices.ts`), in windows of Mango that open, close and come after one another, with
 * agents and an environment that only pretend (`slicesStoreWorld.ts`).
 */
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import type { SliceRun } from '../app/types/slices.ts'
import { applyFolder, applyTarget, pauseRun, resumeRun, startRun } from '../app/slices/apply.ts'
import { newRun } from '../app/slices/record.ts'
import { orchestratorTabId } from '../app/utils/orchestratorTabs.ts'
import { sliceRuns } from './fixtures/sliceRuns.ts'
import { sliceEnvelope } from '../app/slices/shared.ts'
import { Bench, block, copy, folder, settings } from './slicesFakes.ts'
import { clear, openWindow, pass, saved, shared, type Window } from './slicesStoreWorld.ts'

const LOCAL = '/work/shop'
const REMOTE = 'env://host/dev/home/shop'
let n = 0
const fresh = (projectPath = LOCAL): SliceRun => newRun({ id: `o-${++n}`, projectPath, goal: 'Pay by card', settings: settings() }, Date.now())
const keep = (run: SliceRun) => { shared.rows.set(run.id, JSON.stringify(run)) }
/** A run whose planner is in its turn, in a window of its own. */
async function atWork(): Promise<{ id: string; window: Window }> {
  const run = fresh()
  keep(run)
  const window = await openWindow({ open: [LOCAL] })
  await window.store.start(run.id)
  await pass(1500)
  assert.deepEqual(window.turns, ['plan'])
  return { id: run.id, window }
}
afterEach(clear)

test('opening a run that needs an answer switches projects before showing its tab', async (t) => {
  const run = sliceRuns(Date.now()).aside
  const w = await openWindow({ open: ['/other', run.projectPath] })
  w.activeProject = '/other'
  Object.assign(globalThis, { reactive: (value: unknown) => value })
  t.after(() => { Reflect.deleteProperty(globalThis, 'reactive'); Reflect.deleteProperty(globalThis, 'sliceAsking') })
  const { openRun, sliceAsking } = await w.load<typeof import('../app/composables/projectRun.ts')>('composables/projectRun.ts')
  Object.assign(globalThis, { sliceAsking })
  openRun({ kind: 'slices', run })
  assert.deepEqual(w.shown, { project: run.projectPath, tab: orchestratorTabId(run.projectPath) })
  assert.equal(w.store.selected[run.id]?.slice, 'charge')
})

test('Mango closed on a run at work: the next one goes on with it by itself', async () => {
  const { id } = await atWork()
  const next = await openWindow({ open: [LOCAL] })
  assert.equal(next.store.byId(id)!.rest?.reason, 'closed')
  await pass(8000)
  assert.equal(next.store.byId(id)!.status, 'running')
  assert.deepEqual(next.turns, ['plan'])
  await next.store.stop(id)
})

test('a Pause outlives Mango: a run whose agents had not ended yet does not go on by itself', async () => {
  const { id, window } = await atWork()
  await window.store.pause(id)
  await pass(1500)
  assert.equal(window.store.busy[id], 'pausing')
  assert.equal(saved(id)!.status, 'running', 'its agent is still in its turn')

  const next = await openWindow({ open: [LOCAL] })
  assert.equal(next.store.byId(id)!.rest?.reason, 'person')
  await pass(8000)
  assert.equal(next.store.byId(id)!.status, 'paused')
  assert.deepEqual(next.turns, [])
})

test('Pause taken back before the agents ended: Mango closes, and the run goes on by itself again', async () => {
  const { id, window } = await atWork()
  await window.store.pause(id)
  await window.store.resume(id)
  await pass(1500)
  const next = await openWindow({ open: [LOCAL] })
  assert.equal(next.store.byId(id)!.rest?.reason, 'closed')
  await pass(8000)
  assert.deepEqual(next.turns, ['plan'])
  await next.store.stop(id)
})

test('a window that closes or hides ends its agents, and that is not the person’s Stop', async () => {
  const { id, window } = await atWork()
  await window.store.close()
  assert.equal(window.stopped.length, 1)
  assert.deepEqual([saved(id)!.status, saved(id)!.rest?.reason], ['paused', 'closed'])
  assert.deepEqual(window.told, [], 'nobody is told of it')
  const next = await openWindow({ open: [LOCAL] })
  await pass(8000)
  assert.equal(next.store.byId(id)!.status, 'running')
  await next.store.stop(id)
  await pass(1500)
  assert.equal(saved(id)!.rest?.reason, 'stopped')
})

/** Two slices that are built side by side, in a window that has just been opened on them. */
async function twoAtWork(): Promise<{ id: string; window: Window }> {
  const { run } = new Bench().plan({ slices: { a: { checks: ['paid'] }, b: { checks: ['refund'] } } })
  Object.assign(run, { id: `o-${++n}`, projectPath: LOCAL })
  pauseRun(run, 'person', 2000)
  keep(run)
  const window = await openWindow({ open: [LOCAL] })
  await window.store.resume(run.id)
  await pass(1500)
  assert.deepEqual(window.turns.toSorted(), ['a', 'b'])
  return { id: run.id, window }
}

test('a slice that needs the person while the others go on: said once', async () => {
  const { id, window } = await twoAtWork()
  window.reply('a', block('slice', { did: 'Began.', ask: 'Which bank?' }))
  await pass(1500)
  assert.equal(window.store.byId(id)!.slices[0]!.aside?.reason, 'question')
  assert.deepEqual(window.told, [], 'not at once: the whole run may come to rest over it, and says so itself')
  await pass(4000)
  assert.equal(window.store.byId(id)!.status, 'running')
  assert.deepEqual(window.told, ['a'])
  // The other one needs them as well, and with that the run has nothing left to do: one word for both.
  window.reply('b', block('slice', { did: 'Began.', ask: 'Which currency?' }))
  await pass(6000)
  assert.equal(window.store.byId(id)!.status, 'waiting')
  assert.deepEqual(window.told, ['a', 'waiting'])

  // What was known when the window opened is no news.
  const next = await openWindow({ open: [LOCAL] })
  await next.store.act(id, { kind: 'say', id: 'n-1', slice: 'b', text: 'Euros.' })
  await pass(6000)
  assert.equal(next.store.byId(id)!.status, 'running')
  assert.deepEqual(next.told, [])
  await next.store.stop(id)
})

test('a slice the person helps at once is not told of', async () => {
  const { id, window } = await twoAtWork()
  window.reply('a', block('slice', { did: 'Began.', ask: 'Which bank?' }))
  await pass(1500)
  await window.store.act(id, { kind: 'say', id: 'n-1', slice: 'a', text: 'Any.' })
  await pass(4000)
  assert.equal(window.store.byId(id)!.status, 'running')
  assert.deepEqual(window.told, [])
  await window.store.stop(id)
})

test('a run deleted in another window does not come back', async () => {
  const [paused, running, kept] = [fresh(), fresh(), fresh()]
  startRun(paused, Date.now())
  pauseRun(paused, 'person', Date.now())
  startRun(running, Date.now())
  for (const run of [paused, running, kept]) keep(run)
  const main = await openWindow({ owns: false })
  assert.equal(main.store.runs.length, 3)
  // The project's own window deletes two of them and closes; the main one takes the project back.
  shared.rows.delete(paused.id)
  shared.rows.delete(running.id)
  Object.assign(main, { owns: true, open: [LOCAL] })
  await main.store.reclaim()
  await pass(8000)
  assert.deepEqual(main.store.runs.map(r => r.id), [kept.id])
  assert.deepEqual([...shared.rows.keys()], [kept.id])
  assert.deepEqual(main.turns, [])

  // A table that cannot be read, or not in full, is no reason to forget a run.
  shared.rows.set(kept.id, '{"format":3,')
  await main.store.reclaim()
  assert.deepEqual(main.store.runs.map(r => r.id), [kept.id])
})

/* ---------- in an environment ---------- */

/** The environment has this copy of the run. `held`: a coordinator is there for it. */
function there(run: SliceRun, held: boolean) {
  const place = { copy: run, held, rev: Date.now(), alive: held, told: [] as unknown[] }
  const { answers } = shared
  answers.runs_remote_list = () => (place.copy ? [{ id: run.id, rev: place.rev }] : [{ id: run.id, rev: null }])
  answers.runs_remote_fetch = () => [sliceEnvelope(JSON.stringify(place.copy).replaceAll('env://host/dev/', 'env://@/'), place.held)]
  answers.runs_remote_put = () => (place.alive ? 'busy' : 'ok')
  answers.runs_remote_remove = ({ ids }) => (place.alive ? ids : [])
  answers.coordinator_alive = () => place.alive
  answers.coordinator_message = ({ message }) => { place.told.push((message as { payload: unknown }).payload) }
  return place
}
const called = (command: string) => shared.calls.filter(([c]) => c === command).length
const tidied = () => shared.calls.filter(([c, a]) => c === 'slice_op' && (a.request as { op: string }).op === 'tidy').length

/** Paused, with a copy in the environment. */
function resting(): SliceRun {
  const run = fresh(REMOTE)
  startRun(run, 1000)
  applyTarget(run, { branch: 'main', start: 'c0' }, 1000)
  applyFolder(run, 'pay', folder('pay'), 1000)
  pauseRun(run, 'person', 2000)
  return run
}

test('a run that another device made go on is not deleted, nor its copies', async () => {
  const run = resting()
  keep(run)
  const place = there(run, false)
  const window = await openWindow({ open: [REMOTE] })
  const { syncRunsOf } = await window.load<typeof import('../app/utils/remoteRuns.ts')>('utils/remoteRuns.ts')
  await syncRunsOf(REMOTE)
  // The phone resumes it. This window has not looked since.
  const live = copy(run)
  resumeRun(live, 3000)
  Object.assign(place, { copy: live, held: true, alive: true, rev: place.rev + 1 })
  await assert.rejects(window.store.remove(run.id), /stillThere/)
  assert.equal(tidied(), 0)
  assert.equal(window.store.byId(run.id)!.status, 'running', 'and it is shown as it is')

  // Nor while nobody can say.
  Object.assign(place, { copy: run, held: false, rev: place.rev + 1 })
  shared.answers.coordinator_alive = () => { throw new Error('No connection.') }
  await assert.rejects(window.store.remove(run.id), /notChecked/)
  assert.equal(tidied(), 0)

  place.alive = false
  shared.answers.coordinator_alive = () => place.alive
  await window.store.remove(run.id)
  await pass(6000)
  assert.equal(tidied(), 1)
  assert.equal(called('runs_remote_remove'), 1)
  assert.equal(window.store.byId(run.id), undefined)
})

test('a run its environment did not delete after all is read again', async () => {
  const run = resting()
  keep(run)
  const place = there(run, false)
  const window = await openWindow({ open: [REMOTE] })
  await window.store.remove(run.id)
  // A coordinator came in the seconds between.
  const live = copy(run)
  resumeRun(live, 3000)
  Object.assign(place, { copy: live, held: true, alive: true, rev: place.rev + 1 })
  await pass(8000)
  assert.equal(window.store.byId(run.id)!.status, 'running')
  assert.ok(window.store.held[run.id])
})

/** Waits for the person, its coordinator beside it. */
function asking(reason: 'plan' | 'failed'): SliceRun {
  const run = resting()
  resumeRun(run, 3000)
  Object.assign(run, { status: 'waiting', rest: { reason, at: 4000 } })
  delete run.runningSince
  return run
}

test('“Try again” reaches the coordinator of a run that failed', async () => {
  const run = asking('failed')
  keep(run)
  const place = there(run, true)
  const window = await openWindow({ open: [REMOTE] })
  await window.store.resume(run.id)
  assert.deepEqual(place.told, [{ kind: 'slices', action: { kind: 'now' } }])
  assert.equal(window.store.byId(run.id)!.status, 'running', 'shown at once')
})

test('a new goal takes the place of a run that waits for the person, here and in an environment', async () => {
  const here = fresh()
  startRun(here, 1000)
  Object.assign(here, { status: 'waiting', rest: { reason: 'plan', at: 2000 } })
  keep(here)
  const run = asking('plan')
  keep(run)
  const place = there(run, true)
  shared.answers.coordinator_control = ({ command }) => {
    assert.equal(command, 'stop')
    Object.assign(place, { held: false, alive: false, rev: place.rev + 1 })
  }
  const window = await openWindow({ open: [LOCAL, REMOTE] })
  assert.equal((await window.store.next(LOCAL)).status, 'draft')
  assert.ok(window.store.byId(here.id)!.archived)
  assert.equal(called('coordinator_control'), 0)

  assert.ok(window.store.held[run.id])
  assert.equal((await window.store.next(REMOTE)).status, 'draft')
  assert.equal(called('coordinator_control'), 1)
  const away = window.store.byId(run.id)!
  assert.deepEqual([away.archived, away.status, away.rest?.reason], [true, 'waiting', 'plan'])

  // An issue that is imported is no reason to put away what waits for an answer.
  const again = fresh()
  startRun(again, Date.now())
  Object.assign(again, { status: 'waiting', rest: { reason: 'plan', at: 2000 } })
  assert.equal(window.store.putAway(again.id), false)
})

test('what is said at the end reaches a run that is done, here and in its environment, and one its coordinator has', async () => {
  const { demoRun } = await import('../app/utils/sliceDemo.ts')
  const { act } = await import('../app/slices/apply.ts')
  const done = (id: string, path: string): SliceRun => {
    const run = demoRun(id, path, 5000, 'end')
    for (const check of ['vat', 'history']) assert.ok(act(run, { kind: 'look', check, ok: true }, 6000))
    assert.equal(run.status, 'done')
    keep(run)
    return run
  }
  for (const path of [LOCAL, REMOTE]) {
    const run = done(`o-end-${path.length}`, path)
    if (path === REMOTE) there(run, false)
    const { store } = await openWindow({ open: [path] })
    assert.ok(await store.act(run.id, { kind: 'leave' }))
    assert.ok(await store.act(run.id, { kind: 'hint', id: 'h1', ok: true }))
    const now = store.byId(run.id)!
    assert.deepEqual([now.status, !!now.leftAt, now.hints![0]!.answer], ['done', true, 'yes'], path)
    assert.equal(await store.act(run.id, { kind: 'hint', id: 'h1', ok: false }), false, 'once')
    await pass(1500)
    assert.equal(saved(run.id)!.hints![0]!.answer, 'yes')
    assert.equal(called('coordinator_start'), 0, 'nothing is started for it')
    if (path === LOCAL) {
      assert.ok(await store.act(run.id, { kind: 'mend', title: 'Put it right' }))
      assert.equal(store.byId(run.id)!.status, 'running')
      await store.stop(run.id)
    }
  }
  const run = demoRun('o-end-held', REMOTE, 5000, 'end')
  keep(run)
  const place = there(run, true)
  const { store } = await openWindow({ open: [REMOTE] })
  for (const action of [{ kind: 'leave' }, { kind: 'hint', id: 'h1', ok: false }] as const) assert.ok(await store.act(run.id, action))
  assert.deepEqual(place.told.map(m => (m as { action: unknown }).action), [{ kind: 'leave' }, { kind: 'hint', id: 'h1', ok: false }])
  assert.equal(store.byId(run.id)!.hints![0]!.answer, 'no', 'shown at once')
})
