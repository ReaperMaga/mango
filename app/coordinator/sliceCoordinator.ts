/**
 * Drives a run of slices inside its environment, with Mango closed: the coordinator of `coordinator.ts` for format 3. The
 * engine (`slices/engine.ts`) says what is done; this file owns the run on the disk there, saves it, takes what the person does,
 * and hands the engine its agents (`sliceTurns.ts`) and its disk (`sliceDisk.ts`).
 *
 * What holds:
 * - One coordinator per run (`claim`). Before every write the disk is asked whether the run is still ours: the owner file, and
 *   the revision saved last. When it is not, everything ends at once and nothing more is written, neither the run nor a chat.
 * - The envelope names the coordinator (`held`) from its first save to the one before its last, also while the run waits for
 *   the person. The last save is without it, so a status that is not so is never left behind.
 * - A save that fails is only a failed save: it is tried again until it works. A turn or a step never hears of it, except that
 *   `checkpoint` waits.
 * - What the person did (the inbox) is deleted there only once its effect is saved. A crash in between does it twice, which
 *   `act` refuses, and never loses it.
 * - The copy it saved last is never gone back behind (`<id>.tip`, `behind`).
 *
 * No Node APIs here, so that the browser preview runs it too (`preview.ts`). `main.ts` is the program.
 */

import type { DiskOps, DriveEnd, Driver, Engine, OpName, OpRequest } from '../slices/contract.ts'
import { Lost } from '../slices/contract.ts'
import { act, pauseRun, resumeRun } from '../slices/apply.ts'
import { drive } from '../slices/engine.ts'
import { isObject, touch } from '../slices/record.ts'
import { COORDINATOR, holdsSliceTip, isSliceEnvelope, openSliceEnvelope, sliceEnvelope, sliceTip } from '../slices/shared.ts'
import type { Attachment } from '../types/chat.ts'
import type { RunAction, SliceRun } from '../types/slices.ts'
import { validInboxFiles } from '../utils/runInbox.ts'
import { sliceTurns, type TurnOptions } from './sliceTurns.ts'
import { revisions, type SliceStore } from './store.ts'

export interface SliceCoordinatorOptions extends TurnOptions {
  runId: string
  /** The project's folder in the environment. */
  dir: string
  /** What stands for this environment in shared files (`@`, or `env://@`). */
  host: string
  store: SliceStore
  /** The disk (`sliceOperation` in the project's folder). */
  disk(request: OpRequest, signal?: AbortSignal): Promise<unknown>
  /** Ends whatever agents left at work on this run, also those of a coordinator that was killed. Only called while the run is ours. */
  endLeftBehind?(): Promise<void>
  /** Puts another driver around this one: the preview's simulated agents and disk. */
  around?(run: SliceRun, driver: Driver): Driver
  log(line: string): void
  now?(): number
  /** The engine's waits. */
  sleep?(ms: number, signal: AbortSignal): Promise<void>
  pollMs?: number
  aliveMs?: number
  /** The sign of life in the record while it is driven. */
  beatMs?: number
  /** A change is written this long after it, and at the latest that long after the first one. */
  saveMs?: { soon: number; latest: number }
  /** The longest wait before a refused save is tried again. */
  retryMs?: number
  /** How long a run waits here for the person. */
  idleMs?: number
  /** How long the disk's operations may take to end once driving is over, and all of it once the process has to end. */
  settleMs?: number
  leaveMs?: number
}

/** Exit code 0 after a truthful save, 1 when something went wrong, 2 when there was nothing to drive. */
export interface SliceCoordinatorEnd {
  code: number
  end: 'done' | 'waiting' | 'paused' | 'lost' | 'failed' | 'owned' | 'unreadable' | 'behind' | 'not-running'
}

export interface SliceCoordinatorHandle {
  /** Never rejects. */
  done: Promise<SliceCoordinatorEnd>
  /** SIGTERM: everything is cut off, the run is paused (`gone`) and saved. */
  terminate(): void
  /** Something nobody foresaw: as `terminate`, and it is logged. */
  fail(error: unknown): void
}

const DAY = 24 * 60 * 60_000
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e)) || 'Something went wrong.'
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
const napping = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) return resolve()
  const end = () => {
    clearTimeout(timer)
    signal.removeEventListener('abort', end)
    resolve()
  }
  const timer = setTimeout(end, ms)
  signal.addEventListener('abort', end)
})

