import { call } from '~/composables/useBackend'
import type { EnvRemote } from '~/types/ipc'
import type { Orchestration } from '~/types/orchestration'
import type { GraphLiveState } from '~/types/runGraph'
import type { SliceRun } from '~/types/slices'
import { envKey, envOf } from '~/utils/envShared'
import { normalizeOrchestration } from '~/utils/orchestration'
import {
  ENVIRONMENT, RUN_BEAT_MS, RUN_STALE_MS, copyDecision, drivenByEnvironment, drivenElsewhere, historyTip, holdsSliceTip, lostTo, needsFetch, nextSeen, putDecision,
  sharedRunView, sliceTip, unwrapRun, unwrapSlices, wrapRun, wrapSlices, type RunMeta, type Seen,
} from '~/utils/sharedRuns'

/**
 * Orchestrator runs of remote projects, kept inside their environment too (`runs_remote_*`), so every computer that
 * opens it sees them: the same design as the chats' mirror (`remoteChats.ts`). This computer's saved runs
 * (`orchestrations_save`) stay the working copy; what the store saves there for a remote project is sent here
 * (`noteRunsSaved`, debounced), and the environment is read when its projects are looked at (`syncRunsEnv`, with the
 * chats): only runs whose revision is newer than the one this computer last saw are fetched, and deleted ones dropped.
 *
 * Who may drive a run, across computers, is decided in `sharedRuns.ts` (read its header): in short, a run another
 * computer drives and was heard from within `RUN_STALE_MS` shows as running elsewhere and is left alone here; after
 * that it loads paused and Resume here takes it over; everything else is last writer wins by revision.
 *
 * What this window remembers (localStorage, beside the chats' state): the revisions seen and the newest event of the copy
 * at that revision (its tip, `sharedRuns.ts`), sends and deletes not done yet, where each run lives, and each copy's
 * driver and when its revision last moved. A copy here that lacks the tip is behind the environment's whatever its
 * revision says: it is fetched, and never sent. One window drives and saves a
 * run (the one that owns its project), so the entries written are that window's; others only read.
 *
 * Two kinds of runs live in the same folder there: those of `stores/orchestrator.ts` (`RemoteRunSource`) and the runs of
 * slices of `stores/slices.ts` (`RemoteSliceSource`). One listing serves both. Which kind a run is says its envelope, or who
 * knows its id; ids are never shared.
 */

const DEBOUNCE_MS = 3000
const MAX_WAIT_MS = 15000
const RETRY_MS = 30000
/** Reading runs stops for this look after so many failures in a row: the connection is gone, not one run too large for it. */
const FETCH_FAILURES = 3
const LS_KEY = 'mango.envRuns'
const ME_KEY = 'mango.computerId'

export interface RemoteRunSource {
  byId(id: string): Orchestration | null
  runs(): Orchestration[]
  /** This computer drives the run now. */
  drivenHere(id: string): boolean
  /** The run is handed to its environment's coordinator: the copy sent names it (`ENVIRONMENT`) as the driver. */
  handedToEnvironment?(id: string): boolean
  /**
   * Take these copies from the environment; `elsewhere`: another computer (or the environment's coordinator) drives it;
   * `driver`: who the copy names. Returns them as kept here.
   */
  adopt(items: { run: Orchestration; elsewhere: boolean; driver?: string | null }[]): Orchestration[]
  /** Another computer drives the run (or no longer does, or the bound passed). */
  setElsewhere(id: string, on: boolean): void
  /** Runs deleted in the environment. */
  drop(ids: string[]): void
  /** Another computer took over a run this one drives: stop driving it here. */
  lost(id: string): void
}

/** The runs of slices. One of a remote project is never driven here: its coordinator has it (`held`), or nobody. */
export interface RemoteSliceSource {
  /** The run as last read or changed here, never with something only shown on top of it. */
  byId(id: string): SliceRun | null
  /** The runs an environment should have (no draft in which nothing was written). */
  runs(): SliceRun[]
  /** It is being handed over: the copy sent names the coordinator as its driver. */
  handing(id: string): boolean
  /** Take this copy from the environment. `gone`: a coordinator had it and is not there any more. */
  adopt(run: SliceRun, how: { held: boolean; gone: boolean }): void
  /** The copy here is as new as the one there, and a coordinator has it, or does not (`gone`: any more, unasked). */
  setHeld(id: string, how: { held: boolean; gone: boolean }): void
  /** Runs deleted in the environment. */
  drop(ids: string[]): void
  /** Deleted here, but not there: another device made them go on, and their coordinator works. They are read again. */
  stay(ids: string[]): void
}

