/**
 * The collections of a Mango Cloud (`docs/development/mango-cloud.md`, "Assets"): read and written over HTTP, others' changes heard on
 * an event stream that comes back by itself. Used by the desktop (an asset token) and the dashboard (its cookie).
 */

import type { Access, Collection, Deleted, Entry, Exists, Info, Member, Person, Version } from '../model.ts'
import { mimeOf } from '../store/kinds.ts'
import { words } from '../store/words.ts'
import { eventReader } from './events.ts'
import { base64, cancelled, checkAborted, count, guidsOf, infoOf, isObject, list, text, unpackThumbs, wait, type Json } from './shape.ts'
import { SourceError, type AssetSource, type BatchDone, type BatchFile, type Listing, type SourceErrorKind, type SourceEvent, type SourceStatus, type Transfer, type UploadFile } from './source.ts'

export interface CloudConfig {
  /** `https://mango.example.com/api/assets`, or `/api/assets` on the server's own pages. */
  readonly base: string
  /** Asked for with every request, so that a new token is used from then on. */
  headers(): Record<string, string>
  readonly credentials?: RequestCredentials
  /** The server refused what `headers` gave: true when there is something new now. Rejects when it could not be asked for. */
  renew?(): Promise<boolean>
}

export interface CloudOptions {
  readonly timeoutMs?: number
  /** The first wait before trying again; it doubles up to `maxRetryMs`. */
  readonly retryMs?: number
  readonly maxRetryMs?: number
  /** Without a byte for this long a stream or a transfer counts as broken (the server's stream has a sign of life every 25 s). */
  readonly silenceMs?: number
  /** How often in a row a transfer is tried again. */
  readonly tries?: number
}

export interface CloudHello {
  readonly server: string
  readonly me: Person & { readonly role: string }
  readonly limits: { readonly file: number; readonly small: number; readonly chunk: number }
  /** Null: a server from before it took many files at once. */
  readonly batch: { readonly files: number; readonly bytes: number } | null
}

const SECOND = 1000
const MIB = 1024 * 1024

/** With what the answer said, for the few that need more than the message. */
class CloudError extends SourceError {
  readonly status: number
  readonly code: string
  readonly answer: Json
  constructor(kind: SourceErrorKind, message: string, status = 0, code = '', answer: Json = {}) {
    super(kind, message)
    this.status = status
    this.code = code
    this.answer = answer
  }
}

function kindOfAnswer(status: number, code: string): SourceErrorKind {
  if (status === 401 || status === 403) return 'refused'
  if (status === 404 || status === 410) return 'gone'
  if (status === 409) return code === 'exists' ? 'exists' : 'invalid'
  if (status === 507) return 'full'
  if (status === 408 || status === 429 || status === 502 || status === 503 || status === 504) return 'offline'
  return status >= 500 ? 'unknown' : 'invalid'
}

const offline = (e: unknown): e is SourceError => e instanceof SourceError && e.kind === 'offline'
const enc = encodeURIComponent
const accessOf = (v: unknown): Access => (v === 'manage' || v === 'edit' ? v : 'view')
const everyoneOf = (v: unknown) => (v === 'view' || v === 'edit' ? v : null)

interface Ask {
  json?: unknown
  body?: Blob
  headers?: Record<string, string>
  signal?: AbortSignal
  timeoutMs?: number
}

export class CloudSource implements AssetSource {
  readonly place = 'cloud'
  readonly config: CloudConfig
  private readonly timeoutMs: number
  private readonly retryMs: number
  private readonly maxRetryMs: number
  private readonly silenceMs: number
  private readonly tries: number

  private current: SourceStatus = { online: false, message: words.connecting }
  private readonly listeners = new Set<(e: SourceEvent) => void>()
  /** Names of the people heard of so far: a changed entry says only who by id. */
  private readonly names = new Map<string, string>()
  private greeting: Promise<CloudHello> | null = null
  batch: CloudHello['batch'] = null
  private renewing: Promise<boolean> | null = null
  /** Uploads that broke for good: tried again, they go on where they were. */
  private readonly broken = new WeakMap<UploadFile, { to: string; upload: string }>()

