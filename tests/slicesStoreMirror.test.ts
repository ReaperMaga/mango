/** Runs of slices in the mirror of a remote project (`app/utils/remoteRuns.ts`): the real one, with only the backend replaced. */
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import type { SliceRun } from '../app/types/slices.ts'
import { newRun, touch } from '../app/slices/record.ts'
import { startRun } from '../app/slices/apply.ts'
import { newOrchestration } from '../app/utils/orchestration.ts'
import { unwrapSlices, wrapRun, wrapSlices } from '../app/utils/sharedRuns.ts'
import { copy, settings } from './slicesFakes.ts'

registerHooks({
  resolve(name, context, next) {
    if (name === '~/composables/useBackend') return { shortCircuit: true, url: 'data:text/javascript,export const call = (...args) => globalThis.mirrorCall(...args)' }
    if (name.startsWith('~/utils/')) return next(new URL('../app/' + name.slice(2) + '.ts', import.meta.url).href, context)
    return next(name, context)
  },
})
const env = { hostId: 'host', instance: 'dev' }
const project = 'env://host/dev/home/shop'

/** The environment's folder, and a store that keeps what it is told. */
const there = new Map<string, { rev: number; data: string } | null>()
const gone = new Set<string>()
/** Their coordinator is alive. */
const working = new Set<string>()
let puts = 0
let refuse: string | null = null
Object.assign(globalThis, {
  localStorage: { getItem: () => null, setItem() {} },
  async mirrorCall(cmd: string, a: { id: string; base: number; rev: number; data: string; ids: string[] }) {
    if (cmd === 'runs_remote_list') return [...there].map(([id, c]) => ({ id, rev: c?.rev ?? null, ...(gone.has(id) ? { coordinatorGone: true } : {}) }))
    if (cmd === 'runs_remote_fetch') return a.ids.flatMap(id => there.get(id)?.data ?? [])
    if (cmd === 'runs_remote_remove') { for (const id of a.ids) if (!working.has(id)) there.set(id, null); return a.ids.filter(id => working.has(id)) }
    puts++
    if (refuse) return refuse
    const c = there.get(a.id)
    if (c === null) return 'gone'
    if (c && c.rev > a.base) return 'stale'
    there.set(a.id, { rev: a.rev, data: a.data })
    return 'ok'
  },
})
// The mirror's own debounce and heartbeat: the tests say when it sends.
const { setTimeout: later, setInterval: every } = globalThis
Object.assign(globalThis, { setTimeout: () => 0, setInterval: () => 0 })
after(() => Object.assign(globalThis, { setTimeout: later, setInterval: every }))
const { attachRemoteRuns, attachRemoteSlices, flushDriver, flushRemoteRuns, noteRunsSaved, syncRunsEnv } = await import('../app/utils/remoteRuns.ts')

const runs = new Map<string, SliceRun>()
const held = new Set<string>()
const handing = new Set<string>()
const log: string[] = []
attachRemoteSlices({
  byId: id => runs.get(id) ?? null, runs: () => [...runs.values()], handing: id => handing.has(id),
  adopt(run, how) { runs.set(run.id, run); if (how.held) held.add(run.id); else held.delete(run.id); log.push(`adopt ${run.seq}${how.held ? ' held' : ''}${how.gone ? ' gone' : ''}`) },
  setHeld(id, how) { if (how.held) held.add(id); else held.delete(id); if (how.gone) log.push('gone') },
  drop(ids) { for (const id of ids) runs.delete(id); log.push('drop') },
  stay(ids) { log.push(`stay ${ids.length}`) },
})
let n = 0
function fresh(status: 'draft' | 'running' | 'waiting' = 'draft') {
  there.clear(); gone.clear(); working.clear(); runs.clear(); held.clear(); handing.clear(); log.length = 0; puts = 0; refuse = null
  const run = newRun({ id: `o-${++n}`, projectPath: project, goal: 'Pay', settings: settings() }, Date.now())
  if (status !== 'draft') startRun(run, Date.now())
  if (status === 'waiting') run.status = 'waiting'
  return run
}
const put = (run: SliceRun, isHeld: boolean, rev = Date.now() + ++n) => there.set(run.id, { rev, data: wrapSlices(JSON.stringify(run), isHeld, env) })

