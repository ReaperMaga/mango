/**
 * The Asset Browser's store over a place in memory: folders, order and search, changes that show at once and are taken back,
 * what others change, and that 50 000 entries stay quick.
 *
 *   node --test tests/assetBrowserStore.test.ts     (or: pnpm test)
 */
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { shallowRef } from 'vue'
import type { AssetSource } from '../plugins/asset-browser/src/data/source.ts'
import { SourceError } from '../plugins/asset-browser/src/data/source.ts'
import type { Entry } from '../plugins/asset-browser/src/model.ts'
import { createCollections } from '../plugins/asset-browser/src/store/collections.ts'
import { Contents } from '../plugins/asset-browser/src/store/contents.ts'
import { formatOf, kindOf } from '../plugins/asset-browser/src/store/kinds.ts'
import { nameProblem, sortKey } from '../plugins/asset-browser/src/store/names.ts'
import { entry, fakeHost, folder, MemorySource, tick, until } from './assetBrowserFakes.ts'

const names = (list: Entry[]) => list.map(e => e.name)
const TREE = () => [
  folder('props'), folder('crates', 'props', 'Crates'), folder('sounds'),
  entry('a', { name: 'crate10.glb', parent: 'crates', size: 30, updatedAt: 3 }),
  entry('b', { name: 'crate2.glb', parent: 'crates', size: 20, updatedAt: 9 }),
  entry('c', { name: 'Wood.png', parent: 'crates', size: 50, updatedAt: 5 }),
  entry('d', { name: 'hit.wav', parent: 'sounds', size: 5 }),
  entry('e', { name: 'readme.md', size: 1 }),
]

async function setUp(t: TestContext, tree = TREE()) {
  const source = new MemorySource({ game: tree, other: [entry('x')] })
  const host = fakeHost()
  const sources = shallowRef<AssetSource[]>([source])
  const store = createCollections({ host, sources, settleMs: 2 })
  t.after(() => store.dispose())
  await store.open('cloud:game')
  return { source, host, store, sources }
}

test('what a file is, by its name', () => {
  assert.deepEqual(['a.GLB', 'b.gltf', 'c.psd', 'd.ogg', 'e.webm', 'f.gdshader', 'g', '.png', 'h.xyz'].map(kindOf), ['model', 'model', 'image', 'audio', 'video', 'text', 'other', 'other', 'other'])
  assert.deepEqual(['a.tar.GZ', 'LICENSE', '.gitignore'].map(formatOf), ['gz', '', ''])
})

test('names: order and what cannot be one', () => {
  const list = ['crate10', 'Crate2', 'crate1', 'crate02b', 'Äpfel', 'zebra', 'apfelsine', 'v1.10', 'v1.9']
  assert.deepEqual(list.sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1)), ['Äpfel', 'apfelsine', 'crate1', 'Crate2', 'crate02b', 'crate10', 'v1.9', 'v1.10', 'zebra'])
  for (const bad of ['', ' ', '.', '..', 'a/b', 'a:b', 'a.', 'a ', 'a\n', 'x'.repeat(201)]) assert.ok(nameProblem(bad), JSON.stringify(bad))
  assert.equal(nameProblem('Kiste (2).png'), null)
})