  private stream: AbortController | null = null
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  private disposed = false
  private readonly onBrowserOnline = () => { if (!this.stream) this.reconnect(0) }

  constructor(config: CloudConfig, options: CloudOptions = {}) {
    this.config = config
    this.timeoutMs = options.timeoutMs ?? 60 * SECOND
    this.retryMs = options.retryMs ?? SECOND
    this.maxRetryMs = options.maxRetryMs ?? 30 * SECOND
    this.silenceMs = options.silenceMs ?? 60 * SECOND
    this.tries = options.tries ?? 5
    if (typeof window !== 'undefined') window.addEventListener('online', this.onBrowserOnline)
  }

  status() { return this.current }

  listen(fn: (e: SourceEvent) => void): () => void {
    this.listeners.add(fn)
    if (!this.stream) this.reconnect(0)
    return () => {
      this.listeners.delete(fn)
      if (this.listeners.size) return
      clearTimeout(this.retryTimer)
      this.stream?.abort()
    }
  }

  dispose() {
    this.disposed = true
    this.listeners.clear()
    clearTimeout(this.retryTimer)
    this.stream?.abort()
    if (typeof window !== 'undefined') window.removeEventListener('online', this.onBrowserOnline)
  }

  /** Who is asking, and how much the server takes. Asked once. */
  hello(): Promise<CloudHello> {
    this.greeting ??= this.call('GET', '/hello').then((a) => {
      if (typeof a.protocol !== 'number') throw new SourceError('unknown', words.strange)
      if (a.protocol !== 1) throw new SourceError('invalid', words.protocol(a.protocol))
      const me = isObject(a.me) ? a.me : {}
      const limits = isObject(a.limits) ? a.limits : {}
      const small = count(limits.small) || 8 * MIB
      const many = isObject(limits.batch) ? limits.batch : {}
      this.batch = count(many.files) > 1 && count(many.bytes) ? { files: count(many.files), bytes: count(many.bytes) } : null
      this.names.set(text(me.id), text(me.name))
      return {
        server: text(a.server),
        me: { id: text(me.id), handle: text(me.handle), name: text(me.name), role: text(me.role) },
        limits: { file: count(limits.file) || 4096 * MIB, small, chunk: count(limits.chunk) || small },
        batch: this.batch,
      }
    })
    this.greeting.catch(() => { this.greeting = null })
    return this.greeting
  }

  /* ---- collections */

  async collections(): Promise<Collection[]> {
    return list((await this.call('GET', '/collections')).collections).map(c => this.collectionOf(c))
  }

  async create(of: { name: string; description?: string; everyone?: 'view' | 'edit' | null }): Promise<Collection> {
    const { name, description, everyone } = of
    return this.collectionOf(await this.call('POST', '/collections', { json: { name, description, everyone } }))
  }

  async update(id: string, patch: { name?: string; description?: string; everyone?: 'view' | 'edit' | null }): Promise<Collection> {
    return this.collectionOf(await this.call('PATCH', `/collections/${enc(id)}`, { json: patch }))
  }

  async remove(id: string): Promise<void> {
    await this.call('DELETE', `/collections/${enc(id)}`)
  }

  readonly people = {
    list: async (id: string) => this.membersOf(await this.call('GET', `/collections/${enc(id)}/people`)),
    set: async (id: string, person: string, access: Access) => this.membersOf(await this.call('PUT', `/collections/${enc(id)}/people/${enc(person)}`, { json: { access } })),
    remove: async (id: string, person: string) => this.membersOf(await this.call('DELETE', `/collections/${enc(id)}/people/${enc(person)}`)),
  }

  /* ---- entries */

  async entries(id: string): Promise<Listing> {
    // Whose changes made here are.
    void this.hello().catch(() => {})
    const a = await this.call('GET', `/collections/${enc(id)}/entries`)
    return { entries: this.entriesOf(a), seq: count(a.seq), more: false }
  }

  async changes(id: string, since: number): Promise<{ seq: number; entries: Entry[]; gone: string[] } | null> {
    const a = await this.call('GET', `/collections/${enc(id)}/changes?since=${since}`)
    if (a.resync === true) return null
    this.meet(a.people)
    const entries: Entry[] = []
    const gone: string[] = []
    for (const e of list(a.entries)) {
      if (e.deletedAt) gone.push(text(e.id))
      else entries.push(this.entryOf(e))
    }
    return { seq: count(a.seq), entries, gone }
  }

