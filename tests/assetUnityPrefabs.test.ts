/**
 * Unity's prefabs and materials, read and put together as a tile and the preview show them, from files as Unity writes them. Plain Node:
 *
 *   node --test tests/assetUnityPrefabs.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3, type Mesh, type MeshStandardMaterial, type Object3D } from 'three'
import { box, kitbash, obj, unityMaterial, unityMeta, unityPrefab } from '../app/utils/demoAssets.ts'
import { lacksOf } from '../plugins/asset-browser/src/viewer/formats.ts'
import { packModel, texturesOf, unpackModel } from '../plugins/asset-browser/src/viewer/pack.ts'
import { parseModel } from '../plugins/asset-browser/src/viewer/parse.ts'
import { hashedId, ROOT_PATH, throughInstance } from '../plugins/asset-browser/src/viewer/unity/ids.ts'
import { guidsOf, unityPath } from '../plugins/asset-browser/src/viewer/unity/project.ts'
import { asList, asMap, asNumber, asRef, asText, readYaml, unityDocs } from '../plugins/asset-browser/src/viewer/unity/yaml.ts'

const bytes = (s: string) => new TextEncoder().encode(s)
const HEAD = '%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n'
const guid = (n: number) => n.toString(16).padStart(32, 'c')

/** Opens `name` among files (path to content, each with its `.meta` beside it) the way the window does: parsed, packed for it, unpacked. */
async function open(files: Map<string, Uint8Array>, path: string) {
  const file = (at: string) => {
    const content = files.get(at)
    return content ? new File([content as Uint8Array<ArrayBuffer>], at.split('/').pop()!) : null
  }
  const byId = new Map([...files].flatMap(([at, content]) => {
    const id = at.endsWith('.meta') && /^guid: (\w+)/m.exec(new TextDecoder().decode(content))?.[1]
    return id ? [[id, at.slice(0, -5)] as const] : []
  }))
  const asked: string[] = []
  const ask = async (wish: string) => {
    asked.push(wish)
    if (wish === 'unity:meta') return file(`${path}.meta`)
    const named = unityPath(wish)
    if (!named) return file([...path.split('/').slice(0, -1), wish].join('/'))
    const at = byId.get(named.guid)
    if (!at) return null
    return named.meta ? file(`${at}.meta`) : named.path ? file([...at.split('/').slice(0, -1), named.path].join('/')) : file(at)
  }
  const content = files.get(path)!
  const parsed = await parseModel(path.split('.').pop() as 'prefab', path.split('/').pop()!, content.slice().buffer as ArrayBuffer, ask)
  const { root, missing } = unpackModel(structuredClone(packModel(parsed)).model)
  root.updateMatrixWorld(true)
  const meshes: Mesh<Mesh['geometry'], MeshStandardMaterial>[] = []
  root.traverse((node) => { if ((node as Mesh).isMesh) meshes.push(node as never) })
  return { root, missing, meshes, asked, named: (name: string) => meshes.find(m => m.name === name || m.parent?.name === name)! }
}
const middle = (o: Object3D) => new Box3().setFromObject(o).getCenter(new Vector3()).toArray().map(v => Math.round(v * 100) / 100)
const refOf = (m: MeshStandardMaterial, slot: string) => (texturesOf(m).find(([s]) => s === slot)?.[1].source.data as { ref: string } | undefined)?.ref

/* ---- how Unity writes */

test('the YAML Unity writes: documents, flow maps, lists at the depth of their key, long lines', () => {
  const docs = unityDocs(bytes(`${HEAD}--- !u!1 &-42 stripped
GameObject:
  m_Name: 'it''s: a "name"'
--- !u!21 &2100000
Material:
  m_Shader: {fileID: 46, guid: 0000000000000000f000000000000000, type: 0}
  m_List:
  - {x: 1, y: -2.5e-3}
  - _MainTex:
      m_Texture: {fileID: 2800000, guid: ${guid(1)},
        type: 3}
  m_Empty: []
  m_Long: "a \\u00e9 and
    more"
`))
  assert.deepEqual(docs.map(d => [d.cls, d.id, d.stripped]), [[1, '-42', true], [21, '2100000', false]])
  assert.equal(asText(docs[0]!.data.m_Name), 'it\'s: a "name"')
  const m = docs[1]!.data
  const [first, second] = asList(m.m_List).map(asMap)
  assert.equal(asNumber(first!.y), -0.0025)
  assert.deepEqual(asRef(asMap(second!._MainTex).m_Texture), { id: '2800000', guid: guid(1) })
  assert.deepEqual(asList(m.m_Empty), [])
  assert.equal(asText(m.m_Long), 'a é and more')
})

