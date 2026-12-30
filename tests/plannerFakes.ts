/** Stand-ins the planner's tests share: a planner server and this computer's source in memory, and faults for the server to have. */
import { applyPatch } from '../plugins/planner/src/patch.ts'
import type { DocCache } from '../plugins/planner/src/data/cache.ts'
import type { PluginDataApi, PluginDataOp, PluginDoc } from '../plugins/planner/src/host.ts'
import type { PlannerSource, SourceDoc, SourceOp, SourceStatus } from '../plugins/planner/src/data/source.ts'

/* ---------------------------------------------------------------- a planner server, in memory */

type Doc = SourceDoc
export const URL_ = 'https://planner.test'

export class FakeServer {
  docs = new Map<string, Doc>()
  seq = 0
  mutations = new Map<string, string[]>()
  tokens = new Map([['pls_write', 'write'], ['pls_read', 'read']])
  /** The person each token is for. */
  persons = new Map([['pls_write', 'per_ana'], ['pls_read', 'per_wall']])
  /** Everyone in the space; null: a server older than people. */
  people: Array<{ id: string; name: string; active: boolean }> | null = [
    { id: 'per_ana', name: 'Ana', active: true },
    { id: 'per_ben', name: 'Ben', active: true },
    { id: 'per_wall', name: 'Wall screen', active: false },
  ]

  person(token: string) {
    const id = this.persons.get(token)
    const p = this.people?.find(x => x.id === id)
    return p ? { id: p.id, name: p.name } : undefined
  }
  streams = new Set<{ push(event: string, data: unknown): void; close(): void }>()
  requests: Array<{ method: string; path: string; body?: unknown }> = []
  down = false
  /** Answers a request itself, or lets it through: a fault. `null` never answers. */
  fault: ((path: string, method: string) => Promise<Response> | Response | undefined) | null = null
  present: Array<{ client: string; person: string; at: unknown }> = []
  /** What `hello` says it can do besides. */
  features: string[] = []

  key = (kind: string, id: string) => `${kind}/${id}`

  write(ops: SourceOp[], mutationId: string) {
    const named: string[] = []
    if (!this.mutations.has(mutationId)) {
      const changed = new Map<string, Doc>()
      for (const op of ops) {
        const k = this.key(op.kind, op.id)
        if (!named.includes(k)) named.push(k)
        const now = changed.get(k) ?? this.docs.get(k)
        let data = now?.data ?? null
        if (op.op === 'create') { if (!data) data = op.data }
        else if (op.op === 'patch') { if (data) data = applyPatch(data, op.patch) }
        else data = null
        if (data === (now?.data ?? null)) continue
        changed.set(k, { kind: op.kind, id: op.id, collectionId: op.collectionId, seq: 0, createdAt: now?.createdAt || 1, updatedAt: 2, data })
      }
      if (changed.size) {
        const seq = ++this.seq
        const out = [...changed.values()].map(d => ({ ...d, seq }))
        out.forEach(d => this.docs.set(this.key(d.kind, d.id), d))
        this.publish(seq, out)
      }
      this.mutations.set(mutationId, named)
    }
    const list = this.mutations.get(mutationId)!
    return list.map(k => this.docs.get(k) ?? { kind: k.split('/')[0], id: k.split('/')[1], collectionId: '', seq: 0, createdAt: 0, updatedAt: 0, data: null })
  }

  publish(seq: number, docs: Doc[]) {
    for (const s of this.streams) s.push('docs', { seq, docs: structuredClone(docs) })
  }

  /** Someone else's write. */
  others(ops: SourceOp[]) {
    return this.write(ops, `other-${Math.random()}`)
  }

  hello(role: string, me?: { id: string; name: string }) {
    return { protocol: 1, server: 'fake', space: { id: 'team', name: 'Team' }, role, ...(me ? { me } : {}), seq: this.seq, ...(this.features.length ? { features: this.features } : {}) }
  }