  async folder(id: string, parent: string | null, path: string): Promise<Entry[]> {
    return this.entriesOf(await this.call('POST', `/collections/${enc(id)}/folders`, { json: { parent, path } }))
  }

  async folders(id: string, parent: string | null, paths: readonly string[]): Promise<Entry[][]> {
    const out: Entry[][] = []
    for (let at = 0; at < paths.length;) {
      const some: string[] = []
      // Half a megabyte is the most the server reads, and a character has up to three bytes.
      for (let room = 400_000; at < paths.length && some.length < 1000 && (!some.length || room > 3 * paths[at]!.length); room -= 3 * paths[at++]!.length + 3) some.push(paths[at]!)
      const a = await this.call('POST', `/collections/${enc(id)}/folders`, { json: { parent, paths: some } })
      const made = new Map(this.entriesOf(a).map(e => [e.id, e]))
      if (!Array.isArray(a.paths) || a.paths.length !== some.length) throw new SourceError('unknown', words.strange)
      for (const ids of a.paths as unknown[]) out.push((Array.isArray(ids) ? ids : []).flatMap(i => made.get(text(i)) ?? []))
    }
    return out
  }

  async rename(_id: string, entry: string, name: string): Promise<Entry> {
    return this.entryOf(await this.call('PATCH', `/entries/${enc(entry)}`, { json: { name } }))
  }

  async move(id: string, entries: string[], parent: string | null): Promise<Entry[]> {
    return this.many(entries, ids => this.call('POST', `/collections/${enc(id)}/move`, { json: { ids, parent } }))
  }

  async delete(id: string, entries: string[]): Promise<void> {
    await this.many(entries, ids => this.call('POST', `/collections/${enc(id)}/delete`, { json: { ids } }))
  }

  readonly bin = {
    list: async (id: string): Promise<Deleted[]> => {
      const a = await this.call('GET', `/collections/${enc(id)}/deleted`)
      this.meet(a.people)
      return list(a.entries).map(e => ({
        id: text(e.id),
        kind: e.kind === 'folder' ? 'folder' : 'file',
        name: text(e.name),
        parent: text(e.parent) || null,
        at: count(e.deletedAt),
        by: this.nameOf(e.deletedBy),
        size: count(e.size),
      }))
    },
    restore: (id: string, entries: string[]) => this.many(entries, ids => this.call('POST', `/collections/${enc(id)}/restore`, { json: { ids } })),
  }

  /** The server takes 5000 ids at once. */
  private async many(ids: string[], ask: (ids: string[]) => Promise<Json>): Promise<Entry[]> {
    const out: Entry[] = []
    for (let at = 0; at < ids.length; at += 5000) out.push(...this.entriesOf(await ask(ids.slice(at, at + 5000))))
    return out
  }

  /* ---- contents */

  async read(id: string, entry: Entry, t: Transfer & { version?: string } = {}): Promise<Blob> {
    const version = t.version ?? entry.version
    let total = version === entry.version ? entry.size : 0
    let parts: BlobPart[] = []
    let done = 0
    /** A browser may keep a blob on the disk, but not loose pieces. */
    let loose = 0
    t.progress?.(0, total)
    for (let failed = 0; ;) {
      try {
        const response = await this.ask('GET', `/files/${enc(entry.id)}/${enc(version)}`, { signal: t.signal, headers: done ? { Range: `bytes=${done}-` } : {} })
        if (done && response.status !== 206) {
          parts = []
          done = loose = 0
        }
        const length = Number(response.headers.get('content-length')) || 0
        if (length && !response.headers.get('content-encoding')) total = done + length
        await this.pull(response, t.signal, (chunk) => {
          parts.push(chunk)
          done += chunk.length
          loose += chunk.length
          failed = 0
          if (loose >= 16 * MIB) {
            parts = [new Blob(parts)]
            loose = 0
          }
          t.progress?.(done, Math.max(total, done))
        })
        if (done < total) throw new SourceError('offline', words.lost)
        return new Blob(parts, { type: mimeOf(entry.name) })
      } catch (e) {
        if (!offline(e) || ++failed >= this.tries) throw e
        await this.backoff(failed, t.signal)
      }
    }
  }

