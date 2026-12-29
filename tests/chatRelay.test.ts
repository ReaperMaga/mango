/**
 * What Mango and a chat's runner say to each other (`agents/relay.ts`, `chatRunner/runner.ts`), over a connection that
 * loses things: every action is done once, however often it was sent, and no event is applied twice or left out.
 * `chatRunnerBuilt.test.ts` runs the same for real.
 *
 *   node --test tests/chatRelay.test.ts
 */
import { afterEach, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentAdapter, AgentEvent, AgentRun, AgentRunOptions, SpawnHandlers } from '../app/agents/types.ts'
import { lineBytes, relayRun, type RelayCursor, type RelayRun } from '../app/agents/relay.ts'
import { createRunner, type Runner } from '../app/chatRunner/runner.ts'

/** Whoever still follows a run says so every 20 s: let go, or the process stays. */
const following = new Set<RelayRun>()
afterEach(() => { for (const run of following) run.leave(); following.clear() })

const tick = async (n = 5) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)) }

/** A runner whose output is kept, with an agent the test speaks for. */
function environment() {
  const said: string[] = []
  const did: string[] = []
  const readers = new Set<(line: string) => void>()
  let options!: AgentRunOptions
  const run: AgentRun = {
    respondApproval: (id, allow) => { did.push(`approval ${id} ${allow}`) },
    answerQuestion: (id, a) => { did.push(`answer ${id} ${JSON.stringify(a)}`) },
    interrupt: () => { did.push('interrupt') },
    steer: async (input) => { did.push(`steer ${input.prompt}`); return true },
    taskOutput: async id => `output of ${id}`,
  }
  const agent: AgentAdapter = { run: (o) => { did.push(`run ${o.prompt}`); options = o; return run } } as AgentAdapter
  const env = { said, did, bye: false, by: '', runner: null as unknown as Runner, emit: (e: AgentEvent) => options.emit(e), ready: () => options.onSteerReady?.(), readers }
  env.runner = createRunner({
    write: (line) => { said.push(line); for (const r of [...readers]) r(line) },
    adapters: { claude: agent, codex: agent, opencode: agent },
    spawnFor: () => async () => { throw new Error('nothing is started') },
    inside: (_root, paths) => paths.map(() => true),
    began: (d) => { env.by = d },
    bye: () => { env.bye = true },
  })
  return env
}

function device(env: ReturnType<typeof environment>, name: string, from: RelayCursor | string) {
  let h!: SpawnHandlers
  let up = true
  const begins = typeof from === 'string'
  const cursor = begins ? { seen: 0, at: 0 } : from
  const d = {
    events: [] as AgentEvent[], cursor, ready: 0, taken: 0, detached: false, stopped: 0, settled: [] as string[], steered: 0, run: null as unknown as RelayRun,
    cut() { up = false; env.readers.delete(h.onLine); h.onConnection?.('lost') },
    /** The backend attaches again from the byte it had read to. */
    back() {
      const bytes = Buffer.from(env.said.map(l => l + '\n').join('')).subarray(d.cursor.at).toString()
      up = true
      for (const l of bytes.split('\n').slice(0, -1)) h.onLine(l)
      env.readers.add(h.onLine)
      h.onConnection?.('back')
    },
  }
  d.run = relayRun({
    device: name, cursor,
    ...(begins ? { begin: { agent: 'claude', options: { prompt: from, cwd: '/p', mode: 'ask' } as never, rules: { project: [], global: [] } } } : {}),
    async open(given) {
      h = given
      setImmediate(() => {
        const bytes = Buffer.from(env.said.map(l => l + '\n').join('')).subarray(cursor.at).toString()
        for (const l of bytes.split('\n').slice(0, -1)) h.onLine(l)
        env.readers.add(h.onLine)
      })
      return { write: async (text) => { if (up) for (const l of text.split('\n')) if (l) env.runner.take(l) }, closeStdin: async () => {}, kill: async () => {} }
    },
    detach: () => { d.detached = true; env.readers.delete(h.onLine) },
    stop: async () => { d.stopped++ },
    onCursor: (c) => { d.cursor = c },
    onSteerReady: () => { d.ready++ },
    onSteered: () => { d.steered++ },
    onSettled: (id, allow) => { d.settled.push(`${id} ${allow}`) },
    stillMine: async () => env.by === name,
    onTaken: () => { d.taken++ },
    saved: async () => {},
    emit: (e) => { d.events.push(e) },
  })
  following.add(d.run)
  return d
}
const text = (t: string): AgentEvent => ({ type: 'text', id: t, text: t }) as AgentEvent
const texts = (d: { events: AgentEvent[] }) => d.events.filter(e => e.type === 'text').map(e => (e as { text: string }).text)

