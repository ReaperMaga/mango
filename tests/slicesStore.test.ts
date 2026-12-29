/** Saving, driving in this window, and runs a coordinator has (`app/utils/slice*.ts`), with fakes for everything they touch. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChatRow } from '../app/types/ipc.ts'
import type { SliceRun } from '../app/types/slices.ts'
import { act, applyTarget, pauseRun, startRun } from '../app/slices/apply.ts'
import { Lost, type Driver, type OpRequest, type TurnJob } from '../app/slices/contract.ts'
import { drive } from '../app/slices/engine.ts'
import { handOver } from '../app/slices/prompts.ts'
import { newRun, newSlice, restoreRun, touch } from '../app/slices/record.ts'
import { simulatedDriver } from '../app/slices/simulated.ts'
import { createSaves } from '../app/utils/sliceSaves.ts'
import { createEngines } from '../app/utils/sliceEngines.ts'
import { sleepFor, windowDriver, type Chats, type ChatTurn, type WindowDeps } from '../app/utils/sliceDriver.ts'
import { createHeld } from '../app/utils/sliceHeld.ts'
import { actionText, chatPart, isBlank, mainBranch, reviewerFor } from '../app/utils/sliceRules.ts'
import { Bench, claude, codex, copy, folder, settings } from './slicesFakes.ts'

const tick = async (n = 20) => { for (let i = 0; i < n; i++) await Promise.resolve() }
const draft = (id = 'o-1') => newRun({ id, projectPath: '/app', settings: settings(), goal: 'Let customers pay by card' }, 1000)

/** A table that refuses, and timers that fire when the test says so. */
function table(...runs: SliceRun[]) {
  const all = new Map(runs.map(r => [r.id, r]))
  const rows = new Map<string, string>()
  const timers: { ms: number; work: () => void }[] = []
  const t = {
    all, rows, timers, mine: true, held: false, refuse: 0, writes: 0, trouble: new Map<string, string>(), sent: [] as string[], removed: [] as string[], waits: [] as number[],
    gate: null as Promise<void> | null,
    /** Fires the timer that is due next. */
    async next() {
      const timer = timers.shift()
      assert.ok(timer, 'no timer is set')
      t.waits.push(timer.ms)
      timer.work()
      await tick()
    },
  }
  const saves = createSaves({
    run: id => all.get(id),
    owns: () => t.mine,
    held: () => t.held,
    async write(upsert: ChatRow[], remove: string[]) {
      t.writes++
      if (t.gate) await t.gate
      if (t.refuse > 0) { t.refuse--; throw new Error('The disk is full.') }
      for (const r of upsert) rows.set(r.id, r.data)
      for (const id of remove) rows.delete(id)
    },
    saved(changed, gone) { t.sent.push(...changed.map(r => r.id)); t.removed.push(...gone) },
    trouble(id, detail) { if (detail) t.trouble.set(id, detail); else t.trouble.delete(id) },
    later(ms, work) {
      const timer = { ms, work }
      timers.push(timer)
      return () => { const at = timers.indexOf(timer); if (at >= 0) timers.splice(at, 1) }
    },
  })
  return { t, saves }
}

/* ---------- saving ---------- */

test('changes are written together a moment later, and only what changed', async () => {
  const [a, b] = [draft('o-a'), draft('o-b')]
  const { t, saves } = table(a, b)
  saves.mark('o-a'); saves.mark('o-a'); saves.mark('o-b')
  assert.equal(t.timers.length, 1)
  await t.next()
  assert.equal(t.writes, 1)
  assert.deepEqual([...t.rows.keys()], ['o-a', 'o-b'])
  saves.mark('o-a')
  await t.next()
  assert.equal(t.writes, 1, 'nothing changed')
})

test('a checkpoint outlives a disk that refuses five times, and says so meanwhile', async () => {
  const run = draft()
  const { t, saves } = table(run)
  t.refuse = 5
  let done = false
  const point = saves.checkpoint(run.id).then(() => { done = true })
  await tick()
  for (let i = 0; i < 5; i++) {
    assert.equal(t.trouble.get(run.id), 'The disk is full.')
    assert.ok(!done)
    await t.next()
  }
  await point
  assert.deepEqual(t.waits, [1000, 2000, 5000, 15_000, 15_000])
  assert.equal(t.trouble.size, 0)
  assert.equal(t.rows.get(run.id), JSON.stringify(run))
  assert.deepEqual(t.sent, [run.id], 'told once, when it is really there')
})

