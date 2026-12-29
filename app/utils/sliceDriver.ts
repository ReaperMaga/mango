import type { Attachment } from '~/types/chat'
import type { Note, SliceRun } from '~/types/slices'
import {
  LAST, Lost, PLAN, type DiskOps, type Driver, type OpName, type OpRequest, type TurnJob, type TurnOutcome,
} from '../slices/contract.ts'
import { handOver } from '../slices/prompts.ts'
import { waitingWords } from '../slices/record.ts'

/**
 * What the engine needs of this window (`Driver` in `slices/contract.ts`): turns happen in ordinary chats, the disk is
 * `slice_op`. `stores/slices.ts` passes in the chats, the files and the calls.
 *
 * What holds: every way a turn or a call can hang ends when the signal fires, and a copy is only removed once no agent
 * process is left in it.
 */

/** How a turn in a chat went (`threads.runJob`). `text` can be cut at the front, `full` is everything it wrote. */
export interface ChatResult { status: 'done' | 'error' | 'stopped'; text: string; full?: string; error?: string }

export interface ChatTurn {
  attachments: Attachment[]
  /** A new conversation. */
  fresh: boolean
  /** Nobody is asked anything in Full auto: questions go back at once, a silent turn is ended. */
  unattended: boolean
  cancelled(): boolean
  onStart(): void
  onDispatch(): void
}

export interface Chats {
  /** The chat of a part, made or made anew when it is not there, with the job's name, agent and mode. */
  open(job: TurnJob): string
  busy(id: string): boolean
  /** Where it works. */
  folder(id: string): string
  /** It works in `path` from now on, in a new conversation. */
  move(id: string, path: string, branch: string): Promise<void>
  /** The standing instructions of its next turns. */
  instruct(id: string, system: string): void
  /** Shows words as the person's message, once. */
  show(id: string, note: Note): void
  run(id: string, prompt: string, turn: ChatTurn): Promise<ChatResult>
  /** Hands text to the turn going on; in the chat it reads as `note` when it is the person's. */
  steer(id: string, prompt: string, note?: Note): Promise<boolean>
  stop(id: string): void
  /** Ends the processes kept for chats that work in one of these folders, and waits for it. */
  release(folders: string[]): Promise<void>
  /** Folders the run's chats work in. */
  folders(): string[]
  /** The folder is gone: no chat works there any more. */
  forget(folder: string): void
}

export interface WindowDeps {
  chats: Chats
  /** This window still drives the run. */
  mine(): boolean
  call(id: string, request: OpRequest): Promise<unknown>
  cancel(id: string): void
  /** Runs `work`, which changes files in these folders, so that an unsaved edit is neither lost nor written over it. */
  around<T>(folders: string[], work: () => Promise<T>): Promise<T>
  /** The project's Git state changed. */
  refresh(): void
  keepPicture(name: string, data: string): Promise<Attachment>
  save(): void
  checkpoint(): Promise<void>
  now(): number
  sleep(ms: number, signal?: AbortSignal): Promise<void>
  log?(line: string): void
}

/** How often a busy chat is looked at again. */
const LOOK_MS = 400
/** An agent gets this long to end after a stop. */
const GRACE_MS = 10_000

const words = (e: unknown): string => (e instanceof Error ? e.message : String(e)) || 'Something went wrong.'
const STOPPED: TurnOutcome = { status: 'stopped', text: '' }

/** A pause that ends early when the signal fires. */
export const sleepFor = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((resolve) => {
  if (signal?.aborted) return resolve()
  const end = () => { clearTimeout(timer); signal?.removeEventListener('abort', end); resolve() }
  const timer = setTimeout(end, ms)
  signal?.addEventListener('abort', end)
})

/** The slice whose words a chat gets: a builder's own, the planner's for the whole run. Others get none. */
const wordsFor = (run: SliceRun, who: string): Note[] =>
  who === PLAN ? waitingWords(run) : who === LAST || who.includes(':') ? [] : waitingWords(run, who)

