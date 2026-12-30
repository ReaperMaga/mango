/**
 * A planner server's space (`plugins/planner/server/`, its `PROTOCOL.md`): documents read and written over HTTP, and
 * everyone's writes heard as they happen on an event stream, which comes back by itself after a lost connection.
 *
 * Chat links mean something on this computer only: they are taken out of what is sent, kept here (`storage`), and put
 * back into what is read. Other people's links never show.
 *
 * The store holds changes that wait (`offline`, `signedOut`). What was read is kept (`cache.ts`) and shown while the server
 * cannot be reached.
 *
 * A connection can be dead without anyone saying so: a laptop slept, a router forgot it. So the server is taken as gone
 * when it has been silent for longer than its pings, no attempt may hang, and whatever hints at a change (the window is
 * looked at again, the network is back, a request failed) has it looked at at once.
 */

import type { PluginStorageApi } from '../host.ts'
import { isPersonId, isPersonName, newId, type People, type Person } from '../model.ts'
import { applyPatch, isObject, isSafeKey, type JsonObject, type PatchOp } from '../patch.ts'
import type { DocCache } from './cache.ts'
import { SourceError, type PlannerSource, type PresenceAt, type Present, type SourceDoc, type SourceErrorKind, type SourceOp, type SourceStatus } from './source.ts'

export const PROTOCOL = 1

export interface RemoteConfig {
  /** `https://planner.example.com`, without a trailing slash. */
  readonly url: string
  readonly token: string
}

export interface RemoteHello {
  readonly protocol: number
  readonly server: string
  readonly space: { readonly id: string; readonly name: string }
  readonly role: 'read' | 'write'
  /** The person this token is for. Null from a server older than people. */
  readonly me: { readonly id: string; readonly name: string } | null
  readonly seq: number
  /** What else it can do: `presence`. */
  readonly features?: readonly string[]
}

export interface RemoteHost {
  readonly storage: Pick<PluginStorageApi, 'get' | 'set'>
  readonly log: { warn(...args: unknown[]): void }
  /** Left out: the global one. */
  readonly fetch?: typeof fetch
}

export interface RemoteOptions {
  /** How long a request may take, or be silent while its answer comes. */
  readonly timeoutMs?: number
  /** How long the event stream may take to begin. */
  readonly connectMs?: number
  /** The first wait before connecting again; it doubles up to `maxRetryMs`. */
  readonly retryMs?: number
  readonly maxRetryMs?: number
  /** Without a byte from the server (it pings every 25 s), the stream counts as lost. */
  readonly silenceMs?: number
  /** How often it says it is still there, for who is online. */
  readonly presenceMs?: number
  /** Keeps what was read. */
  readonly cache?: DocCache | null
  /** Who the server last said this token is for, and in which space: names what is kept. */
  readonly said?: RemoteHello | null
  /** What is kept is under this name, where it began before the server said all of that (`spaceKey` of `said` otherwise). */
  readonly key?: string
}

/** `https://host:port/path` as the server is addressed, or null when it is not an address. */
export function serverUrl(input: string): string | null {
  let text = input.trim()
  if (!text) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname || url.username || url.password) return null
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

const SECOND = 1000
const STATUS_CONNECTING: SourceStatus = { online: false, readonly: false, message: 'Connecting to the planner server…', state: 'connecting' }
/** Bytes a second at the least: a large change over a slow line may take longer than a small one. */
const SLOWEST = 50_000

type Chats = Record<string, number>
type ChatsBook = Record<string, Chats>

/**
 * An error the planner server answered, by the protocol's table. Without one of its codes something else answered, a
 * proxy while the server is down as a rule: that says nothing about a change, which goes on waiting.
 */
function errorOf(status: number, answer: unknown): SourceError {
  const error = isObject(answer) && isObject(answer.error) ? answer.error : {}
  const code = typeof error.code === 'string' && /^[a-z_]+$/.test(error.code) ? error.code : ''
  const said = typeof error.message === 'string' && error.message ? error.message : ''
  // Whoever it was: as large as this it never gets through.
  if (status === 413) return new SourceError('invalid', said || 'That is more than the planner server takes at once.')
  if (!code) return new SourceError('offline', `The planner server cannot be reached: something else answered (${status}).`)
  return new SourceError(kindOfError(status, code), said || `The planner server answered ${status}.`)
}
function kindOfError(status: number, code: string): SourceErrorKind {
  if (status === 401 || code === 'unauthorized') return 'signedOut'
  if (status === 403 || code === 'forbidden') return 'refused'
  // No such route is not about the change either.
  if (status === 404 || status === 429 || status === 502 || status === 503 || status === 504) return 'offline'
  return status >= 400 && status < 500 ? 'invalid' : 'unknown'
}

