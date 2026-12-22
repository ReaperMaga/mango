import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { newOrchestration, startRun } from '../app/utils/orchestration.ts'
import { ENVIRONMENT, RUN_STALE_MS, wrapRun } from '../app/utils/sharedRuns.ts'
import { projectRun } from '../app/utils/runGraph.ts'

// Exercise the actual mirror with just the desktop IPC boundary replaced.
test('freshness tracks polls and revision movement independently from ownership', async t => {
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === '~/composables/useBackend')
        return { shortCircuit: true, url: 'data:text/javascript,export const call = (...args) => globalThis.testPoll(...args)' }
      if (name.startsWith('~/utils/'))
        return next(new URL('../app/' + name.slice(2) + '.ts', import.meta.url).href, context)
      return next(name, context)
    },
  })
  t.after(() => hooks.deregister())
  const env = { hostId: 'host', instance: 'dev' }
  const o = newOrchestration('env://host/dev/home/shop', { agent: 'claude', model: 'default', effort: null, mode: 'ask' })
  const initial = 1_800_000_000_000
  startRun(o, initial)
  o.attempts = [{ id: 'a0', kind: 'plan', status: 'running', startedAt: initial }]
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined })
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  let now = initial, rev = initial + 500, failure = '', driving = false, calls = 0
  t.mock.method(Date, 'now', () => now)
  t.mock.method(console, 'warn', () => {})
  t.mock.method(globalThis, 'setInterval', () => 1)
  Object.assign(globalThis, { testPoll(command: string) {
    calls++
    if (failure === command) throw new Error('offline')
    if (command === 'runs_remote_list') return [{ id: o.id, rev }]
    if (command === 'runs_remote_fetch') return failure === 'missing' ? [] : [wrapRun(JSON.stringify(o), ENVIRONMENT, env)]
    assert.fail(command)
  } })
  t.after(() => Reflect.deleteProperty(globalThis, 'testPoll'))
  const { attachRemoteRuns, runFreshness, syncRunsEnv } = await import('../app/utils/remoteRuns.ts')
  const elsewhere: boolean[] = []
  attachRemoteRuns({
    byId: () => o, runs: () => [o], drivenHere: () => driving, adopt: items => items.map(i => i.run),
    setElsewhere: (_, value) => elsewhere.push(value), drop: () => assert.fail(), lost: () => assert.fail(),
  })
  const sample = () => runFreshness(o, now)
  assert.equal(sample().freshness, 'unknown')
  assert.equal(runFreshness({ ...o, projectPath: '/local' }, now).freshness, 'local')
  assert.equal(calls, 0)
  await syncRunsEnv(env)
  assert.deepEqual(sample(), { freshness: 'remote-current', observedAt: initial })
  assert.deepEqual(runFreshness(o, initial - 1), { freshness: 'unknown', observedAt: null })
  now += RUN_STALE_MS
  await syncRunsEnv(env)
  assert.equal(sample().freshness, 'remote-stale')
  assert.equal(elsewhere.at(-1), true)
  for (failure of ['runs_remote_fetch', 'runs_remote_fetch', 'missing']) {
    rev++
    now += 60_000
    await syncRunsEnv(env)
    assert.deepEqual(sample(), { freshness: 'remote-stale', observedAt: initial })
    assert.equal(projectRun(o, { ...sample(), now }).timings.intervals[0]?.durationMs, 0)
    assert.equal(elsewhere.at(-1), true)
  }
  failure = ''
  await syncRunsEnv(env)
  assert.deepEqual(sample(), { freshness: 'remote-current', observedAt: now })
  assert.equal(projectRun(o, { ...sample(), now }).timings.intervals[0]?.durationMs, now - initial)
  failure = 'runs_remote_list'
  await syncRunsEnv(env)
  assert.equal(sample().freshness, 'remote-stale')
  failure = ''
  await syncRunsEnv(env)
  assert.equal(sample().freshness, 'remote-current')
  driving = true
  assert.equal(sample().freshness, 'local')
  assert.equal(calls, 13)
})
