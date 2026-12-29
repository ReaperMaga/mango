/**
 * The coordinator in the browser preview (`pnpm dev`): the same logic (`coordinator.ts`) run in the page, against the
 * mock's environment folders (the `runs_remote_*` / `chats_remote_*` mocks keep them in localStorage, per environment)
 * with a simulated team (`utils/mockTeam.ts`). The `coordinator_*` mocks in `composables/useBackend.ts` call these,
 * so the store and the interface take the same paths as with a real environment.
 *
 * A run of slices goes to `sliceCoordinator.ts` instead, around whose chats stand the simulated agents and the simulated disk
 * of `slices/simulated.ts`.
 */

import type { AgentAdapter } from '../agents/types.ts'
import { mockChatImage } from '../composables/mockFiles'
import { mockJobOf, mockTeamReply } from '../utils/mockTeam.ts'
import { startCoordinator } from './coordinator.ts'
import { simulatedDriver, type SimulatedJob } from '../slices/simulated.ts'
import { isSliceRun, startSliceCoordinator } from './sliceCoordinator.ts'
import type { Kind, PutResult, SliceStore } from './store.ts'

const KEYS: Record<Kind, string> = { chats: 'mango.preview.envChats', runs: 'mango.preview.envRuns' }
type Entry = { at: number; data: string } | { gone: true }