export function windowDriver(run: SliceRun, deps: WindowDeps): Driver {
  const { chats } = deps
  let calls = 0

  async function turn(job: TurnJob, signal: AbortSignal): Promise<TurnOutcome> {
    if (!deps.mine()) throw new Lost()
    let id: string
    try {
      id = chats.open(job)
      // The person may be talking to it, or a stopped turn still winds down.
      while (chats.busy(id)) {
        if (signal.aborted) return { ...STOPPED, notStarted: true }
        await deps.sleep(LOOK_MS, signal)
        id = chats.open(job)
      }
      if (chats.folder(id) !== job.folder.path) await chats.move(id, job.folder.path, job.folder.branch)
    } catch (e) {
      return { status: 'error', text: '', error: words(e), notStarted: true }
    }
    if (signal.aborted) return { ...STOPPED, notStarted: true }
    if (!deps.mine()) throw new Lost()
    chats.instruct(id, job.system)
    for (const note of wordsFor(run, job.who)) if (note.by === 'person') chats.show(id, note)

    let started = false
    let reached = false
    const stop = () => { if (started) chats.stop(id) }
    signal.addEventListener('abort', stop, { once: true })
    const over = new AbortController()
    try {
      const ended = chats.run(id, job.prompt, {
        attachments: job.attachments,
        fresh: job.fresh,
        unattended: job.mode === 'auto',
        cancelled: () => signal.aborted,
        onStart() { started = true },
        onDispatch() { reached = true },
      })
      const result = await Promise.race([ended, afterStop(signal, over.signal)])
      if (signal.aborted || !result) return { ...STOPPED, ...(reached ? {} : { notStarted: true }) }
      const text = result.full && result.text.startsWith('… ') ? result.full : result.text
      return {
        status: result.status, text,
        ...(result.status === 'error' ? { error: result.error || 'The agent stopped unexpectedly.' } : {}),
        ...(reached ? {} : { notStarted: true }),
      }
    } catch (e) {
      if (e instanceof Lost) throw e
      return { status: 'error', text: '', error: words(e), ...(reached ? {} : { notStarted: true }) }
    } finally {
      over.abort()
      signal.removeEventListener('abort', stop)
    }
  }

  /** Resolves a while after the signal, so that an agent that does not end holds nothing up. */
  async function afterStop(signal: AbortSignal, over: AbortSignal): Promise<null> {
    await new Promise<void>((resolve) => {
      if (signal.aborted) return resolve()
      signal.addEventListener('abort', () => resolve(), { once: true })
      over.addEventListener('abort', () => resolve(), { once: true })
    })
    if (!over.aborted) await deps.sleep(GRACE_MS, over)
    return null
  }

  async function steer(who: string, text: string): Promise<boolean> {
    const id = run.chats[who]
    if (!id) return false
    const note = wordsFor(run, who).find(n => handOver(n) === text)
    return await chats.steer(id, text, note?.by === 'person' ? note : undefined)
  }

  /** Whose files a call changes. */
  function touched(name: OpName, args: { place?: string }): string[] {
    if (name === 'begin' || name === 'land') return [run.projectPath]
    const copy = args.place && run.folders[args.place]?.path
    return copy && (name === 'gather' || name === 'revert' || name === 'restore' || name === 'run' || name === 'seal') ? [copy] : []
  }

  async function op<K extends OpName>(name: K, args: DiskOps[K]['args'], signal?: AbortSignal): Promise<DiskOps[K]['result']> {
    if (!deps.mine()) throw new Lost()
    if (signal?.aborted) throw new Error('It was stopped.')
    const id = `s-${deps.now().toString(36)}-${++calls}-${Math.random().toString(36).slice(2, 8)}`
    const cancel = () => deps.cancel(id)
    const work = () => {
      // Waiting for open files to be saved took a moment.
      if (!deps.mine()) throw new Lost()
      if (signal?.aborted) throw new Error('It was stopped.')
      signal?.addEventListener('abort', cancel, { once: true })
      return deps.call(id, { op: name, run: run.id, ...args } as OpRequest) as Promise<DiskOps[K]['result']>
    }
    const leaving = goingAway(name, args)
    try {
      if (leaving.length) await chats.release(leaving)
      const folders = touched(name, args as { place?: string })
      const result = folders.length ? await deps.around(folders, async () => work()) : await work()
      for (const folder of leaving) chats.forget(folder)
      return result
    } finally {
      signal?.removeEventListener('abort', cancel)
      // Also after a failure: it may have changed something before it failed.
      if (name === 'begin' || name === 'land') deps.refresh()
    }
  }

  /** Folders a call removes, as far as the run or its chats know them. */
  function goingAway(name: OpName, args: object): string[] {
    if (name === 'close') {
      const folder = run.folders[(args as DiskOps['close']['args']).place]?.path
      return folder ? [folder] : []
    }
    if (name !== 'tidy') return []
    const kept = new Set((args as DiskOps['tidy']['args']).keep.map(place => run.folders[place]?.path))
    return chats.folders().filter(folder => folder !== run.projectPath && !kept.has(folder))
  }

  return {
    turn,
    steer,
    op,
    async picture(place, path) {
      try {
        const { name, data } = await op('picture', { place, path })
        return await deps.keepPicture(name, data)
      } catch (e) {
        if (e instanceof Lost) throw e
        return null
      }
    },
    save: deps.save,
    checkpoint: deps.checkpoint,
    now: deps.now,
    sleep: deps.sleep,
    log: deps.log,
  }
}
