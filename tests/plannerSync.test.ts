/**
 * The planner with a server that is not always there: nothing typed is lost, one place never waits for another, a dead
 * connection is noticed, windows share one token, and everyone looks at a shared board their own way.
 *
 * Whole windows (store, routed source, connection) against the stand-in server, on one disk.
 *
 *   node --test tests/plannerSync.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createConnection, type ServerConnection } from '../plugins/planner/src/data/connection.ts'
import { Outbox } from '../plugins/planner/src/data/outbox.ts'
import { RoutedSource, SERVER } from '../plugins/planner/src/data/routed.ts'
import type { SourceDoc, SourceOp } from '../plugins/planner/src/data/source.ts'
import type { JsonObject } from '../plugins/planner/src/patch.ts'
import { stateWords } from '../plugins/planner/src/shell/connection.ts'
import { everyone, othersAt } from '../plugins/planner/src/shell/presence.ts'
import { createStore, type PlannerStore, type StoreHost } from '../plugins/planner/src/store.ts'
import { Disk, FakeServer, MemoryCache, MemorySource, Storage, tick, until, URL_ } from './plannerFakes.ts'

const collection = (id: string, data: JsonObject = { name: id }): SourceOp => ({ op: 'create', kind: 'collection', id, collectionId: id, data })
const item = (c: string, id: string, data: JsonObject = {}): SourceOp => ({ op: 'create', kind: 'item', id, collectionId: c, data: { title: id, order: 'V', ...data } })
const retitle = (c: string, id: string, title: string): SourceOp => ({ op: 'patch', kind: 'item', id, collectionId: c, patch: [{ path: ['title'], value: title }] })
const answers = (status: number, body: unknown = { error: { code: 'internal', message: 'It stumbled.' } }) => new Response(JSON.stringify(body), { status })
const never = () => new Promise<Response>(() => {})

/** One computer: what its windows share. */
class Computer {
  server: FakeServer
  disk = new Disk()
  local = new MemorySource()
  storage = new Storage()
  cache = new MemoryCache()
  /** Tokens Mango Cloud gave: a new one ends the one before. */
  given = 0
  constructor(server: FakeServer) { this.server = server }

  signIn(token = 'pls_write') {
    this.storage.set('server', { url: URL_, token, hello: this.server.hello('write', { id: 'per_ana', name: 'Ana' }) })
    return this
  }

  plannerAccess = async () => {
    for (const t of [...this.server.tokens.keys()]) if (t.startsWith('pls_cloud')) this.server.tokens.delete(t)
    const token = `pls_cloud${++this.given}`
    this.server.tokens.set(token, 'write')
    this.server.persons.set(token, 'per_ana')
    return { url: URL_, token }
  }

  open(options: { patienceMs?: number; deferMaxMs?: number; timeoutMs?: number } = {}) {
    const toasts: Array<{ title: string; body?: string }> = []
    const routed = new RoutedSource(this.local, { patienceMs: options.patienceMs ?? 300 })
    const host = {
      data: this.disk.data,
      storage: this.storage,
      workspace: { activeProject: () => '/p', onProjectChange: () => ({ dispose() {} }) },
      ui: { toast: (t: { title: string; body?: string }) => { toasts.push(t) } },
      log: { error() {}, warn() {}, info() {} },
      server: { current: () => ({ url: URL_, host: 'planner.test', person: { id: 'p', handle: 'ana', name: 'Ana' } }), plannerAccess: () => this.plannerAccess() },
    }
    const store = createStore(host as unknown as StoreHost, { source: routed, deferMs: 5, deferMaxMs: options.deferMaxMs, retryMs: 10, closeMs: 60, windowsMs: 20 })
    const connection = createConnection(host as unknown as Parameters<typeof createConnection>[0], routed, {
      cache: this.cache, renewMs: 5, remote: { retryMs: 5, maxRetryMs: 20, silenceMs: 400, connectMs: 60, timeoutMs: options.timeoutMs ?? 80, presenceMs: 50 },
    })
    const w = {
      store, connection, toasts, routed,
      online: () => until(() => connection.state.value === 'online', 3000),
      async close() {
        await store.flushAll()
        connection.dispose()
        store.dispose()
        await tick(5)
      },
    }
    windows.push(w)
    return w
  }
}
const windows: Array<{ store: PlannerStore; connection: ServerConnection }> = []
const realFetch = globalThis.fetch
function world(...docs: SourceOp[]) {
  const server = new FakeServer()
  if (docs.length) server.others(docs)
  globalThis.fetch = server.fetch
  return { server, ana: new Computer(server).signIn() }
}
test.afterEach(async () => {
  for (const w of windows.splice(0)) { w.connection.dispose(); w.store.dispose() }
  await tick(70)
  globalThis.fetch = realFetch
})

const titleOn = (s: FakeServer, id: string) => s.docs.get(`item/${id}`)?.data?.title
const titleIn = (s: PlannerStore, c: string, id: string) => s.item(c, id)?.title
async function shown(store: PlannerStore, c: string) {
  await until(() => !!store.collection(c), 3000)
  await store.loadItems(c)
}
const cut = (server: FakeServer) => { server.down = true; server.drop() }
/** One window with a shared board of one item open. */
async function ready(...docs: SourceOp[]) {
  const w = world(...(docs.length ? docs : [collection('c'), item('c', 'i')]))
  const a = w.ana.open()
  await a.online()
  await shown(a.store, 'c')
  return { ...w, a }
}
const writes = (s: FakeServer) => s.requests.filter(q => q.path === '/v1/write').length
const names = (s: PlannerStore) => s.allCollections.value.map(c => `${c.name} ${s.placeOf(c.id)}`).sort()

/* ---------------------------------------------------------------- nothing is lost */

test('what is changed while the server is away survives closing Mango, and is sent once', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const a = ana.open()
  await a.online()
  await shown(a.store, 'c')
  cut(server)
  await until(() => a.connection.state.value === 'offline')
  a.store.updateItem('c', 'i', { title: 'Offline title' })
  a.store.updateItem('c', 'i', { body: 'Typed offline' }, { defer: true })
  const made = (await a.store.createItem('c', { title: 'Made offline' }))!
  const page = a.store.createCollection({ name: 'New board', template: 'tasks', place: SERVER })!
  await until(() => a.store.unsent.value === 4)
  assert.equal(a.toasts.length, 1, 'said once, not for every change')
  await a.close()

  // Still away: everything shows, from what was kept.
  const b = ana.open()
  await shown(b.store, 'c')
  await until(() => titleIn(b.store, 'c', 'i') === 'Offline title')
  assert.equal(b.store.item('c', 'i')!.body, 'Typed offline')
  assert.equal(titleIn(b.store, 'c', made.id), 'Made offline')
  assert.equal(b.store.collection(page.id)?.name, 'New board')
  assert.equal(b.store.placeOf(page.id), SERVER)
  assert.equal(b.store.unsent.value, 4)
  await b.close()

  server.down = false
  const c = ana.open()
  await c.online()
  await until(() => c.store.unsent.value === 0 && !c.store.saving.value, 3000)
  assert.equal(titleOn(server, 'i'), 'Offline title')
  assert.equal(server.docs.get('item/i')!.data!.body, 'Typed offline')
  assert.equal(titleOn(server, made.id), 'Made offline')
  assert.ok(server.docs.get(`collection/${page.id}`)?.data)
  assert.equal(ana.local.docs.size, 0, 'nothing of it was written to this computer')
  await until(() => ana.disk.of('outbox').length === 0)
  const seq = server.seq
  await c.close()
  await ana.open().online()
  await tick(30)
  assert.equal(server.seq, seq, 'nothing is sent twice')
})

