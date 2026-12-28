/**
 * What goes on beside the Asset Browser's store: uploads, thumbnails, opened files and what a model needs beside it.
 *
 *   node --test tests/assetBrowserQueues.test.ts     (or: pnpm test)
 */
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { SourceError, type BatchDone, type BatchFile, type Transfer } from '../plugins/asset-browser/src/data/source.ts'
import { createCollections } from '../plugins/asset-browser/src/store/collections.ts'
import { createContent } from '../plugins/asset-browser/src/store/content.ts'
import { createThumbs, type ThumbsOptions } from '../plugins/asset-browser/src/store/thumbs.ts'
import { createUploads, type AskTaken } from '../plugins/asset-browser/src/store/uploads.ts'
import type { Viewer } from '../plugins/asset-browser/src/viewer/types.ts'
import { entry, fakeHost, folder, MemorySource, tick, until, upload } from './assetBrowserFakes.ts'

const G = 'cloud:game'
async function setUp(t: TestContext, tree: ReturnType<typeof entry>[]) {
  const source = new MemorySource({ game: tree })
  const host = fakeHost()
  const store = createCollections({ host, sources: [source], settleMs: 2 })
  t.after(() => store.dispose())
  await store.open(G)
  await until(() => store.collections.value.length)
  return { source, host, store, contents: store.contents.value! }
}
const never: AskTaken = async () => { throw new Error('asked') }

/* ---- uploads */

test('uploads: folders once, three small and one large at a time', async (t) => {
  const { source, store, contents } = await setUp(t, [folder('p', null, 'Props')])
  const uploads = createUploads({ ...store, largeFrom: 10, tickMs: 5 })
  t.after(() => uploads.dispose())
  let open = () => {}
  source.gates.set('upload', new Promise((r) => { open = r }))
  const files = [
    ...Array.from({ length: 6 }, (_, i) => upload(`s${i}.png`, 'abcd', { folder: 'props/New/Deep' })),
    ...Array.from({ length: 3 }, (_, i) => upload(`l${i}.glb`, 'x'.repeat(20), { folder: i ? 'props/New' : '' })),
  ]
  assert.equal(await uploads.add(G, null, files, never), 9)
  assert.equal(source.asked.filter(a => a === 'folder').length, 1)
  await until(() => uploads.state.value.going === 4)
  assert.deepEqual([source.going, uploads.state.value.waiting, uploads.state.value.total, uploads.state.value.sent], [4, 5, 84, 16])
  open()
  await until(() => !uploads.state.value.active)
  assert.deepEqual([source.most, uploads.state.value.done, uploads.state.value.sent, uploads.state.value.items[0]!.folder], [4, 9, 84, 'props/New/Deep'])
  assert.equal(contents.folderPath(contents.search('s0')[0]!.parent), 'Props/New/Deep')
  uploads.clear()
  assert.equal(uploads.state.value.items.length, 0)
})

