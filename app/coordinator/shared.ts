/**
 * The environment's shared folders, read and written on disk by the coordinator: `~/.local/share/mango/chats/` and
 * `runs/`, in exactly the formats and with the revision rules of the SSH scripts the desktops use
 * (`src-tauri/src/chats_remote.rs`: `PUT`, `FETCH`, `REMOVE`): `<id>.json` the data, `<id>.at` its revision (ms, first
 * line), `<id>.gone` a tombstone. A save writes a temporary file and renames it, then the revision the same way, and is
 * refused when the copy there is newer than the one it was based on (`stale`) or was deleted (`gone`). A run's save
 * also takes the run's lock (`.<id>.lock`, the one `RUN_PUT` takes) and keeps the copy it replaces in `<id>.history/`
 * by `RUN_PUT`'s rules; the coordinator's own `<id>.owner` is what makes `RUN_PUT` refuse desktops while it drives.
 * Plain Node (`node:fs`), no dependencies. Not in the app's typecheck (it has no Node types): `nuxt.config.ts` leaves it out.
 */

import { accessSync, chmodSync, constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { mkdir, open, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { MAX_ATTACHMENT_BYTES } from '../utils/attachments/shared.ts'

import type { Attachment } from '../types/chat.ts'
import type { InboxFile, Kind, PutResult, SliceStore } from './store.ts'

/** Large scratch builds on Linux tmpfs count against the same memory limit as the coordinator.
 * Keep an existing disk-backed temp directory. If no writable alternative exists, leave it alone. */
export function diskTemp(home: string, temp: string, fsType = (path: string) => statfsSync(path).type): string | undefined {
  const inMemory = (path: string) => [0x01021994, 0x858458f6].includes(fsType(path) >>> 0) // tmpfs, ramfs
  try {
    if (!inMemory(temp)) return
    const dir = join(home, '.cache', 'mango', 'tmp')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (inMemory(dir)) return
    accessSync(dir, constants.W_OK | constants.X_OK)
    return dir
  } catch { return }
}

/**
 * The store in the environment: the shared folders and the coordinator's own (`~/.local/share/mango/coordinator`).
 * `lockWaitMs`: how long a save waits for a lock somebody holds. Nothing else happens in this process meanwhile.
 */
export function diskStore(home: string, runId: string, lockWaitMs = LOCK_WAIT_MS): SliceStore {
  const folders = new SharedFolders(home, lockWaitMs)
  /** Same attachment layout as attachment_put_remote. */
  const keepPicture = async (bytes: Uint8Array, shown?: string): Promise<Attachment> => {
    const head = Buffer.from(bytes.subarray(0, 8)).toString('hex')
    const png = head === '89504e470d0a1a0a'
    if (!png && !head.startsWith('ffd8ff')) throw new Error('Invalid screenshot')
    const id = randomUUID()
    const folder = join(home, '.local', 'share', 'mango', 'attachments', id)
    const name = png ? 'phase.png' : 'phase.jpg'
    const target = join(folder, name)
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await writeFile(target, bytes, { flag: 'wx', mode: 0o600 })
    return { id, path: target, name: shown || name, size: bytes.length, kind: 'image', mime: png ? 'image/png' : 'image/jpeg' }
  }
  mkdirSync(folders.dir('chats'), { recursive: true, mode: 0o700 })
  const own = join(home, '.local', 'share', 'mango', 'coordinator')
  const alive = join(own, `${runId}.alive`)
  const control = join(own, `${runId}.control`)
  const inbox = join(own, `${runId}.inbox`)
  const owner = join(own, `${runId}.owner`)
  const owns = () => Number(readText(owner)?.split('\n', 1)[0]) === process.pid
  const tipFile = join(folders.dir('runs'), `${runId}.tip`)
  return {
    // Never copy arbitrary agent-supplied files.
    async saveScreenshot(dir, path) {
      const source = await open(resolve(dir, path), constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW)
      try {
        const stat = await source.stat()
        if (!stat.isFile() || !stat.size || stat.size > MAX_ATTACHMENT_BYTES) throw new Error('Invalid screenshot size')
        const bytes = Buffer.alloc(stat.size)
        // A mounted filesystem can return a short read even in the middle of a regular file.
        for (let offset = 0; offset < bytes.length;) {
          const { bytesRead } = await source.read(bytes, offset, bytes.length - offset, offset)
          if (!bytesRead) throw new Error('Incomplete screenshot')
          offset += bytesRead
        }
        return await keepPicture(bytes)
      } finally { await source.close() }
    },
    savePicture: ({ name, data }) => keepPicture(Buffer.from(data, 'base64'), name.replace(/[\x00-\x1f\x7f/\\]/g, '').slice(0, 200)),
    read: (k, id) => folders.read(k, id),
    rev: (k, id) => folders.rev(k, id),
    put: (k, id, base, rev, data, checkpoint) => folders.put(k, id, base, rev, data, checkpoint),
    claim() {
      mkdirSync(own, { recursive: true, mode: 0o700 })
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          writeFileSync(owner, `${process.pid}\n`, { flag: 'wx', mode: 0o600 })
          return true
        } catch { /* held: by a live process? */ }
        const pid = Number(readText(owner)?.split('\n', 1)[0])
        if (pid === process.pid) return true
        if (Number.isInteger(pid) && pid > 0 && alivePid(pid)) return false
        // Left by a coordinator that died: taken over.
        try { rmSync(owner, { force: true }) } catch { /* tried again */ }
      }
      return false
    },
    owns,
    release() {
      if (!owns()) return
      try { rmSync(owner, { force: true }) } catch { /* its pid is gone soon anyway */ }
    },
    readTip: () => readText(tipFile)?.trim() || null,
    writeTip(tip) {
      try {
        if (!tip) { rmSync(tipFile, { force: true }); return }
        writeFileSync(`${tipFile}.tmp`, `${tip}\n`, { mode: 0o600 })
        renameSync(`${tipFile}.tmp`, tipFile)
      } catch { /* the next save writes it */ }
    },
    checkpoints: () => folders.checkpoints('runs', runId),
    alive(on) {
      if (!owns()) return
      if (!on) { try { rmSync(alive, { force: true }) } catch { /* stale soon anyway */ } return }
      try {
        mkdirSync(own, { recursive: true, mode: 0o700 })
        writeFileSync(alive, `${Date.now()}\n`, { mode: 0o600 })
      } catch { /* next time */ }
    },
    takeControl() {
      let word: string
      try { word = readFileSync(control, 'utf8').trim() } catch { return null }
      try { rmSync(control, { force: true }) } catch { /* acted on anyway */ }
      return word
    },
    takeMessages() {
      let names: string[]
      try { names = readdirSync(inbox).filter(n => /^[A-Za-z0-9-]{1,64}\.json$/.test(n)).sort() } catch { return [] }
      const out: unknown[] = []
      for (const name of names.slice(0, 50)) {
        const file = join(inbox, name)
        try { out.push(JSON.parse(readFileSync(file, 'utf8'))) } catch { /* unreadable: dropped */ }
        try { rmSync(file, { force: true }) } catch { /* read already */ }
      }
      return out
    },
    messages() {
      let names: string[]
      try { names = readdirSync(inbox).filter(n => INBOX_FILE.test(n)) } catch { return [] }
      const files: (InboxFile & { at: number })[] = []
      for (const name of names) {
        const file = join(inbox, name)
        let text = ''
        let at = 0
        // One that cannot be read this moment is still there the next time.
        try {
          const info = statSync(file)
          at = info.mtimeMs
          if (info.size <= INBOX_FILE_BYTES) text = readFileSync(file, 'utf8')
        } catch { continue }
        let message: unknown = null
        try { message = JSON.parse(text) } catch { /* it is no message */ }
        files.push({ name, message, at })
      }
      return files.sort((a, b) => a.at - b.at || (a.name < b.name ? -1 : 1)).map(({ name, message }) => ({ name, message }))
    },
    dropMessage(name) {
      if (!INBOX_FILE.test(name)) return false
      try { rmSync(join(inbox, name), { force: true }); return true } catch { return false }
    },
  }
}