test('a landing waits for the record: with the disk refusing five times nothing lands before it is written', async () => {
  const run = draft()
  assert.ok(startRun(run, 1000))
  const { t, saves } = table(run)
  const calls: { what: string; row: string | undefined; seq: number }[] = []
  let landing = 0
  const driver = simulatedDriver(run, {
    pace: 0, seed: 3, save: () => saves.mark(run.id),
    async checkpoint() {
      if (run.slices.some(s => s.landing) && !landing++) t.refuse = 5
      const done = saves.checkpoint(run.id)
      for (let i = 0; i < 6; i++) { await tick(); while (t.refuse >= 0 && t.trouble.size && t.timers.length) await t.next() }
      await done
    },
    before(call) {
      if (call.what !== 'land') return
      const saved = restoreRun(JSON.parse(t.rows.get(run.id)!))
      calls.push({ what: 'land', row: saved?.slices.find(s => s.landing?.commit === call.detail)?.id, seq: 0 })
    },
    flaws: () => [],
  })
  const engine = drive(run, driver)
  const end = await engine.done
  if (end === 'waiting' && run.rest?.reason === 'plan') {
    assert.ok(act(run, { kind: 'approve' }, 2000))
    await drive(run, driver).done
  }
  assert.ok(landing, 'something was to land')
  assert.ok(calls.length && calls.every(c => c.row), 'each landing stood in the table before it happened')
  assert.notEqual(run.status, 'paused', 'a refusing disk pauses nothing')
})

test('two windows: the one that lost the project writes nothing more, and its engine is told', async () => {
  const run = draft()
  const { t, saves } = table(run)
  await saves.checkpoint(run.id)
  const before = t.rows.get(run.id)
  t.mine = false
  touch(run, 5000)
  saves.mark(run.id)
  await assert.rejects(saves.checkpoint(run.id), Lost)
  assert.equal(t.rows.get(run.id), before)
})

test('a window that loses the project while the disk refuses stops trying', async () => {
  const run = draft()
  const { t, saves } = table(run)
  t.refuse = 99
  const point = assert.rejects(saves.checkpoint(run.id), Lost)
  await tick()
  t.mine = false
  await t.next()
  await point
  assert.equal(t.trouble.size, 0)
  assert.equal(t.timers.length, 0)
})

test('a checkpoint asked for during a write waits for the next one', async () => {
  const run = draft()
  const { t, saves } = table(run)
  let open = () => {}
  t.gate = new Promise<void>(r => { open = r })
  const first = saves.checkpoint(run.id)
  await tick()
  run.title = 'Later'
  touch(run, 2000)
  const second = saves.checkpoint(run.id)
  open()
  t.gate = null
  await Promise.all([first, second])
  assert.equal(JSON.parse(t.rows.get(run.id)!).title, 'Later')
  assert.equal(t.writes, 2)
})

test('a held run is saved only as it was read, and never sent back', async () => {
  const run = draft()
  const { t, saves } = table(run)
  t.held = true
  saves.imported(run.id)
  await t.next()
  assert.ok(t.rows.has(run.id))
  assert.deepEqual(t.sent, [])
  touch(run, 9000)
  saves.mark(run.id)
  await t.next()
  assert.equal(t.writes, 1)
})

test('a deleted run leaves the table, also when the disk refuses first', async () => {
  const run = draft()
  const { t, saves } = table(run)
  await saves.checkpoint(run.id)
  t.all.clear()
  t.refuse = 1
  saves.remove(run.id)
  await t.next()
  await t.next()
  assert.equal(t.rows.size, 0)
  assert.deepEqual(t.removed, [run.id])
  assert.ok(saves.removed(run.id))
})

/* ---------- one engine for a run ---------- */

