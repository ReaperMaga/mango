import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentAdapter, SpawnHandlers } from '~/agents/types'
import type { AgentId, CliAgentId, Thread } from '~/types/chat'
import claude from '~/agents/claude'
import codex from '~/agents/codex'
import opencode from '~/agents/opencode'
import { createRunner, type Runner } from '~/chatRunner/runner'
import { simulatedSpawn } from './simulated'

/**
 * A chat's turn that runs in its environment by itself, followed by phones that come and go: the real store, relay and
 * runner, with a simulated CLI. A phone that is closed is a fresh set of modules over the files the last one saved.
 * `tests/chatRunnerBuilt.test.ts` (desktop) runs the runner under the scripts for real.
 */

const PROJECT = 'env://h1/dev/home/agent/shop'

interface Run { said: string[]; by: string; runner: Runner; readers: Set<SpawnHandlers>; over: boolean }
/** The environment: it outlives the phones. */
const env = { runs: new Map<string, Run>(), down: false, unavailable: '', stopped: [] as string[] }

function start(id: string, agent: AgentId): Run {
  const run: Run = { said: [], by: '', readers: new Set(), over: false, runner: null as unknown as Runner }
  run.runner = createRunner({
    write(line) { run.said.push(line); for (const h of [...run.readers]) h.onLine(line) },
    adapters: { claude, codex, opencode } as unknown as Record<CliAgentId, AgentAdapter>,
    spawnFor: () => simulatedSpawn(agent, PROJECT, { pace: 0 }),
    inside: (_root, paths) => paths.map(() => true),
    began: (device) => { run.by = device },
    bye() {},
  })
  void run.runner.finished.then(() => { run.over = true })
  env.runs.set(id, run)
  return run
}
function followed(run: Run, h: SpawnHandlers, out: number) {
  const missed = Buffer.from(run.said.map(l => `${l}\n`).join('')).subarray(out).toString().split('\n').slice(0, -1)
  for (const l of missed) h.onLine(l)
  run.readers.add(h)
  return {
    transport: { write: async (text: string) => { for (const l of text.split('\n')) if (l) run.runner.take(l) }, closeStdin: async () => {}, kill: async () => {} },
    leave() { run.readers.delete(h) },
  }
}
const chatRuns = {
  start: async (_path: string, id: string, agent: AgentId, h: SpawnHandlers) => (env.unavailable ? { unavailable: env.unavailable } : followed(start(id, agent), h, 0)),
  async attach(_at: unknown, id: string, device: string, out: number, force: boolean, h: SpawnHandlers) {
    if (env.down) throw new Error('out of reach')
    const run = env.runs.get(id)
    if (!run) return 'gone'
    if (run.by !== device && !force) return 'held'
    if (run.by !== device) { run.by = device; run.runner.heldBy(device) }
    return followed(run, h, out)
  },
  holder: async (_at: unknown, id: string) => env.runs.get(id)?.by ?? null,
  async stop(_at: unknown, id: string) {
    if (env.down) throw new Error('out of reach')
    env.stopped.push(id)
    env.runs.get(id)?.runner.terminate()
  },
}

const storage = new Map<string, string>()
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => storage.get(k) ?? null,
  setItem: async (k: string, v: string) => { storage.set(k, v) },
  removeItem: async (k: string) => { storage.delete(k) },
} }))
vi.mock('@/remote', () => ({ backend: {
  real: true,
  hasScreen: async () => false,
  spawnFor: (agent: AgentId, path: string) => simulatedSpawn(agent, path, { pace: 0 }),
  gitState: async () => ({ branch: null }),
  chatRuns,
} }))
vi.mock('@/remote/chatSync', async () => ({
  attachRemoteChats: vi.fn(), noteSaved: vi.fn(), syncEnv: vi.fn(async () => {}), envOf: (await import('@/remote/chatSyncCore')).envOf,
}))

/** The app, started over the chats it finds. */
async function phone(saved: Record<string, string> = {}) {
  vi.resetModules()
  const { useThreads } = await import('@/state/threads')
  const { memoryChatFiles } = await import('@/state/chatHistory')
  const files = memoryChatFiles(saved)
  await useThreads.getState().load(files)
  const store = () => useThreads.getState()
  return {
    store,
    chat: (id: string) => store().byId(id)!,
    /** The system ends the app: nothing more is read, said or saved by it. */
    async kill() {
      await store().flush()
      const kept = Object.fromEntries(files.data)
      for (const run of env.runs.values()) run.readers.clear()
      return kept
    },
  }
}
type Phone = Awaited<ReturnType<typeof phone>>

const parts = (t: Thread) => t.messages.flatMap(m => m.parts)
const waits = (t: Thread) => parts(t).some(p => p.type === 'approval' && p.state === 'pending')
const until = (is: () => boolean) => vi.waitFor(() => { if (!is()) throw new Error('not yet') }, { timeout: 10_000, interval: 10 })
function answer(p: Phone, id: string, allow = true) {
  for (const m of p.chat(id).messages) m.parts.forEach((part, i) => { if (part.type === 'approval' && part.state === 'pending') p.store().resolveApproval(id, m.id, i, allow) })
}
/** Answers whatever is asked until the turn is over. */
async function toTheEnd(p: Phone, id: string) {
  await until(() => { answer(p, id); return !p.chat(id).run && p.chat(id).status === 'working' })
}
/** What a chat shows, without what differs from run to run. */
const shown = (t: Thread) => t.messages.map(m => [m.role, m.parts.map((p) => {
  if (p.type === 'text' || p.type === 'notice') return `${p.type}: ${p.text}`
  if (p.type === 'tool') return `tool: ${p.tool} ${p.target} ${p.status}`
  if (p.type === 'approval') return `approval: ${p.command} ${p.state}`
  return p.type
})])

