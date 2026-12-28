/**
 * Unity's `.meta` files stay with what they are of, whatever is done with it: in the index, in both kinds of place, and when files are added.
 *
 *   node --test tests/assetUnityMetas.test.ts     (or: pnpm test)
 */
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { LocalSource } from '../plugins/asset-browser/src/data/local.ts'
import { SourceError, type AssetSource, type UploadFile } from '../plugins/asset-browser/src/data/source.ts'
import type { Deleted, Entry } from '../plugins/asset-browser/src/model.ts'
import { createCollections } from '../plugins/asset-browser/src/store/collections.ts'
import { createContent } from '../plugins/asset-browser/src/store/content.ts'
import { Contents } from '../plugins/asset-browser/src/store/contents.ts'
import { createUploads, type OnTaken } from '../plugins/asset-browser/src/store/uploads.ts'
import { unpackFiles } from '../plugins/asset-browser/src/unity/files.ts'
import { listPackage } from '../plugins/asset-browser/src/unity/package.ts'
import { crates, input, metaOf, packed } from './assetUnityFakes.ts'
import { entry, fakeHost, folder, MemorySource, tick, until, upload } from './assetBrowserFakes.ts'

const names = (list: readonly Entry[]) => list.map(e => e.name)
const G = 'cloud:game'
const TREE = () => [
  folder('props', null, 'Props'), entry('propsm', { name: 'Props.meta', size: 1 }), folder('sounds', null, 'Sounds'),
  entry('a', { name: 'crate.fbx', parent: 'props' }), entry('am', { name: 'crate.fbx.meta', parent: 'props', size: 1 }),
  entry('b', { name: 'Barrel.fbx', parent: 'props' }), entry('bm', { name: 'barrel.fbx.meta', parent: 'props', size: 1 }),
  entry('lone', { name: 'gone.png.meta', parent: 'props', size: 1 }),
]

async function setUp(t: TestContext, tree = TREE()) {
  const source = new MemorySource({ game: tree })
  const host = fakeHost()
  const store = createCollections({ host, sources: [source], settleMs: 2 })
  const uploads = createUploads({ ...store, tickMs: 2 })
  t.after(() => { uploads.dispose(); store.dispose() })
  await store.open(G)
  return { source, host, store, uploads, c: store.contents.value!, there: () => [...source.entriesOf.get('game')!.values()].map(e => `${e.parent ?? ''}/${e.name}`).sort() }
}

test('a meta beside its owner is neither shown, counted nor found', () => {
  const c = new Contents()
  c.replace(TREE(), 1, false)
  assert.deepEqual(names(c.children(null)), ['Props', 'Sounds'])
  assert.deepEqual(names(c.children('props')), ['Barrel.fbx', 'crate.fbx', 'gone.png.meta'])
  assert.deepEqual(names(c.search('meta')), ['gone.png.meta'])
  assert.deepEqual([c.tally(null), c.size, c.all().length], [{ files: 3, folders: 2, bytes: 21 }, 5, 5])
  assert.deepEqual([c.companion('props')!.id, c.companion('b')!.id, c.companion('lone'), c.companion('sounds'), c.isCompanion('am')], ['propsm', 'bm', null, null, true])
  assert.deepEqual([[...c.subtree(['props'])].sort(), c.below(['props']).size], [['a', 'b', 'lone', 'props'], 6])

  // The owner goes, and comes: the meta shows, and is hidden again.
  c.apply([], ['a'])
  assert.deepEqual(names(c.search('crate')), ['crate.fbx.meta'])
  c.apply([entry('a2', { name: 'crate.fbx', parent: 'props' })])
  assert.deepEqual([names(c.search('crate')), c.companion('a2')!.id], [['crate.fbx'], 'am'])
  c.apply([entry('a2', { name: 'crate.fbx', parent: 'props', version: 'v2' }), entry('am', { name: 'crate.fbx.meta', parent: 'props', size: 2 })])
  assert.equal(c.size, 5)
  c.apply([entry('am', { name: 'notes.txt', parent: 'props' })])
  assert.deepEqual([names(c.search('notes')), c.companion('a2'), c.size], [['notes.txt'], null, 6])
  // Where the disk tells cases apart, each has its own.
  c.replace([entry('1', { name: 'x.png' }), entry('2', { name: 'X.png' }), entry('3', { name: 'X.png.meta' }), entry('4', { name: 'x.png.META' })], 2, false)
  assert.deepEqual([c.companion('2')!.id, c.companion('1')!.id], ['3', '4'])
})