/** Whether a saved run is one of slices, so that this coordinator drives it and not the one of the older runs. */
export function isSliceRun(store: SliceStore, runId: string): boolean {
  try { return isSliceEnvelope(JSON.parse(store.read('runs', runId)?.text ?? 'null')) } catch { return false }
}

export function startSliceCoordinator(options: SliceCoordinatorOptions): SliceCoordinatorHandle {
  const orders: Orders = { leave() {} }
  const done = Promise.resolve().then(() => coordinate(options, orders)).catch((e): SliceCoordinatorEnd => {
    options.log(`The coordinator failed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
    return { code: 1, end: 'failed' }
  })
  const leave = () => {
    if (orders.leaving) return
    orders.leaving = true
    orders.leave()
  }
  return {
    done,
    terminate() {
      if (!orders.leaving) options.log('Asked to end.')
      leave()
    },
    fail(error) {
      if (!orders.failed) options.log(`Something went wrong that nobody foresaw: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
      orders.failed = true
      leave()
    },
  }
}

/** What reaches the coordinator from outside the run. */
interface Orders { leaving?: true; failed?: true; leave(): void }

async function coordinate(options: SliceCoordinatorOptions, orders: Orders): Promise<SliceCoordinatorEnd> {
  const { store, runId, log } = options
  if (store.claim && !store.claim()) {
    log(`Another coordinator drives the run ${runId}: nothing to do.`)
    return { code: 2, end: 'owned' }
  }
  try {
    const opened = open(options)
    return 'end' in opened ? opened : await hold(options, orders, opened.run, opened.rev)
  } finally {
    store.release?.()
  }
}

/** The run as it is saved, when it is this coordinator's to drive. */
function open(options: SliceCoordinatorOptions): { run: SliceRun; rev: number } | SliceCoordinatorEnd {
  const { store, runId, log } = options
  const saved = store.read('runs', runId)
  let envelope: unknown = null
  try { envelope = JSON.parse(saved?.text ?? 'null') } catch { /* it cannot be read */ }
  const run = openSliceEnvelope(envelope)?.run
  if (!saved || !run || run.id !== runId) {
    log(`The run ${runId} cannot be read: nothing to drive.`)
    return { code: 2, end: 'unreadable' }
  }
  if (run.projectPath !== prefixOf(options) + folderOf(options)) {
    log(`The run ${runId} belongs to another folder: nothing to drive.`)
    return { code: 2, end: 'unreadable' }
  }
  const { driver } = envelope as { driver?: unknown }
  if (run.status === 'running' && typeof driver === 'string' && driver && driver !== COORDINATOR) {
    log(`Another computer drives the run ${runId}: nothing to do.`)
    return { code: 2, end: 'owned' }
  }
  const tip = store.readTip?.() ?? null
  return holdsSliceTip(run, tip) ? { run, rev: saved.rev } : behind(options, run, saved.rev, tip)
}

const prefixOf = ({ host }: SliceCoordinatorOptions) => host.startsWith('env://') ? host : `env://${host || '@'}`
const folderOf = ({ dir }: SliceCoordinatorOptions) => dir.replace(/\/+$/, '') || '/'

/**
 * An older copy was written over the one saved last. It is not driven: the newest checkpoint that holds the last save is put
 * back, paused, with the words of the person's that only the older one has. Without one the older copy stays, paused, and the
 * next start goes on from it.
 */
function behind(options: SliceCoordinatorOptions, stale: SliceRun, base: number, tip: string | null): SliceCoordinatorEnd {
  const { store, log } = options
  const now = options.now?.() ?? Date.now()
  let newer: SliceRun | undefined
  for (const text of store.checkpoints?.() ?? []) {
    try {
      const run = openSliceEnvelope(JSON.parse(text))?.run
      if (run && run.id === stale.id && run.projectPath === stale.projectPath && holdsSliceTip(run, tip)) { newer = run; break }
    } catch { /* passed over */ }
  }
  const run = newer ?? stale
  if (newer) {
    for (const note of stale.notes) {
      if (note.by !== 'person') continue
      const { id, text, slice, attachments } = note
      if (!run.notes.some(n => n.id === id)) act(run, { kind: 'say', id, text, slice, attachments }, now)
    }
  }
  pauseRun(run, 'gone', now)
  run.seq = Math.max(run.seq, stale.seq)
  touch(run, now)
  log(newer ? 'The copy handed over is older than the one saved last. That one is back, paused.' : 'The copy handed over is older than the one saved last, which is gone: paused.')
  const answer = store.put('runs', run.id, base, revisions(() => now)(base), sliceEnvelope(JSON.stringify(run), false), true)
  if (answer === 'ok') store.writeTip?.(sliceTip(run))
  return { code: 2, end: 'behind' }
}

async function hold(options: SliceCoordinatorOptions, orders: Orders, run: SliceRun, rev: number): Promise<SliceCoordinatorEnd> {
  const { store } = options
  const now = () => options.now?.() ?? Date.now()
  const log = (line: string) => options.log(line)
  const dir = folderOf(options)

  /** It is somebody else's. */
  let lost = false
  /** The last save is done: whatever comes back late changes nothing. */
  let closed = false
  let engine: Engine | null = null
  /** Why driving has to end. */
  let ending: 'pause' | 'stop' | 'leave' | undefined
  let wake = (): void => {}

  /* ---------- whose it is ---------- */

  const losers = new Set<() => void>()
  let nowLost = (): void => {}
  const lostIt = new Promise<'lost'>((resolve) => { nowLost = () => resolve('lost') })

  function lose(why: string): void {
    if (lost) return
    lost = true
    log(`${why} Nothing more is written here.`)
    clearTimeout(saveTimer)
    turns.close()
    // The engine hears it from whatever it waits for, and cuts off the rest.
    for (const reject of [...losers]) reject()
    nowLost()
    for (const w of waiters.splice(0)) w.reject(new Lost())
    wake()
  }

  /** Asked right before every write. */
  function ours(): boolean {
    if (lost || closed) return false
    if (store.owns?.() === false) lose('Another coordinator has the run now.')
    else {
      const there = store.rev('runs', run.id)
      if (there === null ? !store.read('runs', run.id) : there !== rev) lose(there === null ? 'The run was deleted.' : 'Somebody else saved the run.')
    }
    return !lost
  }

  /** The same work, except that it rejects as soon as the run is somebody else's. */
  function orLost<T>(work: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const end = () => reject(new Lost())
      losers.add(end)
      work.then(resolve, reject).finally(() => losers.delete(end))
      if (lost) end()
    })
  }

  /* ---------- saving ---------- */

  const nextRev = revisions(now)
  const waiters: { resolve(): void; reject(e: unknown): void }[] = []
  /** Files of the inbox whose effect is in the record, but not on the disk yet. */
  const applied: string[] = []
  const { soon, latest } = options.saveMs ?? { soon: 500, latest: 2000 }
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  /** When the first change was made that is not written yet. */
  let changedAt: number | null = null
  /** Refusals in a row. */
  let refusals = 0

  /** Writes the run now. False: it was refused and is tried again, or it is lost. `held` false: this is the last save. */
  function write(held = true): boolean {
    clearTimeout(saveTimer)
    saveTimer = undefined
    if (!ours()) return false
    const next = nextRev(rev)
    let answer: string
    try {
      answer = store.put('runs', run.id, rev, next, sliceEnvelope(JSON.stringify(run), held), held ? 'spaced' : true)
    } catch (e) { answer = messageOf(e) }
    if (answer === 'ok') {
      rev = next
      changedAt = null
      if (refusals) log('The run is saved again.')
      refusals = 0
      store.writeTip?.(sliceTip(run))
      for (const name of applied.splice(0)) store.dropMessage(name)
      for (const w of waiters.splice(0)) w.resolve()
      return true
    }
    if (answer === 'stale' || answer === 'gone') lose(answer === 'gone' ? 'The run was deleted.' : 'Somebody else saved the run.')
    else {
      if (!refusals++) log(`The run could not be saved, tried again: ${answer === 'busy' ? 'somebody holds its lock' : answer}`)
      changedAt ??= Date.now()
      saveTimer = setTimeout(() => write(), Math.min(250 * 2 ** Math.min(refusals, 10), options.retryMs ?? 5000))
    }
    return false
  }

  function save(): void {
    if (lost || closed) return
    const at = Date.now()
    changedAt ??= at
    // A refused save has its own time.
    if (refusals) return
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => write(), Math.max(0, Math.min(soon, changedAt + latest - at)))
  }

  function checkpoint(): Promise<void> {
    if (write()) return Promise.resolve()
    return lost || closed ? Promise.reject(new Lost()) : new Promise((resolve, reject) => { waiters.push({ resolve, reject }) })
  }

  /* ---------- the driver ---------- */

  const turns = sliceTurns({ run, prefix: prefixOf(options), store, ours, save, now, log }, options)
  /** Whatever still works in the copies. */
  const working = new Set<Promise<unknown>>()

  async function op<K extends OpName>(name: K, args: DiskOps[K]['args'], signal?: AbortSignal): Promise<DiskOps[K]['result']> {
    if (!ours()) throw new Lost()
    const began = Date.now()
    const work = options.disk({ op: name, run: run.id, ...args } as unknown as OpRequest, signal) as Promise<DiskOps[K]['result']>
    const what = `${name}${'place' in args ? ` ${args.place}` : ''}`
    const settled = work.then(
      result => log(`${what}: ${howItWent(result)}, ${Date.now() - began} ms`),
      e => log(`${what}: ${signal?.aborted ? 'cut off' : `refused: ${messageOf(e)}`}`),
    ).finally(() => working.delete(settled))
    working.add(settled)
    return await orLost(work)
  }

  async function picture(place: string, path: string): Promise<Attachment | null> {
    const found = await op('picture', { place, path })
    return ours() ? await store.savePicture(found) : null
  }

  const own: Driver = {
    turn: (job, signal) => orLost(ours() ? turns.turn(job, signal) : Promise.reject(new Lost())),
    steer: turns.steer,
    op, picture, save, checkpoint, now,
    sleep: (ms, signal) => orLost((options.sleep ?? napping)(ms, signal)),
    log,
  }
  const driver = options.around?.(run, own) ?? own

  /* ---------- the person ---------- */

  /** Files of the inbox that were read. One that could not be deleted is not done again. */
  const taken = new Set<string>()
  let heardAt = now()

  function takeInbox(): void {
    let did = false
    for (const { name, message } of store.messages()) {
      if (taken.has(name)) {
        if (!applied.includes(name)) store.dropMessage(name)
        continue
      }
      taken.add(name)
      heardAt = now()
      if (takeAction(message)) {
        applied.push(name)
        did = true
      } else store.dropMessage(name)
    }
    if (!did) return
    write()
    engine?.poke()
  }

  function takeAction(message: unknown): boolean {
    const action = actionOf(message, count => log(`${count} files of a message were left out: they are no attachments.`))
    if (!action) {
      log('A message was ignored: it is no action.')
      return false
    }
    try {
      const did = act(run, action, now())
      log(did ? `The person: ${action.kind}.` : 'An action does not fit any more.')
      return did
    } catch (e) {
      log(`An action could not be taken: ${messageOf(e)}`)
      return false
    }
  }

  function takeControl(): void {
    const word = store.takeControl()
    if (word !== 'pause' && word !== 'stop') return
    log(`Asked to ${word}.`)
    end(word)
  }

  /** Driving ends, by the person or because the process has to. */
  function end(why: 'pause' | 'stop' | 'leave'): void {
    if (ending === 'leave' || ending === why || (ending === 'stop' && why === 'pause')) return
    ending = why
    if (engine) tellEngine()
    else pauseRun(run, REASONS[why], now())
    wake()
  }
  function tellEngine(): void {
    if (ending === 'pause') engine?.pause()
    else if (ending) engine?.stop(ending === 'stop' ? 'stopped' : 'gone')
  }

  /** What came from outside since the last look. */
  function look(): void {
    if (!ours()) return
    takeInbox()
    if (!lost) takeControl()
  }

  /* ---------- driving ---------- */

  /** Whatever goes wrong in a timer. */
  const guarded = (work: () => void) => () => {
    try { work() } catch (e) {
      log(`Something went wrong that nobody foresaw: ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
      orders.failed = true
      end('leave')
    }
  }

  /** The process has to end, and what it waits for does not come. */
  let tooLate = false
  let giveUp = (): void => {}
  const givenUp = new Promise<'paused'>((resolve) => { giveUp = () => resolve('paused') })
  let deadline: ReturnType<typeof setTimeout> | undefined
  const leave = () => {
    end('leave')
    deadline ??= setTimeout(() => { tooLate = true; giveUp(); wake() }, options.leaveMs ?? 30_000)
  }

  async function driveOn(): Promise<DriveEnd> {
    engine = drive(run, driver)
    const beat = setInterval(guarded(() => { write() }), options.beatMs ?? 120_000)
    try { return await Promise.race([engine.done, givenUp, lostIt]) } finally {
      clearInterval(beat)
      engine = null
    }
  }

  /** Until the person did something that goes on, or a day has passed without a word. */
  async function waitForPerson(): Promise<void> {
    log('Waiting for the person.')
    heardAt = now()
    const over = () => lost || ending || run.status !== 'waiting' || now() - heardAt >= (options.idleMs ?? DAY)
    while (!over()) await new Promise<void>((resolve) => { wake = resolve })
    wake = () => {}
  }

  /** The last save, without a driver. It does not come to that when the person gives the run something to do meanwhile. */
  async function rest(): Promise<void> {
    // What still works in the copies must have ended before another coordinator may start.
    await Promise.race([Promise.all(working), pause(options.settleMs ?? 10_000)])
    if (run.status === 'done') await op('tidy', { keep: [] }).catch(() => {})
    for (let i = 0; i < 4 && !lost && !turns.saveAll(); i++) await pause(250)
    const goesOn = () => run.status === 'running' && !ending
    while (!lost && !goesOn()) {
      pauseRun(run, 'gone', now())
      if (write(false) || tooLate) return
      await pause(Math.min(500, options.retryMs ?? 500))
    }
  }

  let drove = false
  orders.leave = leave
  if (orders.leaving) leave()
  store.alive(true)
  const alive = setInterval(guarded(() => { if (!lost) store.alive(true) }), options.aliveMs ?? 30_000)
  const poll = setInterval(guarded(() => {
    look()
    if (!engine) wake()
  }), options.pollMs ?? 1000)
  try {
    await options.endLeftBehind?.().catch(e => log(`Agents left behind could not be ended: ${messageOf(e)}`))
    if (run.status === 'running' && (run.now || run.slices.some(s => s.now))) {
      log('The coordinator before this one was cut off: going on from what is there.')
      pauseRun(run, 'gone', now())
      if (!ending) resumeRun(run, now())
    }
    log(`The run ${run.id} in ${dir} is ${run.status}.`)
    for (;;) {
      look()
      if (lost) break
      if (run.status === 'running' && !ending) {
        write()
        drove = true
        log(`Driving ends: ${await driveOn()}.`)
      } else if (run.status === 'waiting' && !ending && drove && now() - heardAt < (options.idleMs ?? DAY)) await waitForPerson()
      else {
        await rest()
        if (lost || ending) break
        // Somebody who did something in the last moment is not left without an answer.
        if (run.status !== 'running' && !store.messages().some(m => !taken.has(m.name))) break
      }
    }
  } catch (e) {
    log(`The coordinator stumbled: ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
    orders.failed = true
    leave()
    await rest()
  } finally {
    clearTimeout(deadline)
    clearInterval(alive)
    clearInterval(poll)
    clearTimeout(saveTimer)
    if (lost) await Promise.race([Promise.all(working), pause(options.settleMs ?? 10_000)])
    closed = true
    turns.close()
    // A Pause or Stop that came too late is not for the next one.
    if (!lost) {
      await options.endLeftBehind?.().catch(() => {})
      store.takeControl()
      store.alive(false)
    }
  }
  if (lost) return { code: 0, end: 'lost' }
  log(`Ended: ${run.status}.`)
  if (orders.failed || tooLate) return { code: 1, end: 'failed' }
  if (!drove && !ending) return { code: 0, end: 'not-running' }
  return { code: 0, end: run.status === 'done' || run.status === 'waiting' ? run.status : 'paused' }
}

const REASONS = { pause: 'person', stop: 'stopped', leave: 'gone' } as const

/** In a word, for the log. Never what a command printed. */
function howItWent(result: unknown): string {
  if (!isObject(result)) return result === null ? 'nothing' : 'done'
  if (typeof result.how === 'string') return result.how
  if ('code' in result) return result.stopped ? `stopped (${String(result.stopped)})` : `exit ${String(result.code)}`
  return 'done'
}

/** The action in a message of the inbox (`ActionPayload`), which may be any JSON value. `act` reads the rest of it. */
export function actionOf(message: unknown, leftOut: (files: number) => void = () => {}): RunAction | null {
  if (!isObject(message) || !isObject(message.payload) || message.payload.kind !== 'slices') return null
  const { action } = message.payload
  if (!isObject(action) || typeof action.kind !== 'string') return null
  if ((action.kind !== 'say' && action.kind !== 'look') || action.attachments === undefined) return action as unknown as RunAction
  // Words count without a file that is none, too.
  const given = Array.isArray(action.attachments) ? action.attachments.slice(0, 40) : []
  const files = given.flatMap(f => validInboxFiles([f], true) ?? [])
  if (files.length < given.length) leftOut(given.length - files.length)
  return { ...action, attachments: files } as unknown as RunAction
}