  fetch: typeof fetch = async (input, init) => {
    if (this.down) throw new TypeError('fetch failed')
    const url = new URL(String(input))
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    this.requests.push({ method, path: url.pathname + url.search, body })
    const auth = String((init?.headers as Record<string, string>)?.Authorization ?? '')
    const role = this.tokens.get(auth.replace(/^Bearer /, ''))
    const me = this.person(auth.replace(/^Bearer /, ''))
    const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } })
    if (!role) return json(401, { error: { code: 'unauthorized', message: 'Not a token of this server.' } })
    const path = url.pathname
    const wrong = this.fault?.(path, method)
    if (wrong) {
      // As a browser does: a request given up ends with an error.
      return Promise.race([wrong, new Promise<never>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))])
    }
    if (path === '/v1/hello') return json(200, this.hello(role, me))
    if (path === '/v1/presence' && method === 'POST') {
      const p = this.present.find(x => x.client === body.client && x.person === me?.id)
      if (p) p.at = body.at
      for (const st of this.streams) st.push('presence', { present: this.present })
      return json(200, {})
    }
    if (path === '/v1/people' && this.people) return json(200, { me, people: this.people })
    if (path === '/v1/me' && this.people && method === 'POST') {
      const name = String(body?.name ?? '').trim()
      if (this.people.some(p => p.id !== me?.id && p.name.toLowerCase() === name.toLowerCase())) {
        return json(409, { error: { code: 'conflict', message: `Someone in this space is called "${name}" already.` } })
      }
      this.people = this.people.map(p => (p.id === me?.id ? { ...p, name } : p))
      for (const st of this.streams) st.push('people', {})
      return json(200, { me: this.person(auth.replace(/^Bearer /, '')), people: this.people })
    }
    if (path === '/v1/collections') return json(200, { seq: this.seq, docs: [...this.docs.values()].filter(d => d.kind === 'collection' && d.data) })
    const items = /^\/v1\/collections\/([^/]+)\/items$/.exec(path)
    if (items) return json(200, { seq: this.seq, docs: [...this.docs.values()].filter(d => d.kind === 'item' && d.collectionId === items[1] && d.data) })
    if (path === '/v1/write') {
      if (role !== 'write') return json(403, { error: { code: 'forbidden', message: 'This token may only read.' } })
      return json(200, { seq: this.seq, docs: this.write(body.ops, body.mutationId) })
    }
    if (path === '/v1/changes') {
      const since = Number(url.searchParams.get('since'))
      return json(200, { seq: this.seq, docs: [...this.docs.values()].filter(d => d.seq > since).sort((a, b) => a.seq - b.seq), more: false })
    }
    if (path === '/v1/events') {
      const since = url.searchParams.get('since')
      const here = { client: url.searchParams.get('client') ?? '', person: me?.id ?? '', at: null }
      const encoder = new TextEncoder()
      let ctrl!: ReadableStreamDefaultController<Uint8Array>
      const stream = new ReadableStream<Uint8Array>({ start: (c) => { ctrl = c } })
      const handle = {
        push: (event: string, data: unknown) => { try { ctrl.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)) } catch { /* closed */ } },
        close: () => { this.streams.delete(handle); this.present = this.present.filter(p => p !== here); try { ctrl.close() } catch { /* closed */ } },
      }
      init?.signal?.addEventListener('abort', () => handle.close())
      handle.push('hello', this.hello(role, me))
      if (since !== null) {
        const docs = [...this.docs.values()].filter(d => d.seq > Number(since)).sort((a, b) => a.seq - b.seq)
        if (docs.length) handle.push('docs', { seq: this.seq, docs })
      }
      this.streams.add(handle)
      if (this.features.includes('presence') && here.client) {
        this.present.push(here)
        for (const st of this.streams) st.push('presence', { present: this.present })
      }
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
    }
    return json(404, { error: { code: 'not_found', message: 'No such route.' } })
  }

  /** Ends every stream, as a lost connection does. */
  drop() {
    for (const s of [...this.streams]) s.close()
  }
}