test('renaming takes it along, and back when one of the two fails', async (t) => {
  const { store, source, host, there } = await setUp(t)
  assert.equal((await store.rename(G, 'a', 'box.fbx'))!.name, 'box.fbx')
  assert.ok(there().includes('props/box.fbx') && there().includes('props/box.fbx.meta'))
  assert.equal((await store.rename(G, 'props', 'Things'))!.name, 'Things')
  assert.ok(there().includes('/Things.meta'))

  const rename = source.rename.bind(source)
  source.rename = async (id, e, name) => { if (e === 'am' && name !== 'box.fbx.meta') throw new SourceError('unknown', 'It broke.'); return rename(id, e, name) }
  assert.equal(await store.rename(G, 'a', 'c.fbx'), null)
  assert.ok(there().includes('props/box.fbx') && there().includes('props/box.fbx.meta'))
  assert.deepEqual([host.toasts.at(-1)!.body, store.contents.value!.entry('a')!.name], ['It broke.', 'box.fbx'])

  // Nothing answers any more after the first: that the two may be apart is said.
  source.rename = async (id, e, name) => { if (e === 'am' || name === 'box.fbx') throw new SourceError('offline', 'Not reachable.'); return rename(id, e, name) }
  assert.equal(await store.rename(G, 'a', 'c.fbx'), null)
  assert.match(host.toasts.at(-1)!.body!, /^Not reachable\. box\.fbx and its \.meta file/)
  await until(() => store.contents.value!.entry('a')!.name === 'c.fbx')

  source.rename = rename
  source.asked = []
  assert.equal(await store.rename(G, 'b', 'gone.png'), null, 'the name of its meta is taken')
  assert.deepEqual([host.toasts.at(-1)!.body!.includes('gone.png.meta'), source.asked], [true, []])
})

test('moving and deleting take it along; what comes back is a pair again', async (t) => {
  const { store, source, host, c, there } = await setUp(t)
  assert.ok(await store.move(G, ['a', 'lone'], 'sounds'))
  assert.deepEqual(there().filter(p => p.startsWith('sounds/')), ['sounds/crate.fbx', 'sounds/crate.fbx.meta', 'sounds/gone.png.meta'])
  assert.ok(await store.remove(G, ['a']))
  assert.deepEqual([host.toasts.at(-1)!.title, there().filter(p => p.includes('crate'))], ['crate.fbx deleted', []])
  // Someone takes the name meanwhile, and the place numbers each on its own.
  source.put('game', entry('new', { name: 'crate.fbx', parent: 'sounds' }))
  const restore = source.bin!.restore
  source.bin!.restore = async (id, ids) => (await restore(id, ids)).map(e => (e.id === 'a' ? source.put('game', { ...e, name: 'crate (2).fbx' }) : e))
  host.toasts.at(-1)!.action!.run()
  await until(() => there().includes('sounds/crate (2).fbx.meta'))
  await until(() => c.companion('a')?.id === 'am' && !c.companion('new'))

  assert.ok(await store.remove(G, ['props']))
  assert.deepEqual(there().filter(p => /props/i.test(p)), [])
  const gone = (id: string, name: string, at = 5, parent: string | null = null): Deleted => ({ id, kind: 'file', name, parent, at, by: null, size: 1 })
  source.bin!.list = async () => [gone('x', 'x.png'), gone('xm', 'X.png.meta'), gone('y', 'x.png.meta', 6), gone('z', 'x.png.meta', 5, 'elsewhere')]
  assert.deepEqual((await store.deleted(G)).map(d => d.id), ['x', 'y', 'z'])
  let asked: string[] = []
  source.bin!.restore = async (_id, ids) => { asked = ids; return [] }
  await store.restore(G, ['x'])
  assert.deepEqual(asked, ['x', 'xm'])
})

test('what is saved has its metas, after what they are of', async (t) => {
  const { store, c } = await setUp(t)
  assert.deepEqual(store.filesOf(G, [c.entry('a')!]).map(f => [f.entry.name, f.folder, f.metaOf]), [['crate.fbx', '', undefined], ['crate.fbx.meta', '', 'a']])
  const all = store.filesOf(G, [c.entry('props')!])
  assert.deepEqual(all.map(f => `${f.folder}/${f.entry.name}`).sort(), ['/Props.meta', 'Props/Barrel.fbx', 'Props/barrel.fbx.meta', 'Props/crate.fbx', 'Props/crate.fbx.meta', 'Props/gone.png.meta'])
  assert.equal(all.filter(f => !f.metaOf).length, 3)
})

