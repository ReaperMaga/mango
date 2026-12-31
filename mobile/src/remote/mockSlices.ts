import { act, pauseRun, resumeRun } from '~/slices/apply'
import type { Driver, Engine } from '~/slices/contract'
import { drive } from '~/slices/engine'
import { newRun, sliceOf } from '~/slices/record'
import { simulatedDriver, type SimulatedJob } from '~/slices/simulated'
import type { Message, Thread } from '~/types/chat'
import type { FileChange, SliceRun } from '~/types/slices'
import { parseEnvPath } from '~/utils/envPath'
import { demoRun } from '~/utils/sliceDemo'
import { sliceRuns, type SliceRunName } from '../../../tests/fixtures/sliceRuns'
import { MOCK_RUNS_PATH } from './mockRuns'
import {
  SLICE_REFUSED, mayBeHeld, readSlices, restingRun, sliceMessage, startingRun, withoutCoordinator, wrapSlices, type AllRuns, type SliceAction, type SliceTeam,
} from './slices'
import { REFUSED } from './teams'
import type { EnvRemote } from './types'

/**
 * The web preview's runs of slices: one in every state of the examples, in the shop API of the first environment. The
 * address picks them, `?slices=plan` or `?slices=plan,done`, `?slices=all` for every one; none without it. Read once when the
 * page loads. `live` is a goal that is planned as the page opens.
 *
 * A shown run stays as it is until the person does something. From there the desktop's own engine (`drive`) goes on with it,
 * its agents and its disk simulated. It keeps to the environment's rules: everything is read and written through `slices.ts`.
 */
export type MockSlices = SliceRunName | 'live' | keyof ReturnType<typeof more>
/** What the examples do not have: what is asked at its end one after the other, and a run that rests and works with a provider's key. */
const more = (now: number) => {
  const { done, paused, plan } = sliceRuns(now)
  return {
    stuck: demoRun('stuck', MOCK_RUNS_PATH, now, 'stuck'),
    end: demoRun('end', MOCK_RUNS_PATH, now, 'end'),
    rule: { ...done, leftAt: now, hints: [{ id: 'h1', text: 'A payment test runs with two tabs', why: 'The reviews found this twice.' }] },
    over: { ...done, leftAt: now },
    empty: { ...plan, slices: plan.slices.map(s => ({ ...s, state: 'dropped' as const })) },
    provider: { ...paused, settings: { ...paused.settings, builder: { agent: 'deepseek', model: 'default', effort: 'default' } } },
    'provider-over': { ...done, leftAt: now, settings: { ...done.settings, builder: { agent: 'deepseek', model: 'default', effort: 'default' } } },
  } satisfies Record<string, SliceRun>
}
const every = (now: number): Record<Exclude<MockSlices, 'live'>, SliceRun> => ({ ...sliceRuns(now), ...more(now) })
export const MOCK_SLICES: readonly MockSlices[] = [...Object.keys(every(0)) as MockSlices[], 'live']
export const mockSlicesId = (name: MockSlices) => `o-slices-${name}`

export function parseMockSlices(search: string | undefined): MockSlices[] {
  const asked = (new URLSearchParams(search ?? '').get('slices') ?? '').split(',')
  return asked.includes('all') ? [...MOCK_SLICES] : MOCK_SLICES.filter(name => asked.includes(name))
}

/** The page's own; none in the app and in tests, which have no address. */
export const pageMockSlices: MockSlices[] = parseMockSlices((globalThis as { location?: { search?: string } }).location?.search)

const CHANGED: FileChange[] = [
  { path: 'src/pay/charge.ts', added: 64, removed: 8, kind: 'changed' },
  { path: 'src/pay/attempts.ts', added: 31, removed: 0, kind: 'added' },
  { path: 'src/pay/legacyCharge.ts', added: 0, removed: 42, kind: 'deleted' },
  { path: 'tests/double.test.ts', added: 27, removed: 0, kind: 'added' },
]
const LIVE_GOAL = 'Let customers export their orders as a CSV file, from the page that lists them.'
const chatId = (run: SliceRun, who: string) => `${run.id}-${who.replace(':', '-')}`

/** What a builder was told, and its answer, in the form both have in a run. */
const TOLD = (brief: string) => `# Your slice

${brief}

## What must be true

- A customer pays with a saved card. Its command: \`pnpm test tests/pay.test.ts\`
- A double tap on Pay charges once. Its command: \`pnpm test tests/double.test.ts\`

## How to work

1. Read the code this touches before you change it.
2. Write the test first, and see it fail.
3. End with a \`mango-slice\` block that says what you did.`
const DID = 'Charging takes a key for each attempt, so **a double tap** charges once. The test sends two at the same moment.'
const ANSWERED = `Simulated: a second tap finds the first charge and waits for it.

\`\`\`mango-slice
${JSON.stringify({ did: DID })}
\`\`\``