function isDocShape(v: unknown): v is SourceDoc {
  if (!isObject(v)) return false
  return (v.kind === 'collection' || v.kind === 'item') && typeof v.id === 'string' && typeof v.collectionId === 'string'
    && typeof v.seq === 'number' && (v.data === null || isObject(v.data))
}

function docsOf(answer: unknown): SourceDoc[] {
  const list = isObject(answer) && Array.isArray(answer.docs) ? answer.docs : null
  if (!list) throw new SourceError('offline', 'The planner server answered something this version of the planner does not read.')
  return (list as unknown[]).filter(isDocShape).map(d => ({
    kind: d.kind,
    id: d.id,
    collectionId: d.collectionId,
    seq: d.seq,
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : 0,
    updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
    data: d.data,
  }))
}

function chatsOf(v: unknown): Chats {
  const out: Chats = {}
  if (Array.isArray(v)) v.forEach((id, i) => { if (typeof id === 'string' && isSafeKey(id)) out[id] = i })
  else if (isObject(v)) for (const [id, at] of Object.entries(v)) if (isSafeKey(id)) out[id] = typeof at === 'number' ? at : 0
  return out
}

/** Reads `event:` / `data:` blocks out of a byte stream as it comes. */
export class EventReader {
  private buffer = ''
  private event = ''
  private data: string[] = []
  private readonly emit: (event: string, data: string) => void

  constructor(emit: (event: string, data: string) => void) {
    this.emit = emit
  }

  push(text: string) {
    this.buffer += text
    for (;;) {
      const at = this.buffer.search(/\r\n|\r|\n/)
      if (at < 0) return
      const line = this.buffer.slice(0, at)
      this.buffer = this.buffer.slice(at + (this.buffer.startsWith('\r\n', at) ? 2 : 1))
      this.line(line)
    }
  }

  private line(line: string) {
    if (line === '') {
      if (this.data.length) this.emit(this.event || 'message', this.data.join('\n'))
      this.event = ''
      this.data = []
      return
    }
    if (line.startsWith(':')) return
    const colon = line.indexOf(':')
    const field = colon < 0 ? line : line.slice(0, colon)
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
    if (field === 'event') this.event = value
    else if (field === 'data') this.data.push(value)
  }
}

/** A person as the server sends them, checked; null when it is not one. */
export function personOf(v: unknown): Person | null {
  if (!isObject(v) || !isPersonId(v.id) || !isPersonName(v.name)) return null
  return { id: v.id, name: v.name, active: v.active !== false }
}

/** The answer of `GET /v1/people` (and `POST /v1/me`), checked. */
function peopleOf(answer: unknown, me: string | null): People {
  const a = isObject(answer) ? answer : {}
  const seen = new Set<string>()
  const all = (Array.isArray(a.people) ? a.people : []).flatMap((v) => {
    const p = personOf(v)
    if (!p || seen.has(p.id)) return []
    seen.add(p.id)
    return [p]
  })
  return { me: personOf(a.me)?.id ?? me, all }
}

/** Asks the server who it is and what this token may do. Throws a `SourceError` otherwise. */
export async function hello(config: RemoteConfig, fetcher: typeof fetch = globalThis.fetch, timeoutMs = 15 * SECOND): Promise<RemoteHello> {
  const answer = await request(config, fetcher, timeoutMs, 'GET', '/v1/hello')
  return checkHello(answer)
}