test('Mango closes while a write hangs: it is kept, and made once although the server had it', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const a = ana.open()
  await a.online()
  await shown(a.store, 'c')
  // The server makes it, the answer never comes.
  let reached = 0
  const fetcher = server.fetch
  globalThis.fetch = (async (input, init) => {
    if (!String(input).endsWith('/v1/write')) return fetcher(input, init)
    if (!reached++) await fetcher(input, init)
    return never()
  }) as typeof fetch
  a.store.updateItem('c', 'i', { title: 'Hanging' })
  await until(() => reached > 0)
  const began = Date.now()
  await a.close()
  assert.ok(Date.now() - began < 1000, 'closing does not wait for it')
  assert.equal(ana.disk.of('outbox').length, 1)
  globalThis.fetch = fetcher
  server.others([retitle('c', 'i', 'Somebody else, later')])
  const b = ana.open()
  await b.online()
  await until(() => ana.disk.of('outbox').length === 0)
  assert.equal(titleOn(server, 'i'), 'Somebody else, later')
})

test('another window that is open keeps its own changes', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const [a, b] = [ana.open(), ana.open()]
  for (const w of [a, b]) { await w.online(); await shown(w.store, 'c') }
  cut(server)
  await until(() => a.connection.state.value === 'offline')
  a.store.updateItem('c', 'i', { title: 'By a' })
  await until(() => ana.disk.of('outbox').length === 1)
  const c = ana.open()
  await shown(c.store, 'c')
  await tick(30)
  assert.equal(c.store.unsent.value, 0)
  assert.equal(titleIn(c.store, 'c', 'i'), 'i')
  // Closed without having sent it: one of the others does once the server is back.
  await a.close()
  server.down = false
  await until(() => titleOn(server, 'i') === 'By a', 3000)
})

test('disconnecting keeps what waits; it is sent after connecting again, and never to someone else\'s space', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const a = ana.open()
  await a.online()
  await shown(a.store, 'c')
  cut(server)
  await until(() => a.connection.state.value === 'offline')
  a.store.updateItem('c', 'i', { title: 'Before leaving' })
  await until(() => a.store.unsent.value === 1)
  a.connection.disconnect()
  await until(() => !a.store.collection('c'))
  assert.equal(a.store.unsent.value, 0)
  assert.equal(ana.cache.lists.size, 0, 'what was kept of the server goes')
  server.down = false
  server.tokens.set('pls_ben', 'write')
  server.persons.set('pls_ben', 'per_ben')
  assert.equal(await a.connection.connect(URL_, 'pls_ben'), null)
  await a.online()
  await tick(30)
  assert.equal(titleOn(server, 'i'), 'i', 'Ben does not send what Ana changed')
  assert.equal(await a.connection.connect(URL_, 'pls_write'), null)
  await until(() => titleOn(server, 'i') === 'Before leaving', 3000)
})

test('a change larger than one saved document is kept whole', async () => {
  const disk = new Disk()
  const box = new Outbox(disk.data, (e) => { throw e })
  const body = '🥭"\n'.repeat(150_000)
  const w = { id: 'm1', key: 'k', by: 'w', at: 1, number: 1, deferred: false, ops: [item('c', 'i', { body })] }
  await box.put(w)
  assert.ok(disk.of('outbox').length > 1)
  assert.ok(disk.of('outbox').every(d => Buffer.byteLength(JSON.stringify(d.data)) < 1024 * 1024))
  assert.deepEqual(await new Outbox(disk.data, () => {}).list('k'), [w])
  assert.deepEqual(await box.list('other'), [])
  await box.put({ ...w, ops: [] })
  assert.equal(disk.of('outbox').length, 1, 'parts no longer needed go')
  await box.remove('m1')
  assert.equal(disk.of('outbox').length, 0)
})

/* ---------------------------------------------------------------- it goes on by itself */

test('one write that fails while the server is fine is sent again by itself', async () => {
  for (const fault of [() => answers(503), () => answers(500), never, () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"seq":')); c.error(new TypeError('cut')) } }))]) {
    const { server, ana } = world(collection('c'), item('c', 'i'))
    const a = ana.open()
    await a.online()
    await shown(a.store, 'c')
    let failures = 0
    server.fault = path => (path === '/v1/write' && !failures++ ? fault() : undefined)
    a.store.updateItem('c', 'i', { title: 'Kept' })
    await until(() => titleOn(server, 'i') === 'Kept', 2000)
    await until(() => a.store.unsent.value === 0 && !a.store.saving.value)
    assert.equal(titleIn(a.store, 'c', 'i'), 'Kept')
  }
})

test('a change the server fails at every time is taken back in the end', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const a = ana.open()
  await a.online()
  await shown(a.store, 'c')
  server.fault = path => (path === '/v1/write' ? answers(500) : undefined)
  a.store.updateItem('c', 'i', { title: 'Never' })
  await until(() => titleIn(a.store, 'c', 'i') === 'i', 3000)
  assert.equal(a.toasts.at(-1)!.body, 'It stumbled.')
  assert.deepEqual([a.store.unsent.value, ana.disk.of('outbox').length], [0, 0])
})

test('this computer\'s collections are saved while the server hangs', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const a = ana.open()
  await a.online()
  await shown(a.store, 'c')
  const mine = a.store.createCollection({ name: 'Mine' })!
  await a.store.flush()
  server.fault = path => (path === '/v1/write' ? never() : undefined)
  a.store.updateItem('c', 'i', { title: 'Stuck' })
  a.store.updateCollection(mine.id, { name: 'Mine still' })
  await until(() => ana.local.docs.get(`collection/${mine.id}`)?.data?.name === 'Mine still', 40)
})