test('uploads: where a place takes many at once, small ones share a request', async (t) => {
  const { source, store, contents } = await setUp(t, [folder('p', null, 'Props')])
  const uploads = createUploads({ ...store, largeFrom: 50, tickMs: 5 })
  t.after(() => uploads.dispose())
  const sent: string[][] = []
  let refuse: ((names: string[]) => SourceError | null) | null = null
  let gate: Promise<void> | null = null
  Object.assign(source, {
    batch: { files: 5, bytes: 40 },
    async uploadMany(id: string, files: readonly BatchFile[], tr: Transfer = {}) {
      const names = files.map(f => f.file.name)
      sent.push(names)
      if (gate) await Promise.race([gate, new Promise((_, no) => tr.signal!.addEventListener('abort', () => no(new SourceError('cancelled', ''))))])
      const no = refuse?.(names)
      if (no) throw no
      tr.progress?.(3, 100)
      return Promise.all(files.map(async (f): Promise<BatchDone | SourceError> => {
        if (f.file.name === 'bad') return new SourceError('invalid', 'Bad name.')
        const entry = await source.upload(id, f.parent, f.file, f.exists)
        return { entry, meta: f.meta && (f.file.name === 'c' ? new SourceError('exists', 'There.') : await source.upload(id, f.parent, { ...f.meta.file, name: entry.name + f.meta.ending }, f.meta.exists)) }
      }))
    },
  })
  // Three files and two of their .meta are five; the large one and what does not fit go on their own.
  await uploads.add(G, null, [upload('a', 'x'), upload('a.meta', 'm'), upload('big', 'x'.repeat(60)), upload('b', 'x'), upload('c', 'x'), upload('c.meta', 'm'), upload('bad', 'x'), upload('d', 'xx'), upload('wide', 'x'.repeat(39))], never)
  await until(() => !uploads.state.value.active)
  assert.deepEqual(sent, [['a', 'b', 'c'], ['bad', 'd']])
  assert.deepEqual(uploads.state.value.items.map(i => [i.name, i.state, i.error]), [['a', 'done', null], ['big', 'done', null], ['b', 'done', null], ['c', 'done', null], ['bad', 'failed', 'Bad name.'], ['d', 'done', null], ['wide', 'done', null]])
  assert.equal(uploads.state.value.sent, uploads.state.value.total - 1, 'all but the bad one')
  uploads.clear()

  // A request that fails as a whole: each by itself then, so that one can't hold back the others.
  sent.length = 0
  refuse = names => (names.length > 1 ? new SourceError('unknown', 'It broke.') : null)
  await uploads.add(G, null, ['p', 'q', 'r'].map(n => upload(n, n)), never)
  await until(() => !uploads.state.value.active)
  assert.deepEqual([sent, uploads.state.value.done], [[['p', 'q', 'r']], 3])
  uploads.clear()
  // Without a connection all of them wait for another try.
  refuse = () => new SourceError('offline', 'Offline.')
  await uploads.add(G, null, ['s', 't'].map(n => upload(n, n)), never)
  await until(() => !uploads.state.value.active)
  assert.deepEqual(uploads.state.value.items.map(i => i.error), ['Offline.', 'Offline.'])
  refuse = null
  uploads.retry()
  await until(() => uploads.state.value.done === 2)
  uploads.clear()

  // Cancelled: one alone does not stop the request, all of them do.
  let open = () => {}
  gate = new Promise((r) => { open = r })
  await uploads.add(G, null, ['u', 'v'].map(n => upload(n, n)), never)
  uploads.cancel(uploads.state.value.items[0]!.id)
  open()
  await until(() => !uploads.state.value.active)
  assert.deepEqual(uploads.state.value.items.map(i => [i.name, i.state]), [['v', 'done']])
  gate = new Promise(() => {})
  await uploads.add(G, null, ['w', 'y'].map(n => upload(n, n)), never)
  uploads.cancelAll()
  await until(() => !uploads.state.value.active)
  const there = () => [...source.entriesOf.get('game')!.values()].map(e => e.name)
  assert.ok(there().includes('u') && !there().includes('w') && !there().includes('y'), 'one that was cancelled too late is there')
  uploads.clear()

  // The folders that are missing are made in one request, before the files.
  gate = null
  const asked: string[][] = []
  Object.assign(source, {
    async folders(id: string, parent: string | null, paths: readonly string[]) {
      asked.push([...paths])
      const made = []
      for (const path of paths) made.push(await source.folder(id, parent, path))
      return made
    },
  })
  await uploads.add(G, null, [['i', 'props/New/Deep'], ['j', 'Other'], ['k', 'props/New'], ['l', 'props']].map(([n, at]) => upload(n!, n!, { folder: at })), never)
  await until(() => !uploads.state.value.active)
  assert.deepEqual(asked, [['props/New/Deep', 'Other']])
  assert.deepEqual(['i', 'j', 'k', 'l'].map(n => contents.folderPath(contents.search(n).find(e => e.name === n)!.parent)), ['Props/New/Deep', 'Other', 'Props/New', 'Props'])
})