test('folders first, each way to sort, kinds, and what is in a folder', () => {
  const c = new Contents()
  c.replace(TREE(), 1, false)
  assert.deepEqual(names(c.children(null)), ['props', 'sounds', 'readme.md'])
  assert.deepEqual(names(c.children('crates')), ['crate2.glb', 'crate10.glb', 'Wood.png'])
  assert.deepEqual(names(c.children('crates', { sort: { by: 'name', down: true } })), ['Wood.png', 'crate10.glb', 'crate2.glb'])
  assert.deepEqual(names(c.children('crates', { sort: { by: 'size', down: true } })), ['Wood.png', 'crate10.glb', 'crate2.glb'])
  assert.deepEqual(names(c.children('crates', { sort: { by: 'date', down: false } })), ['crate10.glb', 'Wood.png', 'crate2.glb'])
  assert.deepEqual(names(c.children(null, { sort: { by: 'name', down: true } })), ['sounds', 'props', 'readme.md'], 'folders stay first')
  assert.deepEqual(names(c.children('crates', { kinds: ['image'] })), ['Wood.png'])
  assert.deepEqual(c.tally('props'), { files: 3, folders: 1, bytes: 100 })
  assert.deepEqual(c.tally(null), { files: 5, folders: 3, bytes: 106 })
  assert.equal(c.folderPath('crates'), 'props/Crates')
  assert.deepEqual(c.outermost(['a', 'crates', 'e', 'nothing']), ['crates', 'e'])
})

test('the search looks at names, folders and extensions', () => {
  const c = new Contents()
  c.replace(TREE(), 1, false)
  assert.deepEqual(names(c.search('CRATES glb')), ['crate2.glb', 'crate10.glb'])
  assert.deepEqual(names(c.search('crate 10')), ['crate10.glb'])
  assert.deepEqual(names(c.search('props', { folder: 'props' })), [], 'the folder itself is no find')
  assert.deepEqual(names(c.search('wo', { folder: 'sounds' })), [])
  assert.deepEqual(names(c.search('props', { kinds: ['image'] })), ['Wood.png'])
  // A folder's new name is found, the old one no more; nothing else is made anew.
  c.apply([folder('crates', 'props', 'Boxes')])
  assert.deepEqual(names(c.search('boxes')), ['Boxes', 'crate2.glb', 'crate10.glb', 'Wood.png'])
  assert.deepEqual(names(c.search('crates')), [])
  c.apply([], ['props'])
  assert.equal(c.size, 3, 'what is in a folder goes with it')
})

test('the same again changes nothing', () => {
  const c = new Contents()
  assert.ok(c.replace(TREE(), 1, false))
  const [version, first] = [c.version, c.entry('a')]
  assert.equal(c.replace(TREE(), 2, false), false)
  assert.deepEqual([c.version, c.entry('a') === first, c.seq], [version, true, 2])
})

test('a rename shows at once and is taken back when the server says no', async (t) => {
  const { store, source, host } = await setUp(t)
  const c = store.contents.value!
  source.fail.set('rename', new SourceError('refused', 'You may only look.'))
  const going = store.rename('cloud:game', 'a', 'box.glb')
  assert.equal(c.entry('a')!.name, 'box.glb')
  // Someone else's change arrives meanwhile: ours stays on top.
  source.put('game', { ...source.entriesOf.get('game')!.get('a')!, updatedAt: 77 })
  assert.equal(await going, null)
  assert.equal(c.entry('a')!.name, 'crate10.glb')
  assert.deepEqual([host.toasts[0]!.title, host.toasts[0]!.body], ['Could not rename crate10.glb', 'You may only look.'])
  await until(() => c.entry('a')!.updatedAt === 77)

  assert.equal((await store.rename('cloud:game', 'a', 'box.glb'))!.name, 'box.glb')
  assert.equal(await store.rename('cloud:game', 'a', 'WOOD.PNG'), null)
  assert.match(host.toasts.at(-1)!.body!, /already something called Wood\.png/)
  assert.equal(source.asked.filter(a => a === 'rename').length, 2, 'the taken name was not sent')
  assert.ok(await store.rename('cloud:game', 'c', 'wood.png'), 'its own name in another case is free')
})

