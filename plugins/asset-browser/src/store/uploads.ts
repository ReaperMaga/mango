/**
 * Files on their way into a collection: small ones many in a request where the place takes that, three requests at a time, and a large
 * one beside them, going on while the person does something else.
 */

import { shallowRef, type ShallowRef } from 'vue'
import type { Entry, Exists } from '../model.ts'
import { numbered } from '../data/paths.ts'
import { cancelled } from '../data/shape.ts'
import { SourceError, type AssetSource, type BatchDone, type UploadFile } from '../data/source.ts'
import { META, ownerName } from './companions.ts'
import type { Contents } from './contents.ts'
import { words } from './words.ts'

export interface UploadItem {
  readonly id: number
  readonly key: string
  readonly name: string
  /** The folder it goes to, from the top: `Props/Crates`, or empty. */
  readonly folder: string
  readonly size: number
  readonly state: 'waiting' | 'going' | 'done' | 'failed'
  readonly sent: number
  /** Why it failed. */
  readonly error: string | null
  /** Once it is there. */
  readonly entry: string | null
}

/** The size of what was cancelled counts nowhere. */
export interface UploadsState {
  readonly items: readonly UploadItem[]
  readonly active: boolean
  readonly waiting: number
  readonly going: number
  readonly done: number
  readonly failed: number
  /** Bytes, of all that are here. */
  readonly sent: number
  readonly total: number
  /** Bytes a second, of the last few seconds. */
  readonly speed: number
}

export type OnTaken = 'replace' | 'number' | 'skip'
/** The files whose names are taken, as they are there now. Null: nothing is added at all. */
export type AskTaken = (taken: { file: UploadFile; entry: Entry }[], of: number) => Promise<OnTaken | null>

export interface UploadsOptions {
  sourceOf(key: string): AssetSource | null
  load(key: string): Promise<Contents>
  contentsOf(key: string): Contents | null
  apply(key: string, entries: readonly Entry[]): void
  small?: number
  large?: number
  /** What counts as large, from 8 MiB on. */
  largeFrom?: number
  tickMs?: number
}

interface Job {
  item: UploadItem
  file: UploadFile
  parent: string | null
  exists: Exists
  /** Its `.meta`: it goes right after it, under the name the file got there. */
  meta: UploadFile | null
  metaExists: Exists
  /** The file is there, even if its `.meta` is not yet. */
  landed: Entry | null
  /** A folder's `.meta`: nobody is told of it unless it fails. */
  quiet: boolean
  /** A request with others failed: it goes by itself now. */
  alone: boolean
  abort: AbortController | null
  sent: number
}

const EMPTY: UploadsState = { items: [], active: false, waiting: 0, going: 0, done: 0, failed: 0, sent: 0, total: 0, speed: 0 }
const SPEED_MS = 3000
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export interface Uploads {
  readonly state: Readonly<ShallowRef<UploadsState>>
  /**
   * Adds files to a folder (null: the top); the folders that come along are made first. `ask` is called at most once, before anything
   * is sent. Rejects when nothing could be begun; answers how many were. A `.meta` that comes with its file or folder belongs to it: it
   * is not counted or asked about, gets the same number, and one that is there already stays when its file is replaced.
   */
  add(key: string, parent: string | null, files: readonly UploadFile[], ask: AskTaken): Promise<number>
  cancel(id: number): void
  cancelAll(): void
  /** One that failed, or all of them. */
  retry(id?: number): void
  /** Takes those that are done or failed off the list. */
  clear(): void
  dispose(): void
}