test('on this computer both are renamed in one go, and paths follow', async (t) => {
  const files = new Map([['Props', true], ['Props.meta', false], ['Props/a.fbx', false], ['Props/a.fbx.meta', false], ['Other', true]])
  const moves: unknown[] = []
  const source = new LocalSource({
    async call(cmd, args: any) {
      if (cmd === 'assets_folders') return [{ id: 'l', name: 'L', dir: '/l' }]
      if (cmd === 'assets_list') return { files: [...files].map(([path, dir]) => ({ path, dir, size: 1, modifiedMs: 1 })) }
      if (cmd !== 'assets_move') return null
      moves.push(args.moves)
      for (const { from, to } of args.moves) for (const [p, d] of [...files]) if (p === from || p.startsWith(`${from}/`)) { files.delete(p); files.set(to + p.slice(from.length), d) }
      return null
    },
    async on() { return { dispose() {} } },
  }, { settleMs: 1 })
  const store = createCollections({ host: fakeHost(), sources: [source], settleMs: 1 })
  t.after(() => store.dispose())
  await store.open('local:l')
  assert.equal((await source.collections())[0]!.files, 1)
  await Promise.all([store.rename('local:l', 'Props', 'Things'), store.rename('local:l', 'Props/a.fbx', 'b.fbx')])
  assert.deepEqual(moves, [[{ from: 'Props', to: 'Things' }, { from: 'Props.meta', to: 'Things.meta' }], [{ from: 'Things/a.fbx', to: 'Things/b.fbx' }, { from: 'Things/a.fbx.meta', to: 'Things/b.fbx.meta' }]])
  assert.ok(await store.move('local:l', ['Things'], 'Other'))
  await tick(10)
  assert.deepEqual([...files.keys()].sort(), ['Other', 'Other/Things', 'Other/Things.meta', 'Other/Things/b.fbx', 'Other/Things/b.fbx.meta'])
  assert.deepEqual(names(store.contents.value!.all()).sort(), ['Other', 'Things', 'b.fbx'])
})

test('added with their files: not asked about, the same number, and one that is there stays', async (t) => {
  const { source, uploads, there } = await setUp(t)
  const batch = () => [
    upload('Props.meta', 'pp'), upload('crate.fbx', 'new', { folder: 'Props' }), upload('crate.fbx.meta', 'mm', { folder: 'Props' }),
    upload('n.png', '1', { folder: 'Props/New' }), upload('n.png.meta', 'mmm', { folder: 'Props/New' }), upload('New.meta', 'nn', { folder: 'Props' }),
  ]
  const add = async (files: UploadFile[], answer: OnTaken) => {
    let asked: unknown
    const n = await uploads.add(G, null, files, async (taken, of) => { asked = [taken.map(x => x.file.name), of]; return answer })
    await until(() => !uploads.state.value.active)
    assert.equal(uploads.state.value.failed, 0)
    assert.equal(uploads.state.value.items.length, n)
    uploads.clear()
    return [n, asked]
  }
  assert.deepEqual(await add(batch(), 'skip'), [1, [['crate.fbx'], 2]])
  assert.deepEqual(there().filter(p => /new/i.test(p)).length, 2)
  assert.equal(source.entriesOf.get('game')!.get('propsm')!.size, 1, 'the folder keeps its own')
  assert.deepEqual(await add(batch(), 'replace'), [2, [['crate.fbx', 'n.png'], 2]])
  assert.deepEqual([source.entriesOf.get('game')!.get('am')!.version, source.entriesOf.get('game')!.get('a')!.size], ['v1', 3])
  await add(batch(), 'number')
  assert.ok(there().includes('props/crate (2).fbx') && there().includes('props/crate (2).fbx.meta') && !there().some(p => p.includes('fbx (2)')))
  // Only a meta was left of a file that is gone.
  assert.deepEqual(await add([upload('gone.png', 'xx', { folder: 'Props' }), upload('gone.png.meta', 'yyyy', { folder: 'Props' })], 'replace'), [1, [['gone.png.meta'], 1]])
  assert.equal(source.entriesOf.get('game')!.get('lone')!.size, 4)
})