test('a stream that never begins, and one that went silent, are given up and made again', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  let hangs = 1
  server.fault = path => (path === '/v1/events' && hangs-- > 0 ? never() : undefined)
  const a = ana.open()
  await a.online()
  await shown(a.store, 'c')
  // Silent: its end is never heard, and what others write does not arrive.
  const dead = [...server.streams]
  server.streams.clear()
  server.others([retitle('c', 'i', 'Meanwhile')])
  await until(() => titleIn(a.store, 'c', 'i') === 'Meanwhile', 2000)
  dead.forEach(s => s.close())
})

test('a request that fails has the stream looked at: a dead one is not waited for', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const a = ana.open()
  await a.online()
  await shown(a.store, 'c')
  server.streams.clear()
  server.fault = () => never()
  const began = Date.now()
  a.store.updateItem('c', 'i', { title: 'Into nothing' })
  await until(() => a.connection.state.value === 'offline', 2000)
  assert.ok(Date.now() - began < 350, 'sooner than its silence would tell')
  server.fault = null
  await until(() => titleOn(server, 'i') === 'Into nothing', 2000)
})

test('the first collection of an empty space is heard of after a lost connection', async () => {
  const { server, ana } = world()
  const a = ana.open()
  await a.online()
  cut(server)
  await until(() => a.connection.state.value === 'offline')
  server.others([collection('first')])
  server.down = false
  await until(() => !!a.store.collection('first'), 2000)
})

test('a server put back to an older state is read as it is now', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const backup = structuredClone([...server.docs])
  const a = ana.open()
  await a.online()
  await shown(a.store, 'c')
  for (let i = 0; i < 5; i++) server.others([retitle('c', 'i', `Lost ${i}`)])
  await until(() => titleIn(a.store, 'c', 'i') === 'Lost 4')
  cut(server)
  server.docs = new Map(backup as Array<[string, SourceDoc]>)
  server.seq = 2
  server.down = false
  await until(() => titleIn(a.store, 'c', 'i') === 'i', 2000)
})

test('what could not be read is read once the server is back', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const a = ana.open()
  await a.online()
  await until(() => !!a.store.collection('c'))
  cut(server)
  await until(() => a.connection.state.value === 'offline')
  await a.store.loadItems('c')
  assert.equal(a.store.items('c').status, 'error')
  server.down = false
  await until(() => a.store.items('c').status === 'ready', 2000)
  assert.equal(a.store.items('c').items.length, 1)
})

/* ---------------------------------------------------------------- starting without it */

test('started while the server is away: its boards show as they were last read', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const a = ana.open()
  await a.online()
  await shown(a.store, 'c')
  server.others([retitle('c', 'i', 'Heard of')])
  await until(() => titleIn(a.store, 'c', 'i') === 'Heard of')
  await a.close()
  cut(server)
  const b = ana.open()
  await shown(b.store, 'c')
  assert.equal(titleIn(b.store, 'c', 'i'), 'Heard of')
  server.others([{ op: 'delete', kind: 'item', id: 'i', collectionId: 'c' }, item('c', 'new')])
  server.down = false
  await until(() => titleIn(b.store, 'c', 'new') === 'new' && !b.store.item('c', 'i'), 2000)
})

test('a server that takes its time does not hold up this computer\'s collections', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  ana.local.write([collection('mine')])
  let hang = true
  server.fault = path => (hang && path === '/v1/collections' ? tick(60).then(() => answers(200, { seq: 1, docs: [server.docs.get('collection/c')] })) : undefined)
  const a = ana.open({ patienceMs: 10 })
  await until(() => a.store.status.value === 'ready', 50)
  assert.ok(a.store.collection('mine'))
  hang = false
  await until(() => !!a.store.collection('c'), 1000)
})

/* ---------------------------------------------------------------- the token */

test('a token that ended: what was changed waits and is sent with the new one, to the server', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const a = ana.open()
  assert.equal(await a.connection.connectMango(), null)
  await a.online()
  await shown(a.store, 'c')
  const access = ana.plannerAccess
  ana.plannerAccess = async () => { throw new Error('not now') }
  server.tokens.delete('pls_cloud1')
  // It learns of it by trying to write.
  a.store.updateItem('c', 'i', { title: 'Not lost' })
  await until(() => a.connection.state.value === 'signedOut')
  assert.deepEqual([titleIn(a.store, 'c', 'i'), a.store.unsent.value], ['Not lost', 1])
  ana.plannerAccess = access
  await until(() => titleOn(server, 'i') === 'Not lost', 2000)
  assert.equal(ana.local.docs.size, 0)
})

test('two windows share one token: a new one is asked for once, and nobody ends the other\'s', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  const [a, b] = [ana.open(), ana.open()]
  assert.equal(await a.connection.connectMango(), null)
  await a.online()
  // The other one hears of it as windows do.
  server.tokens.delete('pls_write')
  server.drop()
  await until(() => a.connection.state.value === 'online' && b.connection.state.value === 'online', 2000).catch(() => {})
  await shown(a.store, 'c')
  // Signing the computer in anew ends what it had.
  server.tokens.delete('pls_cloud1')
  a.store.updateItem('c', 'i', { title: 'Meanwhile' })
  server.drop()
  await until(() => titleOn(server, 'i') === 'Meanwhile', 3000)
  await tick(150)
  assert.equal(ana.given, 2)
  assert.equal(a.connection.state.value, 'online')
  assert.equal(ana.local.docs.size, 0)
})

/* ---------------------------------------------------------------- typing */

test('long typing is sent while it goes on, and undone as one step', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i', { body: 'Before' }))
  const a = ana.open({ deferMaxMs: 20 })
  await a.online()
  await shown(a.store, 'c')
  let text = ''
  const seen = new Set<unknown>()
  for (let i = 0; i < 60; i++) {
    text += 'x'
    a.store.updateItem('c', 'i', { body: text }, { defer: true })
    seen.add(server.docs.get('item/i')!.data!.body)
    await tick(2)
  }
  assert.ok(seen.size > 2, 'the others see it grow')
  await a.store.flush()
  assert.equal(server.docs.get('item/i')!.data!.body, text)
  a.store.undo()
  await a.store.flush()
  assert.equal(server.docs.get('item/i')!.data!.body, 'Before')
  a.store.redo()
  await a.store.flush()
  assert.equal(server.docs.get('item/i')!.data!.body, text)
})

/* ---------------------------------------------------------------- everyone their own way */