test('a draft made here reaches the environment, without a driver', async () => {
  const run = fresh()
  runs.set(run.id, run)
  noteRunsSaved([run], [])
  await flushRemoteRuns()
  const shared = unwrapSlices(there.get(run.id)!.data, env)!
  assert.equal(shared.run.goal, 'Pay')
  assert.ok(!shared.held)
})

test('handing over names the coordinator, and nothing is written after it', async () => {
  const run = fresh('running')
  runs.set(run.id, run)
  handing.add(run.id)
  noteRunsSaved([run], [])
  await flushDriver(run, true)
  assert.ok(unwrapSlices(there.get(run.id)!.data, env)!.held)
  handing.delete(run.id)
  const at = there.get(run.id)!.rev
  touch(run, Date.now())
  noteRunsSaved([run], [])
  await flushRemoteRuns()
  assert.equal(there.get(run.id)!.rev, at)
})

test('a coordinator the environment still has refuses the hand-over', async () => {
  const run = fresh('running')
  runs.set(run.id, run)
  handing.add(run.id)
  noteRunsSaved([run], [])
  refuse = 'busy'
  await assert.rejects(flushDriver(run, true))
})

test('a held copy is taken, also while it waits; an old one that comes late is not', async () => {
  const run = fresh('waiting')
  put(run, true)
  await syncRunsEnv(env)
  assert.deepEqual(log, [`adopt ${run.seq} held`])
  assert.ok(held.has(run.id))
  // The environment is as this computer knows it: nothing is fetched again.
  await syncRunsEnv(env)
  assert.equal(log.length, 1)
})

test('a newer copy here that nobody else has is kept and sent', async () => {
  const run = fresh()
  const old = copy(run)
  touch(run, Date.now()); touch(run, Date.now())
  runs.set(run.id, run)
  put(old, false)
  await syncRunsEnv(env)
  assert.equal(runs.get(run.id), run)
  await flushRemoteRuns()
  assert.equal(unwrapSlices(there.get(run.id)!.data, env)!.run.seq, run.seq)
})

test('a coordinator that is gone: the run is nobody’s, and can be written again', async () => {
  for (const status of ['running', 'waiting'] as const) {
    const run = fresh(status)
    put(run, true)
    await syncRunsEnv(env)
    gone.add(run.id)
    await syncRunsEnv(env)
    assert.equal(log.at(-1), 'gone', status)
    assert.ok(!held.has(run.id))
    const mine = runs.get(run.id)!
    mine.status = 'paused'
    touch(mine, Date.now())
    noteRunsSaved([mine], [])
    await flushRemoteRuns()
    assert.equal(unwrapSlices(there.get(run.id)!.data, env)!.run.status, 'paused')
  }
})

test('a run first seen when its coordinator is gone already', async () => {
  const run = fresh('running')
  put(run, true)
  gone.add(run.id)
  await syncRunsEnv(env)
  assert.deepEqual(log, [`adopt ${run.seq} gone`])
})

test('deleted there means gone here, deleted here means gone there', async () => {
  const run = fresh()
  runs.set(run.id, run)
  there.set(run.id, null)
  await syncRunsEnv(env)
  assert.deepEqual(log, ['drop'])
  const other = fresh()
  runs.set(other.id, other)
  noteRunsSaved([other], [])
  await flushRemoteRuns()
  runs.delete(other.id)
  noteRunsSaved([], [other.id])
  await flushRemoteRuns()
  assert.equal(there.get(other.id), null)
})

test('one look serves both kinds of runs', async () => {
  const run = fresh('waiting')
  put(run, true)
  const old = newOrchestration(project, { agent: 'claude', model: 'default', effort: null, mode: 'ask' })
  there.set(old.id, { rev: Date.now(), data: wrapRun(JSON.stringify(old), null, env) })
  const taken: string[] = []
  attachRemoteRuns({
    byId: () => null, runs: () => [], drivenHere: () => false, adopt(items) { taken.push(...items.map(i => i.run.id)); return items.map(i => i.run) },
    setElsewhere() {}, drop() {}, lost() {},
  })
  await syncRunsEnv(env)
  assert.deepEqual(taken, [old.id])
  assert.deepEqual(log, [`adopt ${run.seq} held`])
})