const INBOX_FILE = /^[A-Za-z0-9-]{1,64}\.json$/
/** Words, and the small previews of ten attachments. */
const INBOX_FILE_BYTES = 8 * 1024 * 1024

const ID = /^[A-Za-z0-9_-]{1,64}$/
/** Checkpoints kept per run, and how far apart (by revision) they are at least, unless the replaced copy was the coordinator's. */
export const CHECKPOINTS = 40
export const CHECKPOINT_EVERY_MS = 600_000
const LOCK_WAIT_MS = 5000
const LOCK_STALE_MS = 60_000

function readText(file: string): string | null {
  try { return readFileSync(file, 'utf8') } catch { return null }
}

function alivePid(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' }
}

const sleeper = new Int32Array(new SharedArrayBuffer(4))
const sleep = (ms: number) => Atomics.wait(sleeper, 0, 0, ms)

export class SharedFolders {
  readonly home: string
  private readonly lockWaitMs: number
  constructor(home: string, lockWaitMs = LOCK_WAIT_MS) {
    this.home = home
    this.lockWaitMs = lockWaitMs
  }

  dir(kind: Kind): string {
    return join(this.home, '.local', 'share', 'mango', kind)
  }

  private ready(kind: Kind): string {
    const d = this.dir(kind)
    mkdirSync(d, { recursive: true, mode: 0o700 })
    try { chmodSync(d, 0o700) } catch { /* as the script: best effort */ }
    return d
  }