test('filters, sorting and folded groups of a shared board are one\'s own until saved for everyone', async () => {
  const { server, ana } = world()
  const a = ana.open()
  await a.online()
  const c = a.store.createCollection({ name: 'Board', template: 'tasks', place: SERVER })!
  await a.store.flush()
  const ben = new Computer(server)
  server.tokens.set('pls_ben', 'write')
  server.persons.set('pls_ben', 'per_ben')
  ben.storage.set('server', { url: URL_, token: 'pls_ben', hello: server.hello('write', { id: 'per_ben', name: 'Ben' }) })
  const b = ben.open()
  await b.online()
  await until(() => !!b.store.collection(c.id))
  const view = c.views[0]!
  const viewIn = (s: PlannerStore) => s.collection(c.id)!.views.find(v => v.id === view.id)!
  const seq = server.seq
  const sorts = [{ propertyId: 'title', direction: 'desc' as const }]
  a.store.updateView(c.id, view.id, { sorts, collapsedGroups: ['x'] })
  await a.store.flush()
  assert.equal(server.seq, seq, 'nothing is sent')
  assert.deepEqual([viewIn(a.store).sorts.length, viewIn(a.store).collapsedGroups, viewIn(a.store).mine], [1, ['x'], true])
  assert.deepEqual([viewIn(b.store).sorts, viewIn(b.store).collapsedGroups, viewIn(b.store).mine], [view.sorts, view.collapsedGroups, undefined])

  // Someone else's change to the view does not take it away.
  b.store.updateView(c.id, view.id, { name: 'Renamed' })
  await until(() => viewIn(a.store).name === 'Renamed')
  assert.equal(viewIn(a.store).mine, true)

  a.store.saveViewForEveryone(c.id, view.id)
  await until(() => viewIn(b.store).sorts.length === 1)
  assert.deepEqual([viewIn(a.store).mine, viewIn(a.store).collapsedGroups], [undefined, ['x']])
  assert.deepEqual(viewIn(b.store).collapsedGroups, view.collapsedGroups, 'what is only layout never leaves')

  a.store.updateView(c.id, view.id, { sorts: [] })
  assert.equal(viewIn(a.store).mine, true)
  a.store.resetView(c.id, view.id)
  assert.deepEqual([viewIn(a.store).sorts.length, viewIn(a.store).mine], [1, undefined])
  a.store.updateView(c.id, view.id, { sorts: [] })
  a.store.updateView(c.id, view.id, { sorts })
  assert.equal(viewIn(a.store).mine, undefined, 'the same as everyone\'s again')
})

test('on this computer a view is changed as before', async () => {
  const { ana } = world()
  const a = ana.open()
  const c = a.store.createCollection({ name: 'Mine', template: 'tasks' })!
  a.store.updateView(c.id, c.views[0]!.id, { collapsedGroups: ['x'] })
  await a.store.flush()
  assert.match(JSON.stringify(ana.local.docs.get(`collection/${c.id}`)!.data!.views), /"collapsedGroups":\["x"\]/)
  assert.equal(a.store.collection(c.id)!.views[0]!.mine, undefined)
})

/* ---------------------------------------------------------------- who is there */

test('who is online and where, from a server that tells; gone while it cannot be reached', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  server.features = ['presence']
  const a = ana.open()
  await a.online()
  await until(() => a.connection.present.value?.length === 1)
  assert.equal(a.connection.present.value![0]!.client, a.connection.client.value)
  a.connection.here({ collectionId: 'c', itemId: 'i' })
  await until(() => a.connection.present.value?.[0]?.at?.itemId === 'i')
  const said = () => server.requests.filter(r => r.path === '/v1/presence').length
  const before = said()
  await tick(130)
  assert.ok(said() > before, 'it says again that it is there')
  cut(server)
  await until(() => a.connection.present.value === null)
  assert.equal(typeof a.connection.away.value, 'number')
  server.down = false
  await until(() => a.connection.present.value?.[0]?.at?.itemId === 'i', 2000)
})

test('a server that does not tell who is online is not asked to', async () => {
  const { server, ana } = world(collection('c'))
  const a = ana.open()
  await a.online()
  a.connection.here({ collectionId: 'c' })
  await tick(120)
  assert.equal(a.connection.present.value, null)
  assert.equal(server.requests.filter(r => r.path === '/v1/presence').length, 0)
})

/* ---------------------------------------------------------------- the connection as it is shown */

test('what was made here is there at an offline start, though it was never read from the server', async () => {
  const { server, ana } = world(collection('c'))
  const a = ana.open()
  await a.online()
  await until(() => !!a.store.collection('c'))
  const made = a.store.createCollection({ name: 'Made here', template: 'tasks', place: 'server' })!
  const task = (await a.store.createItem(made.id, { title: 'First' }))!
  await until(() => titleOn(server, task.id) === 'First')
  await a.close()
  cut(server)
  const b = ana.open()
  await until(() => !!b.store.collection(made.id), 3000)
  assert.equal(await b.store.loadItems(made.id), true)
  assert.equal(titleIn(b.store, made.id, task.id), 'First')
  // Never opened here: it says so instead of failing without a word.
  assert.equal(await b.store.loadItems('c'), false)
  assert.match(b.store.items('c').error ?? '', /no copy to show offline/)
})

test('new pages go where was chosen, also after a restart, and never quietly somewhere else', async () => {
  const { server, ana } = world(collection('c'))
  const a = ana.open()
  await a.online()
  assert.equal(a.store.newPlace.value, 'local', 'nothing is shared until someone says so')
  a.store.chooseNewPlace('server')
  const page = a.store.createCollection({ name: 'For everyone', workspace: { kind: 'page' } })!
  assert.equal(a.store.placeOf(page.id), 'server')
  await until(() => server.docs.has(`collection/${page.id}`))
  await a.close()
  const b = ana.open()
  await b.online()
  assert.equal(b.store.newPlace.value, 'server')
  // Signed out: it stays the place, and making one there says why it does not work.
  server.tokens.delete('pls_write')
  server.drop()
  await until(() => b.connection.state.value === 'signedOut', 3000)
  assert.equal(b.store.newPlace.value, 'server')
  assert.equal(b.store.createCollection({ name: 'Not now', workspace: { kind: 'page' } }), null)
  b.connection.disconnect()
  await until(() => b.store.places.value.length === 1)
  assert.equal(b.store.newPlace.value, 'local')
})

test('whoever may only read still filters and folds for themselves', async () => {
  const { server, ana } = world(collection('c', { name: 'c', views: { v: { name: 'Table', type: 'table', order: 'V' } } }), item('c', 'i'))
  server.tokens.set('pls_write', 'read')
  const a = ana.open()
  await until(() => a.connection.state.value === 'readonly', 3000)
  await shown(a.store, 'c')
  assert.equal(a.store.canArrange('c'), true)
  const view = a.store.collection('c')!.views[0]!
  a.store.updateView('c', view.id, { sorts: [{ propertyId: 'title', direction: 'asc' }] })
  assert.equal(a.store.collection('c')!.views[0]!.sorts.length, 1)
  assert.equal(a.store.collection('c')!.views[0]!.mine, true)
  // What the greeting says counts, not what was true when it was connected.
  assert.equal(a.connection.space.value?.role, 'read')
  assert.equal((ana.storage.get('server') as { hello: { role: string } }).hello.role, 'read')
})

