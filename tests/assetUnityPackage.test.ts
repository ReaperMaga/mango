/**
 * Unity packages: reading what is in one, also when it is damaged or means harm, and handing out its files.
 *
 *   node --test tests/assetUnityPackage.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import type { SourceError } from '../plugins/asset-browser/src/data/source.ts'
import { nameProblem } from '../plugins/asset-browser/src/store/names.ts'
import { unpackFiles, wrapperOf } from '../plugins/asset-browser/src/unity/files.ts'
import { safePath } from '../plugins/asset-browser/src/unity/names.ts'
import { listPackage, mostBytes } from '../plugins/asset-browser/src/unity/package.ts'
import { strings } from '../plugins/asset-browser/src/unity/strings.ts'
import { countIn, find, mark, marks, rowsOf, treeOf } from '../plugins/asset-browser/src/unity/tree.ts'
import { Unpacker } from '../plugins/asset-browser/src/unity/unpack.ts'
import { crates, entriesOf, guidOf, input, metaOf, packed, PNG, tar, type Asset, type TarEntry } from './assetUnityFakes.ts'

const gz = (entries: TarEntry[], end = true) => input(gzipSync(tar(entries, end)))
const says = (text: string) => (e: SourceError) => e.kind === 'invalid' && e.message === text
const file = (path: string, content = path): Asset => ({ path, content })

test('what is in a package: paths without Assets, metas, folders, pictures', async () => {
  const p = await listPackage(input(packed(crates())))
  assert.deepEqual(p.files.map(f => f.path), ['Crates/Models/crate.obj', 'Crates/Models/crate.mtl', 'Crates/Textures/crate.png', 'Crates/Materials/Crate.mat', 'Crates/Crate.prefab', 'Crates/Sounds/hit.wav'])
  assert.deepEqual([...p.folders.keys()].sort(), ['Crates', 'Crates/Materials', 'Crates/Models', 'Crates/Textures'])
  assert.ok(p.files.every(f => f.meta) && p.changed === 0 && p.bytes === p.files.reduce((n, f) => n + f.size, 0))
  assert.deepEqual([p.files[0]!.picture!.type, p.files[1]!.picture], ['image/png', null])
})

test('any order, and each way tar has for long names', async () => {
  const long = `Assets/${'Very long folder name/'.repeat(8)}crate.png`
  const all = entriesOf([file('Assets/a.txt'), file(long)]).reverse()
  const p = await listPackage(gz(all))
  assert.deepEqual(p.files.map(f => f.path).sort(), [long.slice(7), 'a.txt'].sort())
  const guid = guidOf('x')
  for (const format of ['ustar', 'gnu', 'pax'] as const) {
    const it = await listPackage(gz([{ name: `${guid}/asset`, content: Buffer.from('hello'), format }, { name: `./${guid}/pathname`, content: Buffer.from('Assets/x.txt'), format }]))
    assert.deepEqual(it.files.map(f => [f.path, f.size]), [['x.txt', 5]], format)
  }
  assert.equal((await listPackage(gz(entriesOf([file('a')]), false))).files.length, 1, 'without the blocks at the end')
  assert.equal((await listPackage(input(Buffer.concat([packed([file('a')]), Buffer.alloc(700)])))).files.length, 1, 'with something behind it')
})

test('paths lead nowhere else, and names work everywhere', () => {
  const cases: Record<string, string> = {
    'Assets/a/b.png': 'a/b.png', 'assets/b.png': 'b.png', 'Assets': '', 'Packages/com.x/a.cs': 'Packages/com.x/a.cs',
    '../../etc/passwd': 'etc/passwd', '/etc/passwd': 'etc/passwd', 'C:\\Windows\\x.dll': 'Windows/x.dll', 'Assets/../../x': 'x', 'Assets//./a': 'a',
    'Assets/.git/config': '_.git/config', 'Assets/con.txt': 'con-.txt', 'Assets/AUX': 'AUX-', 'Assets/a:b?.png': 'a-b-.png', 'Assets/dot. ': 'dot', 'Assets/gpj.\u202Eexe': 'gpj.-exe', 'Assets/a\u0000b': 'a-b',
  }
  for (const [path, clean] of Object.entries(cases)) assert.equal(safePath(path).path, clean, JSON.stringify(path))
  assert.deepEqual([safePath('Assets/a b/ü.png').changed, safePath('../x').changed, safePath('Assets/a?').changed], [false, true, true])
  const hard = ['x'.repeat(400) + '.png', ' . ', '\u{1F600}'.repeat(300), ...Array.from({ length: 60 }, (_, i) => `d${i}/`).join('').split('\n')]
  for (const path of hard) for (const name of safePath(`Assets/${path}`).path.split('/')) assert.equal(nameProblem(`${name}.meta`), null, name)
  assert.ok(safePath(hard[0]!).path.endsWith('.png') && safePath(hard[3]! + 'a.png').path.split('/').length <= 24)
})

test('no two files get one name, and none is left out silently', async () => {
  const same = [{ ...file('Assets/Crate.png'), guid: '1' }, { ...file('Assets/crate.PNG'), guid: '2' }, { ...file('Assets/../Crate.png'), guid: '3' }, { ...file('Assets/Crate.png/inside.txt'), guid: '4' }]
  const p = await listPackage(input(packed([...same, { path: 'Assets/crate (2).png', content: 'x', guid: '5' }])))
  assert.equal(new Set(p.files.map(f => f.path.toLowerCase())).size, 5)
  assert.ok(p.files.some(f => f.path.toLowerCase() === 'crate.png/inside.txt') && !p.files.some(f => f.path.toLowerCase() === 'crate.png'))
  const named = await listPackage(input(packed([file('Assets/Con.txt'), file('Assets/fine.txt'), file('Assets/a:b/c.txt'), file('Assets/gpj.\u202Eexe'), { ...file('Assets/fine.txt'), guid: 'other' }])))
  assert.deepEqual(named.files.map(f => [f.path, f.was]), [['Con-.txt', 'Con.txt'], ['fine.txt', undefined], ['a-b/c.txt', 'a:b/c.txt'], ['gpj.-exe', 'gpj.\ufffdexe'], ['fine (2).txt', 'fine.txt']], 'and it says what they were called')
  const nameless = await listPackage(gz([{ name: 'abc/asset', content: Buffer.from('x') }]))
  assert.deepEqual([nameless.files[0]!.path, nameless.changed], ['abc', 1])
  // Thousands of the same name take no longer than thousands of others.
  const many = await listPackage(input(packed(Array.from({ length: 5000 }, (_, i) => ({ path: 'Assets/a.txt', content: '', meta: null, guid: String(i) })), 1)))
  assert.equal(new Set(many.files.map(f => f.path)).size, 5000)
})

test('what is damaged, cut off or no package says so', async () => {
  const good = packed(crates())
  const wrong = Buffer.from(good)
  wrong[Math.floor(wrong.length / 2)]! ^= 0xff
  const sum = Buffer.from(good)
  sum[sum.length - 6]! ^= 1
  for (const bytes of [wrong, sum, good.subarray(0, good.length - 3), good.subarray(0, 200)]) await assert.rejects(listPackage(input(bytes)), says(strings.damaged))
  const [whole] = [tar(entriesOf(crates()))]
  await assert.rejects(listPackage(input(gzipSync(whole.subarray(0, 512 * 9 + 100)))), says(strings.damaged))
  await assert.rejects(listPackage(gz([{ name: 'a/asset', content: Buffer.from('x'), badSum: true }])), says(strings.damaged))
  await assert.rejects(listPackage(gz([{ name: 'a/asset', size: 2 ** 40 }], false)), says(strings.damaged))
  await assert.rejects(listPackage(gz([{ name: 'a/asset', type: '2' }, { name: 'a/pathname', content: Buffer.from('Assets/x') }])), says(strings.damaged))
  for (const bytes of [Buffer.from('PK\x03\x04 a zip'), Buffer.alloc(0), gzipSync(tar([{ name: 'readme.txt', content: Buffer.from('hi') }])), gzipSync(tar([]))]) {
    await assert.rejects(listPackage(input(bytes)), says(strings.notPackage))
  }
  await assert.rejects(listPackage(input(gzipSync('not a tar'.repeat(100)))), says(strings.damaged))
  const short = input(good)
  await assert.rejects(listPackage({ ...short, size: short.size + 9 }), says(strings.changed))
})

test('one that unpacks to far more than it is, is given up on', async () => {
  const bomb = input(packed([{ path: 'Assets/zeros', content: Buffer.alloc(20_000_000) }]))
  await assert.rejects(listPackage(bomb, { most: 1_000_000 }), says(strings.tooLarge))
  assert.ok(mostBytes(1_000_000) < 2 ** 31 && mostBytes(2 ** 40) === 2 ** 36)
})

test('reading can be cancelled, and leaves the window its turn', async () => {
  const abort = new AbortController()
  const going = listPackage(input(packed([file('a', 'x'.repeat(5_000_000))])), { signal: abort.signal, progress: () => abort.abort() })
  await assert.rejects(going, (e: SourceError) => e.kind === 'cancelled')
})

test('files come out in one pass when they are taken in turn', async () => {
  const assets = Array.from({ length: 300 }, (_, i): Asset => ({ path: `Assets/Set/f${i}.bin`, content: Buffer.alloc(i === 5 || i === 200 ? 90_000 : 2000, i) }))
  const it = input(packed([{ path: 'Assets/Set', content: null }, ...assets]))
  const p = await listPackage(it)
  const { files, unpacker } = unpackFiles(it, p, p.files)
  assert.equal(files.length, 601)
  const small = new Unpacker(it, [...p.files, ...p.files.map(f => f.meta!)], { whole: 50_000, kept: 100_000, patience: 200 })
  // Three at a time, the large ones in pieces, each followed by its meta.
  const queue = [...p.files]
  await Promise.all([0, 1, 2].map(async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const parts: Blob[] = []
      for (let at = 0; at < f.size; at += 40_000) parts.push(await small.read(f, at, 40_000))
      const bytes = Buffer.from(await new Blob(parts).arrayBuffer())
      assert.ok(bytes.equals(assets.find(a => a.path === `Assets/${f.path}`)!.content as Buffer), f.path)
      assert.equal(await (await small.read(f.meta!, 0, 1e6)).text(), metaOf(`Assets/${f.path}`))
      small.release(f)
      small.release(f.meta!)
    }
  }))
  assert.equal(small.passes, 1)
  unpacker.close()
})

test('asked for late, again, or out of order: another pass finds it', async () => {
  const assets = Array.from({ length: 40 }, (_, i) => file(`Assets/f${i}`, String(i).repeat(500)))
  const it = input(packed(assets))
  const p = await listPackage(it)
  const of = (n: number) => p.files.find(f => f.path === `f${n}`)!
  const u = new Unpacker(it, p.files, { whole: 400, kept: 0, patience: 5 })
  const [last, first] = await Promise.all([u.read(of(39), 0, 100), u.read(of(0), 0, 500)])
  assert.deepEqual([(await last.text()).slice(0, 4), (await first.text()).slice(0, 2)], ['3939', '00'])
  u.release(of(39))
  assert.equal((await (await u.read(of(7), 300, 100)).text()), '7'.repeat(100))
  assert.equal((await (await u.read(of(7), 100, 100)).text()), '7'.repeat(100), 'before what went by')
  u.release(of(7))
  // Let go while it waits: it ends, and others are still served.
  const gone = u.read(of(20), 0, 10)
  u.release(of(20))
  await assert.rejects(gone, (e: SourceError) => e.kind === 'cancelled')
  assert.equal(await (await u.read(of(20), 0, 2)).text(), '20', 'after a failure it is asked for again')
  for (const f of p.files) u.release(f)
  u.close()
  await assert.rejects(u.read(of(1), 0, 1), (e: SourceError) => e.kind === 'cancelled')

  const other = new Unpacker(input(packed([file('Assets/f0', 'short')])), p.files)
  await assert.rejects(other.read(of(3), 0, 5), says(strings.changed))
})

test('more than one thing at the top goes into a folder called like the package', async () => {
  const it = input(packed([file('Assets/A/x.png'), file('Assets/A/y.png'), file('Assets/b.png')]), 'My: Pack.unitypackage')
  const { files } = await listPackage(it)
  assert.deepEqual([wrapperOf('P.unitypackage', files), wrapperOf('P.unitypackage', files.slice(0, 2)), wrapperOf('P.unitypackage', files.slice(2)), wrapperOf(it.name, files)], ['P', '', '', 'My- Pack'])
  const up = unpackFiles(it, await listPackage(it), files, 'Props')
  assert.deepEqual([...new Set(up.files.map(f => f.folder))].sort(), ['Props/My- Pack', 'Props/My- Pack/A'])
  up.unpacker.close()
})

test('the tree: folders first, ticking, looking for something', async () => {
  const { files } = await listPackage(input(packed(crates())))
  const tree = treeOf(files)
  assert.deepEqual(tree.nodes.map(n => [n.depth, n.name]), [[0, 'Crates'], [1, 'Materials'], [2, 'Crate.mat'], [1, 'Models'], [2, 'crate.mtl'], [2, 'crate.obj'], [1, 'Sounds'], [2, 'hit.wav'], [1, 'Textures'], [2, 'crate.png'], [1, 'Crate.prefab']])
  const all = marks(new Uint8Array(6).fill(1))
  const models = tree.nodes[3]!
  const some = mark(all, models, false, null)
  assert.deepEqual([countIn(all, tree.nodes[0]!), countIn(some, tree.nodes[0]!), countIn(some, models)], [6, 4, 0])
  assert.equal(rowsOf(tree, new Set(['Crates/Models']), null).length, 9)
  const found = find(tree, 'crate obj')!
  assert.deepEqual(rowsOf(tree, new Set(['Crates/Models']), found).map(n => n.name), ['Crates', 'Models', 'crate.obj'])
  assert.equal(countIn(mark(all, models, false, found), models), 1, 'what does not show is left as it is')
  assert.ok(PNG.length)
})