  async part(_id: string, entry: Entry, at: number, length: number, signal?: AbortSignal): Promise<Blob> {
    const end = Math.min(entry.size, at + length)
    if (at >= end) return new Blob([])
    return this.insist(async () => {
      const response = await this.ask('GET', `/files/${enc(entry.id)}/${enc(entry.version)}`, { signal, headers: { Range: `bytes=${at}-${end - 1}` } })
      const bytes = await this.bytes(response, signal)
      // Something between may have ignored the range.
      const part = response.status === 206 ? bytes : bytes.slice(at, end)
      if (part.byteLength !== end - at) throw new SourceError('offline', words.lost)
      return new Blob([part])
    }, signal)
  }

  async thumbs(id: string, entries: Entry[]): Promise<Map<string, Blob>> {
    const versions = new Map(entries.map(e => [e.id, e.version]))
    const answer = await this.bytes(await this.ask('POST', `/collections/${enc(id)}/thumbs`, { json: { ids: [...versions.keys()] } }))
    // Someone may have replaced a file since its tile was drawn: that picture is of another version.
    return new Map(unpackThumbs(answer).filter(p => versions.get(p.id) === p.version).map(p => [p.id, p.blob]))
  }

  async guids(id: string, guids: readonly string[]): Promise<Map<string, string[]>> {
    try {
      const answer = await this.call('POST', `/collections/${enc(id)}/guids`, { json: { guids } })
      return guidsOf(answer.found)
    } catch (e) {
      // A server from before it could: for the person that is the same as not having them.
      if (e instanceof CloudError && e.code === 'not_found') return new Map()
      throw e
    }
  }

  async look(_id: string, entry: Entry, look: { info: Info; thumb: Blob | null }): Promise<void> {
    await this.call('PUT', `/entries/${enc(entry.id)}/look`, { json: { version: entry.version, info: look.info, thumb: look.thumb && await base64(look.thumb) } })
  }

  readonly history = {
    list: async (_id: string, entry: string): Promise<Version[]> => {
      const a = await this.call('GET', `/entries/${enc(entry)}/versions`)
      this.meet(a.people)
      return list(a.versions).map(v => ({ id: text(v.id), at: count(v.at), by: this.nameOf(v.by), size: count(v.size), current: v.current === true }))
    },
    restore: async (_id: string, entry: string, version: string): Promise<Entry> => this.entryOf(await this.call('POST', `/entries/${enc(entry)}/versions/${enc(version)}/restore`)),
  }

  /* ---- uploading */

  async upload(id: string, parent: string | null, file: UploadFile, exists: Exists, t: Transfer = {}): Promise<Entry> {
    const { limits } = await this.insist(() => this.hello(), t.signal)
    if (file.size > limits.file) throw new SourceError('invalid', words.tooLarge)
    t.progress?.(0, file.size)
    const entry = await (file.size <= limits.small ? this.whole(id, parent, file, exists, t) : this.pieces(id, parent, file, exists, limits.chunk, t))
    t.progress?.(file.size, file.size)
    return entry
  }

  private async whole(id: string, parent: string | null, file: UploadFile, exists: Exists, t: Transfer): Promise<Entry> {
    const body = await cut(file, 0, file.size)
    const put = async (how: Exists) => {
      const query = new URLSearchParams({ name: file.name, exists: how })
      if (parent) query.set('parent', parent)
      return this.entryOf(await this.send(`/collections/${enc(id)}/files?${query}`, body, t.signal, n => t.progress?.(n, file.size)))
    }
    for (let failed = 0; ;) {
      try {
        // A connection that broke may have broken after the file was in: then it is there, and must not come twice.
        return await put(failed && exists === 'number' ? 'refuse' : exists)
      } catch (e) {
        if (failed && e instanceof CloudError && e.kind === 'exists') {
          const there = isObject(e.answer.entry) ? e.answer.entry : null
          if (there && await this.isSame(there, body)) return this.entryOf(there)
          if (exists === 'number') return put('number')
        }
        if (!offline(e) || ++failed >= this.tries) throw e
        await this.backoff(failed, t.signal)
      }
    }
  }