/** An example run under a name of its own, so that all of them can stand side by side. */
function example(name: MockSlices, now: number): SliceRun {
  if (name === 'live') {
    const claude = { agent: 'claude' as const, model: 'opus', effort: 'high' }
    return newRun({
      id: mockSlicesId(name), projectPath: MOCK_RUNS_PATH, goal: LIVE_GOAL,
      settings: { builder: claude, reviewer: { ...claude, model: 'sonnet' }, planner: null, atOnce: 3, askFirst: true, newBranch: null, mode: 'auto' },
    }, now)
  }
  const run = JSON.parse(JSON.stringify(every(now)[name])) as SliceRun
  Object.assign(run, { id: mockSlicesId(name), projectPath: MOCK_RUNS_PATH })
  for (const who of Object.keys(run.chats)) run.chats[who] = chatId(run, who)
  // A branch the preview's Git has, and not the one that is checked out there.
  if (name === 'branch') {
    run.settings.newBranch = 'feat/receipts'
    run.target!.branch = 'feat/receipts'
  }
  // The examples say how many files a slice changed; one names them and says what was done, as the engine does.
  const charge = sliceOf(run, 'charge')
  if (charge?.reviews.length) charge.did ??= DID
  if (charge?.reviews.length) charge.change ??= { commit: 'c'.repeat(40), tree: 'e'.repeat(40), onto: 'd'.repeat(40), shown: 'c'.repeat(40), files: CHANGED.map(f => ({ ...f })) }
  return run
}

export interface MockSlicesHooks {
  /** A chat of a run changed: keep it in the environment. */
  chat(t: Thread, rev: number): void
  /** The pace of the simulation: 1 as a person watches it, 0 without any waiting. */
  pace?: number
}