function checkHello(answer: unknown): RemoteHello {
  const a = isObject(answer) ? answer : {}
  const space = isObject(a.space) ? a.space : {}
  if (typeof a.protocol !== 'number' || typeof space.id !== 'string') {
    throw new SourceError('invalid', 'That address does not answer like a planner server.')
  }
  if (a.protocol !== PROTOCOL) {
    throw new SourceError('invalid', `The planner server speaks version ${a.protocol} of the protocol, this planner ${PROTOCOL}. Update the older one.`)
  }
  return {
    protocol: a.protocol,
    server: typeof a.server === 'string' ? a.server : '',
    space: { id: space.id, name: typeof space.name === 'string' && space.name ? space.name : space.id },
    role: a.role === 'write' ? 'write' : 'read',
    me: personOf(a.me),
    seq: typeof a.seq === 'number' ? a.seq : 0,
    features: Array.isArray(a.features) ? a.features.filter(f => typeof f === 'string') : [],
  }
}

/** What a space is called beside "This computer": its name, or the server's where every space has the same one (Mango Cloud). */
export const spaceLabel = (url: string, space: RemoteHello['space']): string => (space.id === 'mango' ? new URL(url).host : space.name)

/** Which space of which server, and as whom. It ends with `#` before the server said the latter. */
export const spaceKey = (url: string, said: RemoteHello | null | undefined) => `${url}#${said?.space.id ?? ''}#${said?.me?.id ?? ''}`

/** The list of who is there, checked. */
function presentOf(payload: unknown): Present[] {
  const list = isObject(payload) && Array.isArray(payload.present) ? payload.present as unknown[] : []
  return list.flatMap((v): Present[] => {
    if (!isObject(v) || typeof v.client !== 'string' || !isPersonId(v.person)) return []
    const at = isObject(v.at) && typeof v.at.collectionId === 'string'
      ? { collectionId: v.at.collectionId, ...(typeof v.at.itemId === 'string' ? { itemId: v.at.itemId } : {}) }
      : null
    return [{
      client: v.client,
      person: v.person,
      at,
      since: typeof v.since === 'number' ? v.since : 0,
      ...(typeof v.device === 'string' && v.device ? { device: v.device.slice(0, 100) } : {}),
    }]
  })
}

/** A text as it arrives: `heard` with every piece, so only silence counts as too long. */
async function textOf(response: Response, heard: () => void): Promise<string> {
  const body = response.body?.getReader()
  if (!body) return response.text()
  const decoder = new TextDecoder()
  let text = ''
  for (;;) {
    const { done, value } = await body.read()
    if (done) return text + decoder.decode()
    heard()
    text += decoder.decode(value, { stream: true })
  }
}