function envStore(env: { hostId: string; instance: string }, runId: string, control: Map<string, string>, alive: Map<string, number>, inbox: Map<string, unknown[]>): SliceStore {
  const key = `${env.hostId}/${env.instance}`
  const all = (kind: Kind): Record<string, Record<string, Entry>> => {
    try { return JSON.parse(localStorage.getItem(KEYS[kind]) || 'null') ?? {} } catch { return {} }
  }
  const get = (kind: Kind, id: string) => all(kind)[key]?.[id]
  return {
    async saveScreenshot(dir, path) {
      const { mime, size } = await mockChatImage(path, dir)
      const id = crypto.randomUUID()
      return { id, path: `/home/agent/.local/share/mango/attachments/${id}/phase.png`, name: 'phase.png', kind: 'image', mime, size }
    },
    read(kind, id) {
      const e = get(kind, id)
      return e && !('gone' in e) ? { text: e.data, rev: e.at } : null
    },
    rev(kind, id) {
      const e = get(kind, id)
      return e && !('gone' in e) ? e.at : null
    },
    put(kind, id, base, rev, data): PutResult {
      const everything = all(kind)
      const there = (everything[key] ??= {})
      const e = there[id]
      if (e && 'gone' in e) return 'gone'
      if (e && e.at > base) return 'stale'
      there[id] = { at: rev, data }
      localStorage.setItem(KEYS[kind], JSON.stringify(everything))
      return 'ok'
    },
    alive(on) {
      if (on) alive.set(runId, Date.now())
      else alive.delete(runId)
    },
    takeControl() {
      const word = control.get(runId) ?? null
      control.delete(runId)
      return word
    },
    takeMessages() {
      const list = inbox.get(runId) ?? []
      inbox.delete(runId)
      return list
    },
    messages: () => (inbox.get(runId) ?? []).map(message => ({ name: (message as { id: string }).id, message })),
    dropMessage(name) {
      inbox.set(runId, (inbox.get(runId) ?? []).filter(m => (m as { id: string }).id !== name))
      return true
    },
    savePicture: async () => { throw new Error('The preview has no pictures of its own.') },
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** A simulated CLI: a few tool rows, then the reply the job asks for (as the preview's team chats do). */
function simulated(): AgentAdapter {
  return {
    id: 'claude',
    run(o) {
      let stopped = false
      let ended = false
      const end = (status: 'done' | 'stopped') => {
        if (ended) return
        ended = true
        o.emit({ type: 'turn-end', status })
      }
      void (async () => {
        o.emit({ type: 'session', sessionId: o.sessionId ?? `sim-${Math.random().toString(36).slice(2, 10)}` })
        o.onSteerReady?.()
        const job = mockJobOf(o.prompt)
        const rows = job === 'work' || job === 'build' || job === 'fix'
          ? [['read', 'src/app.ts'], ['edit', 'src/features/index.ts'], ['bash', 'pnpm test']]
          : job === 'repair' ? [] : [['search', 'src/**/*.ts'], ['read', 'src/app.ts']]
        for (const [i, [tool, target]] of rows.entries()) {
          if (stopped) return end('stopped')
          o.emit({ type: 'tool-start', id: `r${i}`, tool: tool as 'read', target: target! })
          await sleep(500 + Math.random() * 500)
          o.emit({ type: 'tool-end', id: `r${i}`, status: 'ok' })
        }
        if (stopped) return end('stopped')
        o.emit({ type: 'text', id: 'reply', text: mockTeamReply(o.prompt) ?? 'Done. This is a **mock reply** from Mango’s preview agent: nothing ran.' })
        o.emit({ type: 'usage', usage: { input: 30_000 + Math.round(Math.random() * 20_000), output: 900 + Math.round(Math.random() * 1500), costUsd: 0.1 } })
        end('done')
      })()
      return {
        respondApproval() {},
        interrupt() { stopped = true; setTimeout(() => end('stopped'), 50) },
        // Takes a message while it works, and says so in its reply.
        async steer() {
          if (ended || stopped) return false
          o.emit({ type: 'text', id: `steer-${Date.now()}`, text: 'Noted: I take that into account for the rest of this turn.' })
          return true
        },
      }
    },
  }
}

/** Shows what `slices/simulated.ts` has an agent say, in the time it gives it. `jobs`: by the copy it works in. */
function showing(jobs: Map<string, SimulatedJob>): AgentAdapter {
  return {
    id: 'claude',
    run(o) {
      const job = jobs.get(o.cwd)
      let ended = false
      const end = (status: 'done' | 'stopped') => {
        if (ended) return
        ended = true
        o.emit({ type: 'turn-end', status })
      }
      void (async () => {
        const kind = !job ? 'read' : job.who === 'plan' || job.who === 'last' || job.who.endsWith(':review') ? 'read' : 'build'
        const rows = kind === 'build' ? [['read', 'src/app.ts'], ['edit', 'src/main.ts'], ['bash', 'pnpm test']] as const : [['search', 'src/**/*.ts'], ['read', 'src/app.ts']] as const
        const each = (job?.ms ?? 1000) / (rows.length + 1)
        o.emit({ type: 'session', sessionId: o.sessionId ?? `sim-${Math.random().toString(36).slice(2, 10)}` })
        o.onSteerReady?.()
        for (const [i, [tool, target]] of rows.entries()) {
          if (ended) return
          o.emit({ type: 'tool-start', id: `r${i}`, tool, target })
          await sleep(each)
          if (ended) return
          o.emit({ type: 'tool-end', id: `r${i}`, status: 'ok' })
        }
        await sleep(each)
        if (ended) return
        o.emit({ type: 'text', id: 'reply', text: job?.reply ?? '' })
        end('done')
      })()
      return { respondApproval() {}, interrupt: () => end('stopped'), steer: async () => !ended }
    },
  }
}

interface Handle { done: Promise<unknown> }
const handles = new Map<string, Handle>()
const control = new Map<string, string>()
const alive = new Map<string, number>()
const inbox = new Map<string, unknown[]>()

/** `coordinator_start` in the preview: drives the run in the page, as the environment would. */
export function previewCoordinatorStart(args: { hostId: string; instance: string; dir: string; runId: string }) {
  if (handles.has(args.runId)) return
  const store = envStore(args, args.runId, control, alive, inbox)
  const log = (line: string) => console.info(`[coordinator in ${args.instance}] ${line}`)
  const keep = (handle: Handle) => {
    handles.set(args.runId, handle)
    void handle.done.finally(() => handles.delete(args.runId))
  }
  const nothing = () => async () => ({ async write() {}, async closeStdin() {}, async kill() {} })
  if (isSliceRun(store, args.runId)) {
    const jobs = new Map<string, SimulatedJob>()
    const agent = showing(jobs)
    return keep(startSliceCoordinator({
      runId: args.runId, dir: args.dir, host: '@', store, log,
      handoff: { v: 1, providers: {} },
      adapters: { claude: agent, codex: agent, opencode: agent },
      spawnFor: nothing,
      // Only asked to tidy up at the end: everything else is the simulated disk's.
      disk: async () => ({ closed: [] }),
      around: (run, driver) => simulatedDriver(run, {
        save: driver.save, checkpoint: driver.checkpoint,
        chat: {
          turn(job, signal) {
            jobs.set(job.folder.path, job as SimulatedJob)
            return driver.turn(job, signal)
          },
          steer: driver.steer,
        },
      }),
      chatSaveMs: 1500,
    }))
  }
  const sim = simulated()
  keep(startCoordinator({
    runId: args.runId, dir: args.dir, host: '@',
    workspace: async r => (await import('../utils/workerWorktrees.ts')).previewWorkspace(args.dir, r),
    store,
    handoff: { v: 1, providers: {} },
    adapters: { claude: sim, codex: sim, opencode: sim },
    push: async () => {},
    spawnFor: nothing,
    log,
    chatSaveMs: 1500,
  }))
}

/** `coordinator_control` in the preview. */
export function previewCoordinatorControl(args: { runId: string; command: 'pause' | 'stop' }) {
  control.set(args.runId, args.command)
}

/** `coordinator_message` in the preview: into the run's inbox, which its coordinator reads about every second. */
export function previewCoordinatorMessage(args: { runId: string; message: { id: string; text: string; goal?: boolean; steer?: boolean } }) {
  const list = inbox.get(args.runId) ?? []
  list.push({ ...args.message })
  inbox.set(args.runId, list)
}

/** `coordinator_alive` in the preview: it touched its `.alive` within 90 s (only while this page runs it). */
export function previewCoordinatorAlive(args: { runId: string }): boolean {
  return Date.now() - (alive.get(args.runId) ?? 0) < 90_000
}