test('uploads: taken names are asked about once, before anything is sent', async (t) => {
  const { source, store, contents } = await setUp(t, [entry('a', { name: 'a.png' }), entry('b', { name: 'b.png' })])
  const uploads = createUploads({ ...store, tickMs: 5 })
  t.after(() => uploads.dispose())
  const files = [upload('A.png', '1'), upload('b.png', '2'), upload('c.png', '3', { folder: 'New' })]
  let asked = 0
  assert.equal(await uploads.add(G, null, files, async (taken, of) => { asked++; assert.deepEqual([taken.map(x => x.entry.id), of], [['a', 'b'], 3]); return null }), 0)
  assert.deepEqual([asked, source.asked.includes('folder'), source.asked.includes('upload')], [1, false, false])
  assert.equal(await uploads.add(G, null, files, async () => 'skip'), 1)
  await until(() => uploads.state.value.done === 1)
  assert.equal(await uploads.add(G, null, [upload('b.png', '22222')], async () => 'replace'), 1)
  await until(() => uploads.state.value.done === 2)
  assert.deepEqual([contents.entry('b')!.size, contents.entry('b')!.version === 'v1'], [5, false])
  // Twice the same name in one go: nobody is asked, and both are there.
  assert.equal(await uploads.add(G, null, [upload('x.png', '1'), upload('x.png', '2')], never), 2)
  await until(() => uploads.state.value.done === 4)
  assert.deepEqual(contents.search('x').map(e => e.name), ['x (2).png', 'x.png'])
})

test('uploads: failed ones say why and can be tried again, cancelled ones are gone, no room stops the rest', async (t) => {
  const { source, store } = await setUp(t, [])
  const uploads = createUploads({ ...store, small: 1, tickMs: 5 })
  t.after(() => uploads.dispose())
  source.fail.set('upload', new SourceError('unknown', 'It broke.'))
  await uploads.add(G, null, [upload('1', 'a'), upload('2', 'b')], never)
  await until(() => !uploads.state.value.active)
  assert.deepEqual(uploads.state.value.items.map(i => [i.state, i.error]), [['failed', 'It broke.'], ['done', null]])
  uploads.retry()
  await until(() => uploads.state.value.done === 2)

  let open = () => {}
  source.gates.set('upload', new Promise((r) => { open = r }))
  source.fail.set('upload', new SourceError('full', 'No room.'))
  await uploads.add(G, null, ['3', '4', '5'].map(n => upload(n, n)), never)
  uploads.cancel(uploads.state.value.items.at(-1)!.id)
  open()
  await until(() => uploads.state.value.failed === 2)
  assert.deepEqual([uploads.state.value.items.length, source.asked.filter(a => a === 'upload').length], [4, 4])

  source.gates.set('upload', new Promise(() => {}))
  uploads.retry()
  await until(() => source.going === 1)
  uploads.cancelAll()
  await until(() => source.going === 0 && uploads.state.value.items.length === 2)
})

/* ---- contents of files */

test('one download for all who ask; it ends when the last one gives up', async (t) => {
  const { source, store } = await setUp(t, [])
  const content = createContent({ ...store, limit: 10 })
  const a = entry('a', { name: 'aaaa' })
  const [one, two] = [new AbortController(), new AbortController()]
  source.gates.set('read a', new Promise(() => {}))
  const reads = [content.read(G, a, { signal: one.signal }), content.read(G, a, { signal: two.signal })]
  const settled = Promise.allSettled(reads)
  await tick(5)
  one.abort()
  await tick(5)
  assert.ok(!source.asked.includes('abort a'))
  two.abort()
  await tick(5)
  assert.ok(source.asked.includes('abort a'))
  assert.ok((await settled).every(r => r.status === 'rejected' && r.reason.kind === 'cancelled'))

  source.gates.clear()
  source.asked = []
  const both = await Promise.all([content.read(G, a), content.read(G, a)])
  assert.equal(both[0], both[1])
  assert.equal(await content.read(G, a), both[0])
  assert.deepEqual(source.asked, ['read a'])
  await content.read(G, { ...a, version: 'v2' })
  await content.read(G, entry('b', { name: 'bbbb' }))
  source.asked = []
  await content.read(G, { ...a, version: 'v2' })
  await content.read(G, a)
  assert.deepEqual(source.asked, ['read a'], 'the oldest made room')
  source.fail.set('read c', new SourceError('offline', 'x'))
  await assert.rejects(content.read(G, entry('c')))
  await content.read(G, entry('c'))
})

