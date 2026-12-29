/**
 * An environment for the coordinator of a run of slices (`app/coordinator/sliceCoordinator.ts`): a home folder with the real
 * `diskStore`, the simulated project of `slices/simulated.ts`, and agents that say what its agents say through a real adapter's
 * interface. For `slicesCoordinator*.test.ts`; no tests in here.
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentAdapter, AgentRunOptions } from '../app/agents/types.ts'
import type { Thread } from '../app/types/chat.ts'
import type { RunAction, SliceRun, SliceSettings } from '../app/types/slices.ts'
import { startRun } from '../app/slices/apply.ts'
import type { Driver, OpName, TurnJob } from '../app/slices/contract.ts'
import { hasLanded, isSettled, newRun } from '../app/slices/record.ts'
import { openSliceEnvelope, sliceEnvelope } from '../app/slices/shared.ts'
import { SimulatedDisk, commandOn, simulatedDriver, type SimulatedCall, type SimulatedJob, type SimulatedPlan, type Simulation } from '../app/slices/simulated.ts'
import { SharedFolders, diskStore } from '../app/coordinator/shared.ts'
import { startSliceCoordinator, type SliceCoordinatorOptions } from '../app/coordinator/sliceCoordinator.ts'
import type { SliceStore } from '../app/coordinator/store.ts'
import { settings } from './slicesFakes.ts'

export const DIR = '/home/agent/work/shop'
type Ctx = { after(f: () => void): void }

/** A plan from what each slice comes after; each has a check of its own, `<slice>-ok`. */
export function planOf(slices: Record<string, string[]>, more: Partial<SimulatedPlan> = {}): SimulatedPlan {
  const ids = Object.keys(slices)
  return {
    title: 'A plan', said: 'Slices.', setup: 'pnpm install', project: ['pnpm typecheck'], questions: [],
    checks: ids.map(id => ({ id: `${id}-ok`, text: `${id} works`, command: `pnpm test tests/${id}.test.ts` })),
    slices: ids.map(id => ({ id, title: `Build ${id}`, brief: `Build ${id}.`, checks: [`${id}-ok`], after: slices[id]! })),
    ...more,
  }
}

/** What an agent does instead of saying its reply. True: it took the turn over. */
export type Agent = (job: SimulatedJob, o: AgentRunOptions, reply: (text?: string) => void) => ReturnType<AgentAdapter['run']> | null

export interface More extends Partial<Omit<SliceCoordinatorOptions, 'store'>> {
  sim?: Simulation
  agent?: Agent
  store?: (store: SliceStore) => SliceStore
}

