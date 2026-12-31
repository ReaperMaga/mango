/**
 * Drives a run: does the steps `nextSteps` gives, side by side where their lanes allow, until nothing goes on.
 *
 * It decides nothing itself. `next.ts` says what can happen, `apply.ts` changes the record, `prompts.ts` words the turns, and
 * the driver does what touches the world. So a driver that died is replaced by driving the same record again.
 *
 * What holds everywhere in here:
 * - The record may change between any two awaits (the person, another step). Nothing of it is kept over an await, and after
 *   each one a step asks `on(g)` whether it is still wanted. One that is not ends quietly.
 * - What already happened on the disk is written down even then: a copy that was made or removed, and a landing.
 * - Once driving is over (`over`), nothing writes to the record any more, however late it comes back.
 * - Git calls that change something run one at a time (`git`). Sealing, saving and landing are one entry of that queue.
 */

import type { CommandRun, Folder, Now, SliceRun } from '../types/slices.ts'
import {
  applyCommand, applyFolder, applyGathered, applyGiven, applyHandedOver, applyLanded, applyOpened, applyPicture, applyProven, applyRestored, applySealed, applySetup, applyTarget,
  applyTried, applyTrouble, applyTurn, applyUndone, begin, mark, pauseRun, settle, wishRest,
} from './apply.ts'
import {
  LAST, LIMITS, Lost, PLAN, laneOf, stepKey, undoPlace,
  type DiskOps, type DriveEnd, type Driver, type Engine, type Landed, type OpName, type Step, type TurnOutcome,
} from './contract.ts'
import { commandsDue, isCurrent, needsSetup, nextSteps, nobodyBuilds, wakeAt } from './next.ts'
import { handOver, turnFor } from './prompts.ts'
import { passed, sliceOf, waitingWords } from './record.ts'

/** How long steps may take to come back after a stop. */
const GRACE_MS = 5000
/** The same for a landing that has begun, and for a step that is cut off while the run goes on. */
const LONG_GRACE_MS = 30_000
/** The longest single wait. A computer that slept meanwhile notices the time within this. */
const NAP_MS = 60_000
/** The longest wait for the review rules: a run goes on without them. */
const RULES_MS = 10_000
/** Ends of the same step without a result, in a row: then it is trouble, and at twice as many the run is paused. */
const STUCK = 3

/** The disk refused an operation; its message is a sentence for the person. */
class Refused extends Error {}

/**
 * How far a step is, which decides what may cut it off.
 * `work`: anything. `turn`: not a pause. `landing`: nothing. `after`: its result is in the record, so it cannot be stale.
 */
type Phase = 'work' | 'turn' | 'landing' | 'after'

interface Going {
  step: Step
  abort: AbortController
  phase: Phase
  /** Something came of it, beside saying what it does. */
  changed: boolean
  /** Notes its turn had in the prompt or was offered, and the offers it has not answered yet. */
  offered: Set<string>
  offers: Promise<void>[]
  back: Promise<void>
  /** It did not come back after it was cut off, and is not waited for: its copy may be somebody else's by now. */
  left: boolean
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)) || 'Something went wrong.'