test('everyone online is one person, whoever looks last, and those on the same page are found', () => {
  const people = { me: 'per_ana', all: [{ id: 'per_ana', name: 'Ana', active: true }, { id: 'per_ben', name: 'Ben', active: true }] }
  const at = (collectionId: string, itemId?: string) => ({ collectionId, itemId })
  const online = everyone([
    { client: '1', person: 'per_ana', at: at('c'), since: 1 },
    { client: '2', person: 'per_ben', at: null, since: 3, device: 'Laptop' },
    { client: '3', person: 'per_ben', at: at('c', 'i'), since: 2 },
    { client: '4', person: 'per_new', at: at('c'), since: 4 },
  ], people)
  assert.deepEqual(online.map(o => o.person.id), ['per_ben', 'per_new', 'per_ana'])
  assert.deepEqual(online[0]!.windows.map(w => w.client), ['3', '2'], 'the window with a page open first')
  assert.deepEqual(othersAt(online, 'c').map(p => p.id), ['per_ben', 'per_new'])
  assert.deepEqual(othersAt(online, 'c', 'i').map(p => p.id), ['per_ben'])
  assert.deepEqual(everyone(null, people), [])
})

test('the state is said in one way: what waits before that all is saved', () => {
  assert.equal(stateWords('online').text, 'Saved')
  assert.equal(stateWords('online', 2).text, 'Sending 2 changes…')
  assert.equal(stateWords('online', 0, true).tone, 'busy')
  assert.equal(stateWords('offline', 1).text, 'Offline, 1 change waiting')
  assert.equal(stateWords('signedOut', 3).tone, 'bad')
})

test('a token the server takes again after refusing it for a while works again, by itself and by hand', async () => {
  const { server, ana } = world(collection('c'))
  ana.storage.set('server', { ...(ana.storage.get('server') as object), via: 'mango-cloud' })
  // Mango Cloud says the same one each time.
  ana.plannerAccess = async () => ({ url: URL_, token: 'pls_write' })
  const a = ana.open()
  await a.online()
  server.tokens.delete('pls_write')
  server.drop()
  await until(() => a.connection.state.value === 'signedOut', 3000)
  server.tokens.set('pls_write', 'write')
  await until(() => a.connection.state.value === 'online', 3000)
})

test('what is kept stays with a connection saved before the server said who it is for', async () => {
  const { server, ana } = world(collection('c'), item('c', 'i'))
  ana.storage.set('server', { url: URL_, token: 'pls_write' })
  const a = ana.open()
  await a.online()
  await shown(a.store, 'c')
  await until(() => !!(ana.storage.get('server') as { hello?: unknown }).hello)
  cut(server)
  await until(() => a.connection.state.value === 'offline')
  a.store.updateItem('c', 'i', { title: 'Offline' })
  await a.close()
  const b = ana.open()
  await until(() => !!b.store.collection('c'), 3000)
  await b.store.loadItems('c')
  assert.equal(titleIn(b.store, 'c', 'i'), 'Offline')
  server.down = false
  await until(() => titleOn(server, 'i') === 'Offline', 3000)
})

/* ---------------------------------------------------------------- what answers is not always the server */

test('a proxy that answers for a server that is down says nothing about what waits', async () => {
  const page = (status: number) => () => tick(3).then(() => new Response('<html>no such thing</html>', { status }))
  for (const status of [401, 403, 404, 500, 530, 200]) {
    const { server, ana, a } = await ready()
    cut(server)
    a.store.updateItem('c', 'i', { title: 'Waits' })
    await a.store.createItem('c', { title: 'Made meanwhile' })
    await until(() => a.store.unsent.value === 2)
    // While Mango runs, and at a start.
    server.down = false
    server.fault = page(status)
    await tick(150)
    assert.equal(titleIn(a.store, 'c', 'i'), 'Waits', `${status}`)
    await a.close()
    const b = ana.open()
    await tick(150)
    assert.notEqual(b.connection.state.value, 'signedOut')
    assert.equal(ana.disk.of('outbox').length, 2, `${status}`)
    server.fault = null
    await b.online()
    await until(() => ana.disk.of('outbox').length === 0, 3000)
    assert.equal(titleOn(server, 'i'), 'Waits')
    assert.equal([...server.docs.values()].filter(d => d.kind === 'item').length, 2)
    assert.equal([...a.toasts, ...b.toasts].some(t => t.title === 'The change was not saved'), false)
    await b.close()
  }
})

test('a server that comes back with another version of the protocol keeps nothing from waiting', async () => {
  const { server, ana, a } = await ready()
  server.fault = () => { throw new TypeError('down') }
  a.store.updateItem('c', 'i', { title: 'Waits' })
  await tick(5)
  server.drop()
  await until(() => a.store.unsent.value === 1)
  const { hello } = server
  server.hello = (...args) => ({ ...hello.apply(server, args), protocol: 2 })
  server.fault = null
  await until(() => a.connection.state.value === 'outdated', 3000)
  await tick(150)
  assert.deepEqual([titleIn(a.store, 'c', 'i'), a.store.unsent.value, ana.disk.of('outbox').length], ['Waits', 1, 1])
  server.hello = hello
  await a.connection.retry()
  await until(() => titleOn(server, 'i') === 'Waits', 3000)
})

/* ---------------------------------------------------------------- two places in one change */

test('sorting the sidebar while the server is away holds up nothing of this computer', async () => {
  const { server, ana, a } = await ready(collection('c', { name: 'c', order: 'V' }), collection('d', { name: 'd', order: 'V' }), item('c', 'i'))
  const mine = a.store.createCollection({ name: 'Mine' })!
  await a.store.flush()
  cut(server)
  await until(() => a.connection.state.value === 'offline')
  // Those of the server get other places as well.
  a.store.moveCollection(mine.id, { after: 'c' })
  a.store.updateCollection(mine.id, { name: 'Renamed' })
  await until(() => ana.local.docs.get(`collection/${mine.id}`)?.data?.name === 'Renamed')
  assert.equal(a.store.unsent.value, 1)
  assert.equal(a.store.saving.value, false)
})