test('what a model names is found beside it, near it, or anywhere when it is the only one', async (t) => {
  const { store } = await setUp(t, [
    folder('m', null, 'Models'), folder('s', 'm', 'source'), folder('x', 'm', 'Textures'), folder('fbm', 's', 'Crate.fbm'), folder('far', null, 'Far'), folder('far2', null, 'Far2'),
    entry('crate', { name: 'crate.fbx', parent: 's' }),
    entry('bin', { name: 'Crate Data.bin', parent: 's' }),
    entry('wood', { name: 'Wood.PNG', parent: 'x' }), entry('woodFar', { name: 'wood.png', parent: 'far' }),
    entry('metal', { name: 'metal.png', parent: 'fbm' }), entry('metalFar', { name: 'metal.png', parent: 'far' }),
    entry('only', { name: 'only.tga', parent: 'far' }),
    entry('t1', { name: 'two.png', parent: 'far' }), entry('t2', { name: 'two.png', parent: 'far2' }),
  ])
  const content = createContent(store)
  const find = content.neighbourOf(G, store.contents.value!.entry('crate')!)
  const names: Record<string, string | null> = {
    'crate data.bin': 'Crate Data.bin',
    './Crate%20Data.bin': 'Crate Data.bin',
    '../textures/wood.png': 'Wood.PNG',
    'C:\\Users\\ana\\art\\wood.png': 'Wood.PNG',
    '..\\nowhere\\metal.png': 'metal.png',
    'file:///home/ana/only.tga': 'only.tga',
    '../../far/two.png': 'two.png',
    'two.png': null,
    '../../../../../x.png': null,
    'crate.fbx': null,
    'data:image/png;base64,AA': null,
    '': null,
  }
  for (const [path, wanted] of Object.entries(names)) assert.equal(await (await find(path))?.text() ?? null, wanted, path)
})

/* ---- thumbnails */

function thumbsOf(t: TestContext, s: Awaited<ReturnType<typeof setUp>>, over: Partial<ThumbsOptions> & { look?: Viewer['look'] } = {}) {
  const alive = new Set<string>()
  let n = 0
  const looked: string[] = []
  const look: Viewer['look'] = over.look ?? (async () => ({ info: { width: 4 }, thumb: new Blob(['made']) }))
  const viewer = { look: (src, signal) => { looked.push(src.name); return look(src, signal) } } as Viewer
  const thumbs = createThumbs({
    host: { ...s.host, viewer: async () => viewer },
    ...s.store,
    content: createContent(s.store),
    gatherMs: 5,
    retryMs: 5,
    urls: { create: () => { const u = `blob:${++n}`; alive.add(u); return u }, revoke: (u) => { assert.ok(alive.delete(u)) } },
    ...over,
  })
  t.after(() => { thumbs.dispose(); assert.equal(alive.size, 0, 'no picture is left behind') })
  return { thumbs, alive, looked }
}

test('thumbnails are fetched together, the newest first, and not for tiles that left', async (t) => {
  const list = Array.from({ length: 150 }, (_, i) => entry(`i${i}`, { name: `i${i}.png`, look: 'thumb' }))
  const s = await setUp(t, list)
  for (const e of list) s.source.pictures.set(e.id, new Blob(['x']))
  const { thumbs, alive } = thumbsOf(t, s, { keep: 10 })
  const asked = list.map(e => thumbs.ask(G, e))
  for (const a of asked.slice(0, 20)) a.release()
  await until(() => asked[20]!.url.value)
  const batches = s.source.asked.filter(a => a.startsWith('thumbs')).map(a => a.slice(7).split(','))
  assert.deepEqual([batches.map(b => b.length), batches[0]![0], batches.flat().includes('i5')], [[64, 64, 2], 'i149', false])
  assert.equal(alive.size, 130)
  for (const a of asked.slice(20, 140)) a.release()
  assert.equal(alive.size, 20, 'those on screen, and the last ten')
  assert.ok(asked[149]!.url.value)
  const again = thumbs.ask(G, list[139]!)
  assert.ok(again.url.value, 'one of those that were kept')
})

test('a server that is away is asked again', async (t) => {
  const s = await setUp(t, [entry('a', { name: 'a.png', look: 'thumb' })])
  s.source.pictures.set('a', new Blob(['x']))
  s.source.fail.set('thumbs a', new SourceError('offline', 'x'))
  const { thumbs } = thumbsOf(t, s)
  const a = thumbs.ask(G, s.store.contents.value!.entry('a')!)
  assert.equal(a.busy.value, true)
  await until(() => a.url.value)
  assert.equal(a.busy.value, false)
})