/** Starts at once. The record has to be `running` (`startRun`, `resumeRun`), and is the engine's to change until `done`. */
export function drive(run: SliceRun, driver: Driver): Engine {
  const going = new Map<string, Going>()
  /** By step and turn: ends without a result in a row. */
  const stuck = new Map<string, number>()
  let over = false
  let lost = false
  let pausing = false
  let stopping: 'stopped' | 'closed' | 'gone' | null = null

  /* ---------- waiting ---------- */

  let ring = (): void => {}
  let bell = new Promise<void>(resolve => { ring = resolve })
  const newBell = () => { bell = new Promise<void>(resolve => { ring = resolve }) }

  /** Resolves after `ms`, or when `first` does. A sleep that fails for another reason than `Lost` counts as over. */
  async function within(ms: number, first: Promise<unknown>): Promise<void> {
    const timer = new AbortController()
    const slept = Promise.resolve().then(() => driver.sleep(ms, timer.signal)).catch(noticeLost)
    try { await Promise.race([first, slept]) } finally { timer.abort() }
  }

  /** Until something happens, or until the time has come. */
  async function wait(until: number | null): Promise<void> {
    if (until === null) await bell
    else await within(Math.min(Math.max(until - driver.now(), 1000), NAP_MS), bell)
    newBell()
  }

  /* ---------- the record ---------- */

  function noticeLost(e: unknown): void {
    if (!(e instanceof Lost) || over) return
    lost = over = true
    for (const g of going.values()) g.abort.abort()
    ring()
  }

  /** The step is still wanted: asked after every await, before anything it brought is used. */
  const on = (g: Going): boolean => !over && !g.abort.signal.aborted && isCurrent(run, g.step)

  /** A result goes into the record, and is saved. */
  function put<T>(g: Going, change: (now: number) => T): T {
    const result = change(driver.now())
    g.changed = true
    driver.save()
    return result
  }

  function say(g: Going, what: Omit<Now, 'at'>): void {
    mark(run, g.step, what, driver.now())
    driver.save()
  }

  /** What is true on the disk now, wanted or not: without it a copy would be forgotten. */
  function putFolder(g: Going, place: string, folder: Folder | null): void {
    if (!over && !g.left) put(g, now => applyFolder(run, place, folder, now))
  }

  /* ---------- the disk ---------- */

  async function op<K extends OpName>(name: K, args: DiskOps[K]['args'], signal?: AbortSignal): Promise<DiskOps[K]['result']> {
    try { return await driver.op(name, args, signal) } catch (e) {
      throw e instanceof Lost ? e : new Refused(messageOf(e))
    }
  }

  let queue: Promise<unknown> = Promise.resolve()
  /** One at a time over all steps, in the order asked for. */
  function git<T>(work: () => Promise<T>): Promise<T> {
    const mine = queue.then(work)
    queue = mine.catch(() => {})
    return mine
  }

  /** A git call for a step that is still wanted when its time in the queue comes. Null: it is not. */
  const change = <K extends OpName>(g: Going, name: K, args: DiskOps[K]['args']): Promise<DiskOps[K]['result'] | null> =>
    git(async () => on(g) ? await op(name, args) : null)

  function branch(): string {
    if (!run.target) throw new Refused('It is not known yet where the slices land.')
    return run.target.branch
  }

  /** A copy of the project, also the one there is. Null: the step is not wanted any more. */
  async function openCopy(g: Going, place: string): Promise<Folder | null> {
    say(g, { doing: 'open' })
    const folder = await change(g, 'open', { place, branch: branch() })
    if (folder) putFolder(g, place, folder)
    return on(g) ? folder : null
  }

  async function closeCopy(g: Going, place: string): Promise<boolean> {
    if (await change(g, 'close', { place })) putFolder(g, place, null)
    return on(g)
  }

  /** In a trial, the check of something nobody has built yet has to fail: running it twice says nothing. */
  const maySecond = (g: Going, command: string): boolean =>
    g.step.kind !== 'try' || command === run.setup || run.project.some(p => p.command === command) || run.checks.some(c => c.command === command && (c.already || nobodyBuilds(run, c)))

  /** Runs a command. One that failed quickly runs once more, and passes when it passes then. */
  async function runCommand(g: Going, args: DiskOps['run']['args']): Promise<CommandRun | null> {
    const first = await op('run', args, g.abort.signal)
    if (!on(g)) return null
    if (passed(first) || first.stopped || first.ms >= LIMITS.againUnderMs || !maySecond(g, args.command)) return first
    const second = await op('run', args, g.abort.signal)
    if (!on(g)) return null
    return passed(second) ? { ...second, second: true } : first
  }

  /** Gets a copy ready. False: the step is not wanted any more. A command that failed is no reason to stop. */
  async function setUp(g: Going, place: string, commit: string | null, keep: boolean): Promise<boolean> {
    const command = run.setup
    if (!command) return on(g)
    say(g, { doing: 'setup', detail: command })
    const result = await runCommand(g, { place, commit, command, limitMs: LIMITS.setupMs, setup: true })
    if (!result) return false
    if (keep) put(g, now => applySetup(run, g.step, result, now))
    return on(g)
  }

  /** Runs what is due for the step, asking anew each time, for the plan may change meanwhile. False: not wanted any more. */
  async function runDue(g: Going, place: string, commit: string | null, each: (result: CommandRun) => void): Promise<boolean> {
    const ran = new Set<string>()
    for (;;) {
      const command = commandsDue(run, g.step).find(c => !ran.has(c))
      if (command === undefined) return true
      ran.add(command)
      say(g, { doing: 'command', detail: command })
      const result = await runCommand(g, { place, commit, command, limitMs: LIMITS.commandMs })
      if (!result) return false
      each(result)
      if (!on(g)) return false
    }
  }

  /** Seals the copy and lands it. The record is saved for real in between, and nothing happens between that and landing. */
  function land(g: Going, place: string, message: string, sealed?: (landing: { commit: string; onto: string }) => void): Promise<{ landed: Landed; commit: string } | null> {
    return git(async () => {
      if (!on(g)) return null
      say(g, { doing: 'land' })
      const landing = await op('seal', { place, branch: branch(), message })
      if (!on(g)) return null
      if (!landing) return { landed: { how: 'moved' }, commit: '' }
      sealed?.(landing)
      await driver.checkpoint()
      if (!on(g)) return null
      g.phase = 'landing'
      return { landed: await op('land', { branch: branch(), ...landing }), commit: landing.commit }
    })
  }

  /** After a landing that did not happen: what was asked for meanwhile counts again. */
  function backToWork(g: Going): void {
    g.phase = 'work'
    if (stopping || pausing) cut(g)
  }

  /**
   * What a reviewer leaves in a copy must neither land nor reach the builder. So the copy goes back before anybody else uses it,
   * also when the review was cut off, or ended with Mango (`Slice.restore`). False: the copy was not put back.
   */
  async function putBack(g: Going): Promise<boolean> {
    const commit = sliceOf(run, g.step.slice)?.restore
    if (!commit || over || g.left) return false
    await git(() => op('restore', { place: folderPlace(g.step), commit }))
    return true
  }

  /** It is as it was, wanted or not. */
  function putRestored(g: Going): void {
    const { slice } = g.step
    if (slice !== undefined && !over && !g.left) put(g, now => applyRestored(run, slice, now))
  }

  /* ---------- turns ---------- */

  /** Words that wait for the agent of this step. */
  const waiting = (step: Step) => step.kind === 'plan' || step.kind === 'build' ? waitingWords(run, step.slice) : []

  /** Hands new words to turns that are going on, each once. */
  function offerWords(): void {
    for (const g of going.values()) {
      if (g.phase !== 'turn' || !on(g)) continue
      for (const note of waiting(g.step)) {
        if (g.offered.has(note.id)) continue
        g.offered.add(note.id)
        g.offers.push(offer(g, note.id, handOver(note)))
      }
    }
  }

  async function offer(g: Going, note: string, text: string): Promise<void> {
    try {
      const taken = await driver.steer(g.step.slice ?? PLAN, text)
      if (taken && on(g)) put(g, now => applyHandedOver(run, note, now))
    } catch (e) {
      noticeLost(e)
    }
  }

  /** The person's review rules as they are this moment. No turn fails or waits long for want of them. */
  async function readRules(): Promise<string> {
    let text = ''
    let late = true
    // Whatever goes wrong with them ends in here.
    const read = op('rules', {}).then(r => { text = r.text }).catch((e) => {
      noticeLost(e)
      if (!(e instanceof Lost)) driver.log?.(`The review rules could not be read: ${messageOf(e)}`)
    }).then(() => { late = false })
    await within(RULES_MS, read)
    if (late && !over) driver.log?.('The review rules took too long to read.')
    return text
  }

  async function takeTurn(g: Going, folder: Folder): Promise<void> {
    const { step } = g
    const rules = step.kind === 'plan' ? '' : await readRules()
    if (!on(g)) return
    if (applyGiven(run, step, driver.now())) driver.save()
    let job = turnFor(run, step, folder, rules)
    g.offered = new Set(waiting(step).map(n => n.id))
    g.phase = 'turn'
    for (let attempt = 0; ; attempt++) {
      let outcome: TurnOutcome
      try { outcome = await driver.turn(job, g.abort.signal) } catch (e) {
        if (e instanceof Lost) throw e
        outcome = { status: 'error', text: '', error: messageOf(e) }
      }
      if (g.left) return
      // Words it was just given belong to this turn: their answer comes first.
      if (g.offers.length) await within(GRACE_MS, Promise.all(g.offers))
      // Before anything can come of the review, and also when nothing comes of it.
      const restored = step.kind === 'review' && await putBack(g)
      if (!on(g)) {
        if (restored) putRestored(g)
        return
      }
      const { repair, pictures } = put(g, now => applyTurn(run, step, outcome, attempt, now))
      if (repair === undefined || attempt >= LIMITS.repairs) {
        // Not before a repair: the reviewer goes back into the copy for it.
        if (restored) putRestored(g)
        g.phase = 'after'
        return await fetchPictures(g, pictures ?? [])
      }
      job = { ...job, fresh: false, attachments: [], prompt: repair }
    }
  }

  async function fetchPictures(g: Going, paths: string[]): Promise<void> {
    for (const path of paths) {
      const picture = await driver.picture(folderPlace(g.step), path).catch(e => {
        if (e instanceof Lost) throw e
        driver.log?.(`A picture could not be read: ${messageOf(e)}`)
        return null
      })
      if (over || g.abort.signal.aborted) return
      if (picture) put(g, now => applyPicture(run, g.step, picture, now))
    }
  }

  /* ---------- the steps ---------- */

  const folderPlace = (step: Step): string => step.kind === 'undo' ? undoPlace(step.slice ?? '') : step.slice ?? step.place ?? (step.kind === 'last' ? LAST : PLAN)

  async function findTarget(g: Going): Promise<void> {
    const target = await change(g, 'begin', { branch: g.step.kind === 'branch' ? run.settings.newBranch : null })
    if (target && on(g)) put(g, now => applyTarget(run, target, now))
  }

  async function plan(g: Going): Promise<void> {
    const folder = run.folders[PLAN] ?? await openCopy(g, PLAN)
    if (folder) await takeTurn(g, folder)
  }

  /** Always in a new copy: one left by a look that was cut off may lack what landed or was taken out since. */
  async function last(g: Going): Promise<void> {
    if (run.folders[LAST] && !(await closeCopy(g, LAST))) return
    const folder = await openCopy(g, LAST)
    if (!folder || !(await setUp(g, LAST, null, false))) return
    say(g, { doing: 'last' })
    await takeTurn(g, folder)
  }

  async function tryPlan(g: Going): Promise<void> {
    if (!(await closeCopy(g, PLAN)) || !(await openCopy(g, PLAN))) return
    if (!(await setUp(g, PLAN, null, true))) return
    if (!(await runDue(g, PLAN, null, r => put(g, now => applyCommand(run, g.step, r, now))))) return
    put(g, now => applyTried(run, g.step, now))
  }

  async function open(g: Going): Promise<void> {
    const place = folderPlace(g.step)
    if (!(await openCopy(g, place)) || !(await setUp(g, place, null, true))) return
    put(g, now => applyOpened(run, g.step, now))
  }

  async function agentStep(g: Going): Promise<void> {
    const place = folderPlace(g.step)
    const folder = run.folders[place]
    if (!folder) throw new Refused('Its copy of the project is gone.')
    const review = g.step.kind === 'review'
    // A review keeps `restore`: `begin` has set it for this one.
    if (await putBack(g) && !review) putRestored(g)
    // Whoever goes on after a crash has to know that a reviewer was in the copy.
    if (review && on(g)) await driver.checkpoint()
    if (on(g)) await takeTurn(g, folder)
  }

  /** Brings in what landed and runs what is not proven on exactly that content. True (`merge` only): it may land. */
  async function prove(g: Going): Promise<boolean> {
    const place = folderPlace(g.step)
    if (await putBack(g)) putRestored(g)
    const slice = sliceOf(run, g.step.slice)
    if (!slice || !on(g)) return false
    const gathered = await change(g, 'gather', { place, branch: branch(), message: slice.title })
    if (!gathered || !on(g)) return false
    const goOn = put(g, now => applyGathered(run, g.step, gathered, now))
    if (!goOn || gathered.how === 'conflict' || !on(g)) return false
    const commit = gathered.how === 'change' ? gathered.change.commit : gathered.commit
    if (needsSetup(gathered.brought) && !(await setUp(g, place, commit, true))) return false
    if (!(await runDue(g, place, commit, r => put(g, now => applyCommand(run, g.step, r, now))))) return false
    return put(g, now => applyProven(run, g.step, now)) && on(g)
  }

  async function check(g: Going): Promise<void> { await prove(g) }

  async function merge(g: Going): Promise<void> {
    // A crash may have come between landing and writing it down.
    const before = sliceOf(run, g.step.slice)?.landing
    if (before) {
      const landed = await git(async () => {
        if (!on(g)) return null
        g.phase = 'landing'
        return await op('land', { branch: branch(), ...before })
      })
      // One that did not land is settled too, before anything else: the person may have left the slice out meanwhile.
      if (landed) await putLanded(g, landed)
      return
    }
    if (!(await prove(g))) return
    const slice = sliceOf(run, g.step.slice)
    if (!slice) return
    const result = await land(g, folderPlace(g.step), slice.message || slice.title, landing => put(g, now => applySealed(run, g.step, landing, now)))
    if (result) await putLanded(g, result.landed)
  }

  /** A landing is written down whatever happened meanwhile; the target holds it. */
  async function putLanded(g: Going, landed: Landed): Promise<void> {
    if (over || (landed.how !== 'landed' && !on(g))) return
    put(g, now => applyLanded(run, g.step, landed, now))
    await driver.checkpoint()
  }

  async function undo(g: Going): Promise<void> {
    const place = folderPlace(g.step)
    if (!(await openCopy(g, place)) || !(await setUp(g, place, null, false))) return
    for (let round = 0; round <= LIMITS.moved; round++) {
      const slice = sliceOf(run, g.step.slice)
      const commit = slice?.landed?.commit
      if (!slice || !commit) throw new Refused('There is no commit to take out.')
      say(g, { doing: 'undo' })
      const reverted = await change(g, 'revert', { place, branch: branch(), commit })
      if (!reverted || !on(g)) return
      if (reverted.how === 'conflict') return put(g, now => applyUndone(run, g.step, { how: 'conflict', files: reverted.files }, now))
      // Nothing left to take out: a crash came after it had landed.
      if (reverted.how === 'empty') return await putUndone(g, reverted.commit)
      if (!sliceOf(run, g.step.slice)?.undo?.force) {
        const failed: CommandRun[] = []
        if (!(await runDue(g, place, reverted.change.commit, r => { if (!passed(r)) failed.push(r) }))) return
        if (failed.length) return put(g, now => applyUndone(run, g.step, { how: 'checks', failed }, now))
      }
      const subject = (sliceOf(run, g.step.slice)?.message || slice.title).split('\n')[0]
      const result = await land(g, place, `Revert "${subject}"\n\nThis takes out what commit ${commit} brought in.`)
      if (!result) return
      const { landed } = result
      if (landed.how === 'landed') return await putUndone(g, result.commit)
      backToWork(g)
      if (!on(g)) return
      if (landed.how === 'yours') return put(g, now => applyUndone(run, g.step, { how: 'yours', files: landed.files }, now))
    }
    throw new Refused('The branch kept moving while this was being taken out. Try again when nobody works on it.')
  }

  async function putUndone(g: Going, commit: string): Promise<void> {
    if (over) return
    put(g, now => applyUndone(run, g.step, { how: 'landed', commit }, now))
    await driver.checkpoint()
  }

  async function close(g: Going): Promise<void> { await closeCopy(g, folderPlace(g.step)) }

  const steps: Record<Step['kind'], (g: Going) => Promise<void>> = {
    start: findTarget, branch: findTarget, plan, try: tryPlan, open, build: agentStep, check, review: agentStep, merge, undo, last, close,
  }

  /* ---------- starting and ending steps ---------- */

  /** Its lane is free, and nobody is at its copy: a copy is not removed while an agent still ends its turn there. */
  const hasRoom = (step: Step): boolean => {
    const lane = laneOf(step.kind)
    return ![...going.values()].some(g => (lane !== 'agent' && laneOf(g.step.kind) === lane) || folderPlace(g.step) === folderPlace(step))
  }

  /** Asks again after each start: `begin` counts for what may start beside it. */
  function startSteps(): void {
    for (;;) {
      const step = nextSteps(run, driver.now()).find(s => !going.has(stepKey(s)) && hasRoom(s))
      if (!step) return
      const g: Going = { step, abort: new AbortController(), phase: 'work', changed: false, offered: new Set(), offers: [], back: Promise.resolve(), left: false }
      going.set(stepKey(step), g)
      begin(run, step, driver.now())
      driver.save()
      g.back = doStep(g)
    }
  }

  /** Never rejects. */
  async function doStep(g: Going): Promise<void> {
    let failed = false
    try {
      // The record is not changed further while the other steps are still being started.
      await Promise.resolve()
      await steps[g.step.kind](g)
    } catch (e) {
      failed = true
      noticeLost(e)
      if (!(e instanceof Refused) && !(e instanceof Lost)) driver.log?.(`The step ${g.step.kind} failed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
      if (g.phase === 'landing') backToWork(g)
      if (on(g)) trouble(g, messageOf(e))
    }
    if (g.left) return
    try { count(g, failed) } catch (e) { giveUp(e) }
    going.delete(stepKey(g.step))
    ring()
  }

  function trouble(g: Going, detail: string): void {
    try { put(g, now => applyTrouble(run, g.step, detail, now)) } catch (e) { giveUp(e) }
  }

  /** The same step again and again without anything coming of it (still due, or refused) must not go on for ever. */
  function count(g: Going, failed: boolean): void {
    const key = `${stepKey(g.step)} ${g.step.kind} ${g.step.turn}`
    if (over || g.abort.signal.aborted || (g.changed && !failed && !isCurrent(run, g.step))) return void stuck.delete(key)
    const n = (stuck.get(key) ?? 0) + 1
    stuck.set(key, n)
    if (n >= 2 * STUCK) giveUp(new Error(`The step ${g.step.kind} does not get anywhere.`))
    else if (n >= STUCK && on(g)) trouble(g, 'Mango could not get on with this.')
  }

  /** Something in Mango itself is wrong: the run is paused rather than left turning in circles. */
  let broken = false
  function giveUp(e: unknown): void {
    if (e instanceof Lost) return noticeLost(e)
    driver.log?.(`The run cannot go on: ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
    broken = true
    stopping ??= 'gone'
    cutOff()
    ring()
  }

  /** Ends a step. One that does not come back must not hold up its slice, a pause or the end of the run. */
  function cut(g: Going): void {
    if (g.abort.signal.aborted) return
    g.abort.abort()
    void within(LONG_GRACE_MS, g.back).then(() => {
      if (over || g.phase === 'landing' || going.get(stepKey(g.step)) !== g) return
      driver.log?.(`The step ${g.step.kind} did not end when it was cut off.`)
      g.left = true
      going.delete(stepKey(g.step))
      ring()
    })
  }

  /** Cuts off what a pause or a stop may cut off. */
  function cutOff(): void {
    for (const g of going.values()) {
      if (g.phase === 'landing' || (!stopping && g.phase !== 'work')) continue
      cut(g)
    }
  }

  /** What the record does not ask for any more is cut off. */
  function dropStale(): void {
    for (const g of going.values()) {
      if ((g.phase === 'work' || g.phase === 'turn') && !isCurrent(run, g.step)) cut(g)
    }
  }

  /* ---------- the run ---------- */

  async function rest(why: 'person' | 'stopped' | 'closed' | 'gone'): Promise<DriveEnd> {
    over = true
    pauseRun(run, why, driver.now())
    driver.save()
    await driver.checkpoint()
    return 'paused'
  }

  async function stopAll(why: 'stopped' | 'closed' | 'gone'): Promise<DriveEnd> {
    cutOff()
    const backOf = (some: Going[]) => Promise.all(some.map(g => g.back))
    if (going.size) await within(GRACE_MS, backOf([...going.values()]))
    const landing = [...going.values()].filter(g => g.phase === 'landing')
    if (landing.length && !lost) await within(LONG_GRACE_MS, backOf(landing))
    return lost ? 'lost' : await rest(why)
  }

  async function goOn(): Promise<DriveEnd> {
    // Copies a crash left behind that the record does not know. Nothing depends on it, so a refusal is only noted.
    if (run.target) {
      const keep = Object.keys(run.folders)
      git(() => op('tidy', { keep })).catch(e => e instanceof Lost ? noticeLost(e) : driver.log?.(`Old copies could not be removed: ${messageOf(e)}`))
    }
    for (;;) {
      if (lost) return 'lost'
      if (stopping) return await stopAll(stopping)
      dropStale()
      offerWords()
      if (!pausing) startSteps()
      if (going.size) {
        await wait(pausing ? null : wakeAt(run, driver.now()))
        continue
      }
      if (pausing) return await rest('person')
      const until = wakeAt(run, driver.now())
      if (until !== null) {
        await wait(until)
        continue
      }
      const end = run.status === 'running' ? settle(run, driver.now()) : run.status === 'draft' ? 'waiting' : run.status
      driver.save()
      await driver.checkpoint()
      // The person may have given it something to do while it was being saved.
      if (lost || (run.status as string) !== 'running') return lost ? 'lost' : end
    }
  }

  async function driveOn(): Promise<DriveEnd> {
    try {
      const end = await goOn()
      over = true
      return end
    } catch (e) {
      if (lost || e instanceof Lost) {
        noticeLost(e)
        return 'lost'
      }
      if (!broken) giveUp(e)
      try { return await stopAll(stopping ?? 'gone') } catch (again) {
        over = true
        driver.log?.(`The run could not be paused: ${messageOf(again)}`)
        return again instanceof Lost ? 'lost' : 'paused'
      }
    }
  }

  /** The person's word is in the record at once: Mango may be gone before the agents have ended. */
  function wish(why: 'person' | 'stopped'): void {
    wishRest(run, why, driver.now())
    driver.save()
  }

  return {
    done: driveOn(),
    pause() {
      if (over || pausing) return
      pausing = true
      wish('person')
      cutOff()
      ring()
    },
    stop(why = 'stopped') {
      if (over || stopping) return
      stopping = why
      if (why === 'stopped') wish(why)
      cutOff()
      ring()
    },
    poke() { ring() },
  }
}