test('moved here while the server hangs: here at once, and gone from there as soon as it answers', async () => {
  const { server, ana, a } = await ready()
  const mine = a.store.createCollection({ name: 'Mine' })!
  await a.store.flush()
  await a.close()
  const b = ana.open({ timeoutMs: 5000 })
  await b.online()
  await shown(b.store, 'c')
  server.fault = path => (path === '/v1/write' ? never() : undefined)
  const moved = (await b.store.moveCollectionTo('c', 'local'))!
  const copy = moved.ids.get('c')!
  b.store.updateItem(copy, b.store.items(copy).items[0]!.id, { title: 'Edited here' })
  b.store.updateCollection(mine.id, { name: 'Renamed' })
  const began = Date.now()
  await b.close()
  assert.ok(Date.now() - began < 1000, 'closing does not wait for it')
  assert.equal(ana.local.docs.get(`collection/${mine.id}`)!.data!.name, 'Renamed')
  assert.deepEqual([...ana.local.docs.values()].filter(d => d.kind === 'item').map(d => d.data!.title), ['Edited here'])
  assert.ok(server.docs.get('collection/c')!.data, 'not taken away yet')
  server.fault = null
  const c = ana.open()
  await c.online()
  await until(() => !server.docs.get('collection/c')!.data && ana.disk.of('outbox').length === 0, 3000)
  await until(() => names(c.store).length === 2)
  assert.deepEqual(names(c.store), ['Renamed local', 'c local'])
})

test('nothing is moved from a server that is away', async () => {
  const { server, a } = await ready()
  cut(server)
  await until(() => a.connection.state.value === 'offline')
  assert.equal(await a.store.moveCollectionTo('c', 'local'), null)
  assert.match(a.toasts.at(-1)!.title, /Cannot move it/)
  assert.deepEqual(names(a.store), ['c server'])
})

test('moved to a server that hangs: kept here until it is there, once, also when Mango closes', async () => {
  const { server, ana, a } = await ready()
  const mine = a.store.createCollection({ name: 'Mine' })!
  await a.store.createItem(mine.id, { title: 'Of mine' })
  await a.store.flush()
  server.fault = path => (path === '/v1/write' ? never() : undefined)
  void a.store.moveCollectionTo(mine.id, SERVER)
  await until(() => names(a.store).includes('Mine server'))
  await a.close()
  assert.ok(ana.local.docs.get(`collection/${mine.id}`)!.data, 'still here')
  await tick(100)
  server.fault = null
  const b = ana.open()
  await b.online()
  await until(() => !ana.local.docs.get(`collection/${mine.id}`)!.data && ana.disk.of('outbox').length === 0, 3000)
  assert.deepEqual(names(b.store), ['Mine server', 'c server'])
  assert.deepEqual([...server.docs.values()].filter(d => d.kind === 'item' && d.data!.title === 'Of mine').length, 1)
})

test('what was added here to something on its way to the server is not taken away', async () => {
  const { server, ana, a } = await ready()
  const mine = a.store.createCollection({ name: 'Mine' })!
  await a.store.flush()
  server.fault = path => (path === '/v1/write' ? never() : undefined)
  void a.store.moveCollectionTo(mine.id, SERVER)
  await until(() => names(a.store).includes('Mine server'))
  await a.close()
  await ana.local.write([item(mine.id, 'late', { title: 'Added since' })])
  await tick(100)
  server.fault = null
  const b = ana.open()
  await b.online()
  await until(() => ana.disk.of('outbox').length === 0, 3000)
  assert.deepEqual(names(b.store), ['Mine local', 'Mine server', 'c server'])
  assert.ok(ana.local.docs.get('item/late')!.data)
})

test('disconnected in the middle of a move: it is here until connected again, then the move is finished', async () => {
  const { server, ana, a } = await ready()
  const mine = a.store.createCollection({ name: 'Mine' })!
  await a.store.createItem(mine.id, { title: 'Of mine' })
  await a.store.flush()
  server.fault = path => (path === '/v1/write' ? never() : undefined)
  const moving = a.store.moveCollectionTo(mine.id, SERVER)
  await until(() => names(a.store).includes('Mine server'))
  a.connection.disconnect()
  assert.equal(await moving, null)
  await until(() => names(a.store).length === 1)
  assert.deepEqual(names(a.store), ['Mine local'])
  await tick(100)
  assert.equal(ana.disk.of('outbox').length, 1)

  server.fault = null
  assert.equal(await a.connection.connect(URL_, 'pls_write'), null)
  await until(() => ana.disk.of('outbox').length === 0 && !a.store.saving.value, 3000)
  await until(() => names(a.store).length === 2)
  assert.deepEqual(names(a.store), ['Mine server', 'c server'])
  assert.equal([...ana.local.docs.values()].filter(d => d.data).length, 0)
  assert.equal([...server.docs.values()].filter(d => d.data?.title === 'Of mine').length, 1)
})

test('a move that is undone while the server hangs: it is here, and not there', async () => {
  const { server, ana, a } = await ready()
  const mine = a.store.createCollection({ name: 'Mine' })!
  await a.store.createItem(mine.id, { title: 'Of mine' })
  await a.store.flush()
  let fail = true
  server.fault = path => (path === '/v1/write' && fail ? never() : undefined)
  void a.store.moveCollectionTo(mine.id, SERVER)
  await until(() => names(a.store).includes('Mine server'))
  a.store.undo()
  assert.deepEqual(names(a.store), ['Mine local', 'c server'])
  await tick(120)
  fail = false
  await until(() => a.store.unsent.value === 0 && !a.store.saving.value, 3000)
  await tick(50)
  assert.deepEqual(names(a.store), ['Mine local', 'c server'])
  assert.ok(ana.local.docs.get(`collection/${mine.id}`)!.data)
  assert.deepEqual([...ana.local.docs.values()].filter(d => d.kind === 'item' && d.data).map(d => d.data!.title), ['Of mine'])
  assert.deepEqual([...server.docs.values()].filter(d => d.data && d.data.name === 'Mine').length, 0)
})

test('a move that is undone while the server hangs holds up nothing here, and closing loses nothing', async () => {
  const { server, ana, a } = await ready()
  const mine = a.store.createCollection({ name: 'Mine' })!
  const one = (await a.store.createItem(mine.id, { title: 'Of mine' }))!
  await a.store.flush()
  server.fault = path => (path === '/v1/write' ? never() : undefined)
  void a.store.moveCollectionTo(mine.id, SERVER)
  await until(() => names(a.store).includes('Mine server'))
  a.store.undo()
  a.store.updateItem(mine.id, one.id, { title: 'Edited after' })
  await until(() => ana.local.docs.get(`item/${one.id}`)!.data?.title === 'Edited after')
  await a.close()
  assert.equal(ana.local.docs.get(`item/${one.id}`)!.data?.title, 'Edited after')
  await tick(100)
  server.fault = null
  const b = ana.open()
  await b.online()
  await until(() => ana.disk.of('outbox').length === 0 && b.store.unsent.value === 0 && !b.store.saving.value, 3000)
  await until(() => names(b.store).length === 2)
  assert.deepEqual(names(b.store), ['Mine local', 'c server'])
  assert.deepEqual([...ana.local.docs.values()].filter(d => d.kind === 'item' && d.data).map(d => d.data!.title), ['Edited after'])
})