test('missing thumbnails are made one at a time and shared by those who may', async (t) => {
  const tree = [entry('a', { name: 'a.png' }), entry('b', { name: 'b.glb' }), entry('c', { name: 'c.wav' }), entry('d', { name: 'd.png', size: 61 * 1024 * 1024 }), entry('f', { name: 'f.wav', size: 9 * 1024 * 1024 })]
  const s = await setUp(t, tree)
  let at = 0
  let most = 0
  const { thumbs, looked } = thumbsOf(t, s, { look: async ({ name }) => { most = Math.max(most, ++at); await tick(5); at--; return name.endsWith('.wav') ? { info: { duration: 2 }, thumb: null } : { info: { width: 4 }, thumb: new Blob(['m']) } } })
  thumbs.pause()
  const asked = tree.map(e => thumbs.ask(G, e))
  await tick(20)
  assert.deepEqual(looked, [], 'not while something is being opened')
  thumbs.resume()
  await until(() => s.source.looks.length === 3)
  await tick(5)
  assert.deepEqual([looked, most, asked.map(a => !!a.url.value)], [['c.wav', 'b.glb', 'a.png'], 1, [true, true, false, false, false]])
  const c = s.store.contents.value!.entry('c')!
  assert.deepEqual([c.look, c.info], ['info', { duration: 2 }], 'of a sound, how long it is')
  const a = s.store.contents.value!.entry('a')!
  assert.deepEqual([a.look, a.info], ['thumb', { width: 4 }])

  s.source.access = 'view'
  await s.store.reload()
  s.source.put('game', entry('e', { name: 'e.png' }))
  const e = thumbs.ask(G, entry('e', { name: 'e.png' }))
  await until(() => e.url.value)
  await tick(5)
  assert.equal(s.source.looks.length, 3, 'only shown, not saved')
})

test('what cannot be opened is remembered; a viewer that hangs holds nobody up; a lost connection says nothing about the file', async (t) => {
  const tree = ['lost.png', 'bad.png', 'hangs.png', 'fine.png'].map(name => entry(name, { name }))
  const s = await setUp(t, tree)
  s.source.fail.set('read lost.png', new SourceError('offline', 'x'))
  const { thumbs, looked } = thumbsOf(t, s, {
    lookMs: 30,
    look: async ({ name }) => {
      if (name === 'bad.png') throw new Error('Not a PNG.')
      if (name === 'hangs.png') await new Promise(() => {})
      return { info: {}, thumb: new Blob(['m']) }
    },
  })
  const asked = tree.map(e => thumbs.ask(G, e))
  await until(() => asked.every(a => !a.busy.value) && asked[0]!.url.value)
  assert.deepEqual(asked.map(a => a.info.value?.failed ?? null), [null, 'Not a PNG.', 'It took too long to open.', null])
  await until(() => s.store.contents.value!.entry('bad.png')!.info?.failed)
  for (const a of asked) a.release()
  thumbs.ask(G, tree[1]!)
  thumbs.ask(G, s.store.contents.value!.entry('bad.png')!)
  await tick(20)
  assert.equal(looked.filter(l => l === 'bad.png').length, 1)
})

/* ---- a Unity project */

const guid = (n: number) => String(n).padStart(32, 'a')