test('a line is counted in the bytes it has', () => {
  for (const s of ['', 'abc', 'zwei ü', '日本', '🥭x', '\u2028']) assert.equal(lineBytes(s), Buffer.byteLength(s) + 1, s)
})

test('an action sent while the connection dies arrives once, and events of that time are read after', async () => {
  const env = environment()
  const d = device(env, 'c-1', 'hello')
  await tick()
  assert.deepEqual(env.did, ['run hello'])
  env.ready()
  env.emit(text('one'))
  d.cut()
  const steered = d.run.steer!({ prompt: 'also this', images: [] } as never)
  env.emit(text('zwei-ü'))
  await tick()
  assert.deepEqual(env.did, ['run hello'], 'nothing gets through')
  d.back()
  assert.equal(await steered, true)
  // What was sent before the drop and acknowledged during it is only acknowledged again.
  d.cut()
  d.back()
  await tick()
  assert.deepEqual(env.did, ['run hello', 'steer also this'])
  assert.deepEqual(texts(d), ['one', 'zwei-ü'])
  assert.equal(d.steered, 1)
  assert.equal(await d.run.taskOutput!('t-1'), 'output of t-1')
  env.emit({ type: 'turn-end', status: 'done' })
  await tick()
  assert.ok(env.bye, 'the end is saved: the folder may go')
})

test('a device that comes back gets what is open, and an answer given twice counts once', async () => {
  const env = environment()
  const a = device(env, 'c-1', 'hello')
  await tick()
  env.ready()
  env.emit({ type: 'task-start', id: 'bg', title: 'dev server' } as never)
  env.emit({ type: 'approval', id: 'ap', title: 'Run', command: 'rm x', reason: '', ask: { kind: 'command', command: 'rm x' } } as never)
  await tick()
  a.run.leave()
  assert.ok(a.detached)
  env.by = 'phone'
  const b = device(env, 'phone', a.cursor)
  await tick()
  assert.equal(b.events.filter(e => e.type === 'approval').length, 1)
  assert.equal(b.events.filter(e => e.type === 'task-start').length, 1)
  assert.equal(b.ready, 1, 'it can be steered there too')
  b.run.respondApproval('ap', true)
  b.run.respondApproval('ap', false)
  await tick()
  assert.deepEqual(env.did, ['run hello', 'approval ap true'])
  assert.deepEqual(b.settled, ['ap true'])
})

test('a device lets go when another took the run, which is no end', async () => {
  const env = environment()
  const a = device(env, 'c-1', 'hello')
  await tick()
  env.by = 'phone'
  env.runner.heldBy('phone')
  await tick()
  assert.equal(a.taken, 1)
  env.emit(text('later'))
  assert.deepEqual(a.events, [])
})

test('a run whose runner is gone ends in the chat', async () => {
  const env = environment()
  const a = device(env, 'c-1', 'hello')
  await tick()
  a.run.taskOutput!('t')
  let exit!: (code: number) => void
  relayRun({
    device: 'c-1', cursor: a.cursor, open: async (h) => { exit = c => h.onExit?.(c); h.onStderr?.('Mango: no space left'); return { write: async () => {}, closeStdin: async () => {}, kill: async () => {} } },
    detach() {}, stop: async () => {}, onCursor() {}, onSteerReady() {}, onSteered() {}, onSettled() {}, stillMine: async () => true, onTaken() {}, saved: async () => {},
    emit: e => a.events.push(e),
  })
  await tick()
  exit(1)
  assert.deepEqual(a.events, [{ type: 'turn-end', status: 'error', error: 'no space left' }])
})

test('a stop the runner does not carry out ends its processes', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const env = environment()
    const a = device(env, 'c-1', 'hello')
    await tick()
    a.run.interrupt()
    a.run.interrupt()
    assert.deepEqual(env.did, ['run hello', 'interrupt'])
    mock.timers.tick(8000)
    assert.equal(a.stopped, 1)
    assert.deepEqual(a.events, [{ type: 'turn-end', status: 'stopped' }])
  } finally { mock.timers.reset() }
})