/** One mirrored run, of either kind, with what differs between them. */
interface Mirrored {
  projectPath: string
  json(): string
  driving: boolean
  handing: boolean
  wrap(json: string, driver: string | null, env: EnvRemote): string
  tip: string | undefined
  may(a: Omit<Parameters<typeof putDecision>[1], 'driving' | 'handing'>): ReturnType<typeof putDecision>
  /** Its copy there counts as driven by `driver` once it is written. */
  live(driver: string | null): boolean
  drop(): void
}

interface State {
  known: Record<string, number>
  put: string[]
  remove: Record<string, EnvRemote>
  where: Record<string, EnvRemote>
  meta: Record<string, RunMeta>
  seen: Record<string, Seen>
  /** The newest event of the copy at revision `known` (`historyTip`). */
  tip: Record<string, string>
}

let source: RemoteRunSource | null = null
let slices: RemoteSliceSource | null = null
let state: State = read()
/** Each run's envelope as the environment last got it from here or gave it (this session only). */
const sent = new Map<string, string>()
let timer: ReturnType<typeof setTimeout> | null = null
let firstChangeAt = 0
let flushing: Promise<void> | null = null
const syncing = new Map<string, Promise<void>>()
const reported = new Set<string>()
let beat: ReturnType<typeof setInterval> | null = null
// Display only. Null means the latest poll failed. Never participate in driver election.
const lastPoll = new Map<string, number | null>()
// Listing sightings govern ownership. Only a snapshot accepted by the
// store can advance the mirror's display clock.
const adopted = new Map<string, Seen & { key: string }>()

/** Sample on the view's clock. A silent coordinator can still own the run.
 * Reading this must never poll, allocate a computer id or refresh a sighting. */
export function runFreshness(o: Orchestration, now: number): Pick<GraphLiveState, 'freshness' | 'observedAt'> {
  const env = envOf(o.projectPath)
  if (!env || source?.drivenHere(o.id)) return { freshness: 'local', observedAt: null }
  const key = envKey(env)
  const snapshot = adopted.get(o.id)
  const observedAt = snapshot?.key === key && Number.isSafeInteger(snapshot.at) && snapshot.at >= 0 &&
    Number.isSafeInteger(now) && snapshot.at <= now ? snapshot.at : null
  const poll = lastPoll.get(key)
  if (poll === null) return { freshness: 'remote-stale', observedAt }
  if (!snapshot || observedAt === null) return { freshness: 'unknown', observedAt }
  const silent = (state.meta[o.id]?.running || o.status === 'running') && now - observedAt >= RUN_STALE_MS
  if (state.known[o.id] !== snapshot.rev || state.seen[o.id]?.rev !== snapshot.rev ||
    silent || poll !== undefined && now - poll >= RUN_STALE_MS)
    return { freshness: 'remote-stale', observedAt }
  return { freshness: poll === undefined || poll > now ? 'unknown' : 'remote-current', observedAt }
}

function read(): State {
  const empty: State = { known: {}, put: [], remove: {}, where: {}, meta: {}, seen: {}, tip: {} }
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(LS_KEY) || 'null')
    if (!raw || typeof raw !== 'object') return empty
    const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, never> : {})
    return {
      known: obj(raw.known),
      put: Array.isArray(raw.put) ? raw.put.filter((x: unknown) => typeof x === 'string') : [],
      remove: obj(raw.remove),
      where: obj(raw.where),
      meta: obj(raw.meta),
      seen: obj(raw.seen),
      tip: obj(raw.tip),
    }
  } catch {
    return empty
  }
}

function write() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)) } catch { /* storage unavailable */ }
}