export function createUploads(options: UploadsOptions): Uploads {
  const room = { small: options.small ?? 3, large: options.large ?? 1 }
  const largeFrom = options.largeFrom ?? 8 * 1024 * 1024
  const tickMs = options.tickMs ?? 100
  const state = shallowRef(EMPTY)
  const jobs = new Map<number, Job>()
  const going = { small: 0, large: 0 }
  const arrived = new Map<string, Entry[]>()
  let next = 1
  /** Those that wait, in order; one that was cancelled is passed over. */
  const queues = { small: [] as Job[], large: [] as Job[] }
  let timer: ReturnType<typeof setTimeout> | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  /** What was sent when, for the speed. */
  let samples: { at: number; bytes: number }[] = []
  let moved = 0

  /* All that happens shows in one go, a few times a second. */
  function touch() { timer ??= setTimeout(show, tickMs) }

  function show() {
    clearTimeout(timer)
    clearTimeout(idle)
    timer = undefined
    for (const [key, entries] of arrived) options.apply(key, entries)
    arrived.clear()
    const count = { waiting: 0, going: 0, done: 0, failed: 0 }
    let sent = 0
    let total = 0
    let quiet = 0
    const items: UploadItem[] = []
    for (const job of jobs.values()) {
      if (job.quiet && job.item.state !== 'failed') {
        if (job.item.state !== 'done') quiet++
        continue
      }
      if (job.item.sent !== job.sent) job.item = { ...job.item, sent: job.sent }
      count[job.item.state]++
      sent += job.sent
      total += job.item.size
      items.push(job.item)
    }
    const active = count.waiting + count.going + quiet > 0
    const now = Date.now()
    if (!active) samples = []
    else {
      samples.push({ at: now, bytes: moved })
      while (samples.length > 2 && samples[0]!.at < now - SPEED_MS) samples.shift()
    }
    const first = samples[0]
    const speed = first && now > first.at ? Math.max(0, moved - first.bytes) / ((now - first.at) / 1000) : 0
    state.value = { items, active, ...count, sent, total, speed }
    // Without news the speed still has to fall.
    if (active) idle = setTimeout(show, 1000)
  }

  const set = (job: Job, to: Partial<UploadItem>) => {
    job.item = { ...job.item, ...to }
    touch()
  }

  const sizeOf = (job: Job) => (job.file.size > largeFrom && !job.file.inTurn ? 'large' : 'small')

  function pump() {
    for (const size of ['small', 'large'] as const) {
      while (going[size] < room[size] && queues[size].length) {
        const job = queues[size].shift()!
        if (!waits(job)) continue
        const batch = size === 'small' ? withOthers(job) : [job]
        if (batch.length > 1) void sendMany(batch)
        else void send(job, size)
      }
    }
  }

  const waits = (job: Job) => job.item.state === 'waiting' && jobs.get(job.item.id) === job
  const partsOf = (job: Job) => (job.meta ? 2 : 1)

  /** The job and those behind it that go in the same request. */
  function withOthers(first: Job): Job[] {
    const batch = [first]
    const source = options.sourceOf(first.item.key)
    const most = source?.uploadMany && source.batch
    const fits = (job: Job) => !job.alone && !job.landed && job.item.key === first.item.key
    if (!most || !fits(first)) return batch
    let files = partsOf(first)
    let bytes = first.item.size
    for (const queue = queues.small; queue.length;) {
      const job = queue[0]!
      if (waits(job)) {
        if (!fits(job) || files + partsOf(job) > most.files || bytes + job.item.size > most.bytes) break
        files += partsOf(job)
        bytes += job.item.size
        batch.push(job)
      }
      queue.shift()
    }
    return batch
  }

  function release(job: Job) {
    job.file.release?.()
    job.meta?.release?.()
  }

  const idOf = (key: string) => key.slice(key.indexOf(':') + 1)

  function arrive(key: string, entry: Entry) {
    const there = arrived.get(key)
    if (there) there.push(entry)
    else arrived.set(key, [entry])
  }

  function landed(job: Job, entry: Entry) {
    moved += Math.max(0, job.item.size - job.sent)
    job.sent = job.item.size
    set(job, { state: 'done', entry: entry.id })
  }

  function fail(job: Job, e: unknown) {
    job.sent = 0
    set(job, { state: 'failed', error: messageOf(e) })
    // No room there, or no longer allowed: the others would only find out one by one.
    if (e instanceof SourceError && (e.kind === 'full' || e.kind === 'refused')) {
      for (const other of jobs.values()) if (other.item.state === 'waiting' && other.item.key === job.item.key) set(other, { state: 'failed', error: messageOf(e) })
    }
  }

  const metaError = (e: unknown) => new SourceError(e instanceof SourceError ? e.kind : 'unknown', words.metaFailed(messageOf(e)))

  /** Many small ones in one request. It is given up once every one of them was cancelled. */
  async function sendMany(batch: Job[]) {
    going.small++
    const { key } = batch[0]!.item
    const all = new AbortController()
    let left = batch.length
    for (const job of batch) {
      job.abort = new AbortController()
      job.abort.signal.addEventListener('abort', () => { if (!--left) all.abort(cancelled()) })
      set(job, { state: 'going', error: null })
    }
    /** They count as sent one after another, as they are in the request. */
    let at = 0
    let before = 0
    const progress = (done: number) => {
      for (; at < batch.length; at++) {
        const job = batch[at]!
        const sent = Math.min(job.item.size, Math.max(0, done - before))
        moved += Math.max(0, sent - job.sent)
        if (jobs.has(job.item.id)) job.sent = sent
        if (sent < job.item.size) break
        before += job.item.size
      }
      touch()
    }
    try {
      const source = options.sourceOf(key)
      if (!source?.uploadMany) throw new SourceError('offline', words.noPlace)
      const files = batch.map(({ parent, file, exists, meta, metaExists }) => ({ parent, file, exists, meta: meta && { file: meta, ending: META, exists: metaExists } }))
      const done = await source.uploadMany(idOf(key), files, { signal: all.signal, progress })
      batch.forEach((job, i) => settle(job, done[i]!))
    } catch (e) {
      // It may be one of them, or that the place does not take many after all.
      const alone = !(e instanceof SourceError) || e.kind === 'invalid' || e.kind === 'unknown' || e.kind === 'gone'
      for (const job of batch) {
        if (job.abort!.signal.aborted) continue
        if (!alone) fail(job, e)
        else {
          job.alone = true
          job.sent = 0
          set(job, { state: 'waiting' })
        }
      }
      if (alone) queues.small.unshift(...batch.filter(waits))
    } finally {
      going.small--
      for (const job of batch) {
        job.abort = null
        // Those that go by themselves now still need theirs.
        if (!waits(job)) release(job)
      }
      pump()
    }
  }

  function settle(job: Job, done: BatchDone | SourceError) {
    const { key } = job.item
    // One that was cancelled too late is there all the same, and shows.
    const gone = job.abort!.signal.aborted
    if (done instanceof SourceError) return gone ? undefined : fail(job, done)
    arrive(key, done.entry)
    if (done.meta && !(done.meta instanceof SourceError)) arrive(key, done.meta)
    if (gone) return touch()
    job.landed = done.entry
    // One is there already, and stays.
    if (done.meta instanceof SourceError && done.meta.kind !== 'exists') fail(job, metaError(done.meta))
    else landed(job, done.entry)
  }

  async function send(job: Job, size: 'small' | 'large') {
    going[size]++
    const abort = job.abort = new AbortController()
    set(job, { state: 'going', error: null })
    try {
      const { key } = job.item
      const source = options.sourceOf(key)
      if (!source) throw new SourceError('offline', words.noPlace)
      const id = idOf(key)
      job.landed ??= await source.upload(id, job.parent, job.file, job.exists, {
        signal: abort.signal,
        progress(done) {
          if (abort.signal.aborted) return
          moved += Math.max(0, done - job.sent)
          job.sent = done
          touch()
        },
      })
      arrive(key, job.landed)
      if (job.meta) {
        // Even when it is cancelled now: the file is there, and must not be without it.
        try {
          arrive(key, await source.upload(id, job.landed.parent, { ...job.meta, name: job.landed.name + META }, job.metaExists))
        } catch (e) {
          // One is there already, and stays.
          if (!(e instanceof SourceError) || e.kind !== 'exists') throw metaError(e)
        }
      }
      landed(job, job.landed)
    } catch (e) {
      if (!abort.signal.aborted) fail(job, e)
    } finally {
      going[size]--
      job.abort = null
      release(job)
      pump()
    }
  }

  async function add(key: string, parent: string | null, files: readonly UploadFile[], ask: AskTaken): Promise<number> {
    if (!files.length) return 0
    const contents = await options.load(key)
    const source = options.sourceOf(key)
    if (!source) throw new SourceError('offline', words.noPlace)

    /** Which folders are there already, by the path as it came, in lower case. Undefined: to be made. */
    const folders = new Map<string, string | null>([['', parent]])
    const missing = new Map<string, string>()
    for (const { folder } of files) {
      let at: string | null = parent
      let path = ''
      let there = true
      for (const name of folder.split('/').filter(Boolean)) {
        path = path ? `${path}/${name}` : name
        const lower = path.toLowerCase()
        const known = folders.get(lower)
        if (known !== undefined) { at = known; continue }
        const e: Entry | null = there && !missing.has(lower) ? contents.named(at, name) : null
        if (e?.kind === 'folder') folders.set(lower, at = e.id)
        else {
          there = false
          missing.set(lower, path)
        }
      }
    }

    const pathOf = (f: UploadFile) => f.folder.split('/').filter(Boolean).join('/').toLowerCase()
    const { metaOf, folderMetas, rest } = sortMetas(files, pathOf)
    const taken: { file: UploadFile; entry: Entry }[] = []
    const plans = new Map<UploadFile, Plan>()
    const seen = new Set<string>()
    for (const file of rest) {
      const path = pathOf(file)
      const full = `${path}/${file.name.toLowerCase()}`
      const folder = folders.get(path)
      const meta = metaOf.get(file) ?? null
      // A number, too, when someone else adds the name meanwhile: nothing is lost then.
      const plan: Plan = { file, meta, exists: 'number', metaExists: 'refuse', there: null, only: false }
      if (folder !== undefined && !seen.has(full)) {
        const entry = contents.named(folder, file.name)
        const left = !entry && meta ? contents.named(folder, meta.name) : null
        if (entry?.kind === 'file') plan.there = entry
        // Only a `.meta` was left there, of a file that is gone.
        else if (left?.kind === 'file') Object.assign(plan, { there: left, only: true })
        if (plan.there) taken.push({ file: plan.only ? meta! : file, entry: plan.there })
      }
      plans.set(file, plan)
      seen.add(full)
    }
    if (taken.length) {
      const answer = await ask(taken, rest.length)
      if (!answer) return 0
      for (const plan of plans.values()) {
        if (!plan.there) continue
        if (answer === 'number') renumber(plan, contents, folders.get(pathOf(plan.file)) ?? null, seen, pathOf(plan.file))
        else if (plan.only) {
          if (answer === 'skip') plan.meta = null
          else plan.metaExists = 'replace'
        } else if (answer === 'skip') plans.delete(plan.file)
        else {
          plan.exists = 'replace'
          if (contents.companion(plan.there.id)) plan.meta = null
        }
      }
    }
    const adding = rest.filter(f => plans.has(f))

    // Only what is needed, the deepest ones: those above them are made along the way.
    const needed = new Set(adding.map(pathOf))
    const above = new Set<string>()
    for (const path of needed) for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) above.add(path.slice(0, at))
    const deepest = [...missing.keys()].filter(p => needed.has(p) && !above.has(p))
    const know = (lower: string, made: Entry[]) => {
      const names = lower.split('/')
      made.slice(-names.length).forEach((e, i, all) => folders.set(names.slice(0, names.length - all.length + i + 1).join('/'), e.id))
    }
    // How many go in one request is known then. Without an answer they go one by one, and say themselves what is wrong.
    if (source.uploadMany) await source.hello?.().catch(() => {})
    if (source.folders && source.batch && deepest.length > 1) {
      const made = await source.folders(idOf(key), parent, deepest.map(lower => missing.get(lower)!))
      options.apply(key, made.flat())
      made.forEach((entries, i) => know(deepest[i]!, entries))
    } else {
      for (const lower of deepest) {
        const made = await source.folder(idOf(key), parent, missing.get(lower)!)
        options.apply(key, made)
        know(lower, made)
      }
    }

    /** What is not sent is not waited for either. */
    const using = new Set<UploadFile>()
    const begin = (of: Pick<Job, 'file' | 'parent' | 'exists' | 'meta' | 'metaExists' | 'quiet'>, folder: string) => {
      const id = next++
      const size = of.file.size + (of.meta?.size ?? 0)
      const job: Job = {
        ...of,
        item: { id, key, name: of.file.name, folder: [contents.folderPath(parent), folder].filter(Boolean).join('/'), size, state: 'waiting', sent: 0, error: null, entry: null },
        landed: null,
        alone: false,
        abort: null,
        sent: 0,
      }
      jobs.set(id, job)
      queues[sizeOf(job)].push(job)
    }
    for (const file of files) {
      const path = pathOf(file)
      const plan = plans.get(file)
      if (plan) {
        begin({ file: plan.as ?? file, parent: folders.get(path) ?? null, exists: plan.exists, meta: plan.meta, metaExists: plan.metaExists, quiet: false }, file.folder)
        using.add(file)
        if (plan.meta) using.add(plan.meta)
      } else if (folderMetas.has(file)) {
        const of = folderMetas.get(file)!
        const id = needed.has(of) || above.has(of) ? folders.get(of) : undefined
        const folder = id ? contents.entry(id) : null
        // The folder's own stays: something here may refer to it.
        if (!folder || contents.named(folder.parent, folder.name + META)) continue
        begin({ file: { ...file, name: folder.name + META }, parent: folder.parent, exists: 'refuse', meta: null, metaExists: 'refuse', quiet: true }, file.folder)
        using.add(file)
      }
    }
    for (const f of files) if (!using.has(f)) f.release?.()
    show()
    pump()
    return adding.length
  }

  function cancel(id: number) {
    const job = jobs.get(id)
    if (!job || job.item.state === 'done') return
    jobs.delete(id)
    job.abort?.abort(cancelled())
    // What is on its way lets go by itself.
    if (!job.abort) release(job)
    touch()
  }

  return {
    state,
    add,
    cancel,
    cancelAll() { for (const [id, job] of [...jobs]) if (job.item.state === 'waiting' || job.item.state === 'going') cancel(id) },
    retry(id) {
      for (const job of jobs.values()) {
        if (job.item.state !== 'failed' || (id !== undefined && job.item.id !== id)) continue
        set(job, { state: 'waiting', error: null })
        queues[sizeOf(job)].push(job)
      }
      pump()
    },
    clear() {
      for (const [id, job] of [...jobs]) if (job.item.state === 'done' || job.item.state === 'failed') jobs.delete(id)
      show()
    },
    dispose() {
      for (const job of jobs.values()) {
        job.abort?.abort()
        release(job)
      }
      jobs.clear()
      clearTimeout(timer)
      clearTimeout(idle)
    },
  }
}

