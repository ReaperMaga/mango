/** Files on their way into a collection: three small ones at a time and a large one beside them, going on while the person does something else. */

import { shallowRef, type ShallowRef } from 'vue'
import type { Entry, Exists } from '../model.ts'
import { cancelled } from '../data/shape.ts'
import { SourceError, type AssetSource, type UploadFile } from '../data/source.ts'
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
   * is sent. Rejects when nothing could be begun; answers how many were.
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
    const items: UploadItem[] = []
    for (const job of jobs.values()) {
      if (job.item.sent !== job.sent) job.item = { ...job.item, sent: job.sent }
      count[job.item.state]++
      sent += job.sent
      total += job.item.size
      items.push(job.item)
    }
    const active = count.waiting + count.going > 0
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

  const sizeOf = (job: Job) => (job.item.size > largeFrom ? 'large' : 'small')

  function pump() {
    for (const size of ['small', 'large'] as const) {
      while (going[size] < room[size] && queues[size].length) {
        const job = queues[size].shift()!
        if (job.item.state === 'waiting' && jobs.get(job.item.id) === job) void send(job, size)
      }
    }
  }

  async function send(job: Job, size: 'small' | 'large') {
    going[size]++
    const abort = job.abort = new AbortController()
    set(job, { state: 'going', error: null })
    try {
      const { key } = job.item
      const source = options.sourceOf(key)
      if (!source) throw new SourceError('offline', words.noPlace)
      const entry = await source.upload(key.slice(key.indexOf(':') + 1), job.parent, job.file, job.exists, {
        signal: abort.signal,
        progress(done) {
          if (abort.signal.aborted) return
          moved += Math.max(0, done - job.sent)
          job.sent = done
          touch()
        },
      })
      const there = arrived.get(key)
      if (there) there.push(entry)
      else arrived.set(key, [entry])
      moved += Math.max(0, job.item.size - job.sent)
      job.sent = job.item.size
      set(job, { state: 'done', entry: entry.id })
    } catch (e) {
      if (abort.signal.aborted) return
      job.sent = 0
      set(job, { state: 'failed', error: messageOf(e) })
      // No room there, or no longer allowed: the others would only find out one by one.
      if (e instanceof SourceError && (e.kind === 'full' || e.kind === 'refused')) {
        for (const other of jobs.values()) if (other.item.state === 'waiting' && other.item.key === job.item.key) set(other, { state: 'failed', error: messageOf(e) })
      }
    } finally {
      going[size]--
      job.abort = null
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
    const taken: { file: UploadFile; entry: Entry }[] = []
    const how = new Map<UploadFile, Exists>()
    const seen = new Set<string>()
    for (const file of files) {
      const path = pathOf(file)
      const full = `${path}/${file.name.toLowerCase()}`
      const folder = folders.get(path)
      const entry = folder === undefined ? null : contents.named(folder, file.name)
      if (entry?.kind === 'file' && !seen.has(full)) taken.push({ file, entry })
      // A number, too, when someone else adds the name meanwhile: nothing is lost then.
      how.set(file, 'number')
      seen.add(full)
    }
    if (taken.length) {
      const answer = await ask(taken, files.length)
      if (!answer) return 0
      for (const { file } of taken) {
        if (answer === 'skip') how.delete(file)
        else how.set(file, answer)
      }
    }
    const adding = files.filter(f => how.has(f))

    // Only what is needed, the deepest ones: those above them are made along the way.
    const needed = new Set(adding.map(pathOf))
    const deepest = [...missing.keys()].filter(p => needed.has(p)).filter((p, _i, all) => !all.some(q => q.startsWith(`${p}/`)))
    for (const lower of deepest) {
      const made = await source.folder(key.slice(key.indexOf(':') + 1), parent, missing.get(lower)!)
      options.apply(key, made)
      const names = lower.split('/')
      made.slice(-names.length).forEach((e, i, all) => folders.set(names.slice(0, names.length - all.length + i + 1).join('/'), e.id))
    }

    for (const file of adding) {
      const id = next++
      const job: Job = {
        item: { id, key, name: file.name, folder: [contents.folderPath(parent), file.folder].filter(Boolean).join('/'), size: file.size, state: 'waiting', sent: 0, error: null, entry: null },
        file,
        parent: folders.get(pathOf(file)) ?? null,
        exists: how.get(file)!,
        abort: null,
        sent: 0,
      }
      jobs.set(id, job)
      queues[sizeOf(job)].push(job)
    }
    show()
    pump()
    return adding.length
  }

  function cancel(id: number) {
    const job = jobs.get(id)
    if (!job || job.item.state === 'done') return
    jobs.delete(id)
    job.abort?.abort(cancelled())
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
      for (const job of jobs.values()) job.abort?.abort()
      jobs.clear()
      clearTimeout(timer)
      clearTimeout(idle)
    },
  }
}