/** This computer's id among those that open an environment (every window of it shares it). */
export function computerId(): string {
  try {
    let id = localStorage.getItem(ME_KEY)
    if (!id || !/^[a-z0-9]{8,40}$/.test(id)) {
      id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
      localStorage.setItem(ME_KEY, id)
    }
    return id
  } catch {
    return 'this-computer'
  }
}

function report(e: EnvRemote, what: string, err: unknown) {
  const key = `${envKey(e)} ${what}`
  if (reported.has(key)) return
  reported.add(key)
  console.warn(`Mango could not ${what} the Orchestrator runs kept in ${e.instance}:`, err)
}

/** The run with this id, of whichever kind it is. */
function mirrored(id: string): Mirrored | null {
  const o = source?.byId(id)
  if (o) {
    const driving = !!source?.drivenHere(id)
    const handing = !!source?.handedToEnvironment?.(id)
    return {
      projectPath: o.projectPath, json: () => JSON.stringify(o), driving, handing, wrap: wrapRun, tip: historyTip(o),
      may: a => putDecision(o, { ...a, driving, handing }), live: () => o.status === 'running', drop: () => source?.drop([id]),
    }
  }
  const run = slices?.byId(id)
  if (!run) return null
  const handing = !!slices?.handing(id)
  return {
    projectPath: run.projectPath, json: () => JSON.stringify(run), driving: false, handing,
    wrap: (json, driver, env) => wrapSlices(json, driver === ENVIRONMENT, env), tip: sliceTip(run),
    may: a => putDecision(run, { ...a, driving: false, handing }, holdsSliceTip), live: driver => driver === ENVIRONMENT, drop: () => slices?.drop([id]),
  }
}

/** Mirror the runs of slices too. */
export function attachRemoteSlices(s: RemoteSliceSource) {
  slices = s
  if (state.put.length || Object.keys(state.remove).length) schedule()
}

/** Start mirroring: what was left to send goes soon, and runs driven here keep their copy there alive. */
export function attachRemoteRuns(s: RemoteRunSource) {
  source = s
  if (state.put.length || Object.keys(state.remove).length) schedule()
  beat ??= setInterval(() => {
    let any = false
    for (const o of source?.runs() ?? []) {
      if (!envOf(o.projectPath) || !source?.drivenHere(o.id)) continue
      // The same record again, as a new revision: other computers see this one is still at it.
      sent.delete(o.id)
      if (!state.put.includes(o.id)) state.put.push(o.id)
      any = true
    }
    if (any) { write(); schedule() }
  }, RUN_BEAT_MS)
}

/** Runs the store just saved here (`changed`, with their JSON) or deleted: the remote projects' ones go to their environment. */
export function noteRunsSaved(changed: { id: string; projectPath: string }[], removed: string[]) {
  let any = false
  for (const r of changed) {
    const env = envOf(r.projectPath)
    if (!env) continue
    state.where[r.id] = env
    if (!state.put.includes(r.id)) state.put.push(r.id)
    any = true
  }
  for (const id of removed) {
    const env = state.where[id]
    if (!env) continue
    state.remove[id] = env
    adopted.delete(id)
    state.put = state.put.filter(x => x !== id)
    sent.delete(id)
    any = true
  }
  if (any) { write(); schedule() }
}

function schedule(wait?: number) {
  const now = Date.now()
  if (!timer) firstChangeAt = now
  else clearTimeout(timer)
  const delay = wait ?? Math.max(0, Math.min(DEBOUNCE_MS, firstChangeAt + MAX_WAIT_MS - now))
  timer = setTimeout(() => { timer = null; void flushRemoteRuns() }, delay)
}

let lastRev = 0
function nextRev(base: number) {
  lastRev = Math.max(Date.now(), base + 1, lastRev + 1)
  return lastRev
}