function engineFakes(run: SliceRun) {
  const made: { pause: number; stop: number; poke: number; end(how: 'done' | 'waiting' | 'paused' | 'lost'): void }[] = []
  const log: string[] = []
  const engines = createEngines({
    run: id => (id === run.id ? run : undefined), mine: () => true, driver: () => ({}) as Driver, now: () => 5000, save: () => { log.push('save') },
    driving: (_id, on) => { log.push(on ? 'on' : 'off') }, ended: (_run, end) => { log.push(`ended ${end}`) },
  }, () => {
    let end: (how: 'done' | 'waiting' | 'paused' | 'lost') => void = () => {}
    const done = new Promise<'done' | 'waiting' | 'paused' | 'lost'>((r) => { end = r })
    const e = { pause: 0, stop: 0, poke: 0, end }
    made.push(e)
    return { done, pause: () => { e.pause++ }, stop: () => { e.stop++ }, poke: () => { e.poke++ } }
  })
  return { engines, made, log }
}

test('however often a run is started, it has one engine', async () => {
  const run = draft()
  startRun(run, 1000)
  const { engines, made, log } = engineFakes(run)
  engines.keep(run.id); engines.keep(run.id); engines.keep(run.id)
  assert.equal(made.length, 1)
  run.status = 'done'
  made[0]!.end('done')
  await tick()
  assert.deepEqual(log, ['on', 'off', 'ended done'])
  engines.keep(run.id)
  assert.equal(made.length, 1, 'a run that is done is not driven')
})

test('Pause, then Resume before it rests: it goes on once it has', async () => {
  const run = draft()
  startRun(run, 1000)
  const { engines, made, log } = engineFakes(run)
  engines.keep(run.id)
  engines.pause(run.id)
  assert.ok(engines.again(run.id))
  assert.equal(made.length, 1, 'not beside the one that still rests')
  pauseRun(run, 'person', 2000)
  made[0]!.end('paused')
  await tick()
  assert.equal(made.length, 2)
  assert.equal(run.status, 'running')
  assert.ok(!log.some(l => l.startsWith('ended')))
  engines.pause(run.id)
  engines.again(run.id)
  engines.stop(run.id)
  pauseRun(run, 'stopped', 3000)
  made[1]!.end('paused')
  await tick()
  assert.equal(made.length, 2, 'Stop after Resume counts')
})

test('a run made to go on in the moment its engine rests is driven again, a lost one is not', async () => {
  const run = draft()
  startRun(run, 1000)
  const { engines, made } = engineFakes(run)
  engines.keep(run.id)
  made[0]!.end('waiting')
  await tick()
  assert.equal(made.length, 2)
  made[1]!.end('lost')
  await tick()
  assert.equal(made.length, 2)
})

/* ---------- the driver of this window ---------- */