/** What becomes of one file that is added. */
interface Plan {
  file: UploadFile
  /** The same under another name. */
  as?: UploadFile
  meta: UploadFile | null
  exists: Exists
  metaExists: Exists
  /** What has its name now; `only`: just the name of its `.meta`. */
  there: Entry | null
  only: boolean
}

/** Which `.meta` is of which file, which of a folder that comes along (by its path), and everything else. */
function sortMetas(files: readonly UploadFile[], pathOf: (f: UploadFile) => string) {
  const owners = new Map<string, UploadFile[]>()
  const paths = new Set<string>()
  for (const f of files) {
    const path = pathOf(f)
    for (let at = path; at && !paths.has(at); at = at.slice(0, Math.max(0, at.lastIndexOf('/')))) paths.add(at)
    if (ownerName(f.name) !== null) continue
    const full = `${path}/${f.name.toLowerCase()}`
    const same = owners.get(full)
    if (same) same.push(f)
    else owners.set(full, [f])
  }
  const metaOf = new Map<UploadFile, UploadFile>()
  const folderMetas = new Map<UploadFile, string>()
  const rest: UploadFile[] = []
  for (const f of files) {
    const name = ownerName(f.name)
    const path = pathOf(f)
    const same = name === null ? [] : owners.get(`${path}/${name.toLowerCase()}`) ?? []
    const free = same.filter(o => !metaOf.has(o))
    const owner = free.find(o => o.name === name) ?? (same.length === 1 ? free[0] : undefined)
    const folder = name === null ? '' : `${path ? `${path}/` : ''}${name.toLowerCase()}`
    if (owner) metaOf.set(owner, f)
    else if (folder && paths.has(folder)) folderMetas.set(f, folder)
    else rest.push(f)
  }
  return { metaOf, folderMetas, rest }
}

/** A number that is free for the file and for its `.meta`: a place would number the two on their own, and part them. */
function renumber(plan: Plan, contents: Contents, folder: string | null, seen: Set<string>, path: string) {
  if (!plan.meta) return
  for (let n = 2; ; n++) {
    const name = numbered(plan.file.name, n)
    const full = `${path}/${name.toLowerCase()}`
    if (seen.has(full) || contents.named(folder, name) || contents.named(folder, name + META)) continue
    seen.add(full)
    plan.as = { ...plan.file, name }
    return
  }
}