export function createMockSlices(names: readonly MockSlices[], hooks: MockSlicesHooks) {
  interface Live { run: SliceRun; held: boolean; rev: number; engine?: Engine }
  const runs = new Map<string, Live>()
  const chats = new Map<string, Thread>()

  const save = (s: Live) => { s.rev = Math.max(Date.now(), s.rev + 1) }
  const saveChat = (t: Thread) => hooks.chat(t, Math.max(Date.now(), t.updatedAt))

  /** The chat of a part of a run, made when there is none. */
  function chatOf(run: SliceRun, who: string, now: number): Thread {
    const id = (run.chats[who] ??= chatId(run, who))
    let t = chats.get(id)
    if (!t) {
      const { settings } = run
      const c = who === 'plan' ? settings.planner ?? settings.builder : who === 'last' || who.endsWith(':review') ? settings.reviewer : settings.builder
      t = {
        id, projectPath: run.projectPath, title: sliceOf(run, who.split(':')[0]!)?.title ?? run.title, agent: c.agent, model: c.model, effort: c.effort, mode: 'auto',
        status: 'working', messages: [], createdAt: now, updatedAt: now, seen: true, branch: null, simulated: true, team: { run: run.id, persona: who },
      }
      chats.set(id, t)
    }
    return t
  }

  /** One turn in a chat: the words, a few steps, and the reply once its time is over. */
  function chatTurn(run: SliceRun, who: string, prompt: string, now: number) {
    const t = chatOf(run, who, now)
    const n = t.messages.length
    const reads = who === 'plan' || who === 'last' || who.endsWith(':review')
    const tools = reads ? [['search', 'src/**/*.ts'], ['read', 'src/app.ts']] as const : [['read', 'src/app.ts'], ['edit', 'src/main.ts'], ['bash', 'pnpm test']] as const
    const reply: Message = { id: `${t.id}-m${n + 1}`, role: 'agent', createdAt: now, parts: tools.map(([tool, target], i) => ({ type: 'tool', tool, target, status: i === tools.length - 1 ? 'running' : 'ok' })) }
    t.messages.push({ id: `${t.id}-m${n}`, role: 'user', createdAt: now, parts: [{ type: 'text', text: prompt }], fromAgent: true }, reply)
    t.status = 'running'
    t.updatedAt = now
    saveChat(t)
    return (text: string, at: number) => {
      for (const p of reply.parts) if (p.type === 'tool' && p.status === 'running') p.status = text ? 'ok' : 'error'
      if (text) reply.parts.push({ type: 'text', text })
      Object.assign(reply, { outcome: text ? 'done' : 'stopped', elapsedMs: Math.max(0, at - now) })
      t.status = 'working'
      t.updatedAt = at
      saveChat(t)
    }
  }

  const showing = (s: Live): Pick<Driver, 'turn' | 'steer'> => ({
    async turn(job, signal) {
      const { reply, ms } = job as SimulatedJob
      const end = chatTurn(s.run, job.who, job.prompt, Date.now())
      save(s)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms)
        signal.addEventListener('abort', () => { clearTimeout(timer); resolve() }, { once: true })
      })
      end(signal.aborted ? '' : reply, Date.now())
      return signal.aborted ? { status: 'stopped', text: '' } : { status: 'done', text: reply }
    },
    steer: async () => true,
  })

  /** Drives the run until it is over or waits for the person, whose coordinator it stays in that case. */
  function go(s: Live) {
    if (s.engine || s.run.status !== 'running') return
    // An example that was at something is taken up as after a crash: nobody else would end what it says it does.
    if (s.run.now || s.run.slices.some(x => x.now)) {
      pauseRun(s.run, 'gone', Date.now())
      resumeRun(s.run, Date.now())
    }
    s.held = true
    s.engine = drive(s.run, simulatedDriver(s.run, { pace: hooks.pace ?? 1, chat: showing(s), save: () => save(s) }))
    save(s)
    void s.engine.done.then(() => {
      delete s.engine
      s.held = s.run.status === 'waiting'
      save(s)
      go(s)
    })
  }

  /** Made at the first look: the environment they lie in is not known before that. */
  let made = false
  function ready() {
    if (made) return
    made = true
    const now = Date.now()
    for (const name of names) make(name, now)
  }
  function make(name: MockSlices, now: number) {
    const run = example(name, now)
    const s: Live = { run, held: run.status === 'running' || run.status === 'waiting', rev: now }
    runs.set(run.id, s)
    for (const who of Object.keys(run.chats)) {
      const at = run.now?.at ?? now - 20 * 60_000
      const brief = sliceOf(run, who)?.brief
      chatTurn(run, who, brief ? TOLD(brief) : sliceOf(run, who.split(':')[0]!)?.brief ?? run.goal, at)(brief ? ANSWERED : 'Simulated: I read the project first and am on it.', at + 90_000)
    }
    if (name === 'live') {
      s.run = startingRun(run, { teams: [], slices: [] }, now)
      go(s)
    }
  }

  /** Read as the phone reads one from an environment. */
  function shown(s: Live): SliceTeam {
    const at = parseEnvPath(s.run.projectPath)!
    const team = readSlices(at, wrapSlices(s.run, s.held, at), new Map([[s.run.id, s.rev]]))!
    return mayBeHeld(team) && !s.held ? withoutCoordinator(team) : team
  }

  async function doTo(path: string, action: SliceAction, all: AllRuns, newId: () => string): Promise<SliceTeam | null> {
    ready()
    const seen = action.kind === 'start' ? action.run : action.team.run
    if (seen.projectPath !== path) throw new Error(REFUSED.workspace)
    if (action.kind === 'start') {
      const s: Live = { run: startingRun(seen, all, Date.now()), held: true, rev: Date.now() }
      runs.set(s.run.id, s)
      go(s)
      return shown(s)
    }
    const s = runs.get(seen.id)
    if (!s) throw new Error(SLICE_REFUSED.gone)
    const latest = shown(s)
    if (latest.held && (action.kind === 'pause' || action.kind === 'stop')) {
      if (s.engine) {
        if (action.kind === 'pause') s.engine.pause()
        else s.engine.stop('stopped')
      } else if (s.run.status === 'running' || s.run.status === 'waiting') {
        pauseRun(s.run, action.kind === 'pause' ? 'person' : 'stopped', Date.now())
        s.held = false
        save(s)
      }
      return null
    }
    if (latest.held && action.kind === 'act') {
      const message = sliceMessage(latest, action.team, action.action, `msg-${newId()}`, Date.now())
      act(s.run, message.payload.action, Date.now())
      save(s)
      s.engine?.poke()
      go(s)
      return null
    }
    s.run = restingRun(latest, action, Date.now())
    save(s)
    go(s)
    return shown(s)
  }

  return {
    act: doTo,
    list(where: string | EnvRemote): SliceTeam[] {
      ready()
      const here = (path: string) => (typeof where === 'string' ? path === where : path.startsWith(`env://${where.hostId}/${where.instance}/`))
      return [...runs.values()].map(shown).filter(({ run }) => here(run.projectPath)).sort((a, b) => b.run.updatedAt - a.run.updatedAt)
    },
  }
}
