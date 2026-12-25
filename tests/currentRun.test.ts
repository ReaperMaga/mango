import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { newOrchestration, startRun } from '../app/utils/orchestration.ts'
import { blankDraft, currentRun } from '../app/utils/currentRun.ts'
import { wrapRun } from '../app/utils/sharedRuns.ts'
import type { Orchestration } from '../app/types/orchestration.ts'

const make = (status?: Orchestration['status']) => {
  const o = newOrchestration('env://host/dev/home/shop', { agent: 'claude', model: 'default', effort: null, mode: 'ask' })
  if (status) { o.goal = 'Ship it'; startRun(o, 1); o.status = status }
  return o
}

test('a blank draft never hides a run', () => {
  const blank = make()
  assert.equal(blankDraft(blank), true)
  for (const status of ['running', 'paused', 'failed', 'done'] as const) {
    const run = make(status)
    assert.equal(currentRun([blank, run]), run, status)
  }
  assert.equal(currentRun([blank]), blank)
  assert.equal(currentRun([]), null)
})

test('a written draft shows before a resting run, never before a working one', () => {
  const draft = make()
  draft.goal = 'Next'
  assert.equal(blankDraft(draft), false)
  const paused = make('paused'), running = make('running')
  assert.equal(currentRun([draft, paused]), draft)
  assert.equal(currentRun([draft, running]), running)
})

test('one run that cannot be read does not keep the others away', async (t) => {
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === '~/composables/useBackend')
        return { shortCircuit: true, url: 'data:text/javascript,export const call = (...args) => globalThis.testFetch(...args)' }
      if (name.startsWith('~/utils/')) return next(new URL('../app/' + name.slice(2) + '.ts', import.meta.url).href, context)
      return next(name, context)
    },
  })
  t.after(() => hooks.deregister())
  t.mock.method(console, 'warn', () => {})
  t.mock.method(globalThis, 'setInterval', () => 1)
  const env = { hostId: 'host', instance: 'dev' }
  const runs = Array.from({ length: 6 }, () => make('done'))
  const asked: string[][] = []
  let broken = new Set([runs[5]!.id])
  Object.assign(globalThis, { testFetch(command: string, args: { ids: string[] }) {
    if (command === 'runs_remote_list') return runs.map((o, i) => ({ id: o.id, rev: 100 + i }))
    assert.equal(command, 'runs_remote_fetch')
    asked.push(args.ids)
    if (args.ids.some(id => broken.has(id))) throw new Error('timed out')
    return args.ids.map(id => wrapRun(JSON.stringify(runs.find(o => o.id === id)), null, env))
  } })
  t.after(() => Reflect.deleteProperty(globalThis, 'testFetch'))
  const { attachRemoteRuns, syncRunsEnv } = await import('../app/utils/remoteRuns.ts')
  const here = new Map<string, Orchestration>()
  attachRemoteRuns({
    byId: id => here.get(id) ?? null, runs: () => [...here.values()], drivenHere: () => false,
    adopt: items => items.map(({ run }) => { here.set(run.id, run); return run }),
    setElsewhere: () => {}, drop: () => assert.fail(), lost: () => assert.fail(),
  })
  await syncRunsEnv(env)
  // The newest is asked for first; it fails, and the rest still arrive.
  assert.deepEqual(asked, runs.map(o => [o.id]).reverse())
  assert.deepEqual([...here.keys()], runs.slice(0, 5).map(o => o.id).reverse())
  // It is asked for again at the next look, alone.
  asked.length = 0
  broken = new Set()
  await syncRunsEnv(env)
  assert.deepEqual(asked, [[runs[5]!.id]])
  // With the connection gone, it stops early.
  here.clear()
  asked.length = 0
  broken = new Set(runs.map(o => o.id))
  await syncRunsEnv(env)
  assert.equal(asked.length, 3)
})