test('a board is moved off the server as it is there now, never as it was kept for offline', async () => {
  const { server, ana, a } = await ready()
  await a.close()
  server.others([retitle('c', 'i', 'Changed since'), item('c', 'j')])
  server.fault = path => (path === '/v1/collections/c/items' ? never() : undefined)
  const b = ana.open()
  await b.online()
  await shown(b.store, 'c')
  assert.equal(await b.store.moveCollectionTo('c', 'local'), null)
  assert.match(b.toasts.at(-1)!.title, /Cannot move it/)
  assert.ok(server.docs.get('collection/c')!.data)
  assert.equal(ana.local.docs.size, 0)
  server.fault = null
  await b.online()
  const moved = (await b.store.moveCollectionTo('c', 'local'))!
  assert.deepEqual(b.store.items(moved.collection.id).items.map(i => i.title).sort(), ['Changed since', 'j'])
})

/* ---------------------------------------------------------------- the last change counts */

test('an older change that is tried again never goes over a newer one', async () => {
  const { server, a } = await ready()
  let fail = true
  server.fault = path => (path === '/v1/write' && fail ? answers(502, 'Bad gateway') : undefined)
  a.store.updateItem('c', 'i', { title: 'Older', body: 'Only in the older' })
  await until(() => a.store.unsent.value === 1)
  fail = false
  a.store.updateItem('c', 'i', { title: 'Newer' })
  a.store.sendWaiting()
  await until(() => a.store.unsent.value === 0 && !a.store.saving.value, 3000)
  assert.deepEqual([titleOn(server, 'i'), server.docs.get('item/i')!.data!.body], ['Newer', 'Only in the older'])
  assert.equal(titleIn(a.store, 'c', 'i'), 'Newer')
})

test('of what two windows left the later change counts, whichever of them closed first', async () => {
  const { server, ana, a } = await ready()
  const b = ana.open()
  await b.online()
  await shown(b.store, 'c')
  server.fault = path => (path === '/v1/write' ? never() : undefined)
  a.store.updateItem('c', 'i', { title: 'First', body: 'Only in the first' })
  await tick(5)
  b.store.updateItem('c', 'i', { title: 'Second' })
  await a.store.flushAll()
  await b.close()
  // A third one sends what the second left, and only then the first is gone.
  server.fault = null
  const { fetch: answer } = server
  const others = new Set<unknown>()
  globalThis.fetch = async (input, init) => {
    const body = String(init?.body ?? '')
    if (body.includes('Only in the first') && !others.size) return never()
    return answer(input, init)
  }
  const c = ana.open()
  await c.online()
  await until(() => titleOn(server, 'i') === 'Second', 3000)
  others.add(1)
  a.connection.dispose()
  a.store.dispose()
  await until(() => ana.disk.of('outbox').length === 0, 3000)
  assert.deepEqual([titleOn(server, 'i'), server.docs.get('item/i')!.data!.body], ['Second', 'Only in the first'])
})

test('connected again, what waits goes at once: a request that still hangs is not waited for', async () => {
  const { server, ana, a } = await ready()
  await a.close()
  const b = ana.open({ timeoutMs: 20_000 })
  await b.online()
  await shown(b.store, 'c')
  server.fault = path => (path === '/v1/write' ? never() : undefined)
  b.store.updateItem('c', 'i', { title: 'Hanging' })
  b.store.updateItem('c', 'i', { title: 'After it' })
  await tick(10)
  b.connection.disconnect()
  server.fault = null
  assert.equal(await b.connection.connect(URL_, 'pls_write'), null)
  await until(() => titleOn(server, 'i') === 'After it' && ana.disk.of('outbox').length === 0)
})

/* ---------------------------------------------------------------- windows, tokens and the disk */

test('disconnected right after a change: it is sent to the server later, never made here', async () => {
  const { server, ana, a } = await ready()
  server.fault = path => (path === '/v1/write' ? never() : undefined)
  const board = a.store.createCollection({ name: 'Board', place: SERVER })!
  a.store.updateItem('c', 'i', { title: 'Just typed' }, { defer: true })
  a.connection.disconnect()
  await tick(100)
  assert.equal(ana.disk.of('outbox').length, 2)
  // Where a board is, is not known yet when they are taken up.
  const { fetch: answer } = server
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith('/v1/collections')) await tick(30)
    return answer(input, init)
  }
  server.fault = null
  assert.equal(await a.connection.connect(URL_, 'pls_write'), null)
  await until(() => titleOn(server, 'i') === 'Just typed' && !!server.docs.get(`collection/${board.id}`), 3000)
  assert.equal(ana.local.docs.size, 0)
})

test('what a closed window left is sent by another one, and never over what that one wrote since', async () => {
  const { server, ana, a } = await ready()
  const b = ana.open()
  await b.online()
  await shown(b.store, 'c')
  server.fault = path => (path === '/v1/write' ? never() : undefined)
  a.store.updateItem('c', 'i', { title: 'By a, older', body: 'Only by a' })
  await tick(5)
  await a.store.flushAll()
  server.fault = null
  b.store.updateItem('c', 'i', { title: 'By b, newer' })
  await b.store.flush()
  a.connection.dispose()
  a.store.dispose()
  // Nothing has to happen to the connection for it.
  await until(() => ana.disk.of('outbox').length === 0, 3000)
  assert.deepEqual([titleOn(server, 'i'), server.docs.get('item/i')!.data!.body], ['By b, newer', 'Only by a'])
})

test('a connection saved without who it is for: another token finds what waits, also after disconnecting', async () => {
  for (const how of ['renew', 'disconnect']) {
    const { server, ana } = world(collection('c'), item('c', 'i'))
    ana.storage.set('server', { url: URL_, token: 'pls_write' })
    const a = ana.open()
    await a.online()
    await shown(a.store, 'c')
    cut(server)
    await until(() => a.connection.state.value === 'offline')
    a.store.updateItem('c', 'i', { title: 'Waits' })
    await until(() => ana.disk.of('outbox').length === 1)
    server.tokens.delete('pls_write')
    server.tokens.set('pls_new', 'write')
    server.persons.set('pls_new', 'per_ana')
    server.down = false
    if (how === 'disconnect') a.connection.disconnect()
    else await until(() => a.connection.state.value === 'signedOut', 3000)
    assert.equal(await a.connection.connect(URL_, 'pls_new'), null)
    await until(() => titleOn(server, 'i') === 'Waits', 3000)
    await a.close()
  }
})