  /** The saved revision of `id`, or null when there is none (or it is unreadable). */
  rev(kind: Kind, id: string): number | null {
    if (!ID.test(id)) return null
    try {
      const first = readFileSync(join(this.dir(kind), `${id}.at`), 'utf8').split('\n', 1)[0]!.trim()
      return /^\d+$/.test(first) ? Number(first) : null
    } catch {
      return null
    }
  }

  gone(kind: Kind, id: string): boolean {
    return ID.test(id) && existsSync(join(this.dir(kind), `${id}.gone`))
  }

  /** The saved data of `id` and its revision; null when there is none. */
  read(kind: Kind, id: string): { text: string; rev: number } | null {
    if (!ID.test(id) || this.gone(kind, id)) return null
    try {
      const text = readFileSync(join(this.dir(kind), `${id}.json`), 'utf8')
      return { text, rev: this.rev(kind, id) ?? 0 }
    } catch {
      return null
    }
  }

  /** The run's checkpoints (`<id>.history/<rev>.json`), newest first. */
  checkpoints(kind: Kind, id: string): string[] {
    if (!ID.test(id)) return []
    const h = join(this.dir(kind), `${id}.history`)
    let names: string[]
    try { names = readdirSync(h) } catch { return [] }
    return names.map(n => /^(\d+)\.json$/.exec(n)?.[1]).filter((r): r is string => !!r)
      .sort((a, b) => Number(b) - Number(a))
      .map(r => readText(join(h, `${r}.json`))).filter((t): t is string => t !== null)
  }

  /**
   * `PUT`: saves `data` as revision `rev`, unless the copy there is newer than `base`, or was deleted. A run's save holds
   * its lock and keeps the replaced copy as a checkpoint (`RUN_PUT`'s rules; `checkpoint` as `CoordinatorStore.put` has it).
   */
  put(kind: Kind, id: string, base: number, rev: number, data: string, checkpoint: boolean | 'spaced' = false): PutResult {
    if (!ID.test(id)) throw new Error(`${JSON.stringify(id)} is not an id.`)
    const d = this.ready(kind)
    if (kind !== 'runs') return this.write(kind, d, id, base, rev, data)
    const lock = join(d, `.${id}.lock`)
    for (let waited = 0; ;) {
      try { mkdirSync(lock); break } catch { /* held */ }
      if (waited >= this.lockWaitMs) {
        let old = false
        try { old = Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS } catch { /* gone meanwhile */ }
        if (!old) return 'busy'
        try { rmdirSync(lock) } catch { /* tried again */ }
        waited = 0
        continue
      }
      sleep(100)
      waited += 100
    }
    try {
      return this.write(kind, d, id, base, rev, data, checkpoint)
    } finally {
      try { rmdirSync(lock) } catch { /* stale after a minute */ }
    }
  }

  private write(kind: Kind, d: string, id: string, base: number, rev: number, data: string, checkpoint?: boolean | 'spaced'): PutResult {
    if (existsSync(join(d, `${id}.gone`))) return 'gone'
    const have = this.rev(kind, id)
    if (have !== null && have > base) return 'stale'
    if (checkpoint !== undefined && have !== null) this.keep(d, id, have, checkpoint)
    writeFileSync(join(d, `.${id}.tmp`), data, { mode: 0o600 })
    renameSync(join(d, `.${id}.tmp`), join(d, `${id}.json`))
    writeFileSync(join(d, `.${id}.at.tmp`), `${rev}\n`, { mode: 0o600 })
    renameSync(join(d, `.${id}.at.tmp`), join(d, `${id}.at`))
    return 'ok'
  }

  /** Keeps the copy about to be replaced (revision `have`) as `RUN_PUT` does: then prunes to the newest `CHECKPOINTS`. */
  private keep(d: string, id: string, have: number, when: boolean | 'spaced') {
    const current = join(d, `${id}.json`)
    if (!existsSync(current)) return
    const h = join(d, `${id}.history`)
    try {
      mkdirSync(h, { recursive: true, mode: 0o700 })
      const revs = readdirSync(h).map(n => /^(\d+)\.json$/.exec(n)?.[1]).filter((r): r is string => !!r).map(Number).sort((a, b) => b - a)
      const coordinators = when !== 'spaced' && (readText(current) ?? '').slice(0, 200).includes('"driver":"environment"')
      if (when !== true && revs.length && have - revs[0]! < CHECKPOINT_EVERY_MS && !coordinators) return
      copyFileSync(current, join(h, `.${have}.tmp`))
      renameSync(join(h, `.${have}.tmp`), join(h, `${have}.json`))
      for (const r of [have, ...revs.filter(r => r !== have)].sort((a, b) => b - a).slice(CHECKPOINTS)) rmSync(join(h, `${r}.json`), { force: true })
    } catch { /* a checkpoint is a help, never a reason not to save */ }
  }
}