test('a meta that fails is tried again alone, and cancelling never leaves a file without it', async (t) => {
  const { source, uploads, there } = await setUp(t, [])
  const send = source.upload.bind(source)
  let broken = true
  source.upload = async (id, parent, file, exists, o) => { if (broken && file.name.endsWith('.meta')) throw new SourceError('unknown', 'It broke.'); return send(id, parent, file, exists, o) }
  const pair = () => [upload('x.png', '1'), upload('x.png.meta', '2')]
  await uploads.add(G, null, pair(), async () => null)
  await until(() => uploads.state.value.failed === 1)
  assert.match(uploads.state.value.items[0]!.error!, /not its \.meta: It broke/)
  broken = false
  uploads.retry()
  await until(() => uploads.state.value.done === 1)
  assert.deepEqual(there(), ['/x.png', '/x.png.meta'])

  let sent = 0
  source.upload = async (id, parent, file, exists, o) => { const e = await send(id, parent, file, exists, o); if (++sent === 1) uploads.cancelAll(); return e }
  await uploads.add(G, null, [upload('y.png', '1'), upload('y.png.meta', '2')], async () => null)
  await until(() => there().includes('/y.png.meta'))
})

test('a package is imported whole, and its files let go', async (t) => {
  const { source, uploads, store, there } = await setUp(t, [folder('props', null, 'Props')])
  const got = new Map<string, string>()
  const send = source.upload.bind(source)
  source.upload = async (id, parent, file, exists, o) => {
    got.set(file.name, await (await file.slice(0, file.size)).text())
    return send(id, parent, file, exists, o)
  }
  const it = input(packed(crates()))
  const listing = await listPackage(it)
  const { files, unpacker } = unpackFiles(it, listing, listing.files)
  assert.equal(await uploads.add(G, 'props', files, async () => null), 6)
  await until(() => !uploads.state.value.active)
  assert.deepEqual([uploads.state.value.done, unpacker.passes, source.entriesOf.get('game')!.size], [6, 1, 1 + 5 + 6 + 10])
  assert.equal(got.get('crate.obj.meta'), metaOf('Assets/Crates/Models/crate.obj'))
  assert.equal(got.get('Textures.meta'), metaOf('Assets/Crates/Textures', true))
  assert.ok(there().some(p => p.endsWith('/Textures.meta')))
  assert.deepEqual(store.contents.value!.tally(null), { files: 6, folders: 6, bytes: listing.bytes })
})

test('a package is read where it is: as a whole from a server, in parts from this computer or when it is large', async () => {
  const asked: unknown[] = []
  const source = { read: async () => { asked.push('all'); return new Blob(['abcdef']) }, part: async (_id: string, _e: Entry, at: number, length: number) => { asked.push([at, length]); return new Blob(['abcdef'.slice(at, at + length)]) } } as unknown as AssetSource
  const content = createContent({ sourceOf: () => source, contentsOf: () => null, limit: 10 })
  const read = async (key: string, size: number) => {
    const p = content.pieces(key, entry('p', { size, version: key }))
    await p.prepare?.({})
    return (await p.slice(2, 2)).text()
  }
  assert.deepEqual([await read('cloud:a', 6), await read('local:a', 6), await read('cloud:b', 600)], ['cd', 'cd', 'cd'])
  assert.deepEqual(asked, ['all', [2, 2], [2, 2]])
})

test('50 000 entries, half of them metas, stay quick', () => {
  const list: Entry[] = []
  for (let f = 0; f < 250; f++) {
    list.push(folder(`f${f}`, f < 20 ? null : `f${f % 20}`, `Folder ${f}`), entry(`fm${f}`, { parent: f < 20 ? null : `f${f % 20}`, name: `Folder ${f}.meta` }))
    for (let i = 0; i < 99; i++) list.push(entry(`${f}-${i}`, { parent: `f${f}`, name: `crate_${i}_${f}.png` }), entry(`${f}-${i}m`, { parent: `f${f}`, name: `crate_${i}_${f}.png.meta` }))
  }
  const time = (what: () => void) => { const at = performance.now(); what(); return performance.now() - at }
  const c = new Contents()
  const loading = time(() => c.replace(list, 1, false))
  c.search('crate')
  const search = Array.from({ length: 9 }, () => time(() => c.search('crate png 4'))).sort((a, b) => a - b)[4]!
  const named = time(() => { for (let i = 0; i < 20_000; i++) c.named('f1', 'crate_9_1.png') })
  console.log({ loading, search, named })
  assert.equal(c.size, 25_000)
  assert.ok(loading < 3000 && search < 150 && named < 1000, JSON.stringify({ loading, search, named }))
})