test('files that are not what they say, end in words and not in a crash', () => {
  assert.throws(() => unityDocs(new Uint8Array(200)), /binary/i)
  assert.throws(() => unityDocs(bytes('hello')), /not one of Unity/)
  for (const odd of ['a: {b: {c: [', '- - - -\n -', 'a: "', '\t: :\n:', '- a\nb: c\n  - d']) assert.doesNotThrow(() => readYaml(odd), odd)
  const deep = `a: ${'{b: '.repeat(20_000)}`
  try { readYaml(deep) } catch (e) { assert.ok(!(e instanceof RangeError), 'it is not read until the stack ends') }
})

test('ids Unity makes up for the parts of a model', () => {
  assert.equal(hashedId('GameObject', ROOT_PATH), '919132149155446097')
  assert.equal(hashedId('Mesh', 'Cube'), '-5495902117074765545')
  assert.notEqual(hashedId('Mesh', 'Cube', 1), hashedId('Mesh', 'Cube'))
  assert.equal(throughInstance('5', '3'), '6')
  assert.equal(throughInstance('-1', '0'), '9223372036854775807')
  assert.deepEqual(guidsOf([`unity:${guid(1)}`, `unity:${guid(1)}`, `unity:${guid(2)}/meta`, 'wood.png', 'unity:nothing']), [guid(1)])
})

/* ---- materials */

test('a material is on a ball, with the pictures its ids lead to', async () => {
  const { meshes: [ball, ...more], missing } = await open(kitbash(), 'Unity/Materials/Bricks.mat')
  assert.equal(more.length, 0)
  const m = ball!.material
  assert.equal(m.name, 'Bricks')
  assert.match(refOf(m, 'map')!, /^unity:/)
  assert.match(refOf(m, 'normalMap')!, /^unity:/)
  assert.equal(m.map!.repeat.x, 2)
  assert.ok(Math.abs(m.roughness - 0.85) < 1e-6)
  assert.deepEqual(missing, [])
  const brass = (await open(kitbash(), 'Unity/Materials/Brass.mat')).meshes[0]!.material
  assert.equal(brass.metalness, 1)
  assert.equal(brass.map, null)
  const glow = (await open(kitbash(), 'Unity/Materials/Lamp Glow.mat')).meshes[0]!.material
  assert.ok(glow.emissive.r > 0.5)
})

/* ---- prefabs */

test('a prefab: Unity\'s shapes and a model of the project, each where it belongs and with its material', async () => {
  const { meshes, named, missing } = await open(kitbash(), 'Unity/Prefabs/Market Stall.prefab')
  assert.equal(meshes.length, 7)
  assert.deepEqual(missing, [])
  assert.equal(named('Wall').material.name, 'Bricks')
  assert.equal(named('Keg').material.name, 'Planks')
  assert.equal(named('Counter').material, named('Roof').material, 'one material, however often it is used')
  // Unity's x goes the other way.
  assert.deepEqual(middle(named('Bell')), [0.8, 1.1, 0])
  const size = new Box3().setFromObject(named('Wall')).getSize(new Vector3()).toArray().map(v => Math.round(v * 100) / 100)
  assert.deepEqual(size, [2.4, 0.9, 0.5])
})

const PREFAB = 'PrefabImporter:\n  externalObjects: {}'
function project(...more: [string, number, Uint8Array, string?][]) {
  const files = new Map<string, Uint8Array>()
  const all: typeof more = [
    ['Red.mat', 1, unityMaterial('Red', { color: [1, 0, 0] })],
    ['Blue.mat', 2, unityMaterial('Blue', { color: [0, 0, 1] })],
    ['Post.prefab', 3, unityPrefab('Post', [{ name: 'Pole', mesh: 'cube', material: guid(1) }, { name: 'Knob', mesh: 'ball', material: guid(1), at: [0, 1, 0] }]), PREFAB],
    ...more,
  ]
  for (const [name, id, content, importer] of all) files.set(name, content).set(`${name}.meta`, unityMeta(guid(id), importer))
  return files
}
/** A prefab with `Post` placed in it, and what was changed on that. */
const placed = (source: number, changes: string, rest = '') => bytes(`${HEAD}--- !u!1 &100
GameObject:
  m_Name: Fence
  m_IsActive: 1
--- !u!4 &101
Transform:
  m_GameObject: {fileID: 100}
  m_LocalPosition: {x: 9, y: 9, z: 9}
  m_LocalScale: {x: 1, y: 1, z: 1}
  m_Father: {fileID: 0}
--- !u!1001 &500
PrefabInstance:
  m_Modification:
    m_TransformParent: {fileID: 101}
    m_Modifications:${changes || ' []'}
    ${rest || 'm_RemovedComponents: []'}
  m_SourcePrefab: {fileID: 100100000, guid: ${guid(source)}, type: 3}
`)
const change = (target: number, path: string, value: string, ref = '{fileID: 0}') => `
    - target: {fileID: ${target}, guid: ${guid(3)}, type: 3}
      propertyPath: ${path}
      value: ${value}
      objectReference: ${ref}`

