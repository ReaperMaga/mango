/**
 * Folders of this computer as collections, through Mango's `assets_*` commands. An entry's id is its path in the collection.
 * Other programs change these files too: the collection someone looks at is read again when the window gets the focus back.
 */

import type { Collection, Entry, Exists, Info } from '../model.ts'
import { ownerName } from '../store/companions.ts'
import { mimeOf } from '../store/kinds.ts'
import { words } from '../store/words.ts'
import { baseOf, joined, movedTo, numbered, outermost, parentOf } from './paths.ts'
import { base64, cancelled, checkAborted, count, guidsOf, infoOf, isObject, list, text, unpackThumbs, type Json } from './shape.ts'
import { SourceError, type AssetSource, type Listing, type SourceEvent, type Transfer, type UploadFile } from './source.ts'

/** `mango.backend`. */
export interface LocalBackend {
  call(command: string, args: Record<string, unknown>): Promise<unknown>
  on(event: string, handler: (payload: unknown) => void): Promise<{ dispose(): void }>
}

const PIECE = 16 * 1024 * 1024
/** How much is written at once: the page packs it and hands it over in one go. */
const WRITE = 4 * 1024 * 1024

/** The backend rejects with a sentence; a taken name is told by how it begins. */
function errorOf(e: unknown): SourceError {
  if (e instanceof SourceError) return e
  const message = e instanceof Error ? e.message : String(e)
  const taken = /^exists:\s*/.exec(message)
  if (taken) return new SourceError('exists', message.slice(taken[0].length))
  return new SourceError(/no longer exists|is not there now/.test(message) ? 'gone' : 'unknown', message)
}

export class LocalSource implements AssetSource {
  readonly place = 'local'
  readonly bin = null
  readonly history = null
  readonly people = null
  private readonly backend: LocalBackend
  private readonly settleMs: number
  private readonly listeners = new Set<(e: SourceEvent) => void>()
  /** What was read last: a rename answers with the entry as it is then, which the backend does not say. */
  private readonly known = new Map<string, Map<string, Entry>>()
  private readonly counts = new Map<string, { files: number; bytes: number }>()
  private watched: string | null = null
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly jobs = new Map<string, (done: number, total: number) => void>()
  private progress: Promise<{ dispose(): void }> | null = null
  private readonly onFocus = () => {
    this.soon('collections', { type: 'collections' })
    if (this.watched !== null) this.changed(this.watched)
  }

  constructor(backend: LocalBackend, options: { settleMs?: number } = {}) {
    this.backend = backend
    this.settleMs = options.settleMs ?? 400
    if (typeof window !== 'undefined') window.addEventListener('focus', this.onFocus)
  }

  status() { return { online: true, message: null } }

