import type { PersonRow } from '@/api/types'

/**
 * The server's `/api/assets` simulated in the browser (docs/development/mango-cloud.md, "Assets"), for the Asset Browser as it is: it asks
 * with `fetch` and `XMLHttpRequest`, so both are answered here for these addresses. The files are the desktop preview's
 * (`~/utils/demoAssets.ts`). Collections of every kind of access: Kitbash, Sounds, Concept art, an empty one, and one with 5000 files.
 *
 * `?mock=` words of its own: assets-full (the disk is full, nothing can be added) · assets-crawl (uploads take their time).
 * In the console: `mango.assetFrom('grace')` adds a file as someone else does.
 */

type Access = 'view' | 'edit' | 'manage'
type Json = Record<string, unknown>
interface Version { id: string; at: number; by: string; bytes: () => Blob | Promise<Blob>; size: number }
interface Item {
  id: string; kind: 'folder' | 'file'; parent: string | null; name: string; seq: number; createdAt: number; updatedAt: number; by: string
  deletedAt?: number; deletedBy?: string; deletedWith?: string
  versions: Version[]; look: 'none' | 'info' | 'thumb'; info: Json | null; thumb: Blob | null
}
interface Kept {
  id: string; name: string; description: string; everyone: 'view' | 'edit' | null; people: Map<string, { access: Access; since: number }>
  items: Map<string, Item>; seq: number; createdAt: number; createdBy: string; updatedAt: number
}
interface Answer { status: number; body: Blob | string; type?: string; headers?: Record<string, string> }
interface Upload { collection: string; parent: string | null; name: string; exists: string; size: number; parts: Blob[]; received: number; by: string }

const BASE = '/api/assets'
const DAY = 86_400_000
const MIB = 1024 * 1024
const LEVEL: Record<Access, number> = { view: 1, edit: 2, manage: 3 }
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const rid = (kind: string) => `${kind}_${Math.random().toString(36).slice(2, 12)}`

class Refuse extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly more: Json = {}) { super(message) }
}