export class Storage {
  map = new Map<string, unknown>()
  get<T>(k: string) { return structuredClone(this.map.get(k)) as T | undefined }
  set(k: string, v: unknown) { this.map.set(k, structuredClone(v)) }
  delete(k: string) { this.map.delete(k) }
  keys() { return [...this.map.keys()] }
}

export const tick = (ms = 0) => new Promise(r => setTimeout(r, ms))
export async function until(what: () => boolean, ms = 1000) {
  const end = Date.now() + ms
  while (!what()) {
    if (Date.now() > end) throw new Error('Waited too long')
    await tick(2)
  }
}

/** This computer's source, in memory. */
export class MemorySource implements PlannerSource {
  readonly label = 'This computer'
  docs = new Map<string, Doc>()
  seq = 0
  handlers = new Set<(docs: SourceDoc[]) => void>()
  async loadCollections() { return [...this.docs.values()].filter(d => d.kind === 'collection' && d.data) }
  async loadItems(id: string) { return [...this.docs.values()].filter(d => d.kind === 'item' && d.collectionId === id && d.data) }
  async write(ops: readonly SourceOp[]) {
    const out = new Map<string, Doc>()
    for (const op of ops) {
      const k = `${op.kind}/${op.id}`
      const now = out.get(k) ?? this.docs.get(k)
      let data = now?.data ?? null
      if (op.op === 'create') data ??= op.data
      else if (op.op === 'patch') { if (data) data = applyPatch(data, op.patch) }
      else data = null
      const doc = { kind: op.kind, id: op.id, collectionId: op.collectionId, seq: ++this.seq, createdAt: 1, updatedAt: Date.now(), data }
      this.docs.set(k, doc)
      out.set(k, doc)
    }
    return [...out.values()]
  }
  subscribe(h: (docs: SourceDoc[]) => void) { this.handlers.add(h); return () => { this.handlers.delete(h) } }
  status(): SourceStatus { return { online: true, readonly: false } }
  onStatus() { return () => {} }
  dispose() {}
}

/** `mango.data`, as every window of this computer shares it. */
export class Disk {
  docs = new Map<string, PluginDoc>()
  seq = 0
  data: PluginDataApi = {
    list: async <T>(c: string) => structuredClone([...this.docs.values()].filter(d => d.collection === c && !d.deleted)) as PluginDoc<T>[],
    get: async <T>(c: string, id: string) => structuredClone(this.docs.get(`${c}/${id}`) ?? null) as PluginDoc<T> | null,
    write: async (ops: PluginDataOp[]) => ops.map((op) => {
      const key = `${op.collection}/${op.id}`
      const doc: PluginDoc = {
        collection: op.collection, id: op.id, rev: (this.docs.get(key)?.rev ?? 0) + 1, seq: ++this.seq, createdAt: 1, updatedAt: 2,
        deleted: op.op === 'delete', data: op.op === 'put' ? JSON.parse(JSON.stringify(op.data)) : null,
      }
      this.docs.set(key, doc)
      return doc
    }),
    changes: async () => ({ seq: this.seq, docs: [...this.docs.values()] }),
    onChange: () => ({ dispose() {} }),
  }
  of(collection: string) { return [...this.docs.values()].filter(d => d.collection === collection && !d.deleted) }
}

/** The cache of what a server said, in memory. */
export class MemoryCache implements DocCache {
  lists = new Map<string, Map<string, SourceDoc>>()
  async read(key: string, list: string) { const l = this.lists.get(`${key} ${list}`); return l ? structuredClone([...l.values()]) : null }
  async replace(key: string, list: string, docs: readonly SourceDoc[]) { this.lists.set(`${key} ${list}`, new Map(docs.map(d => [d.id, structuredClone(d)]))) }
  async put(key: string, docs: readonly SourceDoc[]) {
    for (const d of docs) {
      const l = this.lists.get(`${key} ${d.kind === 'collection' ? '' : d.collectionId}`)
      if (d.data) l?.set(d.id, structuredClone(d))
      else l?.delete(d.id)
    }
  }
  async forget(key: string) { for (const k of [...this.lists.keys()]) if (k.startsWith(`${key} `)) this.lists.delete(k) }
}
