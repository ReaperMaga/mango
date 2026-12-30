/** When a CLI is started to list its models: one at a time, the last project asked for, not again at once after a failure. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Lookups, PAUSE_MS } from '../app/utils/modelLookups.ts'

/** Lookups whose clock and CLIs the test moves by hand. */
function world() {
  let time = 0
  const started: string[] = []
  const ends = new Map<string, (answered: boolean | Error) => void>()
  const lookups = new Lookups(() => time)
  return {
    started,
    pass: (ms: number) => { time += ms },
    forgive: () => lookups.forgive(),
    ask: (cwd: string, { lane = 'local' } = {}) => lookups.ask(lane, cwd, () => new Promise((resolve, reject) => {
      started.push(cwd)
      ends.set(cwd, a => (a instanceof Error ? reject(a) : resolve(a)))
    })),
    async end(cwd: string, answered: boolean | Error = true) {
      ends.get(cwd)!(answered)
      await new Promise(resolve => setImmediate(resolve))
    },
  }
}

test('one lookup at a time, and of the projects asked for meanwhile only the last', async () => {
  const w = world()
  const settled: string[] = []
  for (const p of ['/a', '/b', '/c', '/d']) void w.ask(p).then(() => settled.push(p))
  assert.deepEqual(w.started, ['/a'])
  await w.end('/a')
  assert.deepEqual(w.started, ['/a', '/d'])
  assert.deepEqual(settled.sort(), ['/a', '/b', '/c'], 'nobody waits for a project that gave way')
  await w.end('/d')
  assert.deepEqual([settled.includes('/d'), w.started.length], [true, 2])
})

test('the same project is one lookup, running or waiting', () => {
  const w = world()
  assert.equal(w.ask('/a'), w.ask('/a'))
  assert.equal(w.ask('/b'), w.ask('/b'))
  assert.deepEqual(w.started, ['/a'])
})

test('places and agents do not wait for each other', () => {
  const w = world()
  void w.ask('/a', { lane: 'local claude' })
  void w.ask('/b', { lane: 'local codex' })
  assert.deepEqual(w.started, ['/a', '/b'])
})

test('a CLI that failed is left alone for a while, or until it was installed', async () => {
  const w = world()
  void w.ask('/a')
  await w.end('/a', new Error('missing'))
  await w.ask('/a')
  w.pass(PAUSE_MS - 1)
  await w.ask('/a')
  assert.equal(w.started.length, 1)
  w.pass(1)
  void w.ask('/a')
  assert.equal(w.started.length, 2)
  await w.end('/a', false)
  w.forgive()
  void w.ask('/a')
  assert.equal(w.started.length, 3)
})

test('a failure does not hold up the project that waits', async () => {
  const w = world()
  void w.ask('/a')
  void w.ask('/b')
  await w.end('/a', new Error('gone'))
  assert.deepEqual(w.started, ['/a', '/b'])
})
