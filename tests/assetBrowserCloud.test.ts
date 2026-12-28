/**
 * The Asset Browser's cloud source against a stand-in server that speaks docs/development/mango-cloud.md ("Assets") over real
 * HTTP and breaks connections on demand; and the connection that gives it its token.
 *
 *   node --test tests/assetBrowserCloud.test.ts     (or: pnpm test)
 */
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { shallowRef } from 'vue'
import { CloudSource } from '../plugins/asset-browser/src/data/cloud.ts'
import { createConnection, type CloudServer } from '../plugins/asset-browser/src/data/connection.ts'
import { eventReader } from '../plugins/asset-browser/src/data/events.ts'
import { SourceError, type SourceEvent } from '../plugins/asset-browser/src/data/source.ts'
import { tick, until, upload } from './assetBrowserFakes.ts'

type Wire = Record<string, any>
const FAST = { retryMs: 5, maxRetryMs: 20 }

async function serve(t: TestContext) {
  const s = {
    url: '',
    token: 'mga_1',
    seq: 1,
    entries: new Map<string, Wire>(),
    blobs: new Map<string, Buffer>(),
    uploads: new Map<string, Wire>(),
    /** What it says of many files at once, as newer servers do. */
    batch: null as { files: number; bytes: number } | null,
    streams: new Set<ServerResponse>(),
    asked: [] as string[],
    /** Looks at a request first: true when it dealt with it (or broke it). */
    trap: null as ((line: string, req: IncomingMessage, res: ServerResponse) => boolean | Promise<boolean>) | null,
    /** After it was done, before it is answered. */
    drop: null as ((line: string) => boolean) | null,
    tell(event: string, data: unknown) { for (const r of s.streams) r.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) },
    add(name: string, parent: string | null, bytes: Buffer, exists: string): Wire | null {
      const there = [...s.entries.values()].find(e => e.parent === parent && e.name === name)
      if (there && exists === 'refuse') return null
      const version = `ver_${++s.seq}`
      s.blobs.set(version, bytes)
      const base = there && exists === 'replace' ? there : { id: `e${s.seq}`, kind: 'file', parent, name: there ? name.replace(/(\.[^.]*)?$/, ' (2)$1') : name, versions: 0 }
      const e: Wire = { ...base, seq: s.seq, by: 'p1', createdAt: 1, updatedAt: s.seq, version, size: bytes.length, hash: createHash('sha256').update(bytes).digest('hex'), versions: base.versions + 1, look: 'none', info: null }
      s.entries.set(e.id, e)
      return e
    },
  }
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    const url = new URL(req.url!, 'http://x')
    const path = url.pathname.replace('/api/assets', '')
    const line = `${req.method} ${path}`
    s.asked.push(line)
    if (await s.trap?.(line, req, res)) return
    try {
      for await (const c of req) chunks.push(c as Buffer)
    } catch { return }
    const body = Buffer.concat(chunks)
    const say = (status: number, v: unknown) => {
      if (s.drop?.(line)) return void res.destroy()
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(v))
    }
    const no = (status: number, code: string, message: string, more = {}) => say(status, { error: { code, message }, ...more })
    const json = () => JSON.parse(body.toString()) as Wire
    if (req.headers.authorization !== `Bearer ${s.token}`) return no(401, 'unauthorized', 'This access token was revoked.')
    let m: RegExpExecArray | null
    if (path === '/hello') return say(200, { protocol: 1, server: 'fake', me: { id: 'p1', handle: 'ana', name: 'Ana', role: 'owner' }, limits: { file: 1000, small: 8, chunk: 10, ...(s.batch ? { batch: s.batch } : {}) } })
    if (path === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write('event: hello\ndata: {"protocol":1}\n\n')
      s.streams.add(res)
      return void res.on('close', () => s.streams.delete(res))
    }
    if (path === '/collections' && req.method === 'GET') return say(200, { collections: [{ id: 'c1', name: 'Game', description: '', everyone: 'view', access: 'edit', people: 2, files: 1, bytes: 3, seq: s.seq }] })
    if (path === '/collections/c1/entries') return say(200, { seq: s.seq, entries: [...s.entries.values()], people: { p1: 'Ana' } })
    if (path === '/collections/c1/changes') {
      const since = Number(url.searchParams.get('since'))
      return say(200, since > s.seq ? { seq: s.seq, resync: true, entries: [], people: {} } : { seq: s.seq, entries: [...[...s.entries.values()].filter(e => e.seq > since), { id: 'old', kind: 'file', parent: null, name: 'x', seq: 9, deletedAt: 5 }], people: { p1: 'Ana' } })
    }
    if (path === '/collections/c1/files') {
      const e = s.add(url.searchParams.get('name')!, url.searchParams.get('parent'), body, url.searchParams.get('exists')!)
      return e ? say(200, e) : no(409, 'exists', 'The name is taken.', { entry: [...s.entries.values()].find(x => x.name === url.searchParams.get('name')) })
    }
    if (path === '/collections/c1/batch') {
      const end = 4 + body.readUInt32BE(0)
      const head = JSON.parse(body.subarray(4, end).toString()) as Wire
      let at = end
      const next = (size: number) => body.subarray(at, at += size)
      const put = (name: string, parent: string | null, bytes: Buffer, exists: string): Wire => {
        const there = [...s.entries.values()].find(e => e.parent === parent && e.name === name)
        if (head.again && there?.hash === createHash('sha256').update(bytes).digest('hex')) return { entry: there }
        const e = s.add(name, parent, bytes, exists)
        return e ? { entry: e } : { error: { code: 'exists', message: `There is a file named ${name} already.` }, entry: there }
      }
      const files = (head.files as Wire[]).map((f) => {
        const bytes = next(f.size)
        const beside = f.beside && next(f.beside.size)
        const done = put(f.name, f.parent, bytes, f.exists)
        return beside && !done.error ? { ...done, beside: put(done.entry.name + f.beside.ending, f.parent, beside, f.beside.exists) } : done
      })
      assert.equal(at, body.length)
      return say(200, { files })
    }
    if (path === '/collections/c1/folders') {
      const made = new Map<string, Wire>()
      const paths = (json().paths as string[]).map(p => p.split('/').map((name, i, all) => {
        const full = all.slice(0, i + 1).join('/')
        if (!made.has(full)) made.set(full, { id: `f${full}`, kind: 'folder', name, parent: i ? `f${all.slice(0, i).join('/')}` : null })
        return `f${full}`
      }))
      return say(200, { seq: s.seq, entries: [...made.values()], paths })
    }
    if (path === '/collections/c1/uploads') {
      const id = `up${s.uploads.size + 1}`
      s.uploads.set(id, { ...json(), bytes: Buffer.alloc(0) })
      return say(200, { id, received: 0 })
    }
    if ((m = /^\/uploads\/(\w+)(\/finish)?$/.exec(path))) {
      const u = s.uploads.get(m[1]!)
      if (!u) return no(404, 'no_upload', 'This upload is no longer there.')
      if (m[2]) return say(200, u.entry ??= s.add(u.name, u.parent, u.bytes, u.exists))
      if (req.method === 'DELETE') { s.uploads.delete(m[1]!); return say(200, {}) }
      if (req.method === 'PUT') {
        if (Number(url.searchParams.get('at')) !== u.bytes.length) return no(409, 'out_of_order', 'Go on from there.', { received: u.bytes.length })
        assert.ok(body.length <= 10)
        u.bytes = Buffer.concat([u.bytes, body])
      }
      return say(200, { received: u.bytes.length })
    }
    if ((m = /^\/files\/(\w+)\/(\w+)$/.exec(path))) {
      const bytes = s.blobs.get(m[2]!)!
      const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0)
      return void res.writeHead(from ? 206 : 200, { 'Content-Length': bytes.length - from }).end(bytes.subarray(from))
    }
    if (path === '/collections/c1/thumbs') {
      const parts = (json().ids as string[]).filter(id => s.entries.get(id)?.thumb).flatMap((id) => {
        const bytes = Buffer.from(s.entries.get(id)!.thumb)
        const head = Buffer.from(JSON.stringify({ id, version: s.entries.get(id)!.version, type: 'image/webp', size: bytes.length }))
        const length = Buffer.alloc(4)
        length.writeUInt32BE(head.length)
        return [length, head, bytes]
      })
      return void res.writeHead(200).end(Buffer.concat(parts))
    }
    if ((m = /^\/entries\/(\w+)$/.exec(path))) {
      if (!s.entries.has(m[1]!)) return no(404, 'no_entry', 'This file is no longer there.')
      return say(200, { ...s.entries.get(m[1]!), name: json().name })
    }
    no(507, 'disk_full', 'The server has no room left.')
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  s.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/assets`
  t.after(() => { server.closeAllConnections(); server.close() })
  const make = (options = {}, renew?: () => Promise<boolean>) => {
    let token = s.token
    const source = new CloudSource({ base: s.url, headers: () => ({ Authorization: `Bearer ${token}` }), ...(renew ? { renew: async () => { const ok = await renew(); token = s.token; return ok } } : {}) }, { ...FAST, ...options })
    t.after(() => source.dispose())
    return source
  }
  return Object.assign(s, { make })
}

const kindOf = (kind: string) => (e: unknown) => e instanceof SourceError && e.kind === kind

test('events come out of a stream however it is cut', () => {
  const heard: string[] = []
  const read = eventReader((event, data) => heard.push(`${event}=${data}`))
  for (const c of ': hi\n\nevent: a\r\ndata: 1\r\n\r\ndata: 2\ndata: 3\n\n') read(c)
  assert.deepEqual(heard, ['a=1', 'message=2\n3'])
})

test('collections, entries and changes as the model has them', async (t) => {
  const s = await serve(t)
  const source = s.make()
  const [c] = await source.collections()
  assert.deepEqual([c!.place, c!.access, c!.everyone, c!.people], ['cloud', 'edit', 'view', 2])
  s.add('a.png', null, Buffer.from('abc'), 'number')
  s.entries.get('e2')!.info = { width: 4, height: 'tall', extent: [1, 2], failed: '' }
  const { entries, seq } = await source.entries('c1')
  assert.deepEqual([entries[0]!.by, entries[0]!.version, entries[0]!.info, seq], ['Ana', 'ver_2', { width: 4 }, 2], 'only what has the right type')
  const news = await source.changes('c1', 1)
  assert.deepEqual([news!.entries.length, news!.gone, news!.seq], [1, ['old'], 2])
  assert.equal(await source.changes('c1', 99), null)
  assert.equal(source.status().online, true)
  await assert.rejects(source.rename('c1', 'nope', 'x'), kindOf('gone'))
  await assert.rejects(source.move('c1', ['e2'], null), (e: SourceError) => e.kind === 'full' && e.message === 'The server has no room left.')
})

test('small files go whole, and once, even when the answer is lost', async (t) => {
  const s = await serve(t)
  const source = s.make()
  let first = true
  s.drop = line => line.includes('/files') && first && !(first = false)
  const e = await source.upload('c1', null, upload('a.png', 'abc'), 'number')
  assert.deepEqual([e.name, s.entries.size], ['a.png', 1], 'the one that got in is that one')
  first = true
  assert.equal((await source.upload('c1', null, upload('a.png', 'xyz'), 'number')).name, 'a (2).png')
  s.drop = null
  await assert.rejects(source.upload('c1', null, upload('a.png', 'abc'), 'refuse'), kindOf('exists'))
  await assert.rejects(source.upload('c1', null, upload('big', 'x'.repeat(1001)), 'refuse'), kindOf('invalid'))
})

test('many small files go in one request, each in or refused by itself', async (t) => {
  const s = await serve(t)
  s.batch = { files: 10, bytes: 1000 }
  const source = s.make()
  await source.hello()
  assert.deepEqual(source.batch, s.batch)
  s.add('taken.png', null, Buffer.from('old'), 'number')
  const one = (name: string, content: string, exists: 'number' | 'refuse' = 'number', meta?: string) => ({ parent: null, file: upload(name, content), exists, meta: meta ? { file: upload(`${name}.meta`, meta), ending: '.meta', exists: 'refuse' as const } : null })
  const broken = { ...one('gone.png', 'x'), file: upload('gone.png', 'x', { slice: async () => { throw new DOMException('It can not be read.', 'NotReadableError') } }) }
  const files = [one('ö.png', 'abc'), broken, one('taken.png', 'new', 'refuse'), one('crate.fbx', 'crate', 'number', 'guid'), one('empty', '')]
  let lost = true
  s.drop = line => line.endsWith('/batch') && lost && !(lost = false)
  const sent: number[] = []
  const done = await source.uploadMany('c1', files, { progress: n => sent.push(n) })
  assert.deepEqual(done.map(d => (d instanceof SourceError ? [d.kind, d.message] : [d.entry.name, d.meta && (d.meta as { name: string }).name])),
    [['ö.png', null], ['unknown', 'It can not be read.'], ['exists', 'There is a file named taken.png already.'], ['crate.fbx', 'crate.fbx.meta'], ['empty', null]])
  assert.deepEqual([...s.entries.values()].map(e => e.name), ['taken.png', 'ö.png', 'crate.fbx', 'crate.fbx.meta', 'empty'], 'sent twice, there once')
  assert.equal(s.blobs.get((done[3] as { entry: { version: string } }).entry.version)!.toString(), 'crate')
  assert.equal(s.asked.filter(a => a.endsWith('/batch')).length, 2)
  assert.ok(sent.every(n => n >= 0))
  const made = await source.folders('c1', null, ['A/B', 'A/C', 'A'])
  assert.deepEqual(made.map(m => m.map(e => e.name)), [['A', 'B'], ['A', 'C'], ['A']])
})

test('large files go in pieces and go on after a broken connection', async (t) => {
  const s = await serve(t)
  const source = s.make()
  const content = 'abcdefghij'.repeat(4) + 'end'
  let n = 0
  // The second piece is lost on its way, the third arrives and its answer is lost, and so is the first answer to finishing.
  s.trap = (line, req) => { if (line === 'PUT /uploads/up1' && ++n === 2) { req.destroy(); return true } return false }
  let lost = 0
  s.drop = line => (line === 'PUT /uploads/up1' && n === 3 && !lost && !!++lost) || (line.endsWith('/finish') && lost === 1 && !!++lost)
  const seen: number[] = []
  const e = await source.upload('c1', null, upload('big.glb', content), 'number', { progress: d => seen.push(d) })
  assert.equal(s.blobs.get(e.version)!.toString(), content)
  assert.deepEqual([s.entries.size, lost, seen.at(-1)], [1, 2, 43])
  assert.ok(seen.every((d, i) => !i || d >= seen[i - 1]! - 10))
})

test('an upload that failed for good goes on where it was when it is tried again; a cancelled one is taken away', async (t) => {
  const s = await serve(t)
  const source = s.make({ tries: 2 })
  const file = upload('big.glb', 'x'.repeat(35))
  s.trap = (line, req) => { if (line.startsWith('PUT') && s.uploads.get('up1')!.bytes.length >= 20) { req.destroy(); return true } return false }
  await assert.rejects(source.upload('c1', null, file, 'number'), kindOf('offline'))
  assert.equal(s.uploads.get('up1')!.bytes.length, 20)
  s.trap = null
  s.asked = []
  await source.upload('c1', null, file, 'number')
  assert.deepEqual([s.uploads.size, s.asked.filter(a => a.startsWith('PUT')).length], [1, 2])

  const abort = new AbortController()
  const going = source.upload('c1', null, upload('other.glb', 'y'.repeat(50)), 'number', { signal: abort.signal, progress: (d) => { if (d >= 20) abort.abort() } })
  await assert.rejects(going, kindOf('cancelled'))
  await until(() => !s.uploads.has('up2'))
  assert.equal(s.entries.size, 1)
})

test('a download that breaks goes on from there', async (t) => {
  const s = await serve(t)
  const source = s.make()
  const bytes = Buffer.from(Array.from({ length: 200_000 }, (_, i) => i % 251))
  s.add('a.png', null, bytes, 'number')
  const [e] = (await source.entries('c1')).entries
  let broke = 0
  s.trap = (line, req, res) => {
    if (!line.startsWith('GET /files') || broke++) return false
    res.writeHead(200, { 'Content-Length': bytes.length }).write(bytes.subarray(0, 70_000), () => setTimeout(() => res.destroy(), 20))
    return true
  }
  const seen: number[] = []
  const blob = await source.read('c1', e!, { progress: d => seen.push(d) })
  assert.ok(bytes.equals(Buffer.from(await blob.arrayBuffer())))
  assert.deepEqual([blob.type, seen.at(-1), broke], ['image/png', 200_000, 2])
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(source.read('c1', e!, { signal: abort.signal }), kindOf('cancelled'))
})

test('thumbnails are unpacked, and one of another version is left out', async (t) => {
  const s = await serve(t)
  const source = s.make()
  for (const n of ['a', 'b', 'c']) s.add(`${n}.png`, null, Buffer.from(n), 'number')
  const { entries } = await source.entries('c1')
  s.entries.get('e2')!.thumb = 'AA'
  Object.assign(s.entries.get('e3')!, { thumb: 'BB', version: 'newer' })
  const got = await source.thumbs('c1', entries)
  assert.deepEqual([...got.keys()], ['e2'])
  assert.deepEqual([await got.get('e2')!.text(), got.get('e2')!.type], ['AA', 'image/webp'])
})

test('files by their ids; an older server has none', async (t) => {
  const s = await serve(t)
  const cloud = s.make()
  const ids = ['a'.repeat(32), 'b'.repeat(32)]
  let answer: [number, unknown] = [404, { error: { code: 'not_found', message: 'There is nothing at this address.' } }]
  const sent: unknown[] = []
  s.trap = async (line, req, res) => {
    if (line !== 'POST /collections/c1/guids') return false
    let body = ''
    for await (const c of req) body += c
    sent.push(JSON.parse(body))
    res.writeHead(answer[0], { 'Content-Type': 'application/json' }).end(JSON.stringify(answer[1]))
    return true
  }
  assert.deepEqual(await cloud.guids('c1', ids), new Map())
  answer = [200, { found: { [ids[0]!]: ['e1', 7], [ids[1]!]: 'e2', short: ['e3'] } }]
  assert.deepEqual(await cloud.guids('c1', ids), new Map([[ids[0]!, ['e1']], [ids[1]!, []], ['short', ['e3']]]))
  assert.deepEqual(sent, [{ guids: ids }, { guids: ids }])
  answer = [403, { error: { code: 'forbidden', message: 'No.' } }]
  await assert.rejects(cloud.guids('c1', ids), SourceError)
})

test('a refused token is asked for anew, once for all who need it', async (t) => {
  const s = await serve(t)
  let renewed = 0
  const source = s.make({}, async () => { renewed++; await tick(5); return true })
  await source.collections()
  s.token = 'mga_2'
  await Promise.all([source.collections(), source.entries('c1'), source.hello()])
  assert.equal(renewed, 1)
  const stuck = s.make({}, async () => false)
  s.token = 'mga_3'
  await assert.rejects(stuck.collections(), kindOf('refused'))
  assert.deepEqual(stuck.status(), { online: false, message: 'This access token was revoked.' })
})

test('the stream is only there while someone listens, and comes back', async (t) => {
  const s = await serve(t)
  const source = s.make()
  await source.collections()
  assert.equal(s.streams.size, 0)
  const heard: SourceEvent[] = []
  const stop = source.listen(e => heard.push(e))
  await until(() => source.status().online && s.streams.size)
  s.tell('entries', { collection: 'c1', seq: 5 })
  await until(() => heard.some(e => e.type === 'entries' && e.collection === 'c1'))
  heard.length = 0
  for (const r of s.streams) r.destroy()
  await until(() => heard.some(e => e.type === 'collections'))
  assert.ok(heard.some(e => e.type === 'status') && source.status().online)
  stop()
  await until(() => !s.streams.size)
  await tick(40)
  assert.equal(s.streams.size, 0)
})

test('connecting: by itself, a new token when refused, and nothing left after signing out', async (t) => {
  const s = await serve(t)
  const current = shallowRef<{ url: string; person: { id: string } } | null>(null)
  let access: () => Promise<{ url: string; token: string }> = async () => ({ url: `${s.url}/`, token: s.token })
  const server: CloudServer = { current: () => current.value, assetsAccess: () => access() }
  const c = createConnection({ server, log() {} }, FAST)
  t.after(() => c.dispose())
  assert.deepEqual([c.source.value, c.status.value], [null, null])
  current.value = { url: s.url, person: { id: 'p1' } }
  await until(() => c.source.value)
  const source = c.source.value!
  assert.equal((await source.collections()).length, 1)
  current.value = { url: s.url, person: { id: 'p1' } }
  assert.equal(c.source.value, source, 'the same sign-in keeps it')
  s.token = 'mga_new'
  assert.equal((await source.collections()).length, 1)
  current.value = null
  assert.deepEqual([c.source.value, c.status.value], [null, null])

  access = async () => { throw new Error('There is nothing at this address.') }
  current.value = { url: s.url, person: { id: 'p2' } }
  await until(() => c.status.value?.message?.includes('too old'))
  assert.equal(c.status.value!.message, 'This Mango Cloud is too old for assets. Update it to 0.67 or newer.')
  access = async () => ({ url: s.url, token: s.token })
  c.retry()
  await until(() => c.source.value)

  const old = createConnection({ server: { current: () => ({ url: 'x', person: { id: 'p' } }) }, log() {} })
  assert.match(old.status.value!.message!, /Update Mango/)
  old.dispose()
})

test('in a browser uploads go through XMLHttpRequest, which says how far they are', async (t) => {
  const s = await serve(t)
  const g = globalThis as { XMLHttpRequest?: unknown }
  let hang = false
  g.XMLHttpRequest = class {
    upload: { onprogress?: (e: { loaded: number }) => void } = {}
    status = 0
    responseText = ''
    withCredentials = false
    onload?: () => void
    onerror?: () => void
    onabort?: () => void
    private url = ''
    private headers: Record<string, string> = {}
    open(_method: string, url: string) { this.url = url }
    setRequestHeader(name: string, value: string) { this.headers[name] = value }
    abort() { this.onabort?.() }
    send(body: Blob) {
      this.upload.onprogress?.({ loaded: Math.floor(body.size / 2) })
      if (hang) return
      fetch(this.url, { method: 'PUT', headers: this.headers, body }).then(async (r) => { this.status = r.status; this.responseText = await r.text(); this.onload?.() }, () => this.onerror?.())
    }
  }
  t.after(() => { delete g.XMLHttpRequest })
  let renewed = 0
  const source = s.make({ silenceMs: 40, tries: 2 }, async () => { renewed++; return true })
  await source.hello()
  s.token = 'mga_2'
  const seen: number[] = []
  const e = await source.upload('c1', null, upload('big.glb', 'x'.repeat(25)), 'number', { progress: d => seen.push(d) })
  assert.deepEqual([e.size, renewed, [...new Set(seen)]], [25, 1, [0, 5, 10, 15, 20, 22, 25]])
  s.token = 'mga_3'
  assert.equal((await source.upload('c1', null, upload('a.png', 'abc'), 'number')).name, 'a.png')
  assert.equal(renewed, 2)
  hang = true
  await assert.rejects(source.upload('c1', null, upload('b.png', 'abc'), 'number'), (e: SourceError) => e.kind === 'offline' && /in time/.test(e.message))
  const abort = new AbortController()
  await assert.rejects(source.upload('c1', null, upload('b.png', 'abc'), 'number', { signal: abort.signal, progress: (d) => { if (d) queueMicrotask(() => abort.abort()) } }), kindOf('cancelled'))
})