  async uploadMany(id: string, files: readonly BatchFile[], t: Transfer = {}): Promise<(BatchDone | SourceError)[]> {
    /** All of it is read first: one that can't be read any more fails alone, and not the request it is in. */
    const read = async (file: UploadFile) => (await cut(file, 0, file.size)).arrayBuffer()
    const bytes = await Promise.all(files.map(f => Promise.all([read(f.file), f.meta ? read(f.meta.file) : null]).catch((e: unknown) => unreadable(e))))
    checkAborted(t.signal)
    const going = files.filter((_, i) => !(bytes[i] instanceof SourceError))
    const parts = bytes.flatMap(b => (b instanceof SourceError ? [] : b.filter(part => part !== null)))
    const size = parts.reduce((n, b) => n + b.byteLength, 0)
    const send = (again: boolean) => {
      const head = new TextEncoder().encode(JSON.stringify({
        again,
        files: going.map(({ parent, file, exists, meta }) => ({ parent, name: file.name, size: file.size, exists, beside: meta && { ending: meta.ending, size: meta.file.size, exists: meta.exists } })),
      }))
      const length = new DataView(new ArrayBuffer(4))
      length.setUint32(0, head.length)
      const before = 4 + head.length
      return this.send(`/collections/${enc(id)}/batch`, new Blob([length.buffer, head, ...parts]), t.signal, n => t.progress?.(Math.max(0, n - before), size))
    }
    let failed = 0
    // Sent again, the server knows the files that got in the first time.
    const answer = going.length ? list((await this.insist(() => send(failed++ > 0), t.signal)).files) : []
    if (answer.length !== going.length) throw new SourceError('unknown', words.strange)
    const told = (a: Json) => (isObject(a.entry) && !isObject(a.error) ? this.entryOf(a.entry) : errorIn(a, 0))
    const done = answer.map((a): BatchDone | SourceError => {
      const entry = told(a)
      return entry instanceof SourceError ? entry : { entry, meta: isObject(a.beside) ? told(a.beside) : null }
    })
    return bytes.map(b => (b instanceof SourceError ? b : done.shift()!))
  }