/** Send what is pending now: deletes first, then changed runs, one at a time. */
export function flushRemoteRuns(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null }
  if (flushing) return flushing
  flushing = (async () => {
    let failed = false
    const byEnv = new Map<string, { env: EnvRemote; ids: string[] }>()
    for (const [id, env] of Object.entries(state.remove)) {
      const key = envKey(env)
      if (!byEnv.has(key)) byEnv.set(key, { env, ids: [] })
      byEnv.get(key)!.ids.push(id)
    }
    const stale = new Map<string, EnvRemote>()
    for (const [key, { env, ids }] of byEnv) {
      try {
        const stay = await call('runs_remote_remove', { ...env, ids })
        for (const id of ids) { delete state.remove[id]; delete state.known[id]; delete state.where[id]; delete state.meta[id]; delete state.seen[id]; delete state.tip[id] }
        write()
        if (stay.length) {
          slices?.stay(stay)
          stale.set(key, env)
        }
      } catch (e) { failed = true; report(env, 'delete', e) }
    }
    const me = computerId()
    for (const id of [...state.put]) {
      const o = mirrored(id)
      const env = envOf(o?.projectPath)
      const done = () => { state.put = state.put.filter(x => x !== id); write() }
      if (!o || !env) { done(); continue }
      const { driving, handing } = o
      const driver = handing ? ENVIRONMENT : driving ? me : null
      const may = o.may({ meta: state.meta[id], tip: state.tip[id], me })
      if (may !== 'send') {
        // Only shown here (another computer or the coordinator drives it), or older than the copy there: never written
        // over it. The copy there is read again instead, and replaces this one.
        if (may === 'behind') console.warn(`Mango kept an older copy of the run ${id} from replacing the newer one in ${env.instance}.`)
        done()
        stale.set(envKey(env), env)
        continue
      }
      const json = o.json()
      const { tip } = o
      const data = o.wrap(json, driver, env)
      if (sent.get(id) === data) { done(); continue }
      const base = state.known[id] ?? 0
      const rev = nextRev(base)
      try {
        const answer = await call('runs_remote_put', { ...env, id, base, rev, data })
        const now = mirrored(id)
        if (now?.json() === json) done()
        if (answer === 'ok') {
          adopted.delete(id)
          state.known[id] = rev
          if (tip) state.tip[id] = tip
          else delete state.tip[id]
          state.meta[id] = { driver, running: (now ?? o).live(driver) }
          state.seen[id] = { rev, at: Date.now() }
          sent.set(id, data)
          write()
        } else if (answer === 'gone') {
          if (!driving) o.drop()
        } else {
          // Another computer saved it since (`stale`), or the environment's coordinator drives it now (`busy`): read that
          // copy (which may mean it took the run over).
          stale.set(envKey(env), env)
        }
      } catch (e) {
        failed = true
        report(env, 'save', e)
      }
    }
    for (const env of stale.values()) void syncRunsEnv(env)
    if (failed) schedule(RETRY_MS)
    else if (state.put.length) schedule()
  })().finally(() => { flushing = null })
  return flushing
}

/** Don't launch a CLI from an unacknowledged revision. An in-flight save may predate this checkpoint. */
export async function flushDriver(o: Orchestration | SliceRun, environment: boolean) {
  const env = envOf(o.projectPath)
  if (!env) return
  const driver = environment ? ENVIRONMENT : computerId()
  const wrap = (json: string) => (o.format === 3 ? wrapSlices(json, environment, env) : wrapRun(json, driver, env))
  const expected = wrap(JSON.stringify(o))
  if (flushing) await flushing
  if (sent.get(o.id) !== expected && state.put.includes(o.id)) await flushRemoteRuns()
  if (sent.get(o.id) === expected || sent.get(o.id) === wrap(JSON.stringify(o))) return
  await syncRunsEnv(env)
  throw new Error('Mango could not confirm this run in the environment (its copy there is newer, its coordinator is still running, or the environment could not be reached), and read it again. Check the run before resuming')
}

/** The connection to `hostId` is back: send what waits now. */
export function runsConnectionBack(hostId: string): Promise<void> {
  for (const key of [...reported]) if (key.startsWith(`${hostId}/`)) reported.delete(key)
  return flushRemoteRuns()
}

/** Bring a remote project's runs up to date with the environment, for the project at `projectPath` (none for a local one). */
export function syncRunsOf(projectPath: string): Promise<void> {
  const env = envOf(projectPath)
  return env ? syncRunsEnv(env) : Promise.resolve()
}

/** Whether the last look at the project's environment worked (a local project has none to look at). */
export function runsReadable(projectPath: string): boolean {
  const env = envOf(projectPath)
  return !env || lastPoll.get(envKey(env)) != null
}