test('moving: not into itself, not onto a name, and back when it fails', async (t) => {
  const { store, source, host } = await setUp(t)
  const c = store.contents.value!
  assert.equal(await store.move('cloud:game', ['props'], 'crates'), false)
  assert.match(host.toasts.at(-1)!.body!, /into itself/)
  source.fail.set('move', new SourceError('offline', 'Not reachable.'))
  const going = store.move('cloud:game', ['a', 'b'], 'sounds')
  assert.deepEqual(names(c.children('sounds')), ['crate2.glb', 'crate10.glb', 'hit.wav'])
  assert.equal(await going, false)
  assert.deepEqual(names(c.children('sounds')), ['hit.wav'])
  assert.equal(await store.move('cloud:game', ['crates', 'a'], null), true)
  assert.deepEqual([c.entry('crates')!.parent, c.entry('a')!.parent], [null, 'crates'], 'what is in a folder stays in it')
})

test('a delete can be undone, with everything in the folder', async (t) => {
  const { store, source, host } = await setUp(t)
  const c = store.contents.value!
  source.fail.set('delete', new SourceError('offline', 'Not reachable.'))
  const failing = store.remove('cloud:game', ['props'])
  assert.equal(c.size, 3)
  await failing
  assert.equal(c.size, 8)
  assert.ok(await store.remove('cloud:game', ['props', 'a']))
  assert.equal(c.size, 3)
  const toast = host.toasts.at(-1)!
  assert.deepEqual([toast.title, toast.action!.label], ['props deleted', 'Undo'])
  toast.action!.run()
  await until(() => c.size === 8)
  assert.deepEqual(names(c.children('crates')), ['crate2.glb', 'crate10.glb', 'Wood.png'])
})

test('others change things: only what is new is read, and the open folder can go', async (t) => {
  const { store, source } = await setUp(t)
  store.folder.value = 'crates'
  await tick()
  assert.deepEqual(names(store.shown.value), ['crate2.glb', 'crate10.glb', 'Wood.png'])
  assert.deepEqual(names(store.trail.value), ['props', 'Crates'])
  source.put('game', entry('n', { name: 'new.glb', parent: 'crates' }))
  source.tell({ type: 'entries', collection: 'game' })
  await until(() => store.shown.value.length === 4)
  source.drop('game', 'crates')
  source.tell({ type: 'entries', collection: 'game' })
  await until(() => store.folder.value === 'props')
  assert.equal(source.asked.filter(a => a === 'entries').length, 1)
  // Nobody told, but the list says it moved on.
  source.put('game', entry('m', { name: 'missed.glb' }))
  source.tell({ type: 'collections' })
  await until(() => store.contents.value!.entry('m'))
})

test('a listing from before a rename does not bring the old name back', async (t) => {
  const { store, source } = await setUp(t)
  let open = () => {}
  source.changes = async (id, since) => {
    const old = { seq: source.seq, entries: [source.entriesOf.get(id)!.get('a')!], gone: [] }
    if (since < 5) await new Promise<void>((r) => { open = r })
    source.changes = MemorySource.prototype.changes.bind(source)
    return old
  }
  source.tell({ type: 'entries', collection: 'game' })
  await tick(10)
  await store.rename('cloud:game', 'a', 'box.glb')
  open()
  await tick(20)
  assert.equal(store.contents.value!.entry('a')!.name, 'box.glb')
})

test('the last three collections stay, and come back at once', async (t) => {
  const { store, source } = await setUp(t)
  await store.open('cloud:other')
  const back = store.open('cloud:game')
  assert.equal(store.state.value, 'ready')
  assert.equal(store.shown.value.length, 3)
  await back
  assert.equal(source.asked.filter(a => a === 'entries').length, 2)
  assert.equal(store.lastKey(), 'cloud:game')
})

test('places: one that fails says so and the others still show; one that goes takes its collections along', async (t) => {
  const { store, source, sources } = await setUp(t)
  const here = Object.assign(new MemorySource({ mine: [] }), { place: 'local' as const })
  source.fail.set('collections', new SourceError('offline', 'Not reachable.'))
  await store.reload('cloud')
  sources.value = [here, source]
  await until(() => store.collections.value.length === 3)
  assert.deepEqual(store.places.value.map(p => [p.id, p.ready, p.error]), [['local', true, null], ['cloud', true, 'Not reachable.']])
  assert.equal(store.collectionOf('cloud:game')!.files, 5, 'counted here')
  sources.value = [here]
  assert.deepEqual([store.collections.value.map(c => c.id), store.contents.value, store.state.value], [['mine'], null, 'none'])
  sources.value = [here, source]
  await until(() => store.state.value === 'ready')
  await store.removeCollection('cloud:game')
  assert.deepEqual([store.openKey.value, store.collections.value.map(c => c.id)], [null, ['mine', 'other']])
})