  private async isSame(there: Json, body: Blob): Promise<boolean> {
    if (count(there.size) !== body.size) return false
    // Pages without https have no `subtle`: then the size and who added it have to do.
    if (typeof crypto === 'undefined' || !crypto.subtle || !there.hash) return there.by === (await this.hello()).me.id
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await body.arrayBuffer()))
    return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') === text(there.hash).toLowerCase()
  }

  private async pieces(id: string, parent: string | null, file: UploadFile, exists: Exists, chunk: number, t: Transfer): Promise<Entry> {
    const to = JSON.stringify([id, parent, exists])
    let upload = ''
    let received = 0
    const before = this.broken.get(file)
    this.broken.delete(file)
    if (before?.to === to) {
      try {
        received = count((await this.insist(() => this.call('GET', `/uploads/${enc(before.upload)}`, { signal: t.signal }), t.signal)).received)
        upload = before.upload
      } catch (e) {
        if (!(e instanceof SourceError) || e.kind !== 'gone') {
          if (offline(e)) this.broken.set(file, before)
          throw e
        }
      }
    }
    if (!upload) {
      const begun = await this.insist(() => this.call('POST', `/collections/${enc(id)}/uploads`, { json: { parent, name: file.name, size: file.size, exists }, signal: t.signal }), t.signal)
      upload = text(begun.id)
      if (!upload) throw new SourceError('unknown', words.strange)
    }
    const path = `/uploads/${enc(upload)}`
    try {
      for (let failed = 0, lost = false; received < file.size;) {
        checkAborted(t.signal)
        try {
          if (lost) {
            received = count((await this.call('GET', path, { signal: t.signal })).received)
            lost = false
            continue
          }
          const from = received
          t.progress?.(from, file.size)
          const answer = await this.send(`${path}?at=${from}`, await cut(file, from, Math.min(chunk, file.size - from)), t.signal, n => t.progress?.(from + n, file.size))
          const now = count(answer.received)
          if (now <= from) throw new SourceError('unknown', words.strange)
          received = now
          failed = 0
        } catch (e) {
          const outOfOrder = e instanceof CloudError && e.code === 'out_of_order'
          if ((!outOfOrder && !offline(e)) || ++failed >= this.tries) throw e
          lost = true
          if (!outOfOrder) await this.backoff(failed, t.signal)
        }
      }
      // The server reads the whole file once more here. Asked again, it answers the same entry.
      return this.entryOf(await this.insist(() => this.call('POST', `${path}/finish`, { signal: t.signal, timeoutMs: 10 * 60 * SECOND }), t.signal))
    } catch (e) {
      if (offline(e)) this.broken.set(file, { to, upload })
      else void this.call('DELETE', path).catch(() => {})
      throw e
    }
  }

  /** Again after an offline error, a few times. */
  private async insist<T>(ask: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    for (let failed = 0; ;) {
      checkAborted(signal)
      try {
        return await ask()
      } catch (e) {
        if (!offline(e) || ++failed >= this.tries) throw e
        await this.backoff(failed, signal)
      }
    }
  }

  private backoff(failed: number, signal?: AbortSignal) {
    return wait(Math.min(this.maxRetryMs, this.retryMs * 2 ** (failed - 1)), signal)
  }

  /* ---- what the wire has, as the model has it */

  private meet(people: unknown) {
    if (isObject(people)) for (const [id, name] of Object.entries(people)) if (typeof name === 'string') this.names.set(id, name)
  }

  private nameOf(id: unknown): string | null {
    return (typeof id === 'string' && this.names.get(id)) || null
  }

  private collectionOf(c: Json): Collection {
    if (!text(c.id)) throw new SourceError('unknown', words.strange)
    return {
      id: text(c.id),
      place: 'cloud',
      name: text(c.name),
      description: text(c.description),
      access: accessOf(c.access),
      everyone: everyoneOf(c.everyone),
      people: count(c.people),
      files: count(c.files),
      bytes: count(c.bytes),
      seq: count(c.seq),
    }
  }

  private entriesOf(answer: Json): Entry[] {
    if (!Array.isArray(answer.entries)) throw new SourceError('unknown', words.strange)
    this.meet(answer.people)
    return list(answer.entries).filter(e => !e.deletedAt).map(e => this.entryOf(e))
  }

  private entryOf(e: Json): Entry {
    if (!text(e.id)) throw new SourceError('unknown', words.strange)
    return {
      id: text(e.id),
      kind: e.kind === 'folder' ? 'folder' : 'file',
      parent: text(e.parent) || null,
      name: text(e.name),
      updatedAt: count(e.updatedAt),
      size: count(e.size),
      version: text(e.version),
      by: this.nameOf(e.by),
      look: e.look === 'info' || e.look === 'thumb' ? e.look : 'none',
      info: infoOf(e.info),
      versions: count(e.versions),
    }
  }

  private membersOf(a: Json): { people: Member[]; others: Person[] } {
    const person = (p: Json): Person => {
      this.names.set(text(p.id), text(p.name))
      return { id: text(p.id), handle: text(p.handle), name: text(p.name) }
    }
    return {
      people: list(a.people).map(p => ({ ...person(p), access: accessOf(p.access), since: count(p.since) })),
      others: list(a.others).map(person),
    }
  }

  /* ---- asking */

  private async call(method: string, path: string, ask: Ask = {}): Promise<Json> {
    const response = await this.ask(method, path, ask)
    const answer = parsed(new TextDecoder().decode(await this.bytes(response, ask.signal)))
    if (!isObject(answer)) throw new SourceError('unknown', words.strange)
    return answer
  }

  /** The answer once it is a good one; its body is still to be read. */
  private async ask(method: string, path: string, ask: Ask): Promise<Response> {
    return this.renewed(ask.signal, async (headers) => {
      const abort = new AbortController()
      const stop = () => abort.abort()
      ask.signal?.addEventListener('abort', stop)
      const timer = setTimeout(stop, ask.timeoutMs ?? this.timeoutMs)
      let response: Response
      let failed: string | null = null
      try {
        response = await fetch(this.config.base + path, {
          method,
          headers: { ...headers, ...ask.headers, ...(ask.json === undefined ? {} : { 'Content-Type': 'application/json' }) },
          body: ask.json === undefined ? ask.body : JSON.stringify(ask.json),
          // A download goes on after this: its body ends with the caller's signal (`pull`).
          signal: abort.signal,
          cache: 'no-store',
          credentials: this.config.credentials ?? 'omit',
        })
        if (!response.ok) failed = await response.text()
      } catch {
        checkAborted(ask.signal)
        throw this.unreachable(abort.signal.aborted ? words.slow : words.unreachable)
      } finally {
        clearTimeout(timer)
        ask.signal?.removeEventListener('abort', stop)
      }
      if (failed !== null) throw errorOf(response.status, failed)
      this.reached()
      return response
    })
  }

  /** Bytes to the server, saying how many went. Only `XMLHttpRequest` knows that; without it, a piece goes as a whole. */
  private async send(path: string, body: Blob, signal: AbortSignal | undefined, progress: (sent: number) => void): Promise<Json> {
    if (typeof XMLHttpRequest === 'undefined') return this.call('PUT', path, { body, signal, timeoutMs: 10 * 60 * SECOND })
    return this.renewed(signal, headers => new Promise<Json>((done, fail) => {
      const xhr = new XMLHttpRequest()
      let silence: ReturnType<typeof setTimeout> | undefined
      const alive = () => {
        clearTimeout(silence)
        silence = setTimeout(() => xhr.abort(), this.silenceMs)
      }
      const stop = () => xhr.abort()
      const end = (settle: () => void) => {
        clearTimeout(silence)
        signal?.removeEventListener('abort', stop)
        settle()
      }
      xhr.open('PUT', this.config.base + path)
      xhr.withCredentials = this.config.credentials === 'include'
      for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
      xhr.upload.onprogress = (e) => { alive(); progress(e.loaded) }
      xhr.onload = () => end(() => {
        if (xhr.status < 200 || xhr.status > 299) return fail(errorOf(xhr.status, xhr.responseText))
        const answer = parsed(xhr.responseText)
        if (!isObject(answer)) return fail(new SourceError('unknown', words.strange))
        this.reached()
        done(answer)
      })
      xhr.onerror = () => end(() => fail(this.unreachable(words.unreachable)))
      xhr.onabort = () => end(() => fail(signal?.aborted ? cancelled() : this.unreachable(words.slow)))
      signal?.addEventListener('abort', stop)
      alive()
      xhr.send(body)
    }))
  }

  /** Asks once more with a new token when the one there was is refused. */
  private async renewed<T>(signal: AbortSignal | undefined, ask: (headers: Record<string, string>) => Promise<T>): Promise<T> {
    checkAborted(signal)
    const headers = this.config.headers()
    try {
      return await ask(headers)
    } catch (e) {
      if (!(e instanceof CloudError) || e.status !== 401) throw e
      // Another request may have got the new one meanwhile.
      if (JSON.stringify(this.config.headers()) === JSON.stringify(headers)) {
        this.renewing ??= (this.config.renew?.() ?? Promise.resolve(false)).finally(() => { this.renewing = null })
        if (!await this.renewing) {
          this.setStatus(false, e.message)
          throw e
        }
      }
      checkAborted(signal)
      try {
        return await ask(this.config.headers())
      } catch (again) {
        if (again instanceof CloudError && again.status === 401) this.setStatus(false, again.message)
        throw again
      }
    }
  }

  private async bytes(response: Response, signal?: AbortSignal): Promise<ArrayBuffer> {
    const parts: Uint8Array<ArrayBuffer>[] = []
    let size = 0
    await this.pull(response, signal, (chunk) => { parts.push(chunk); size += chunk.length })
    const all = new Uint8Array(size)
    let at = 0
    for (const p of parts) { all.set(p, at); at += p.length }
    return all.buffer
  }

  /** Reads a body as it comes; one that goes silent counts as broken. */
  private async pull(response: Response, signal: AbortSignal | undefined, take: (chunk: Uint8Array<ArrayBuffer>) => void): Promise<void> {
    if (!response.body) return
    const reader = response.body.getReader()
    let broken = false
    const stop = () => { broken = true; void reader.cancel().catch(() => {}) }
    let silence = setTimeout(stop, this.silenceMs)
    signal?.addEventListener('abort', stop)
    try {
      checkAborted(signal)
      for (;;) {
        const { done, value } = await reader.read()
        checkAborted(signal)
        if (broken) throw new Error('silent')
        if (done) return
        clearTimeout(silence)
        silence = setTimeout(stop, this.silenceMs)
        take(value)
      }
    } catch (e) {
      stop()
      if (e instanceof SourceError) throw e
      checkAborted(signal)
      throw new SourceError('offline', words.lost)
    } finally {
      clearTimeout(silence)
      signal?.removeEventListener('abort', stop)
    }
  }

  /* ---- the stream */

  private emit(e: SourceEvent) {
    for (const fn of [...this.listeners]) fn(e)
  }

  private setStatus(online: boolean, message: string | null) {
    if (this.current.online === online && this.current.message === message) return
    this.current = { online, message }
    this.emit({ type: 'status' })
  }

  /** A request came through. While the stream is up or on its way, that one says whether we are online. */
  private reached() {
    if (!this.listeners.size) this.setStatus(true, null)
    else if (!this.stream) this.reconnect(0)
  }

  private unreachable(message: string): SourceError {
    if (!this.listeners.size) this.setStatus(false, message)
    return new SourceError('offline', message)
  }

  private reconnect(delay = Math.min(this.maxRetryMs, this.retryMs * 2 ** Math.max(0, this.failures - 1))) {
    clearTimeout(this.retryTimer)
    if (this.disposed || !this.listeners.size) return
    this.retryTimer = setTimeout(() => void this.connect(), delay)
  }

  private async connect() {
    if (this.disposed || this.stream || !this.listeners.size) return
    const abort = new AbortController()
    this.stream = abort
    let greeted = false
    let refused = false
    try {
      const response = await this.ask('GET', '/events', { headers: { Accept: 'text/event-stream' }, signal: abort.signal })
      const read = eventReader((event, data) => {
        const payload = parsed(data)
        if (event === 'hello') {
          greeted = true
          this.failures = 0
          this.setStatus(true, null)
          // What happened while nobody listened; each collection's `seq` says whether its entries changed.
          this.emit({ type: 'collections' })
        } else if (event === 'collections') this.emit({ type: 'collections' })
        else if (event === 'entries' && isObject(payload) && text(payload.collection)) this.emit({ type: 'entries', collection: text(payload.collection) })
      })
      const decoder = new TextDecoder()
      await this.pull(response, abort.signal, chunk => read(decoder.decode(chunk, { stream: true })))
      this.setStatus(false, words.lost)
    } catch (e) {
      if (!abort.signal.aborted) {
        refused = e instanceof SourceError && e.kind === 'refused'
        this.setStatus(false, e instanceof Error ? e.message : words.unreachable)
      }
    } finally {
      this.stream = null
      this.failures = greeted ? 1 : this.failures + 1
      // Refused for good: the next request that comes through brings it back (`reached`).
      if (!refused) this.reconnect()
    }
  }
}

function parsed(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

function errorOf(status: number, body: string): CloudError {
  const answer = parsed(body)
  return errorIn(isObject(answer) ? answer : {}, status)
}

/** The error in an answer. `status` 0: it is about one of many, and only its code says what it is. */
function errorIn(answer: Json, status: number): CloudError {
  const error = isObject(answer.error) ? answer.error : {}
  const code = text(error.code)
  const kind = status ? kindOfAnswer(status, code) : code === 'exists' ? 'exists' : /^no_/.test(code) ? 'gone' : code === 'not_allowed' ? 'refused' : 'invalid'
  return new CloudError(kind, text(error.message) || (status === 413 ? words.tooLarge : status ? words.answered(status) : words.strange), status, code, answer)
}

const unreadable = (e: unknown) => (e instanceof SourceError ? e : new SourceError('unknown', e instanceof Error ? e.message : String(e)))

/** The bytes from the disk; a file someone is still writing may have become shorter. */
async function cut(file: UploadFile, at: number, length: number): Promise<Blob> {
  const blob = length ? await file.slice(at, length) : new Blob([])
  if (blob.size !== length) throw new SourceError('invalid', words.shrunk)
  return blob
}