/**
 * Read the runs an environment keeps: newer copies are fetched, deleted ones dropped, which runs are driven elsewhere
 * is worked out again (the bound may have passed), and what the environment lacks is sent. Calls for the same
 * environment share one run.
 */
export function syncRunsEnv(env: EnvRemote): Promise<void> {
  const key = envKey(env)
  const running = syncing.get(key)
  if (running) return running
  const run = (async () => {
    const s = source
    if (!s && !slices) return
    // A handoff can finish while the listing or fetch is in flight. Its earlier observation is obsolete.
    const before = { ...state.known }
    let list
    try {
      list = await call('runs_remote_list', env)
    } catch (e) {
      lastPoll.set(key, null)
      report(env, 'read', e)
      return
    }
    const me = computerId()
    const now = Date.now()
    const there = new Map(list.map(x => [x.id, x.rev]))
    const gone = new Set(list.filter(x => x.coordinatorGone).map(x => x.id))
    const drop: string[] = []
    const fetch: string[] = []
    for (const { id, rev } of list) {
      if (state.remove[id] || before[id] !== state.known[id]) continue
      const part = slices?.byId(id) ?? null
      const local = s?.byId(id) ?? null
      if (rev === null) {
        adopted.delete(id)
        if (part || local && !s!.drivenHere(id)) drop.push(id)
        delete state.known[id]; delete state.meta[id]; delete state.seen[id]; delete state.tip[id]
        continue
      }
      if ((s?.handedToEnvironment?.(id) || slices?.handing(id)) && rev === state.known[id]) continue
      state.where[id] = env
      state.seen[id] = nextSeen(state.seen[id], rev, now)
      if (part) {
        if (needsFetch(part, rev, state.known[id], state.tip[id], holdsSliceTip)) fetch.push(id)
        else {
          const had = drivenByEnvironment(state.meta[id])
          const held = had && !gone.has(id)
          // Its coordinator is gone for sure: from here on the copy there is nobody's.
          if (had && !held) state.meta[id] = { driver: null, running: false }
          slices!.setHeld(id, { held, gone: had && !held })
          // What was changed here while the copy there was a coordinator's (a hand-over that failed) can go now.
          const mine = slices!.byId(id)
          if (!held && mine && state.tip[id] !== sliceTip(mine) && !state.put.includes(id)) state.put.push(id)
        }
        continue
      }
      const elsewhere = drivenElsewhere(state.meta[id], state.seen[id], me, now, gone.has(id))
      if (!s || !local || needsFetch(local, rev, state.known[id], state.tip[id])) fetch.push(id)
      // Read the coordinator's last checkpoint once, even if it died without advancing the revision.
      else if (!elsewhere && drivenByEnvironment(state.meta[id]) && !s.drivenHere(id)) {
        if (local.status === 'running' || local.waiting || local.noteCode?.code === 'closed') fetch.push(id)
        else s.setElsewhere(id, false)
      }
      // After a restart the copy here was loaded paused: read again what the driving computer has.
      else if (elsewhere && local.status !== 'running') fetch.push(id)
      else if (!elsewhere && local.status === 'running' && !s.drivenHere(id)) {
        // The computer driving it went quiet past the bound: it is paused here, and Resume takes it over.
        // Not sent back: the copy there stays the other computer's until a Resume here takes the run over.
        const o = normalizeOrchestration(JSON.parse(JSON.stringify(local)))
        s.setElsewhere(id, false)
        for (const kept of o ? s.adopt([{ run: o, elsewhere: false }]) : []) sent.set(id, wrapRun(JSON.stringify(kept), null, env))
      } else s.setElsewhere(id, elsewhere)
    }
    if (drop.length) {
      state.put = state.put.filter(id => !drop.includes(id))
      for (const id of drop) sent.delete(id)
      const parts = new Set(drop.filter(id => slices?.byId(id)))
      if (parts.size) slices!.drop([...parts])
      if (drop.length > parts.size) s?.drop(drop.filter(id => !parts.has(id)))
    }
    let failed = false
    let failures = 0
    /** A run of slices as read there. False: it is none, or cannot be read. */
    const takeSlices = (text: string): boolean => {
      const shared = slices && unwrapSlices(text, env)
      if (!shared || !slices) return false
      const { id } = shared.run
      if (state.remove[id] || before[id] !== state.known[id]) return true
      const held = shared.held && !gone.has(id)
      const rev = there.get(id) ?? 0
      state.meta[id] = { driver: held ? ENVIRONMENT : null, running: held }
      state.known[id] = rev
      state.tip[id] = sliceTip(shared.run)
      if (copyDecision(slices.byId(id), shared.run, held) === 'keep') {
        slices.setHeld(id, { held: false, gone: shared.held })
        sent.delete(id)
        if (!state.put.includes(id)) state.put.push(id)
        return true
      }
      sent.set(id, wrapSlices(JSON.stringify(shared.run), shared.held, env))
      state.put = state.put.filter(x => x !== id)
      slices.adopt(shared.run, { held, gone: shared.held && !held })
      return true
    }
    // One at a time, the newest first: a record can be several MB, and one that does not make it over a slow connection
    // must not keep the others away.
    fetch.sort((a, b) => (there.get(b) ?? 0) - (there.get(a) ?? 0))
    for (const wanted of fetch) {
      let texts: string[]
      try {
        texts = await call('runs_remote_fetch', { ...env, ids: [wanted] })
        failures = 0
      } catch (e) {
        failed = true
        report(env, 'read', e)
        if (++failures >= FETCH_FAILURES) break
        continue
      }
      const incoming: { run: Orchestration; elsewhere: boolean; driver: string | null }[] = []
      const pending = new Set([wanted])
      for (const text of texts) {
        const shared = unwrapRun(text, env)
        if (!shared) {
          if (takeSlices(text)) pending.delete(wanted)
          continue
        }
        // Without its store the run is read again later.
        if (!s) continue
        const id = shared.raw.id as string
        if (state.remove[id] || before[id] !== state.known[id]) continue
        state.meta[id] = { driver: shared.driver, running: shared.raw.status === 'running' }
        if (s.drivenHere(id)) {
          pending.delete(id)
          // Driven here: this copy wins and is sent again, unless another computer has taken the run over since.
          if (lostTo(shared, me)) {
            s.lost(id)
            continue
          }
          state.known[id] = Math.max(there.get(id) ?? 0, state.known[id] ?? 0)
          sent.delete(id)
          if (!state.put.includes(id)) state.put.push(id)
          continue
        }
        const elsewhere = drivenElsewhere(state.meta[id], state.seen[id], me, now, gone.has(id))
        const o = sharedRunView(shared, elsewhere)
        if (o) incoming.push({ run: o, elsewhere, driver: shared.driver })
      }
      for (const o of s?.adopt(incoming) ?? []) {
        const at = state.where[o.id]
        if (at) sent.set(o.id, wrapRun(JSON.stringify(o), null, at))
        const rev = there.get(o.id) ?? 0
        state.known[o.id] = rev
        if (pending.delete(o.id)) {
          const previous = adopted.get(o.id)
          adopted.set(o.id, { key, ...nextSeen(previous?.key === key ? previous : undefined, rev, now) })
        }
        const tip = historyTip(o)
        if (tip) state.tip[o.id] = tip
        else delete state.tip[o.id]
        state.put = state.put.filter(id => id !== o.id)
      }
      if (pending.size) failed = true
    }
    lastPoll.set(key, failed ? null : now)
    // What the environment lacks: runs made here (or before this mirror existed).
    for (const o of [...s?.runs() ?? [], ...slices?.runs() ?? []]) {
      const at = envOf(o.projectPath)
      if (!at || envKey(at) !== key || state.remove[o.id] || there.has(o.id) || before[o.id] !== state.known[o.id]) continue
      state.where[o.id] = at
      if (o.format === 3) {
        delete state.meta[o.id]
        if (!slices!.handing(o.id)) slices!.setHeld(o.id, { held: false, gone: true })
      }
      adopted.delete(o.id)
      delete state.known[o.id]
      delete state.tip[o.id]
      sent.delete(o.id)
      if (!state.put.includes(o.id)) state.put.push(o.id)
    }
    write()
    if (state.put.length || Object.keys(state.remove).length) schedule()
  })().finally(() => { syncing.delete(key) })
  syncing.set(key, run)
  return run
}