export function environment(t: Ctx, more: Partial<SliceSettings> = {}, plan: SimulatedPlan = planOf({ a: [], b: ['a'] })) {
  const home = mkdtempSync(join(tmpdir(), 'mango-slices-home-'))
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))
  const run = newRun({ id: 'o-test', projectPath: `env://@${DIR}`, goal: 'Let customers pay with a saved card.', settings: settings(more) }, Date.now())
  assert.ok(startRun(run, Date.now()))
  const shared = new SharedFolders(home)
  const own = join(home, '.local/share/mango/coordinator')
  const e = {
    home, shared, own, id: run.id, plan,
    disk: new SimulatedDisk(run.id),
    calls: [] as SimulatedCall[],
    logs: [] as string[],
    /** What every turn was asked, and with which session. */
    turns: [] as { who: string; prompt: string; session: string | null; o: AgentRunOptions }[],
    steered: [] as string[],

    /** A computer writes the run, as the desktop does when it hands it over. */
    handOver(r: SliceRun, held = r.status === 'running') {
      const rev = shared.rev('runs', r.id) ?? 0
      assert.equal(shared.put('runs', r.id, rev, Math.max(Date.now(), rev + 1), sliceEnvelope(JSON.stringify(r), held)), 'ok')
    },
    text: () => shared.read('runs', run.id)!.text,
    read(): SliceRun {
      const open = openSliceEnvelope(JSON.parse(e.text()))
      assert.ok(open, 'the run can be read')
      return open.run
    },
    held: () => e.text().slice(0, 200).includes('"driver":"environment"'),
    chat: (who: string) => {
      const saved = shared.read('chats', e.read().chats[who] ?? '')
      return saved && JSON.parse(saved.text) as Thread
    },
    n: 0,
    act(action: RunAction | unknown): string {
      const id = `m-${String(++e.n).padStart(4, '0')}`
      e.message(id, { id, text: '', payload: { kind: 'slices', action } })
      return id
    },
    message(id: string, value: unknown) {
      mkdirSync(join(own, `${run.id}.inbox`), { recursive: true })
      writeFileSync(join(own, `${run.id}.inbox`, `${id}.json`), typeof value === 'string' ? value : JSON.stringify(value))
    },
    inbox: () => existsSync(join(own, `${run.id}.inbox`)) ? readdirSync(join(own, `${run.id}.inbox`)) : [],
    control(word: string) {
      mkdirSync(own, { recursive: true })
      writeFileSync(join(own, `${run.id}.control`), word)
    },
    has: (end: string) => existsSync(join(own, `${run.id}.${end}`)),
    /** Everything in the shared folders, to see that nothing was written. */
    everything(): string {
      const out: string[] = []
      for (const kind of ['runs', 'chats'] as const) {
        if (!existsSync(shared.dir(kind))) continue
        for (const name of readdirSync(shared.dir(kind), { recursive: true, withFileTypes: true })) if (name.isFile()) out.push(`${kind}/${name.name}: ${readFileSync(join(name.parentPath, name.name), 'utf8')}`)
      }
      return out.sort().join('\n')
    },

    start(o: More = {}) {
      const { sim: simulation = {}, agent, store: wrap = s => s, around, ...rest } = o
      const jobs = new Map<string, SimulatedJob>()
      let session = 0
      const adapter: AgentAdapter = {
        id: 'claude',
        run(a) {
          const job = jobs.get(a.cwd)!
          e.turns.push({ who: job.who, prompt: a.prompt, session: a.sessionId ?? null, o: a })
          let ended = false
          const end = (status: 'done' | 'stopped') => { if (!ended) { ended = true; a.emit({ type: 'turn-end', status }) } }
          const reply = (text = job.reply) => {
            if (ended) return
            a.emit({ type: 'text', id: 'reply', text })
            end('done')
          }
          a.emit({ type: 'session', sessionId: a.sessionId ?? `s-${++session}-${Math.random().toString(36).slice(2, 6)}` })
          a.onSteerReady?.()
          const other = agent?.(job, a, reply)
          if (other) return other
          setImmediate(() => reply())
          return { respondApproval() {}, interrupt: () => end('stopped'), steer: async (s) => { e.steered.push(s.prompt); return !ended } }
        },
      }
      let sim: Driver
      const store = wrap(diskStore(home, run.id, 0))
      const handle = startSliceCoordinator({
        runId: run.id, dir: DIR, host: '@', handoff: { v: 1, providers: {} },
        adapters: { claude: adapter, codex: adapter, opencode: adapter },
        spawnFor: () => async () => ({ async write() {}, async closeStdin() {}, async kill() {} }),
        disk: (request, signal) => sim.op(request.op as OpName, request as never, signal),
        around: (r, driver) => {
          sim = simulatedDriver(r, {
            pace: 0, seed: 1, flaws: () => [], plan, ...simulation, disk: e.disk, calls: e.calls,
            chat: { turn: (job: TurnJob, signal) => { jobs.set(job.folder.path, job as SimulatedJob); return driver.turn(job, signal) }, steer: driver.steer },
          })
          const own = { ...driver, turn: sim.turn }
          return around ? around(r, own) : own
        },
        log: line => { e.logs.push(line) },
        pollMs: 4, aliveMs: 20, beatMs: 60_000, saveMs: { soon: 3, latest: 10 }, retryMs: 10, settleMs: 200, leaveMs: 2000, chatSaveMs: 5,
        ending: { react: 20, die: 20, exit: 20 },
        // The engine's waits for steps that do not come back, a hundred times as fast.
        sleep: (ms, signal) => new Promise((resolve) => {
          const timer = setTimeout(resolve, ms / 100)
          signal.addEventListener('abort', () => { clearTimeout(timer); resolve() })
        }),
        ...rest,
        store,
      })
      return { ...handle, store }
    },
  }
  e.handOver(run)
  return e
}
export type Environment = ReturnType<typeof environment>

export async function until(what: () => boolean, why: string | (() => string) = 'it happens', ms = 8000): Promise<void> {
  const end = Date.now() + ms
  while (!what()) {
    if (Date.now() > end) assert.fail(`not in time: ${typeof why === 'string' ? why : why()}`)
    await new Promise(resolve => setTimeout(resolve, 2))
  }
}

/** What the target holds is what the record says, each slice once. */
export function assertTarget(run: SliceRun, disk: SimulatedDisk): void {
  if (!run.target || run.slices.some(s => s.landing || s.undo && !s.undo.problem)) return
  const files = disk.filesAt(disk.tip(run.target.branch))
  const chain: string[] = []
  for (let at: string | undefined = disk.tip(run.target.branch); at && at !== run.target.start; at = disk.commits.get(at)!.parents[0]) chain.push(at)
  for (const s of run.slices) {
    if (s.landed) assert.equal(chain.filter(c => c === s.landed!.commit).length, 1, `${s.id} is on the target once`)
    assert.equal(`src/${s.id}.ts` in files, hasLanded(s) && !!s.landed, `${s.id} is ${s.state}, and its file has to fit that`)
  }
  const known = new Set(run.slices.map(s => s.landed?.commit))
  const work = chain.filter(c => !disk.commits.get(c)!.message.startsWith('Revert "'))
  assert.ok(work.every(c => known.has(c)), 'nothing is on the target that the record does not know')
}

/** Right after a landing: what landed is proven on exactly that content. */
export function assertProven(run: SliceRun, disk: SimulatedDisk, commit: string): void {
  const s = run.slices.find(x => x.landing?.commit === commit)
  assert.ok(s, 'the landing stands in the record before it happens')
  if (s.accepted) return
  const files = disk.filesAt(commit)
  for (const p of run.project) if (p.state !== 'broken') assert.equal(commandOn(run, files, p.command).code, 0, `${s.id} landed although ${p.command} fails`)
  for (const c of run.checks) {
    if (!c.command) continue
    const last = s.checks.includes(c.id) && run.slices.every(x => x === s || !x.checks.includes(c.id) || isSettled(x))
    if (last || c.state === 'passed') assert.equal(commandOn(run, files, c.command).code, 0, `${s.id} landed although ${c.id} is not true`)
  }
  assert.ok(!files[`src/${s.id}.ts`]?.includes('wrong '), `${s.id} landed with a serious finding`)
}