function chatFakes(run: SliceRun) {
  const state = {
    busy: false, folder: '/app', shown: [] as string[], moved: [] as string[], system: '', stops: 0, released: [] as string[][], gone: [] as string[], log: [] as string[],
    mine: true, turn: null as ChatTurn | null, end: (_: { status: 'done' | 'error' | 'stopped'; text: string; error?: string }) => {}, steered: [] as { prompt: string; note?: string }[],
    dispatch: true, answer: {} as unknown, requests: [] as OpRequest[], cancelled: [] as string[], around: [] as string[][], hang: false, refreshed: 0,
  }
  const chats: Chats = {
    open(job) { run.chats[job.who] = `c-${job.who}`; return `c-${job.who}` },
    busy: () => state.busy,
    folder: () => state.folder,
    async move(_id, path) { state.moved.push(path); state.folder = path },
    instruct(_id, system) { state.system = system },
    show(_id, note) { state.shown.push(note.id) },
    run(_id, _prompt, turn) {
      state.turn = turn
      turn.onStart()
      if (state.dispatch) turn.onDispatch()
      return new Promise((r) => { state.end = r })
    },
    async steer(_id, prompt, note) { state.steered.push({ prompt, note: note?.id }); return true },
    stop() { state.stops++; if (!state.hang) state.end({ status: 'stopped', text: '' }) },
    async release(folders) { state.released.push(folders); state.log.push('release') },
    folders: () => ['/copies/plan', '/copies/pay', '/app'],
    forget(folder) { state.gone.push(folder) },
  }
  const deps: WindowDeps = {
    chats, mine: () => state.mine,
    async call(_id, request) {
      state.requests.push(request)
      state.log.push(request.op)
      if (state.answer instanceof Error) throw state.answer
      return state.answer
    },
    cancel: (id) => { state.cancelled.push(id) },
    async around(folders, work) { state.around.push(folders); return await work() },
    refresh() { state.refreshed++ },
    keepPicture: async name => ({ id: 'p', name, path: '/p', mime: 'image/png', size: 1, kind: 'image' }),
    save() {}, async checkpoint() {}, now: () => 1000,
    sleep: (ms, signal) => sleepFor(ms > 1000 ? 5 : 1, signal),
  }
  return { state, driver: windowDriver(run, deps) }
}
const job = (more: Partial<TurnJob> = {}): TurnJob => ({
  who: 'plan', title: 'Planner', choice: claude, mode: 'auto', folder: folder('plan'), fresh: false, system: 'Be short.', prompt: 'Plan it.', attachments: [], ...more,
})
/** A run with one slice being built. */
const built = () => {
  const run = draft()
  startRun(run, 1000)
  applyTarget(run, { branch: 'main', start: 'c0' }, 1000)
  run.slices.push({ ...newSlice({ id: 'pay', title: 'Pay', brief: 'Build it.', checks: [], after: [] }), state: 'building', why: 'build' })
  run.folders = { plan: folder('plan'), pay: folder('pay') }
  return run
}

test('a turn: the chat moves to the copy, gets its instructions, and answers', async () => {
  const run = built()
  const { state, driver } = chatFakes(run)
  const turn = driver.turn(job({ fresh: true }), new AbortController().signal)
  await tick()
  assert.deepEqual(state.moved, ['/copies/plan'])
  assert.equal(state.system, 'Be short.')
  assert.ok(state.turn?.fresh && state.turn.unattended)
  state.end({ status: 'done', text: 'Here is the plan.' })
  assert.deepEqual(await turn, { status: 'done', text: 'Here is the plan.' })
})

test('a reply too long for a chat’s answer keeps all of it, with the block at its end', async () => {
  const { state, driver } = chatFakes(built())
  const turn = driver.turn(job(), new AbortController().signal)
  await tick()
  const full = `Here it is.\n${'x'.repeat(90_000)}\nend`
  state.end({ status: 'done', text: `… ${full.slice(-60_000)}`, full } as never)
  assert.equal((await turn).text, full)
})

test('outside Full auto the person is asked', async () => {
  const { state, driver } = chatFakes(built())
  void driver.turn(job({ mode: 'ask' }), new AbortController().signal)
  await tick()
  assert.equal(state.turn?.unattended, false)
})

test('cut off while the chat only waits to start: nothing reached an agent', async () => {
  const { state, driver } = chatFakes(built())
  state.busy = true
  const abort = new AbortController()
  const turn = driver.turn(job(), abort.signal)
  await tick()
  abort.abort()
  assert.deepEqual(await turn, { status: 'stopped', text: '', notStarted: true })
  assert.equal(state.turn, null)
  assert.equal(state.stops, 0, 'the turn that goes on there is not the run’s')
})

test('a stop ends the turn, also of an agent that does not end', async () => {
  for (const hang of [false, true]) {
    const { state, driver } = chatFakes(built())
    state.hang = hang
    const abort = new AbortController()
    const turn = driver.turn(job(), abort.signal)
    await tick()
    abort.abort()
    assert.deepEqual(await turn, { status: 'stopped', text: '' })
    assert.equal(state.stops, 1)
  }
})

test('an agent that could not be started says so', async () => {
  const { state, driver } = chatFakes(built())
  state.dispatch = false
  const turn = driver.turn(job(), new AbortController().signal)
  await tick()
  state.end({ status: 'error', text: '', error: 'claude is not installed' })
  assert.deepEqual(await turn, { status: 'error', text: '', error: 'claude is not installed', notStarted: true })
})