test('a disk that fails once: the change is put there again, and the person is told', async () => {
  const { server, ana, a } = await ready()
  cut(server)
  await until(() => a.connection.state.value === 'offline')
  const { write } = ana.disk.data
  let fails = 1
  ana.disk.data.write = async (ops) => {
    if (fails-- > 0) throw new Error('database is locked')
    return write(ops)
  }
  a.store.updateItem('c', 'i', { title: 'Offline' })
  await until(() => ana.disk.of('outbox').length === 1)
  assert.ok(a.toasts.some(t => /cannot be kept/.test(t.title)))
  // Also when it only fails as Mango closes.
  fails = 1
  a.store.updateItem('c', 'i', { body: 'Later' })
  await a.close()
  assert.equal(ana.disk.of('outbox').length, 2)
})

test('two windows that link chats at once both keep theirs, and one that cannot be kept fails nothing', async () => {
  const { server, ana, a } = await ready(collection('c'), item('c', 'i'), item('c', 'j'))
  const b = ana.open()
  await b.online()
  await shown(b.store, 'c')
  const { fetch: answer } = server
  let slow = 1
  globalThis.fetch = async (input, init) => {
    const response = await answer(input, init)
    if (String(input).endsWith('/v1/write') && slow-- > 0) await tick(30)
    return response
  }
  a.store.linkChat('c', 'i', 'chatA')
  await tick(5)
  b.store.linkChat('c', 'j', 'chatB')
  await Promise.all([a.store.flush(), b.store.flush()])
  const links = ana.storage.get<Record<string, object>>(`remoteChats:${URL_}`)!
  assert.deepEqual([Object.keys(links.i!), Object.keys(links.j!)], [['chatA'], ['chatB']])

  const set = ana.storage.set.bind(ana.storage)
  ana.storage.set = (key, value) => {
    if (key.startsWith('remoteChats')) throw new Error('QuotaExceededError')
    set(key, value)
  }
  const made = (await a.store.createItem('c', { title: 'With a chat', chats: ['chatC'] }))!
  await a.store.flush()
  assert.equal(titleOn(server, made.id), 'With a chat')
  assert.deepEqual(a.toasts, [])
})

test('a token replaced while something is being sent: it is sent again with the new one', async () => {
  const { server, a } = await ready()
  server.tokens.set('pls_new', 'write')
  server.persons.set('pls_new', 'per_ana')
  let once = 0
  server.fault = path => (path === '/v1/write' && !once++ ? tick(40).then(() => answers(401, { error: { code: 'unauthorized', message: 'Revoked.' } })) : undefined)
  a.store.updateItem('c', 'i', { title: 'On its way' })
  await tick(5)
  await a.connection.connect(URL_, 'pls_new')
  await until(() => titleOn(server, 'i') === 'On its way', 350)
})

test('what is being typed when the token ends waits as well; nothing new is begun', async () => {
  const { server, a } = await ready()
  a.store.updateItem('c', 'i', { title: 'Hel' }, { defer: true })
  server.tokens.delete('pls_write')
  server.drop()
  await until(() => a.connection.state.value === 'signedOut', 3000)
  a.store.updateItem('c', 'i', { title: 'Hello world' }, { defer: true })
  assert.equal(await a.store.createItem('c', { title: 'New' }), null)
  assert.equal(titleIn(a.store, 'c', 'i'), 'Hello world')
  server.tokens.set('pls_write', 'write')
  assert.equal(await a.connection.connect(URL_, 'pls_write'), null)
  await until(() => titleOn(server, 'i') === 'Hello world', 3000)
})

test('what waited is sent once when the server is back', async () => {
  const { server, a } = await ready()
  cut(server)
  await until(() => a.connection.state.value === 'offline')
  a.store.updateItem('c', 'i', { title: 'Waits' })
  await until(() => a.store.unsent.value === 1)
  await tick(10)
  const before = writes(server)
  server.down = false
  await a.online()
  await until(() => titleOn(server, 'i') === 'Waits')
  await tick(60)
  assert.equal(writes(server) - before, 1)
})

/* ---------------------------------------------------------------- what shows is what there is */

test('a board deleted elsewhere goes, though the server takes its time to say so', async () => {
  const { server, ana, a } = await ready(collection('c'), item('c', 'i'), collection('gone'))
  await until(() => !!a.store.collection('gone'))
  await a.close()
  server.others([{ op: 'delete', kind: 'collection', id: 'gone', collectionId: 'gone' }])
  const { fetch: answer } = server
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith('/v1/collections')) await tick(50)
    return answer(input, init)
  }
  const b = ana.open({ patienceMs: 10 })
  await until(() => !!b.store.collection('gone'))
  // By that answer, not by the next connection.
  await until(() => !b.store.collection('gone'), 250)
  assert.ok(b.store.collection('c'))
})

test('a board whose making was never answered shows what others put into it since', async () => {
  const { server, ana, a } = await ready()
  const { fetch: answer } = server
  let made = 0
  globalThis.fetch = async (input, init) => {
    if (!String(input).endsWith('/v1/write')) return answer(input, init)
    if (!made++) await answer(input, init)
    return never()
  }
  const board = a.store.createCollection({ name: 'Board', place: SERVER })!
  await until(() => made > 0)
  await a.close()
  await tick(100)
  server.others([item(board.id, 'bens', { title: 'From Ben' })])
  globalThis.fetch = async (input, init) => {
    if (String(input).includes('/v1/events')) await tick(30)
    return answer(input, init)
  }
  const b = ana.open()
  await b.online()
  await until(() => titleIn(b.store, board.id, 'bens') === 'From Ben', 3000)
})

test('sorting that could not be saved for everyone stays one\'s own', async () => {
  const { server, a } = await ready(collection('c', { name: 'c', views: { v: { name: 'Table', type: 'table', order: 'V' } } }), item('c', 'i'))
  const view = () => a.store.collection('c')!.views[0]!
  a.store.updateView('c', 'v', { sorts: [{ propertyId: 'title', direction: 'asc' }] })
  server.fault = path => (path === '/v1/write' ? answers(500) : undefined)
  a.store.saveViewForEveryone('c', 'v')
  assert.equal(view().mine, undefined, 'done as far as one can see')
  await until(() => a.toasts.some(t => t.title === 'The change was not saved'), 3000)
  assert.deepEqual([view().sorts.length, view().mine], [1, true])
  server.fault = null
  a.store.saveViewForEveryone('c', 'v')
  await a.store.flush()
  // Everyone's from now on: when it is changed for everyone, here too.
  server.others([{ op: 'patch', kind: 'collection', id: 'c', collectionId: 'c', patch: [{ path: ['views', 'v', 'sorts'], value: [] }] }])
  await until(() => view().sorts.length === 0)
  assert.equal(view().mine, undefined)
})