  listen(fn: (e: SourceEvent) => void) {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  watch(id: string | null) { this.watched = id }

  dispose() {
    this.listeners.clear()
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
    if (typeof window !== 'undefined') window.removeEventListener('focus', this.onFocus)
    void this.progress?.then(p => p.dispose(), () => {})
  }

  /** Told once things are quiet: adding a thousand files reads the folder once, not a thousand times. */
  private soon(key: string, e: SourceEvent) {
    clearTimeout(this.timers.get(key))
    this.timers.set(key, setTimeout(() => {
      this.timers.delete(key)
      for (const fn of [...this.listeners]) fn(e)
    }, this.settleMs))
  }

  private changed(id: string) { this.soon(`entries:${id}`, { type: 'entries', collection: id }) }

  private async call(command: string, args: Record<string, unknown>): Promise<unknown> {
    try {
      return await this.backend.call(command, args)
    } catch (e) {
      throw errorOf(e)
    }
  }

  private async bytes(command: string, args: Record<string, unknown>): Promise<ArrayBuffer> {
    const answer = await this.call(command, args)
    if (answer instanceof ArrayBuffer) return answer
    // Small answers can come as a list of numbers.
    if (ArrayBuffer.isView(answer)) return new Uint8Array(answer.buffer, answer.byteOffset, answer.byteLength).slice().buffer
    if (Array.isArray(answer)) return new Uint8Array(answer as number[]).buffer
    throw new SourceError('unknown', words.gone)
  }

  /* ---- collections */

  private collectionOf(answer: unknown): Collection {
    const f = isObject(answer) ? answer : {}
    const id = text(f.id)
    const counted = this.counts.get(id)
    return {
      id,
      place: 'local',
      name: text(f.name),
      description: '',
      access: 'manage',
      everyone: null,
      people: 0,
      files: counted?.files ?? null,
      bytes: counted?.bytes ?? null,
      seq: 0,
      dir: text(f.dir),
      missing: f.missing === true,
    }
  }

  async collections() { return list(await this.call('assets_folders', {})).map(f => this.collectionOf(f)) }
  async create(of: { name: string; dir?: string }) { return this.collectionOf(await this.call('assets_folder_add', { name: of.name, dir: of.dir ?? null })) }

  async update(id: string, patch: { name?: string }) {
    if (patch.name === undefined) throw new SourceError('invalid', words.cloudOnly)
    return this.collectionOf(await this.call('assets_folder_rename', { id, name: patch.name }))
  }

  async remove(id: string, opts: { files?: boolean } = {}) {
    await this.call('assets_folder_remove', { id, files: opts.files === true })
    this.known.delete(id)
    this.counts.delete(id)
  }

  /* ---- entries */

  private entryOf(f: Json): Entry {
    const id = text(f.path)
    const dir = f.dir === true
    const look = isObject(f.look) ? f.look : null
    return {
      id,
      kind: dir ? 'folder' : 'file',
      parent: parentOf(id),
      name: baseOf(id),
      updatedAt: count(f.modifiedMs),
      size: dir ? 0 : count(f.size),
      version: dir ? '' : `${count(f.modifiedMs)}-${count(f.size)}`,
      by: null,
      look: !look ? 'none' : look.thumb === true ? 'thumb' : 'info',
      info: look && infoOf(look.info),
      versions: 0,
    }
  }

  async entries(id: string): Promise<Listing> {
    const answer = await this.call('assets_list', { id })
    const a = isObject(answer) ? answer : {}
    const entries = list(a.files).map(f => this.entryOf(f))
    this.known.set(id, new Map(entries.map(e => [e.id, e])))
    let files = 0
    let bytes = 0
    // As the store counts them: without the `.meta` of what is there.
    const paths = new Set(entries.map(e => e.id.toLowerCase()))
    for (const e of entries) {
      if (e.kind !== 'file') continue
      const owner = ownerName(e.name)
      if (owner !== null && paths.has(joined(e.parent, owner).toLowerCase())) continue
      files++
      bytes += e.size
    }
    this.counts.set(id, { files, bytes })
    return { entries, seq: 0, more: a.more === true }
  }

  /** Nobody keeps a list of changes here: everything is read again. */
  async changes() { return null }

  async folder(id: string, parent: string | null, path: string): Promise<Entry[]> {
    await this.call('assets_make_folder', { id, path: joined(parent, path) })
    this.changed(id)
    let at = parent
    return path.split('/').map((name) => {
      at = joined(at, name)
      return this.known.get(id)?.get(at) ?? this.note(id, this.entryOf({ path: at, dir: true, modifiedMs: Date.now() }))
    })
  }

  async rename(id: string, entry: string, name: string): Promise<Entry> {
    return (await this.relocate(id, [{ from: entry, to: joined(parentOf(entry), name) }]))[0]!
  }

  async renameAll(id: string, of: readonly { entry: string; name: string }[]): Promise<Entry[]> {
    return this.relocate(id, of.map(o => ({ from: o.entry, to: joined(parentOf(o.entry), o.name) })))
  }

  async move(id: string, entries: string[], parent: string | null): Promise<Entry[]> {
    return this.relocate(id, outermost(entries).map(from => ({ from, to: joined(parent, baseOf(from)) })))
  }

  private async relocate(id: string, moves: { from: string; to: string }[]): Promise<Entry[]> {
    await this.call('assets_move', { id, moves })
    this.changed(id)
    const known = this.known.get(id)
    return moves.map(({ from, to }) => {
      const was = known?.get(from)
      // What is in a folder that moved has other paths now, too.
      if (known && was?.kind === 'folder') {
        for (const [path, e] of [...known]) {
          const at = path === from ? null : movedTo(path, from, to)
          if (at === null) continue
          known.delete(path)
          known.set(at, { ...e, id: at, parent: parentOf(at) })
        }
      }
      known?.delete(from)
      return this.note(id, { ...(was ?? this.entryOf({ path: to })), id: to, parent: parentOf(to), name: baseOf(to) })
    })
  }

  async delete(id: string, entries: string[]): Promise<void> {
    await this.call('assets_delete', { id, paths: outermost(entries) })
    this.changed(id)
  }

  private note(id: string, entry: Entry): Entry {
    this.known.get(id)?.set(entry.id, entry)
    return entry
  }

  /* ---- contents */

  async upload(id: string, parent: string | null, file: UploadFile, exists: Exists, t: Transfer = {}): Promise<Entry> {
    checkAborted(t.signal)
    const source = file.path
    if (source) this.progress ??= this.backend.on('assets://progress', (p) => {
      if (isObject(p)) this.jobs.get(text(p.jobId))?.(count(p.done), count(p.total))
    })
    await this.progress?.catch(() => { this.progress = null })
    for (let n = 1; ; n++) {
      const jobId = crypto.randomUUID()
      const stop = () => void this.backend.call('assets_cancel', { jobId }).catch(() => {})
      this.jobs.set(jobId, (done, total) => t.progress?.(done, total || file.size))
      t.signal?.addEventListener('abort', stop)
      try {
        checkAborted(t.signal)
        const path = joined(parent, n === 1 ? file.name : numbered(file.name, n))
        const to = { jobId, id, path, replace: exists === 'replace' }
        const answer = await (source ? this.call('assets_copy_in', { ...to, source }) : this.write(to, file, t))
        this.changed(id)
        return this.note(id, this.entryOf(isObject(answer) ? answer : { path, size: file.size, modifiedMs: Date.now() }))
      } catch (e) {
        if (t.signal?.aborted) throw cancelled()
        if (exists !== 'number' || errorOf(e).kind !== 'exists' || n >= 10_000) throw e
      } finally {
        this.jobs.delete(jobId)
        t.signal?.removeEventListener('abort', stop)
      }
    }
  }

  /** Bytes that have no path on this computer, piece by piece; answers what the last one did. The bytes are the arguments: in an object they would travel as text. */
  private async write(to: { jobId: string; id: string; path: string; replace: boolean }, file: UploadFile, t: Transfer): Promise<unknown> {
    for (let at = 0; ;) {
      const length = Math.min(WRITE, file.size - at)
      const piece = length ? await file.slice(at, length) : new Blob([])
      if (piece.size !== length) {
        void this.backend.call('assets_cancel', { jobId: to.jobId }).catch(() => {})
        throw new SourceError('invalid', words.shrunk)
      }
      checkAborted(t.signal)
      const last = at + length >= file.size
      const answer = await this.call('assets_write', await packWrite({ ...to, at, last }, piece) as never)
      at += length
      t.progress?.(at, file.size)
      if (last) return answer
    }
  }

  async part(id: string, entry: Entry, at: number, length: number, signal?: AbortSignal): Promise<Blob> {
    const parts: ArrayBuffer[] = []
    for (const end = Math.min(entry.size, at + length); at < end;) {
      checkAborted(signal)
      const piece = await this.bytes('assets_read', { id, path: entry.id, at, length: Math.min(PIECE, end - at) })
      if (!piece.byteLength) break
      parts.push(piece)
      at += piece.byteLength
    }
    return new Blob(parts)
  }

  async read(id: string, entry: Entry, t: Transfer = {}): Promise<Blob> {
    const parts: Blob[] = []
    for (let at = 0; ;) {
      checkAborted(t.signal)
      const piece = await this.bytes('assets_read', { id, path: entry.id, at, length: PIECE })
      parts.push(new Blob([piece]))
      at += piece.byteLength
      t.progress?.(at, Math.max(at, entry.size))
      if (piece.byteLength < PIECE) break
    }
    checkAborted(t.signal)
    return new Blob(parts, { type: mimeOf(entry.name) })
  }

  async thumbs(id: string, entries: Entry[]): Promise<Map<string, Blob>> {
    const answer = await this.bytes('assets_thumbs', { id, paths: entries.map(e => e.id) })
    return new Map(unpackThumbs(answer).map(p => [p.id, p.blob]))
  }

  async guids(id: string, guids: readonly string[]): Promise<Map<string, string[]>> {
    try {
      return guidsOf(await this.call('assets_guids', { id, guids }))
    } catch (e) {
      // Plugins are updated by themselves, and Mango before 0.68.0 can't look them up: the same as not having them.
      if (e instanceof Error && /\bassets_guids not found\b/.test(e.message)) return new Map()
      throw e
    }
  }

  async look(id: string, entry: Entry, look: { info: Info; thumb: Blob | null }): Promise<void> {
    await this.call('assets_look_put', { id, path: entry.id, size: entry.size, modifiedMs: entry.updatedAt, info: look.info, thumb: look.thumb && await base64(look.thumb) })
  }
}

/** As `assets_write` takes it: 4 bytes (big endian) with the length of a JSON header, the header, the bytes. */
async function packWrite(head: Record<string, unknown>, piece: Blob): Promise<Uint8Array> {
  const json = new TextEncoder().encode(JSON.stringify(head))
  const out = new Uint8Array(4 + json.length + piece.size)
  new DataView(out.buffer).setUint32(0, json.length)
  out.set(json, 4)
  out.set(new Uint8Array(await piece.arrayBuffer()), 4 + json.length)
  return out
}