beforeEach(() => { env.runs.clear(); env.down = false; env.unavailable = ''; env.stopped = []; storage.clear() })
afterEach(() => { for (const run of env.runs.values()) run.runner.terminate() })

for (const agent of ['claude', 'codex'] as const) {
  describe(`a ${agent} turn in an environment`, () => {
    it('goes on without the phone, which shows all of it, once, when it is back', async () => {
      const whole = await phone()
      const other = whole.store().create({ projectPath: PROJECT, agent, mode: 'ask' })
      void whole.store().send(other.id, 'Fix the greeting')
      await toTheEnd(whole, other.id)

      const a = await phone()
      const t = a.store().create({ projectPath: PROJECT, agent, mode: 'ask' })
      void a.store().send(t.id, 'Fix the greeting')
      await until(() => waits(a.chat(t.id)))
      expect(a.chat(t.id).status).toBe('waiting')
      const saved = await a.kill()

      const b = await phone(saved)
      expect(waits(b.chat(t.id)), 'the question is still there').toBe(true)
      await b.store().resumeRuns()
      await until(() => b.chat(t.id).status === 'waiting')
      await toTheEnd(b, t.id)
      expect(shown(b.chat(t.id))).toEqual(shown(whole.chat(other.id)))
      expect(b.chat(t.id).sessionId).toBeTruthy()
      expect([...env.runs.values()].every(r => r.over)).toBe(true)
    })
  })
}

describe('a turn that runs in its environment', () => {
  /** A turn at its first question, and the phone that asked gone. */
  async function left() {
    const a = await phone()
    const t = a.store().create({ projectPath: PROJECT, agent: 'claude', mode: 'ask' })
    void a.store().send(t.id, 'Fix the greeting')
    await until(() => waits(a.chat(t.id)))
    return { id: t.id, a, saved: await a.kill() }
  }

  it('waits for its environment to be reachable, and says so', async () => {
    const { id, saved } = await left()
    env.down = true
    const b = await phone(saved)
    await b.store().resumeRuns()
    await until(() => b.store().live[id]?.reconnecting === true)
    expect(b.chat(id).status).toBe('running')
    env.down = false
    await toTheEnd(b, id)
  }, 30_000)

  it('is stopped while its environment is out of reach, as soon as it is there again', async () => {
    const { id, saved } = await left()
    env.down = true
    const b = await phone(saved)
    await b.store().resumeRuns()
    b.store().stop(id)
    expect(b.chat(id).run).toBeUndefined()
    expect(b.chat(id).status).toBe('working')
    expect(waits(b.chat(id))).toBe(false)
    await until(() => storage.has('mango.runsToStop'))
    const again = await b.kill()
    env.down = false
    const c = await phone(again)
    await c.store().resumeRuns()
    await until(() => env.stopped.length > 0)
    await until(() => [...env.runs.values()][0]!.over)
  })

  it('stays with the device that has it until the person looks at the chat here', async () => {
    const { id, saved } = await left()
    storage.clear()
    const other = await phone(saved)
    await other.store().resumeRuns()
    expect(other.chat(id).status, 'shown, not followed').toBe('working')
    other.store().setViewing(id)
    await until(() => other.chat(id).status === 'waiting')
    await toTheEnd(other, id)
  })

  it('ends in the chat when its environment does not know it any more', async () => {
    const { id, saved } = await left()
    env.runs.clear()
    const b = await phone(saved)
    await b.store().resumeRuns()
    await until(() => b.chat(id).status === 'error')
    expect(b.chat(id).run).toBeUndefined()
    expect(waits(b.chat(id))).toBe(false)
  })

  it('takes a message written after the phone came back as the next turn', async () => {
    const { id, saved } = await left()
    const b = await phone(saved)
    void b.store().send(id, 'And the farewell')
    await until(() => waits(b.chat(id)))
    await until(() => { answer(b, id); return b.chat(id).messages.filter(m => m.role === 'user').length === 2 && !b.chat(id).run && b.chat(id).status === 'working' })
    expect(env.runs.size, 'the first turn ended before the second began').toBe(2)
  })

  it('runs through the phone where the environment cannot run it, and says why', async () => {
    env.unavailable = 'no Node.js here'
    const a = await phone()
    const t = a.store().create({ projectPath: PROJECT, agent: 'claude', mode: 'auto' })
    await a.store().send(t.id, 'Fix the greeting')
    expect(a.chat(t.id).status).toBe('working')
    expect(a.chat(t.id).run).toBeUndefined()
    expect(parts(a.chat(t.id)).some(p => p.type === 'notice' && p.text.includes('no Node.js here'))).toBe(true)
    expect(env.runs.size).toBe(0)
  })
})