test('words stand in the chat of whom they are for, as the person’s', async () => {
  const run = built()
  assert.ok(act(run, { kind: 'say', id: 'n-all', text: 'Keep it small.' }, 2000))
  assert.ok(act(run, { kind: 'say', id: 'n-pay', text: 'Use Stripe.', slice: 'pay' }, 2001))
  for (const [who, notes] of [['plan', ['n-all']], ['pay', ['n-pay']], ['pay:review', []], ['last', []]] as const) {
    const { state, driver } = chatFakes(run)
    void driver.turn(job({ who }), new AbortController().signal)
    await tick()
    assert.deepEqual(state.shown, notes, who)
  }
  const { state, driver } = chatFakes(run)
  run.chats.pay = 'c-pay'
  const note = run.notes.find(n => n.id === 'n-pay')!
  assert.ok(await driver.steer('pay', handOver(note)))
  assert.deepEqual(state.steered, [{ prompt: handOver(note), note: 'n-pay' }])
  assert.equal(await driver.steer('gone', 'x'), false)
})

test('copies go only after the processes in them, and no chat keeps pointing there', async () => {
  const run = built()
  const { state, driver } = chatFakes(run)
  await driver.op('close', { place: 'pay' })
  assert.deepEqual(state.log, ['release', 'close'])
  assert.deepEqual(state.released, [['/copies/pay']])
  assert.deepEqual(state.gone, ['/copies/pay'])
  await driver.op('tidy', { keep: ['plan'] })
  assert.deepEqual(state.released[1], ['/copies/pay'], 'never the project itself')
  state.answer = new Error('A file is in use.')
  await assert.rejects(driver.op('close', { place: 'plan' }), /in use/)
  assert.deepEqual(state.gone, ['/copies/pay', '/copies/pay'], 'it is still there')
})

test('open files are looked after where a call changes them, and Git is read again', async () => {
  const { state, driver } = chatFakes(built())
  await driver.op('land', { branch: 'main', commit: 'c1', onto: 'c0' })
  await driver.op('restore', { place: 'pay', commit: 'c1' })
  await driver.op('look', {})
  assert.deepEqual(state.around, [['/app'], ['/copies/pay']])
  assert.equal(state.refreshed, 1)
})

test('a command is cancelled, and a driver that lost the run does nothing', async () => {
  const run = built()
  const { state, driver } = chatFakes(run)
  const abort = new AbortController()
  let end = () => {}
  state.answer = new Promise<void>((r) => { end = r })
  const op = driver.op('run', { place: 'pay', commit: null, command: 'pnpm test', limitMs: 1000 }, abort.signal)
  await tick()
  abort.abort()
  assert.equal(state.cancelled.length, 1)
  end()
  await op
  state.mine = false
  await assert.rejects(driver.op('look', {}), Lost)
  await assert.rejects(driver.turn(job(), new AbortController().signal), Lost)
  await assert.rejects(driver.picture('pay', 'a.png'), Lost)
  state.mine = true
  state.answer = new Error('No picture.')
  assert.equal(await driver.picture('pay', 'a.png'), null)
})

/* ---------- a run its coordinator has ---------- */

const waiting = () => {
  const b = new Bench({ askFirst: true })
  b.plan({ slices: { pay: { checks: ['paid'] } } })
  return b.run
}

test('what the person does shows at once, and the copy stays as it was read', () => {
  const run = waiting()
  const held = createHeld()
  held.take(run, 0)
  const before = JSON.stringify(run)
  const top = held.add(run.id, { kind: 'say', id: 'n-1', text: 'Smaller, please.' }, 10)!
  assert.equal(top.shown.notes.length, run.notes.length + 1)
  assert.equal(JSON.stringify(held.copy(run.id)), before)
  assert.equal(held.add(run.id, { kind: 'say', id: 'n-1', text: 'Again' }, 11), null, 'it does not fit twice')
  assert.equal(JSON.stringify(held.drop(run.id, top.key)), before, 'gone when it could not be sent')
})