export function simulateAssets({ people, me, has }: { people: PersonRow[]; me: () => PersonRow | null; has: (flag: string) => boolean }) {
  const now = Date.now()
  const streams = new Set<{ who: string; send(event: string, data: unknown): void; end(): void }>()
  const uploads = new Map<string, Upload>()

  /* ---------- what there is ---------- */
  const blobOf = (bytes: Uint8Array) => new Blob([bytes as Uint8Array<ArrayBuffer>])
  function collection(name: string, by: string, of: Partial<Kept> = {}): Kept {
    return { id: `col_${name.toLowerCase().replace(/\W+/g, '-')}`, name, description: '', everyone: null, people: new Map([[by, { access: 'manage', since: now - 30 * DAY }]]), items: new Map(), seq: 1, createdAt: now - 30 * DAY, createdBy: by, updatedAt: now, ...of }
  }
  const childOf = (c: Kept, parent: string | null, name: string) => [...c.items.values()].find(e => !e.deletedAt && e.parent === parent && e.name.toLowerCase() === name.toLowerCase())
  function folders(c: Kept, parent: string | null, path: string, by: string, at: number): Item[] {
    const out: Item[] = []
    for (const name of path.split('/').filter(Boolean)) {
      let f = childOf(c, parent, name)
      if (f && f.kind !== 'folder') throw new Refuse(409, 'exists', `There is a file called ${name} here.`)
      if (!f) {
        f = { id: rid('ent'), kind: 'folder', parent, name, seq: c.seq, createdAt: at, updatedAt: at, by, versions: [], look: 'none', info: null, thumb: null }
        c.items.set(f.id, f)
      }
      out.push(f)
      parent = f.id
    }
    return out
  }
  function put(c: Kept, path: string, by: string, at: number, size: number, bytes: Version['bytes'], known?: Map<string, Item>): Item {
    const cut = path.lastIndexOf('/')
    const dir = path.slice(0, Math.max(0, cut))
    const folder = known?.get(dir) ?? folders(c, null, dir, by, at).at(-1) ?? null
    if (folder) known?.set(dir, folder)
    const e: Item = { id: rid('ent'), kind: 'file', parent: folder?.id ?? null, name: path.slice(cut + 1), seq: c.seq, createdAt: at, updatedAt: at, by, versions: [{ id: rid('ver'), at, by, bytes, size }], look: 'none', info: null, thumb: null }
    c.items.set(e.id, e)
    return e
  }

  let made: Promise<Map<string, Kept>> | null = null
  const all = () => made ??= (async () => {
    const out = new Map<string, Kept>()
    if (has('empty')) return out
    const { kitbash, stressPicture, STRESS_BYTES } = await import('~/utils/demoAssets')
    const files = [...kitbash()]
    const kit = collection('Kitbash', 'p1', {
      description: 'Props and textures everyone may take into a level.',
      people: new Map([['p1', { access: 'manage', since: now - 40 * DAY }], ['p4', { access: 'edit', since: now - DAY }], ['p3', { access: 'view', since: now - 6 * DAY }]]),
    })
    files.forEach(([path, bytes], i) => {
      const at = now - (i * 7 % 40) * DAY / 3
      const e = put(kit, path, ['p1', 'p2', 'p4'][i % 3]!, at, bytes.length, () => blobOf(bytes))
      if (i % 9 === 2) e.versions.unshift({ id: rid('ver'), at: at - 3 * DAY, by: 'p1', bytes: () => blobOf(bytes), size: bytes.length })
    })
    for (const [name, by] of [['crate_old.glb', 'p2'], ['sketch.png', 'p4']] as const) Object.assign(put(kit, name, by, now - 9 * DAY, 48_000, () => new Blob(['gone'])), { deletedAt: now - 2 * DAY, deletedBy: by })

    const sounds = collection('Sounds', 'p4', { everyone: 'edit' })
    const art = collection('Concept art', 'p2', {
      description: 'To look at. Ask Grace before you use one.',
      people: new Map([['p2', { access: 'manage', since: now - 20 * DAY }], ['p4', { access: 'view', since: now - 3 * DAY }]]),
    })
    files.forEach(([path, bytes], i) => {
      if (path.startsWith('Sounds/')) put(sounds, path.slice(7), 'p4', now - i * DAY / 5, bytes.length, () => blobOf(bytes))
      if (path.startsWith('Textures/')) put(art, path.slice(9), 'p2', now - i * DAY / 2, bytes.length, () => blobOf(bytes))
    })
    const stress = collection('Stress test', 'p2', { everyone: 'view' })
    const known = new Map<string, Item>()
    for (let i = 0; i < 5000; i++) put(stress, `Set ${String(Math.floor(i / 500) + 1).padStart(2, '0')}/tile_${String(i).padStart(4, '0')}.png`, 'p2', now - i * 60_000, STRESS_BYTES, () => blobOf(stressPicture(i)), known)
    for (const c of [kit, sounds, art, collection('New level', 'p4'), stress]) out.set(c.id, c)
    return out
  })()

  /* ---------- who may do what ---------- */
  const signed = () => { const p = me(); if (!p) throw new Refuse(401, 'unauthorized', 'Sign in first.'); return p }
  function accessOf(c: Kept, p: PersonRow): Access | null {
    if (p.role !== 'member') return 'manage'
    const by = c.people.get(p.id)?.access ?? null
    return !by || (c.everyone && LEVEL[c.everyone] > LEVEL[by]) ? c.everyone ?? by : by
  }
  function may(c: Kept | undefined, least: Access, code = 'no_collection'): Kept {
    const access = c && accessOf(c, signed())
    if (!c || !access) throw new Refuse(404, code, code === 'no_entry' ? 'That is no longer there.' : 'There is no such collection, or you are not in it.')
    if (LEVEL[access] < LEVEL[least]) throw new Refuse(403, 'not_allowed', least === 'manage' ? 'Only who manages this collection may do that.' : 'You may only look at this collection.')
    return c
  }
  const live = (c: Kept) => [...c.items.values()].filter(e => !e.deletedAt)
  const nameOf = (id: string) => people.find(p => p.id === id)?.name ?? 'Someone'
  function collectionJson(c: Kept): Json {
    const files = live(c).filter(e => e.kind === 'file')
    return { id: c.id, name: c.name, description: c.description, everyone: c.everyone, access: accessOf(c, signed()), people: c.people.size, files: files.length, bytes: files.reduce((n, e) => n + e.versions.at(-1)!.size, 0), seq: c.seq, createdAt: c.createdAt, createdBy: c.createdBy, updatedAt: c.updatedAt }
  }
  function entryJson(e: Item): Json {
    const { id, kind, parent, name, seq, createdAt, updatedAt, by, deletedAt, deletedBy } = e
    const v = e.versions.at(-1)
    return { id, kind, parent, name, seq, createdAt, updatedAt, by, ...(deletedAt ? { deletedAt, deletedBy } : {}), ...(v ? { version: v.id, size: v.size, versions: e.versions.length, look: e.look, info: e.info } : {}) }
  }
  const names = (of: Item[]) => Object.fromEntries([...new Set(of.flatMap(e => [e.by, e.deletedBy ?? e.by, ...e.versions.map(v => v.by)]))].map(id => [id, nameOf(id)]))
  function membersJson(c: Kept): Json {
    const person = (p: PersonRow) => ({ id: p.id, handle: p.handle, name: p.name })
    const inside = people.filter(p => c.people.has(p.id))
    return {
      people: inside.map(p => ({ ...person(p), ...c.people.get(p.id)! })),
      others: accessOf(c, signed()) === 'manage' ? people.filter(p => !c.people.has(p.id)).map(person) : [],
    }
  }

  /* ---------- telling the others ---------- */
  function tell(event: string, data: Json, c: Kept) {
    for (const s of streams) {
      const p = people.find(x => x.id === s.who)
      if (p && (event === 'collections' || accessOf(c, p))) s.send(event, data)
    }
  }
  /** One change of a collection: everything in `items` gets the next `seq`. */
  function changed(c: Kept, items: Item[]): Json {
    if (items.length) {
      c.seq++
      c.updatedAt = Date.now()
      for (const e of items) e.seq = c.seq
      tell('entries', { collection: c.id, seq: c.seq }, c)
    }
    return { seq: c.seq, entries: items.map(entryJson), people: names(items) }
  }

  const free = (c: Kept, parent: string | null, name: string) => {
    const dot = name.lastIndexOf('.')
    for (let n = 2, to = name; ; n++) {
      if (!childOf(c, parent, to)) return to
      to = dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`
    }
  }
  function add(c: Kept, parent: string | null, name: string, exists: string, bytes: Blob, by: string): Json {
    if (has('assets-full')) throw new Refuse(507, 'disk_full', 'The server\'s disk is full. Ask whoever runs it to make room.')
    if (parent && c.items.get(parent)?.kind !== 'folder') throw new Refuse(404, 'no_folder', 'That folder is no longer there.')
    const there = childOf(c, parent, name)
    if (there && (exists === 'refuse' || (exists === 'replace' && there.kind === 'folder'))) throw new Refuse(409, 'exists', `There is already something called ${name} here.`, { entry: entryJson(there) })
    const at = Date.now()
    const version: Version = { id: rid('ver'), at, by, bytes: () => bytes, size: bytes.size }
    let e = there
    if (e && exists === 'replace') {
      e.versions.push(version)
      Object.assign(e, { updatedAt: at, by, look: 'none', info: null, thumb: null })
    } else {
      e = { id: rid('ent'), kind: 'file', parent, name: there ? free(c, parent, name) : name, seq: 0, createdAt: at, updatedAt: at, by, versions: [version], look: 'none', info: null, thumb: null }
      c.items.set(e.id, e)
    }
    changed(c, [e])
    return entryJson(e)
  }
  const below = (c: Kept, id: string): Item[] => live(c).filter(e => e.parent === id).flatMap(e => [e, ...below(c, e.id)])

  /* ---------- the routes ---------- */
  async function answer(method: string, url: URL, body: Blob | null, headers: Headers): Promise<Json | Answer> {
    const by = signed()
    const cs = await all()
    const json = async () => JSON.parse(body ? await body.text() : '{}') as Json
    const [what, id = '', then, last] = url.pathname.slice(BASE.length + 1).split('/').map(decodeURIComponent)
    const q = url.searchParams
    const ids = async () => ((await json()).ids as string[])

    if (what === 'hello') return { protocol: 1, server: 'simulated', me: { id: by.id, handle: by.handle, name: by.name, role: by.role }, limits: { file: 4096 * MIB, small: 8 * MIB, chunk: 8 * MIB } }

    if (what === 'collections' && !id) {
      if (method === 'GET') return { collections: [...cs.values()].filter(c => accessOf(c, by)).sort((a, b) => a.name.localeCompare(b.name)).map(collectionJson) }
      const { name, description, everyone } = await json()
      const c = collection(String(name), by.id, { id: rid('col'), description: String(description ?? ''), everyone: (everyone ?? null) as Kept['everyone'], createdAt: Date.now() })
      cs.set(c.id, c)
      tell('collections', {}, c)
      return collectionJson(c)
    }
    if (what === 'collections') {
      const c = may(cs.get(id), 'view')
      if (!then) {
        may(c, 'manage')
        if (method === 'DELETE') cs.delete(id)
        else Object.assign(c, await json())
        tell('collections', {}, c)
        return method === 'DELETE' ? {} : collectionJson(c)
      }
      if (then === 'people') {
        if (method !== 'GET') {
          if (last !== by.id || method !== 'DELETE') may(c, 'manage')
          if (!people.some(p => p.id === last)) throw new Refuse(404, 'no_person', 'That person has no account here any more.')
          if (method === 'DELETE') c.people.delete(last!)
          else c.people.set(last!, { since: c.people.get(last!)?.since ?? Date.now(), access: (await json()).access as Access })
          tell('collections', {}, c)
          if (!accessOf(c, by)) return { people: [], others: [] }
        }
        return membersJson(c)
      }
      if (then === 'entries') { const items = live(c); return { seq: c.seq, entries: items.map(entryJson), people: names(items) } }
      if (then === 'changes') {
        const since = Number(q.get('since'))
        const items = [...c.items.values()].filter(e => e.seq > since)
        return since > c.seq ? { seq: c.seq, resync: true, entries: [] } : { seq: c.seq, entries: items.map(entryJson), people: names(items) }
      }
      if (then === 'thumbs') {
        const parts: BlobPart[] = []
        for (const one of await ids()) {
          const e = c.items.get(one)
          if (!e?.thumb) continue
          const head = new TextEncoder().encode(JSON.stringify({ id: e.id, version: e.versions.at(-1)!.id, type: e.thumb.type, size: e.thumb.size }))
          const length = new DataView(new ArrayBuffer(4))
          length.setUint32(0, head.length)
          parts.push(length.buffer, head, e.thumb)
        }
        return { status: 200, body: new Blob(parts) }
      }
      may(c, 'edit')
      if (then === 'deleted') { const items = [...c.items.values()].filter(e => e.deletedAt && !e.deletedWith).sort((a, b) => b.deletedAt! - a.deletedAt!); return { entries: items.map(entryJson), people: names(items) } }
      if (then === 'folders') {
        const { parent, path } = await json()
        const before = new Set(c.items.keys())
        const path_ = folders(c, (parent ?? null) as string | null, String(path), by.id, Date.now())
        const fresh = path_.filter(e => !before.has(e.id))
        changed(c, fresh)
        return { seq: c.seq, entries: path_.map(entryJson), people: names(path_) }
      }
      if (then === 'move') {
        const { ids: of, parent } = await json() as { ids: string[]; parent: string | null }
        const items = of.map(i => c.items.get(i)).filter(e => !!e)
        for (const e of items) {
          if (e.id === parent || below(c, e.id).some(x => x.id === parent)) throw new Refuse(400, 'invalid', 'A folder can\'t go into itself.')
          const there = childOf(c, parent, e.name)
          if (there && there !== e) throw new Refuse(409, 'exists', `There is already something called ${e.name} there.`)
        }
        for (const e of items) e.parent = parent
        return changed(c, items)
      }
      if (then === 'delete') {
        const items = (await ids()).map(i => c.items.get(i)).filter(e => !!e && !e.deletedAt) as Item[]
        const along = items.flatMap(e => below(c, e.id).map((x) => { x.deletedWith = e.id; return x }))
        for (const e of [...items, ...along]) Object.assign(e, { deletedAt: Date.now(), deletedBy: by.id })
        return changed(c, [...items, ...along])
      }
      if (then === 'restore') {
        const items = (await ids()).map(i => c.items.get(i)).filter(e => !!e?.deletedAt) as Item[]
        const along = [...c.items.values()].filter(e => items.some(i => i.id === e.deletedWith))
        for (const e of items) {
          if (e.parent && c.items.get(e.parent)?.deletedAt !== undefined) e.parent = null
          e.name = free(c, e.parent, e.name)
        }
        for (const e of [...items, ...along]) { delete e.deletedAt; delete e.deletedBy; delete e.deletedWith }
        return changed(c, [...items, ...along])
      }
      if (then === 'files') return add(c, q.get('parent'), q.get('name')!, q.get('exists') ?? 'refuse', body ?? new Blob(), by.id)
      if (then === 'uploads') {
        const { parent, name, size, exists } = await json()
        const up: Upload = { collection: c.id, parent: (parent ?? null) as string | null, name: String(name), exists: String(exists), size: Number(size), parts: [], received: 0, by: by.id }
        const key = rid('up')
        uploads.set(key, up)
        return { id: key, received: 0 }
      }
    }
    if (what === 'uploads') {
      const up = uploads.get(id)
      if (!up || up.by !== by.id) throw new Refuse(404, 'no_upload', 'This upload is over.')
      if (then === 'finish') {
        const done = add(may(cs.get(up.collection), 'edit'), up.parent, up.name, up.exists, new Blob(up.parts), by.id)
        uploads.delete(id)
        return done
      }
      if (method === 'DELETE') { uploads.delete(id); return {} }
      if (method === 'PUT') {
        if (Number(q.get('at')) !== up.received) throw new Refuse(409, 'out_of_order', 'That piece does not follow.', { received: up.received })
        up.parts.push(body!)
        up.received += body!.size
      }
      return { id, received: up.received }
    }
    if (what === 'entries' || what === 'files') {
      const c = may([...cs.values()].find(x => x.items.has(id)), 'view', 'no_entry')
      const e = c.items.get(id)!
      if (e.deletedAt) may(c, 'edit', 'no_entry')
      if (what === 'files') {
        const v = e.versions.find(x => x.id === then)
        if (!v) throw new Refuse(404, 'no_content', 'The server no longer has this content.')
        const whole = await v.bytes()
        const range = /^bytes=(\d+)-(\d*)$/.exec(headers.get('range') ?? '')
        const start = range ? Number(range[1]) : 0
        const part = range ? whole.slice(start, range[2] ? Number(range[2]) + 1 : undefined) : whole
        return { status: range ? 206 : 200, body: part, headers: { 'content-length': String(part.size) } }
      }
      if (then === 'versions' && !last) return { versions: [...e.versions].reverse().map((v, i) => ({ id: v.id, at: v.at, by: v.by, size: v.size, current: i === 0 })), people: names([e]) }
      if (then === 'look') {
        const { version, info, thumb } = await json()
        if (version === e.versions.at(-1)?.id) {
          e.thumb = typeof thumb === 'string' ? await (await real(`data:image/webp;base64,${thumb}`)).blob() : null
          Object.assign(e, { info, look: thumb ? 'thumb' : 'info' })
          changed(c, [e])
        }
        return entryJson(e)
      }
      may(c, 'edit')
      const at = Date.now()
      if (then === 'versions') {
        const v = e.versions.find(x => x.id === last)
        if (!v) throw new Refuse(404, 'no_content', 'This version is no longer kept.')
        e.versions.push({ ...v, id: rid('ver'), at, by: by.id })
        Object.assign(e, { updatedAt: at, by: by.id, look: 'none', info: null, thumb: null })
      } else {
        const name = String((await json()).name)
        const there = childOf(c, e.parent, name)
        if (there && there !== e) throw new Refuse(409, 'exists', `There is already something called ${name} here.`)
        Object.assign(e, { name, updatedAt: at })
      }
      changed(c, [e])
      return entryJson(e)
    }
    throw new Refuse(404, 'not_found', 'There is nothing at this address.')
  }

  async function respond(method: string, address: string, body: Blob | null, headers: Headers): Promise<Answer> {
    if (has('offline')) { await wait(150); throw new TypeError('offline') }
    await wait(has('slow') ? 2000 : 30 + Math.random() * 60)
    try {
      if (has('broken') && method === 'GET') throw new Refuse(500, 'failed', 'Something went wrong on the server.')
      const said = await answer(method, new URL(address, location.origin), body, headers)
      if (said.body instanceof Blob) return said as unknown as Answer
      return { status: 200, body: JSON.stringify(said), type: 'application/json' }
    } catch (e) {
      if (!(e instanceof Refuse)) throw e
      return { status: e.status, body: JSON.stringify({ error: { code: e.code, message: e.message }, ...e.more }), type: 'application/json' }
    }
  }

  function events(signal: AbortSignal | null | undefined): Response {
    const who = me()!.id
    const text = new TextEncoder()
    let one: { who: string; send(event: string, data: unknown): void; end(): void }
    const stream = new ReadableStream<Uint8Array>({
      start(to) {
        const send = (event: string, data: unknown) => to.enqueue(text.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        const alive = setInterval(() => {
          if (!me() || has('offline')) return one.end()
          to.enqueue(text.encode(': \n\n'))
        }, 2000)
        one = { who, send, end() { if (!streams.delete(one)) return; clearInterval(alive); try { to.close() } catch { /* closed by the page */ } } }
        streams.add(one)
        send('hello', {})
        signal?.addEventListener('abort', () => one.end())
      },
      cancel: () => one.end(),
    })
    return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
  }

  /* ---------- in place of the network ---------- */
  const real = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!address.startsWith(BASE)) return real(input, init)
    if (address === `${BASE}/events` && me() && !has('offline')) return events(init?.signal)
    const body = init?.body == null ? null : new Blob([init.body as BlobPart])
    const said = await respond(init?.method ?? 'GET', address, body, new Headers(init?.headers))
    init?.signal?.throwIfAborted()
    return new Response(said.body, { status: said.status, headers: { 'content-type': said.type ?? 'application/octet-stream', ...said.headers } })
  }

  const Real = window.XMLHttpRequest
  window.XMLHttpRequest = class extends Real {
    private to: { method: string; address: string } | null = null
    private said: Answer | null = null
    private over = false
    override get status() { return this.to ? this.said?.status ?? 0 : super.status }
    override get responseText() { return this.to ? String(this.said?.body ?? '') : super.responseText }
    override open(method: string, url: string | URL, ...more: unknown[]) {
      if (String(url).startsWith(BASE)) this.to = { method, address: String(url) }
      else (super.open as (...of: unknown[]) => void)(method, url, ...(more.length ? more : [true]))
    }
    override send(body?: Document | XMLHttpRequestBodyInit | null) {
      if (!this.to) return super.send(body)
      void this.pretend(this.to, body as Blob)
    }
    override abort() {
      if (!this.to) return super.abort()
      if (this.over) return
      this.over = true
      this.dispatchEvent(new ProgressEvent('abort'))
    }
    private async pretend(to: { method: string; address: string }, body: Blob) {
      const a_tick = (has('assets-crawl') ? 0.05 : 1.5) * MIB
      for (let sent = 0; sent < body.size && !this.over; sent += a_tick) {
        await wait(100)
        this.upload.dispatchEvent(new ProgressEvent('progress', { loaded: Math.min(body.size, sent + a_tick), total: body.size, lengthComputable: true }))
      }
      if (this.over) return
      let failed = false
      try { this.said = await respond(to.method, to.address, body, new Headers()) } catch { failed = true }
      if (this.over) return
      this.over = true
      this.dispatchEvent(new ProgressEvent(failed ? 'error' : 'load'))
    }
  }

  return {
    /** Someone's account was removed: they are in nothing any more, and what they made stays. */
    async left(person: string) { for (const c of (await all()).values()) c.people.delete(person) },
    endSession() { for (const s of streams) s.end() },
    async assetFrom(handle: string) {
      const { png, checker } = await import('~/utils/demoAssets')
      const c = (await all()).get('col_kitbash')
      const by = people.find(p => p.handle === handle)
      if (c && by) add(c, null, `from_${handle}.png`, 'number', blobOf(png(128, 128, checker(16, [210, 120, 60], [40, 40, 46]))), by.id)
    },
  }
}