test('a prefab in a prefab, with what was changed on it there', async () => {
  // As `unityPrefab` numbers them: 1001 and 1023 are the first part's object and renderer, 2001 the second's.
  const files = project(['Fence.prefab', 4, placed(3, [
    change(4, 'm_LocalPosition.x', '2'),
    change(1023, 'm_Materials.Array.data[0]', '', `{fileID: 2100000, guid: ${guid(2)}, type: 2}`),
    change(1001, 'm_Name', 'Painted'),
    change(77, 'm_IsActive', '0'),
  ].join('')), PREFAB])
  const { meshes, named } = await open(files, 'Fence.prefab')
  assert.equal(meshes.length, 2)
  assert.equal(named('Painted').material.name, 'Blue')
  assert.equal(named('Knob').material.name, 'Red')
  assert.deepEqual(middle(named('Knob')), [-2, 1, 0], 'where the prefab itself was saved does not count')

  files.set('Fence.prefab', placed(3, change(2001, 'm_IsActive', '0')))
  assert.deepEqual((await open(files, 'Fence.prefab')).meshes.length, 1)
  files.set('Fence.prefab', placed(3, '', `m_RemovedComponents:\n    - {fileID: 1023, guid: ${guid(3)}, type: 3}`))
  assert.equal((await open(files, 'Fence.prefab')).meshes.length, 1)
})

test('prefabs that are in each other end, and one that is not here is named', async () => {
  const round = project(['A.prefab', 5, placed(6, ''), PREFAB], ['B.prefab', 6, placed(5, ''), PREFAB])
  await assert.rejects(open(round, 'A.prefab'), /nothing to see in this prefab/)
  const alone = project(['Fence.prefab', 4, placed(9, ''), PREFAB])
  await assert.rejects(open(alone, 'Fence.prefab'), (e) => {
    assert.match(String(e), /not in this collection/)
    assert.deepEqual(lacksOf(e), [guid(9)])
    return true
  })
  const files = project()
  files.delete('Red.mat')
  const { meshes, missing, asked } = await open(files, 'Post.prefab')
  assert.equal(meshes.length, 2)
  assert.deepEqual(missing, [`unity:${guid(1)}`])
  assert.equal(meshes[0]!.material, meshes[1]!.material, 'what has none counts as one')
  assert.equal(new Set(asked).size, asked.length, 'nothing is asked for twice')
})

test('of a thing with several levels of detail only the finest shows', async () => {
  const post = new TextDecoder().decode(unityPrefab('Post', [{ name: 'Near', mesh: 'ball', material: guid(1) }, { name: 'Far', mesh: 'cube', material: guid(1) }]))
  const files = project(['Tree.prefab', 4, bytes(`${post}--- !u!205 &900
LODGroup:
  m_LODs:
  - screenRelativeHeight: 0.5
    renderers:
    - renderer: {fileID: 1023}
  - screenRelativeHeight: 0.01
    renderers:
    - renderer: {fileID: 2023}
`), PREFAB])
  const { meshes, named } = await open(files, 'Tree.prefab')
  assert.equal(meshes.length, 1)
  assert.ok(named('Near'))
})

test('a model wears the materials its .meta gives it', async () => {
  const importer = `ModelImporter:
  externalObjects:
  - first:
      type: UnityEngine:Material
      assembly: UnityEngine.CoreModule
      name: wood
    second: {fileID: 2100000, guid: ${guid(2)}, type: 2}`
  const model = obj('wood', 'none.mtl', box(1, 1, 1))
  const files = project(['Crate.obj', 7, model, importer])
  assert.equal((await open(files, 'Crate.obj')).meshes[0]!.material.name, 'Blue')
  files.delete('Crate.obj.meta')
  assert.notEqual((await open(files, 'Crate.obj')).meshes[0]!.material.name, 'Blue')
})