async function request(config: RemoteConfig, fetcher: typeof fetch, timeoutMs: number, method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
  const abort = new AbortController()
  const sent = body === undefined ? undefined : JSON.stringify(body)
  let timer = setTimeout(() => abort.abort(), timeoutMs + ((sent?.length ?? 0) / SLOWEST) * SECOND)
  const heard = () => {
    clearTimeout(timer)
    timer = setTimeout(() => abort.abort(), timeoutMs)
  }
  let response: Response
  let text: string
  try {
    response = await fetcher(config.url + path, {
      method,
      headers: { Authorization: `Bearer ${config.token}`, ...(sent === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: sent,
      signal: abort.signal,
      cache: 'no-store',
      credentials: 'omit',
    })
    heard()
    // An answer cut off is no answer: a write it was for may have been made, and is tried again under the same id.
    text = await textOf(response, heard)
  } catch {
    throw new SourceError('offline', abort.signal.aborted
      ? 'The planner server did not answer in time.'
      : 'The planner server cannot be reached.')
  } finally {
    clearTimeout(timer)
  }
  let answer: unknown = null
  try {
    answer = JSON.parse(text)
  } catch {
    if (response.ok) throw new SourceError('offline', 'The planner server cannot be reached: a web page answered instead.')
  }
  if (response.ok) return answer
  throw errorOf(response.status, answer)
}

export class RemoteSource implements PlannerSource {
  label: string
  /** The space and person this is for. The same for as long as it lives, whatever token it has. */
  readonly key: string
  /** Names this window to the server, for who is online. */
  readonly client = newId()
  private config: RemoteConfig
  private readonly host: RemoteHost
  private readonly fetcher: typeof fetch
  private readonly timeoutMs: number
  private readonly retryMs: number
  private readonly maxRetryMs: number
  private readonly silenceMs: number
  private readonly connectMs: number
  private readonly presenceMs: number
  private readonly cache: DocCache | null
  /** What the server last said of the space and this token. */
  said: RemoteHello | null = null
  private readonly chatsKey: string

  private current: SourceStatus = STATUS_CONNECTING
  private readonly handlers = new Set<(docs: SourceDoc[]) => void>()
  private readonly resyncs = new Set<(reset?: boolean) => void>()
  private readonly statusHandlers = new Set<(status: SourceStatus) => void>()
  private readonly peopleHandlers = new Set<() => void>()
  private readonly presenceHandlers = new Set<(present: readonly Present[]) => void>()
  /** Who may be assigned, as last heard; null until the stream said who this token is. */
  private people: People | null = null
  private peopleAsked: Promise<void> | null = null

  /** The last `seq` heard on the stream: where it goes on after a lost connection. */
  private seq = 0
  /** Read before the stream said where the space stands: what the first read missed since is asked for then. */
  private readBefore: number | null = null
  private heard = false
  /** The token may only read. */
  private readOnly: boolean
  /** The lists kept since Mango was started, `''` for the collections. */
  private readonly keeping = new Set<string>()
  /** What shows was kept from before: it is read again once the server answers. */
  private stale = false
  private stream: AbortController | null = null
  /** When the attempt or stream began, and when the server last said anything on it. */
  private begunAt = 0
  private heardAt = 0
  private probing = false
  private at: PresenceAt | null = null
  /** The server tells who is online. */
  private presence = false
  private atTimer: ReturnType<typeof setTimeout> | undefined
  /** Notices that the computer slept: the clock moved on without it. */
  private readonly watch: ReturnType<typeof setInterval>
  private watchedAt = Date.now()
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private silence: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  private disposed = false
  private readonly onNetwork = () => this.wake(true)
  private readonly onLook = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    // The server may have been updated since.
    if (this.current.state === 'outdated') this.restart()
    else this.wake()
  }

  constructor(config: RemoteConfig, host: RemoteHost, options: RemoteOptions = {}) {
    this.config = config
    this.host = host
    this.fetcher = host.fetch ?? ((...args) => globalThis.fetch(...args))
    this.timeoutMs = options.timeoutMs ?? 30 * SECOND
    this.retryMs = options.retryMs ?? SECOND
    this.maxRetryMs = options.maxRetryMs ?? 10 * SECOND
    this.silenceMs = options.silenceMs ?? 40 * SECOND
    this.connectMs = options.connectMs ?? 12 * SECOND
    this.presenceMs = options.presenceMs ?? 25 * SECOND
    this.cache = options.cache ?? null
    this.label = new URL(config.url).host
    this.key = options.key ?? spaceKey(config.url, options.said)
    this.readOnly = options.said?.role === 'read'
    this.chatsKey = `remoteChats:${config.url}`
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onNetwork)
      window.addEventListener('focus', this.onLook)
      document.addEventListener('visibilitychange', this.onLook)
    }
    this.watch = setInterval(() => this.look(), 5 * SECOND)
    void this.connect()
  }

  /* ---- reading */

  async loadCollections(): Promise<SourceDoc[]> {
    return this.read('/v1/collections', '')
  }

  async loadItems(collectionId: string, fresh = false): Promise<SourceDoc[]> {
    return this.read(`/v1/collections/${encodeURIComponent(collectionId)}/items`, collectionId, fresh)
  }

  async keptCollections(): Promise<SourceDoc[] | null> {
    const docs = await this.cache?.read(this.key, '')
    if (!docs) return null
    this.stale = true
    this.keeping.add('')
    return this.withChats(docs)
  }

  private async read(path: string, list: string, fresh = false): Promise<SourceDoc[]> {
    try {
      const answer = await this.call('GET', path)
      const docs = docsOf(answer)
      if (!this.heard && isObject(answer) && typeof answer.seq === 'number') this.readBefore = Math.min(this.readBefore ?? answer.seq, answer.seq)
      this.keeping.add(list)
      void this.cache?.replace(this.key, list, docs)
      return this.withChats(docs)
    } catch (e) {
      // Out of reach: what it said last, if it was ever asked. A token that ended shows nothing more.
      const kept = !fresh && e instanceof SourceError && e.kind === 'offline' ? await this.cache?.read(this.key, list) : null
      if (!kept) throw e
      this.stale = true
      this.keeping.add(list)
      // Only this request failed: no new greeting will come to have it read again.
      if (this.current.online) setTimeout(() => { if (this.current.online) this.freshen() }, 3 * this.retryMs)
      return this.withChats(kept)
    }
  }

  private freshen() {
    if (this.disposed || !this.stale) return
    this.stale = false
    this.resync()
  }

  /** What is heard is kept as well, also of a list that was read before Mango was started. */
  private keep(docs: readonly SourceDoc[]) {
    const mine = docs.filter(d => d.seq > 0)
    if (mine.length) void this.cache?.put(this.key, mine)
  }

  /* ---- writing */

  async write(ops: readonly SourceOp[], mutationId: string): Promise<SourceDoc[]> {
    if (this.current.state === 'signedOut') throw new SourceError('signedOut', this.current.message ?? 'The planner server does not accept the access token any more.')
    if (this.current.readonly) {
      // Only what the server says of the token is about the change. Speaking another version, it may take it once one of them is updated.
      throw new SourceError(this.current.online || this.readOnly ? 'refused' : 'offline', this.current.message ?? 'The planner server only lets this token read.')
    }
    const sent = ops.map((op): SourceOp => {
      if (op.kind !== 'item') return op
      if (op.op === 'create') {
        if (op.data.chats === undefined) return op
        const { chats: _chats, ...data } = op.data
        return { ...op, data }
      }
      if (op.op === 'patch') return { ...op, patch: op.patch.filter(p => p.path[0] !== 'chats') }
      return op
    })
    const answer = await this.call('POST', '/v1/write', { mutationId, ops: sent })
    // Written: the links change here too. As they are now: another window may have changed others meanwhile.
    const book = this.chats()
    let changed = false
    for (const op of ops) {
      if (op.kind !== 'item') continue
      if (op.op === 'create' && op.data.chats !== undefined) {
        // A create that found the document there changes nothing, links included.
        if (book[op.id] === undefined) {
          const chats = chatsOf(op.data.chats)
          if (Object.keys(chats).length) book[op.id] = chats
          changed = true
        }
      } else if (op.op === 'patch') {
        const local: PatchOp[] = op.patch.filter(p => p.path[0] === 'chats')
        if (!local.length) continue
        const next = chatsOf(applyPatch({ chats: book[op.id] ?? {} }, local).chats)
        if (Object.keys(next).length) book[op.id] = next
        else delete book[op.id]
        changed = true
      } else if (op.op === 'delete' && book[op.id]) {
        delete book[op.id]
        changed = true
      }
    }
    if (changed) {
      try {
        this.host.storage.set(this.chatsKey, book)
      } catch (e) {
        // The rest is written; that it was not would be wrong to say.
        this.host.log.warn('Keeping the chats of an item:', e)
      }
    }
    const docs = docsOf(answer)
    // Made here: what is in it is known from the start, so it is there offline though it was never read.
    for (const op of ops) if (op.op === 'create' && op.kind === 'collection' && !this.keeping.has(op.id)) {
      this.keeping.add(op.id)
      void this.cache?.replace(this.key, op.id, [])
    }
    this.keep(docs)
    return this.withChats(docs, book)
  }

  /* ---- hearing */

  subscribe(handler: (docs: SourceDoc[]) => void, resync?: (reset?: boolean) => void): () => void {
    this.handlers.add(handler)
    if (resync) this.resyncs.add(resync)
    return () => {
      this.handlers.delete(handler)
      if (resync) this.resyncs.delete(resync)
    }
  }

  status(): SourceStatus {
    return this.current
  }

  /* ---- people */

  peopleOf(_collectionId?: string): People | null {
    return this.people
  }

  /** Who this token was when last connected, until the stream says again. Only the id: a name may have changed since. */
  knownAs(me: string | null) {
    if (!this.people && me) this.people = { me, all: [] }
  }

  refreshPeople(_collectionId?: string): void {
    if (!this.peopleAsked && !this.disposed && this.people) this.peopleAsked = this.askPeople().finally(() => { this.peopleAsked = null })
  }

  /** Gives this token's person a new name. Throws a `SourceError` with what to tell the user. */
  async rename(name: string): Promise<void> {
    const answer = await this.call('POST', '/v1/me', { name })
    this.setPeople(peopleOf(answer, this.people?.me ?? null))
  }

  onPeople(handler: () => void): () => void {
    this.peopleHandlers.add(handler)
    return () => { this.peopleHandlers.delete(handler) }
  }

  private setPeople(people: People | null) {
    const p = this.people
    if (p === people || (p && people && JSON.stringify(p) === JSON.stringify(people))) return
    this.people = people
    for (const h of [...this.peopleHandlers]) h()
  }

  private async askPeople() {
    try {
      const answer = await request(this.config, this.fetcher, this.timeoutMs, 'GET', '/v1/people')
      this.setPeople(peopleOf(answer, this.people?.me ?? null))
    } catch (e) {
      this.host.log.warn('Reading the people of the planner server:', e)
    }
  }

  onStatus(handler: (status: SourceStatus) => void): () => void {
    this.statusHandlers.add(handler)
    return () => { this.statusHandlers.delete(handler) }
  }

  /* ---- who is online */

  /** Everyone's windows, this one too; empty while offline, and from a server that does not tell. */
  onPresence(handler: (present: readonly Present[]) => void): () => void {
    this.presenceHandlers.add(handler)
    return () => { this.presenceHandlers.delete(handler) }
  }

  /** Where this window is, for the others. Null: nowhere they could see. */
  here(at: PresenceAt | null) {
    if (this.at?.collectionId === at?.collectionId && this.at?.itemId === at?.itemId) return
    this.at = at
    clearTimeout(this.atTimer)
    // Clicking through pages says one thing at the end.
    this.atTimer = setTimeout(() => this.sayHere(), Math.min(300, this.presenceMs))
  }

  private sayHere() {
    clearTimeout(this.atTimer)
    if (this.disposed || !this.presence || !this.current.online) return
    this.atTimer = setTimeout(() => this.sayHere(), this.presenceMs)
    // The stream says when something is wrong; this one can be missed.
    this.call('POST', '/v1/presence', { client: this.client, at: this.at }).catch(() => {})
  }

  private setPresent(present: readonly Present[]) {
    for (const h of [...this.presenceHandlers]) h(present)
  }

  /* ---- the token */

  /** A new token for the same space and person: goes on where it was. */
  renew(token: string) {
    if (this.disposed) return
    this.config = { ...this.config, token }
    if (this.current.state === 'signedOut') this.setStatus(STATUS_CONNECTING)
    this.restart()
  }

  /** Looks at the server now rather than at the next attempt. */
  retry() {
    if (!this.current.online) this.restart()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    clearTimeout(this.retryTimer)
    clearTimeout(this.silence)
    clearTimeout(this.atTimer)
    clearInterval(this.watch)
    this.stream?.abort()
    this.presenceHandlers.clear()
    this.handlers.clear()
    this.resyncs.clear()
    this.statusHandlers.clear()
    this.peopleHandlers.clear()
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onNetwork)
      window.removeEventListener('focus', this.onLook)
      document.removeEventListener('visibilitychange', this.onLook)
    }
  }

  /* ---- internals */

  private async call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const { token } = this.config
    try {
      const answer = await request(this.config, this.fetcher, this.timeoutMs, method, path, body)
      // It can be reached: the stream need not wait for its turn.
      if (!this.current.online) this.wake()
      return answer
    } catch (e) {
      if (e instanceof SourceError && !this.disposed) {
        // Not when it was renewed while this was under way.
        if (e.kind === 'signedOut' && token === this.config.token) this.signedOut(e.message)
        else if (e.kind === 'offline' && this.current.online) void this.probe()
      }
      throw e
    }
  }

  private signedOut(message: string) {
    const old = this.stream
    this.stream = null
    old?.abort()
    clearTimeout(this.retryTimer)
    clearTimeout(this.silence)
    this.setStatus({ online: false, readonly: true, message, state: 'signedOut' })
  }

  private setStatus(status: SourceStatus) {
    const c = this.current
    if (c.online === status.online && c.readonly === status.readonly && c.message === status.message && c.state === status.state) return
    this.current = status
    if (!status.online) {
      clearTimeout(this.atTimer)
      this.setPresent([])
    }
    for (const h of [...this.statusHandlers]) h(status)
  }

  private chats(): ChatsBook {
    const v = this.host.storage.get<unknown>(this.chatsKey)
    if (!isObject(v)) return {}
    const out: ChatsBook = {}
    for (const [id, chats] of Object.entries(v)) if (isSafeKey(id)) out[id] = chatsOf(chats)
    return out
  }

  /** Items with this computer's links, and nobody else's. */
  private withChats(docs: SourceDoc[], book = this.chats()): SourceDoc[] {
    return docs.map((d) => {
      if (d.kind !== 'item' || !d.data) return d
      const { chats: _theirs, ...data } = d.data
      // As the store makes items: with their links, none is an empty object.
      return { ...d, data: { ...data, chats: book[d.id] ?? {} } as JsonObject }
    })
  }

  private deliver(docs: SourceDoc[]) {
    if (!docs.length) return
    this.keep(docs)
    const withChats = this.withChats(docs)
    for (const h of [...this.handlers]) h(withChats)
  }

  private resync(reset = false) {
    for (const r of [...this.resyncs]) r(reset)
  }

  private reconnectSoon() {
    if (this.disposed) return
    clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => { void this.connect() }, Math.min(this.maxRetryMs, this.retryMs * 2 ** Math.max(0, this.failures - 1)))
  }

  /** Lets go of the stream or the attempt under way, and connects anew. */
  private restart() {
    if (this.disposed) return
    const old = this.stream
    this.stream = null
    old?.abort()
    this.failures = 0
    void this.connect()
  }

  /**
   * Something changed: the window is looked at again, the network is back, the server answered something. A stream that
   * missed a ping is dead, and an attempt that hangs was made on a connection that is.
   */
  private wake(network = false) {
    if (this.disposed || this.current.state === 'signedOut' || this.current.state === 'outdated') return
    const now = Date.now()
    if (!this.stream) this.restart()
    else if (!this.current.online) {
      if (network || now - this.begunAt > 3 * SECOND) this.restart()
    } else if (now - this.heardAt > 0.7 * this.silenceMs) this.restart()
    else if (network) void this.probe()
  }

  private look() {
    const now = Date.now()
    const slept = now - this.watchedAt > 20 * SECOND
    this.watchedAt = now
    if (slept) this.wake(true)
  }

  /** Asks the server something small: without an answer the stream is dead too, however long its next ping would take. */
  private async probe() {
    if (this.probing || this.disposed) return
    this.probing = true
    const stream = this.stream
    try {
      await request(this.config, this.fetcher, Math.min(5 * SECOND, this.timeoutMs), 'GET', '/v1/hello')
    } catch (e) {
      if (!this.disposed && this.stream === stream && e instanceof SourceError && e.kind === 'offline') stream?.abort()
    } finally {
      this.probing = false
    }
  }

  private keepAlive(ms = this.silenceMs) {
    this.heardAt = Date.now()
    clearTimeout(this.silence)
    this.silence = setTimeout(() => this.stream?.abort(), ms)
  }

  private async connect() {
    if (this.disposed || this.stream) return
    clearTimeout(this.retryTimer)
    const abort = new AbortController()
    this.stream = abort
    this.begunAt = Date.now()
    /** Another attempt took over, or a token ended: nothing here counts any more. */
    const over = () => this.disposed || this.stream !== abort
    // Known since the stream first said it: 0 is a place to go on from, too.
    const since = this.heard ? this.seq : null
    let helloSeen = false
    let refused = false
    // An attempt may not hang either.
    this.keepAlive(this.connectMs)
    try {
      const response = await this.fetcher(`${this.config.url}/v1/events?client=${this.client}${since === null ? '' : `&since=${since}`}`, {
        headers: { Authorization: `Bearer ${this.config.token}`, Accept: 'text/event-stream' },
        signal: abort.signal,
        cache: 'no-store',
        credentials: 'omit',
      })
      if (over()) return
      if (!response.ok || !response.body) {
        const { kind, message } = errorOf(response.status, await response.json().catch(() => null))
        if (over()) return
        refused = kind === 'signedOut' || kind === 'refused'
        if (kind === 'signedOut') this.signedOut(message)
        else this.setStatus({ online: false, readonly: refused || this.readOnly, message })
        return
      }
      const reader = new EventReader((event, data) => {
        if (over()) return
        let payload: unknown
        try {
          payload = JSON.parse(data)
        } catch {
          return
        }
        if (event === 'hello') {
          const said = checkHello(payload)
          helloSeen = true
          this.greeted(said, since)
        } else if (event === 'docs' && isObject(payload)) {
          const docs = docsOf(payload)
          if (typeof payload.seq === 'number') this.seq = Math.max(this.seq, payload.seq)
          this.deliver(docs)
        } else if (event === 'people') {
          // Someone was renamed, or given a token: who there is is asked again.
          this.refreshPeople()
        } else if (event === 'presence') {
          this.setPresent(presentOf(payload))
        } else if (event === 'resync' && isObject(payload)) {
          if (typeof payload.seq === 'number') this.seq = payload.seq
          this.resync()
        }
      })
      const decoder = new TextDecoder()
      const body = response.body.getReader()
      for (;;) {
        const { done, value } = await body.read()
        if (done || over()) break
        reader.push(decoder.decode(value, { stream: true }))
        if (over()) break
        this.keepAlive(helloSeen ? this.silenceMs : this.connectMs)
      }
      if (!over()) this.setStatus({ online: false, readonly: this.readOnly, message: 'The connection to the planner server was lost.' })
    } catch (e) {
      if (!over()) {
        const outdated = e instanceof SourceError && e.kind === 'invalid'
        refused = outdated
        this.setStatus({ online: false, readonly: outdated || this.readOnly, message: e instanceof SourceError ? e.message : 'The planner server cannot be reached.', ...(outdated ? { state: 'outdated' } : {}) })
      }
    } finally {
      const mine = !over()
      abort.abort()
      if (mine) {
        clearTimeout(this.silence)
        this.stream = null
        if (!refused) {
          this.failures = helloSeen ? 1 : this.failures + 1
          this.reconnectSoon()
        }
      }
    }
  }

  /** The stream is up: where the space stands, and what this token may do. */
  private greeted(h: RemoteHello, since: number | null) {
    this.said = h
    this.label = spaceLabel(this.config.url, h.space)
    const behind = h.seq < this.seq
    const missed = since === null && this.readBefore !== null && this.readBefore < h.seq ? this.readBefore : null
    // With `since`, what was missed comes next on the stream and moves `seq` on.
    if (since === null || behind) this.seq = h.seq
    this.heard = true
    this.readOnly = h.role !== 'write'
    this.presence = !!h.features?.includes('presence')
    this.failures = 0
    // Who this token is may have changed with it; who else there is, too. A server older than people has none.
    const me = h.me
    if (!me) this.setPeople(null)
    else {
      const all = this.people?.all ?? []
      this.setPeople({
        me: me.id,
        all: all.some(p => p.id === me.id) ? all.map(p => (p.id === me.id ? { ...p, name: me.name } : p)) : [...all, { ...me, active: h.role === 'write' }],
      })
      this.refreshPeople()
    }
    this.setStatus({ online: true, readonly: h.role !== 'write', ...(h.role !== 'write' ? { message: `Your access to ${h.space.name} is read only.` } : {}) })
    if (this.presence) this.sayHere()
    // The server was reset, or lost what it had: everything again. So is what was only kept from before.
    if (behind) {
      this.stale = false
      this.resync(true)
    } else if (this.stale) this.freshen()
    else if (missed !== null) void this.catchUp(missed)
  }

  /** What was written between a read and the stream. */
  private async catchUp(since: number) {
    try {
      for (let from = since, more = true; more && !this.disposed;) {
        const answer = await this.call('GET', `/v1/changes?since=${from}`)
        if (!isObject(answer) || answer.resync === true) return this.resync()
        this.deliver(docsOf(answer))
        more = answer.more === true && typeof answer.seq === 'number' && answer.seq > from
        if (typeof answer.seq === 'number') from = answer.seq
      }
    } catch (e) {
      this.host.log.warn('Catching up with the planner server:', e)
      this.resync()
    }
  }
}