test('a copy that crossed with the message does not take it back, the answer does', () => {
  const run = waiting()
  const held = createHeld()
  held.take(copy(run), 0)
  const top = held.add(run.id, { kind: 'say', id: 'n-1', text: 'Smaller, please.' }, 10)!
  held.sent(run.id, top.key, 20)
  const crossed = copy(run)
  assert.ok(crossed.seq < top.shown.seq)
  assert.ok(held.take(crossed, 100).notes.some(n => n.id === 'n-1'), 'still shown')
  const answer = copy(run)
  act(answer, { kind: 'say', id: 'n-1', text: 'Smaller, please.' }, 50)
  touch(answer, 60)
  const shown = held.take(answer, 200)
  assert.equal(shown, answer)
  assert.equal(shown.notes.filter(n => n.id === 'n-1').length, 1)
})

test('an action the coordinator did not take is gone after a while', () => {
  const run = waiting()
  const held = createHeld()
  held.take(run, 0)
  const top = held.add(run.id, { kind: 'say', id: 'n-1', text: 'Smaller.' }, 10)!
  held.sent(run.id, top.key, 20)
  assert.ok(held.take(copy(run), 25_000).notes.length > run.notes.length)
  assert.equal(held.take(copy(run), 31_000).notes.length, run.notes.length)
})

test('the answer that comes before the word that it arrived is not shown twice', () => {
  const run = waiting()
  const held = createHeld()
  held.take(run, 0)
  const top = held.add(run.id, { kind: 'say', id: 'n-1', text: 'Smaller.' }, 10)!
  const answer = copy(run)
  act(answer, { kind: 'say', id: 'n-1', text: 'Smaller.' }, 12)
  held.take(answer, 15)
  assert.equal(held.sent(run.id, top.key, 20), answer)
  held.release(run.id)
  assert.equal(held.copy(run.id), undefined)
})

test('the last copy of a coordinator that ended stands, not the one read before it', () => {
  const run = waiting()
  const held = createHeld()
  held.take(run, 0)
  held.add(run.id, { kind: 'say', id: 'n-1', text: 'Smaller.' }, 10)
  const last = copy(run)
  last.status = 'done'
  assert.equal(held.release(run.id, last), last)
  held.take(run, 20)
  assert.equal(held.release(run.id), run, 'without a newer one: the one read last, with nothing on top')
  assert.equal(held.release(run.id), undefined)
})

/* ---------- small rules ---------- */

test('who may write in which chat of a run', () => {
  const run = built()
  const part = (who: string) => chatPart(run, who)
  assert.deepEqual(part('plan'), { writes: true })
  assert.deepEqual(part('pay'), { writes: true, slice: 'pay' })
  for (const who of ['pay:review', 'last', 'gone']) assert.deepEqual(part(who), { writes: false }, who)
  run.slices[0]!.state = 'merged'
  assert.deepEqual(part('pay'), { writes: false })
  run.archived = true
  assert.deepEqual(part('plan'), { writes: false })
})

test('the reviewer is another model when there is one', () => {
  const models = (a: string) => (a === 'codex' ? [{ id: 'gpt-5.5' }] : a === 'claude' ? [{ id: 'default' }, { id: 'opus' }, { id: 'sonnet' }] : [])
  assert.deepEqual(reviewerFor(claude, ['claude', 'codex'], models), { agent: 'codex', model: 'gpt-5.5', effort: null })
  assert.deepEqual(reviewerFor(claude, ['claude'], models), { agent: 'claude', model: 'sonnet', effort: null })
  assert.deepEqual(reviewerFor(codex, ['codex'], models), codex)
})

test('an empty draft, a readable message, the main branch', () => {
  assert.ok(!isBlank(draft()))
  assert.ok(isBlank(newRun({ id: 'o-2', projectPath: '/app', settings: settings() }, 1)))
  assert.equal(actionText({ kind: 'approve' }), 'approve')
  assert.equal(actionText({ kind: 'say', id: 'n', text: '  ' }), 'say')
  assert.equal(actionText({ kind: 'say', id: 'n', text: 'x'.repeat(30_000) }).length, 20_000)
  const local = [{ name: 'feat/x' }, { name: 'master' }] as never
  assert.equal(mainBranch({ local, remote: [{ name: 'origin/main', remote: 'origin' }] as never }), 'main')
  assert.equal(mainBranch({ local, remote: [] }), 'master')
  assert.equal(mainBranch({ local: [], remote: [] }), null)
})