test('files are found by their ids: asked for together, remembered, the nearest of two', async (t) => {
  const s = await setUp(t, [
    folder('one', null, 'One'), folder('two', null, 'Two'),
    entry('p', { parent: 'two', name: 'Post.prefab' }),
    entry('m1', { parent: 'one', name: 'Red.mat' }), entry('m1m', { parent: 'one', name: 'Red.mat.meta' }),
    entry('m2', { parent: 'two', name: 'Red.mat' }), entry('m2m', { parent: 'two', name: 'Red.mat.meta' }),
    entry('lost', { parent: 'one', name: 'gone.png.meta' }),
  ])
  s.source.ids = new Map([['m1m', guid(1)], ['m2m', guid(1)], ['lost', guid(2)]])
  const { guids, neighbourOf } = createContent(s.store)
  const from = s.contents.entry('p')!
  const [red, gone, none] = await Promise.all([1, 2, 3].map(n => guids.find(G, guid(n), from)))
  assert.equal(red!.file.id, 'm2')
  assert.equal(red!.meta.id, 'm2m')
  assert.deepEqual([gone, none], [null, null], 'a .meta alone is no file')
  assert.deepEqual(s.source.asked.filter(a => a.startsWith('guids')), ['guids 3'])
  await guids.find(G, guid(1), from)
  await guids.find(G, guid(3), from)
  assert.equal(s.source.asked.filter(a => a.startsWith('guids')).length, 1, 'both answers are kept')
  s.source.put('game', entry('new', { parent: 'two', name: 'Blue.mat' }))
  s.source.put('game', entry('newm', { parent: 'two', name: 'Blue.mat.meta' }))
  s.source.ids.set('newm', guid(3))
  s.contents.apply([...s.source.entriesOf.get('game')!.values()], [])
  assert.equal((await guids.find(G, guid(3), from))?.file.id, 'new', 'what came since is found')

  const read = neighbourOf(G, from)
  const file = await read(`unity:${guid(1)}`)
  assert.ok(file instanceof File)
  assert.equal(file.name, 'Red.mat')
  assert.equal(await (await read(`unity:${guid(1)}/meta`))!.text(), 'Red.mat.meta')
  assert.equal(await read('unity:meta'), null)
  assert.equal(await read(`unity:${guid(7)}`), null)
})

test('a prefab that lacked files gets a new picture once they are there, and no more than one', async (t) => {
  const s = await setUp(t, [entry('p', { name: 'Post.prefab' })])
  const lacks: string[][] = [[guid(1), guid(2)], [guid(2)], []]
  const { thumbs, looked } = thumbsOf(t, s, {
    lackMs: 10,
    look: async () => {
      const now = lacks[Math.min(looked.length - 1, 2)]!
      return { info: { triangles: 1, ...(now.length ? { lacks: now } : {}) }, thumb: new Blob(['made']) }
    },
  })
  const tile = thumbs.ask(G, s.contents.entry('p')!)
  await until(() => tile.url.value)
  await tick(60)
  assert.equal(looked.length, 1, 'nothing came, nothing is made again')
  const come = (n: number) => {
    s.source.put('game', entry(`m${n}`, { name: `${n}.mat` }))
    s.source.put('game', entry(`m${n}m`, { name: `${n}.mat.meta` }))
    s.source.ids.set(`m${n}m`, guid(n))
    s.contents.apply([...s.source.entriesOf.get('game')!.values()].filter(e => e.id !== 'p'), [])
  }
  come(1)
  await until(() => looked.length === 2)
  await tick(60)
  assert.equal(looked.length, 2)
  come(2)
  await until(() => looked.length === 3)
  await tick(60)
  assert.equal(looked.length, 3)
  assert.equal(tile.info.value?.lacks, undefined)
  tile.release()
})

test('files that are there and still count as lacking are not looked for again and again', async (t) => {
  const s = await setUp(t, [entry('p', { name: 'Post.prefab' }), entry('m', { name: '1.mat' }), entry('mm', { name: '1.mat.meta' })])
  s.source.ids.set('mm', guid(1))
  const { thumbs, looked } = thumbsOf(t, s, { lackMs: 5, look: async () => ({ info: { triangles: 1, lacks: [guid(1)] }, thumb: new Blob(['made']) }) })
  const tile = thumbs.ask(G, s.contents.entry('p')!)
  await until(() => looked.length === 2)
  await tick(80)
  assert.equal(looked.length, 2)
  tile.release()
})

test('the new picture someone else made of it is fetched', async (t) => {
  const s = await setUp(t, [entry('p', { name: 'Post.prefab', look: 'thumb', info: { lacks: [guid(1)] } })])
  s.source.pictures.set('p', new Blob(['old']))
  const { thumbs, looked } = thumbsOf(t, s, { lackMs: 1000 })
  const first = thumbs.ask(G, s.contents.entry('p')!)
  await until(() => first.url.value)
  const old = first.url.value
  const second = thumbs.ask(G, { ...s.contents.entry('p')!, info: { triangles: 5 } })
  await until(() => second.url.value !== old)
  assert.equal(looked.length, 0)
  assert.equal(s.source.asked.filter(a => a.startsWith('thumbs')).length, 2)
  first.release()
  second.release()
})