test('a collection that cannot be read says why, and is read when it can be', async (t) => {
  const { store, source } = await setUp(t)
  source.fail.set('entries', new SourceError('offline', 'Not reachable.'))
  await store.open('cloud:other')
  assert.deepEqual([store.state.value, store.error.value], ['failed', 'Not reachable.'])
  source.tell({ type: 'collections' })
  await until(() => store.state.value === 'ready')
})

test('paths as ids: a folder of this computer renamed takes the open folder and later changes along', async (t) => {
  const { store, source } = await setUp(t, [folder('A', null, 'A'), folder('A/B', 'A', 'B'), entry('A/B/x.png', { parent: 'A/B', name: 'x.png' })])
  const all = source.entriesOf.get('game')!
  source.rename = async (_id, id, name) => {
    await tick(5)
    const to = [...id.split('/').slice(0, -1), name].join('/')
    for (const [old, e] of [...all]) {
      if (old !== id && !old.startsWith(`${id}/`)) continue
      const now = to + old.slice(id.length)
      all.delete(old)
      all.set(now, { ...e, id: now, name: old === id ? name : e.name, parent: now.includes('/') ? now.slice(0, now.lastIndexOf('/')) : null })
    }
    return all.get(to)!
  }
  const ids: [string, string][] = []
  store.onIds((_key, map) => ids.push(...map))
  store.folder.value = 'A/B'
  await tick()
  // The second is asked for while the first is still on its way.
  await Promise.all([store.rename('cloud:game', 'A', 'Z'), store.rename('cloud:game', 'A/B/x.png', 'y.png')])
  assert.deepEqual([...all.keys()].sort(), ['Z', 'Z/B', 'Z/B/y.png'])
  assert.equal(store.folder.value, 'Z/B')
  assert.deepEqual(names(store.shown.value), ['y.png'])
  assert.deepEqual(ids[0], ['A', 'Z'])
})

test('50 000 entries stay quick', () => {
  const list: Entry[] = []
  for (let f = 0; f < 500; f++) {
    list.push(folder(`f${f}`, f < 20 ? null : `f${f % 20}`, `Folder ${f}`))
    for (let i = 0; i < 99; i++) list.push(entry(`${f}-${i}`, { parent: `f${f}`, name: `${['crate', 'barrel', 'wall', 'Tree'][i % 4]}_${i}_${f}.${['glb', 'png', 'wav'][i % 3]}`, size: i * f }))
  }
  const time = (what: () => void) => { const at = performance.now(); what(); return performance.now() - at }
  const median = (what: () => void) => Array.from({ length: 9 }, () => time(what)).sort((a, b) => a - b)[4]!
  const c = new Contents()
  const loading = time(() => c.replace(list, 1, false))
  const first = time(() => c.search('crate'))
  const search = median(() => c.search('crate png 4'))
  const change = median(() => { c.apply([entry('1-1', { parent: 'f1', name: `n${Math.random()}.png` })]); c.search('crate png 4') })
  const tally = time(() => c.tally(null))
  const again = time(() => c.replace(list.map(e => ({ ...e })), 2, false))
  console.log({ loading, first, search, change, tally, again })
  // Far above what they take (search: under 10 ms), for a busy machine.
  assert.ok(loading < 3000 && first < 3000 && search < 150 && change < 800 && tally < 1000 && again < 3000, JSON.stringify({ loading, first, search, change, tally, again }))
})
