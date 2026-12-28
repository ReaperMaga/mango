/**
 * The Asset Browser's viewer, the parts that need no browser: pictures it decodes itself, what headers say, the paths
 * models write, what untrusted files may ask for, and models on their way out of the worker.
 *
 *   node --test tests/assetViewer.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import {
  AnimationClip, Bone, BoxGeometry, BufferAttribute, Float32BufferAttribute, Group, Mesh, MeshPhongMaterial, NumberKeyframeTrack, PerspectiveCamera,
  QuaternionKeyframeTrack, Skeleton, SkinnedMesh, Texture, Uint16BufferAttribute, Vector3,
} from 'three'
import { withoutEval } from '../plugins/asset-browser/src/viewer/basis.ts'
import { blendPixels, blendThumbnail } from '../plugins/asset-browser/src/viewer/blend.ts'
import { decodeDds } from '../plugins/asset-browser/src/viewer/dds.ts'
import { decodePicture, tone } from '../plugins/asset-browser/src/viewer/decode.ts'
import { bounded, extOf, isAbort, sentence } from '../plugins/asset-browser/src/viewer/formats.ts'
import { checkGltf, readGltf, writeGlb } from '../plugins/asset-browser/src/viewer/gltf.ts'
import { gridStep } from '../plugins/asset-browser/src/viewer/grid.ts'
import { packModel, unpackModel } from '../plugins/asset-browser/src/viewer/pack.ts'
import { asker, parseModel, prepare } from '../plugins/asset-browser/src/viewer/parse.ts'
import { candidates, fbxPaths, isRemote, normalisePath } from '../plugins/asset-browser/src/viewer/paths.ts'
import { crop, opaque, shrink } from '../plugins/asset-browser/src/viewer/pixels.ts'
import { decodePsd, unpackBits } from '../plugins/asset-browser/src/viewer/psd.ts'
import { collectBlobs, dataUriBlob } from '../plugins/asset-browser/src/viewer/refs.ts'
import { formatOf, pictureSize, soundHead, zipTotal } from '../plugins/asset-browser/src/viewer/sniff.ts'
import { loudest } from '../plugins/asset-browser/src/viewer/sound.ts'
import { fit, VIEW } from '../plugins/asset-browser/src/viewer/stage.ts'
import { parseXml } from '../plugins/asset-browser/src/viewer/xml.ts'

const exact = (b: Uint8Array): ArrayBuffer => new Uint8Array(b).buffer
const ascii = (text: string) => new TextEncoder().encode(text)
const u16 = (v: number, little = false) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, little); return b }
const u32 = (v: number, little = false) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, little); return b }
const join = (...parts: (Uint8Array | number[])[]) => Uint8Array.from(parts.flatMap(p => [...p]))

// ── Photoshop ────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Psd { width: number; height: number; channels: number; mode: number; depth?: number; version?: number; layers?: Uint8Array; palette?: Uint8Array; packing?: number; body: Uint8Array }
const psd = (p: Psd) => exact(join(
  ascii('8BPS'), u16(p.version ?? 1), new Uint8Array(6), u16(p.channels), u32(p.height), u32(p.width), u16(p.depth ?? 8), u16(p.mode),
  u32(p.palette?.length ?? 0), p.palette ?? [], u32(0),
  p.version === 2 ? u32(0) : [], u32(p.layers?.length ?? 0), p.layers ?? [], u16(p.packing ?? 0), p.body,
))
/** A layer section that says: one layer, and the first extra channel is transparency. */
const seeThrough = join(u32(2), u16(0xffff))

test('PSD: RGB, grey, indexed and CMYK', () => {
  assert.deepEqual([...decodePsd(psd({ width: 2, height: 1, channels: 3, mode: 3, body: Uint8Array.of(1, 2, 3, 4, 5, 6) })).data], [1, 3, 5, 255, 2, 4, 6, 255])
  assert.deepEqual([...decodePsd(psd({ width: 1, height: 1, channels: 1, mode: 1, body: Uint8Array.of(77) })).data], [77, 77, 77, 255])
  const palette = new Uint8Array(768)
  palette[5] = 10; palette[256 + 5] = 20; palette[512 + 5] = 30
  assert.deepEqual([...decodePsd(psd({ width: 1, height: 1, channels: 1, mode: 2, palette, body: Uint8Array.of(5) })).data], [10, 20, 30, 255])
  // 255 is no ink: cyan ink alone takes the red away.
  assert.deepEqual([...decodePsd(psd({ width: 1, height: 1, channels: 4, mode: 4, body: Uint8Array.of(0, 255, 255, 255) })).data], [0, 255, 255, 255])
})

test('PSD: 16 bits, and run lengths in PSD and PSB', () => {
  const deep = decodePsd(psd({ width: 2, height: 1, channels: 1, mode: 1, depth: 16, body: Uint8Array.of(200, 9, 100, 9) }))
  assert.deepEqual([deep.data[0], deep.data[4]], [200, 100])
  const rows = [[253, 9], [3, 1, 2, 3, 4]] // four times 9; then four as they are
  const lines = join(...rows)
  for (const version of [1, 2]) {
    const sizes = join(...rows.map(r => (version === 2 ? u32(r.length) : u16(r.length))))
    const made = decodePsd(psd({ width: 4, height: 2, channels: 1, mode: 1, version, packing: 1, body: join(sizes, lines) }))
    assert.deepEqual([...made.data].filter((_, i) => i % 4 === 0), [9, 9, 9, 9, 1, 2, 3, 4])
  }
})

test('PSD: an extra channel is transparency only when the layers say so, and the white under it goes', () => {
  // Half-seen black on white is stored as grey.
  const body = Uint8Array.of(127, 127, 127, 128)
  assert.deepEqual([...decodePsd(psd({ width: 1, height: 1, channels: 4, mode: 3, body })).data], [127, 127, 127, 255])
  assert.deepEqual([...decodePsd(psd({ width: 1, height: 1, channels: 4, mode: 3, layers: seeThrough, body })).data], [0, 0, 0, 128])
})

test('PSD: refuses what is cut off, enormous or unknown', () => {
  assert.throws(() => decodePsd(psd({ width: 9, height: 9, channels: 3, mode: 3, body: new Uint8Array(4) })), /damaged/)
  assert.throws(() => decodePsd(psd({ width: 300000, height: 300000, channels: 3, mode: 3, body: new Uint8Array(4) })), /too large/)
  assert.throws(() => decodePsd(psd({ width: 1, height: 1, channels: 3, mode: 9, body: new Uint8Array(4) })), /colour mode/)
  assert.throws(() => decodePsd(exact(ascii('8BPS'))), /damaged/)
  const out = new Uint8Array(3)
  unpackBits(Uint8Array.of(129, 7), 0, 2, out) // more than fits
  assert.deepEqual([...out], [7, 7, 7])
})

// ── DDS, TGA, light ──────────────────────────────────────────────────────────────────────────────────────────────────

function dds(width: number, height: number, format: { four?: string; dxgi?: number; bits?: number; masks?: number[] }, body: number[] | Uint8Array): ArrayBuffer {
  const head = new Uint8Array(128)
  const v = new DataView(head.buffer)
  head.set(ascii('DDS '))
  for (const [at, n] of [[4, 124], [12, height], [16, width], [76, 32], [80, format.four ? 4 : 0x41], [88, format.bits ?? 0]] as const) v.setUint32(at, n, true)
  if (format.four) head.set(ascii(format.four), 84)
  format.masks?.forEach((m, i) => v.setUint32(92 + i * 4, m, true))
  return exact(join(head, format.dxgi === undefined ? [] : join(u32(format.dxgi, true), new Uint8Array(16)), body))
}

test('DDS: BC1, its cut-out, BC3 and BC5', () => {
  const red = 0xf800, blue = 0x001f
  const at = (p: ReturnType<typeof decodeDds>, i: number) => ('data' in p ? [...p.data.slice(i * 4, i * 4 + 4)] : [])
  const one = decodeDds(dds(4, 4, { four: 'DXT1' }, join(u16(red, true), u16(blue, true), [0b11100100, 0, 0, 0])))
  assert.deepEqual([at(one, 0), at(one, 1), at(one, 2), at(one, 3)], [[255, 0, 0, 255], [0, 0, 255, 255], [170, 0, 85, 255], [85, 0, 170, 255]])
  const cut = decodeDds(dds(4, 4, { four: 'DX10', dxgi: 71 }, join(u16(blue, true), u16(red, true), [0b11, 0, 0, 0])))
  assert.deepEqual(at(cut, 0), [0, 0, 0, 0])
  const three = decodeDds(dds(4, 4, { four: 'DXT5' }, join([200, 100, 1, 0, 0, 0, 0, 0], u16(red, true), u16(blue, true), [0, 0, 0, 0])))
  assert.deepEqual([at(three, 0), at(three, 1)], [[255, 0, 0, 100], [255, 0, 0, 200]])
  const flat = decodeDds(dds(2, 2, { four: 'ATI2' }, [128, 128, 0, 0, 0, 0, 0, 0, 128, 128, 0, 0, 0, 0, 0, 0]))
  assert.deepEqual(at(flat, 3), [128, 128, 255, 255])
})

test('DDS: uncompressed layouts, blocks for the graphics card, and refusals', () => {
  const bgra = decodeDds(dds(1, 1, { bits: 32, masks: [0xff0000, 0xff00, 0xff, 0xff000000] }, [1, 2, 3, 4]))
  assert.deepEqual('data' in bgra && [...bgra.data], [3, 2, 1, 4])
  const seven = decodeDds(dds(5, 5, { four: 'DX10', dxgi: 98 }, new Uint8Array(64)))
  assert.ok('blocks' in seven && seven.format === 'bc7' && seven.blocks.length === 64)
  assert.throws(() => decodeDds(dds(64, 64, { four: 'DXT1' }, [0])), /damaged/)
  assert.throws(() => decodeDds(dds(4, 4, { four: 'WHAT' }, [0])), /format/)
  assert.throws(() => decodeDds(dds(4e9, 4e9, { four: 'DXT1' }, [0])), /too large/)
})

test('TGA: the top row comes first; a size nobody has is refused before anything is made of it', () => {
  const tga = (w: number, h: number, body: number[]) => exact(join([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0], u16(w, true), u16(h, true), [24, 0], body))
  const made = decodePicture('tga', tga(1, 2, [1, 2, 3, 4, 5, 6]))
  assert.deepEqual('data' in made && [...made.data], [6, 5, 4, 255, 3, 2, 1, 255])
  assert.throws(() => decodePicture('tga', tga(65535, 65535, [])), /too large/)
})

test('light becomes colours: dark stays, bright rolls off, nonsense is black, and a bottom row first is turned', () => {
  const made = tone({ width: 1, height: 2, flipY: false, data: Float32Array.of(1000, 1000, 1000, 1, NaN, -5, 0, 1) })
  assert.deepEqual([...made.data.slice(0, 4)], [0, 0, 0, 255])
  assert.ok(made.data[4]! > 250)
})

test('pixels: shrinking weighs by alpha', () => {
  const small = shrink({ width: 2, height: 2, data: Uint8ClampedArray.of(200, 0, 0, 255, 0, 200, 0, 0, 200, 0, 0, 255, 0, 200, 0, 0) }, 1)
  assert.deepEqual([small.width, small.height, small.data[0], small.data[1]], [1, 1, 200, 0])
  assert.equal(opaque(small.data), false)
  const cut = crop({ width: 2, height: 2, data: Uint8ClampedArray.from({ length: 16 }, (_, i) => i) }, 1, 2)
  assert.deepEqual([...cut.data], [0, 1, 2, 3, 8, 9, 10, 11])
})

// ── Blender ──────────────────────────────────────────────────────────────────────────────────────────────────────────

function blend(header: string, size: number): Uint8Array {
  const block = (code: string, body: Uint8Array) => {
    const head = new Uint8Array(size)
    head.set(ascii(code))
    head[size === 32 ? 16 : 4] = body.length
    return join(head, body)
  }
  return join(ascii(header), block('REND', new Uint8Array(72)), block('TEST', join(u32(1, true), u32(2, true), [1, 2, 3, 255, 4, 5, 6, 255])))
}

test('Blender thumbnails: every layout, top row first, also gzipped, and nothing from a file cut off', async () => {
  for (const [header, size] of [['BLENDER_v280', 20], ['BLENDER-v403', 24], ['BLENDER17-01v0500', 32]] as const) {
    const file = blend(header, size)
    assert.deepEqual([...blendPixels(file)!.data], [4, 5, 6, 255, 1, 2, 3, 255])
    assert.deepEqual([...(await blendThumbnail(new Blob([gzipSync(file)])))!.data], [4, 5, 6, 255, 1, 2, 3, 255])
    for (let n = 0; n < file.length; n++) assert.equal(blendPixels(file.subarray(0, n)), null)
  }
  assert.equal(await blendThumbnail(new Blob([Uint8Array.of(0x28, 0xb5, 0x2f, 0xfd)])), null)
})

// ── Headers ──────────────────────────────────────────────────────────────────────────────────────────────────────────

test('what the first bytes of a picture say', () => {
  const png = (type: number, more: Uint8Array = new Uint8Array(0)) => join(
    [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10], u32(13), ascii('IHDR'), u32(640), u32(480), [8, type, 0, 0, 0], u32(0), more, u32(0), ascii('IDAT'))
  assert.deepEqual(pictureSize(png(2)), { width: 640, height: 480, alpha: false })
  assert.equal(pictureSize(png(6))!.alpha, true)
  assert.equal(pictureSize(png(3, join(u32(1), ascii('tRNS'), [0], u32(0))))!.alpha, true)
  const sof = [0xff, 0xc0, 0, 11, 8, 0, 20, 0, 30, 1, 0, 0, 0, 0]
  assert.deepEqual(pictureSize(join([0xff, 0xd8], sof)), { width: 30, height: 20, alpha: false })
  // A photo the camera was turned for: browsers show it upright.
  const exif = join([0xff, 0xe1, 0, 34], ascii('Exif\0\0MM'), [0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(pictureSize(join([0xff, 0xd8], exif, sof)), { width: 20, height: 30, alpha: false })
  assert.equal(pictureSize(ascii('hello')), null)
  assert.equal(formatOf(ascii('8BPS'), 'png'), 'psd')
  assert.equal(formatOf(ascii('....'), 'tga'), 'tga')
})

test('what the first bytes of a sound say', () => {
  const wav = join(ascii('RIFF'), u32(0), ascii('WAVEfmt '), u32(16, true), u16(1, true), u16(2, true), u32(48000, true), u32(192000, true), u16(4, true), u16(16, true), ascii('data'), u32(384000, true))
  assert.deepEqual(soundHead(wav, 44 + 384000), { channels: 2, sampleRate: 48000, duration: 2 })
  assert.deepEqual(soundHead(Uint8Array.of(0xff, 0xfb, 0x90, 0xc4, 0, 0, 0, 0), 8), { sampleRate: 44100, channels: 1 })
  assert.deepEqual(soundHead(ascii('nothing at all'), 14), {})
  assert.equal(loudest([Float32Array.of(0.1, -0.7), Float32Array.of(0.2, 0.3)], 0, 2), Math.fround(0.7))
})

test('a zip says how large it unpacks', () => {
  const entry = new Uint8Array(46)
  entry.set(u32(0x02014b50, true)); entry.set(u32(4e9, true), 24)
  const end = new Uint8Array(22)
  end.set(u32(0x06054b50, true)); end.set(u16(2, true), 10)
  assert.equal(zipTotal(exact(join(entry, entry, end))), 8e9)
  assert.equal(zipTotal(new ArrayBuffer(3)), 0)
})

// ── Paths ────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('paths as models write them', () => {
  assert.equal(normalisePath('.\\Textures\\\\wood.png\0junk'), 'Textures/wood.png')
  assert.equal(normalisePath(' "C:\\Users\\me\\a b.png" '), 'C:/Users/me/a b.png')
  assert.deepEqual(candidates('tex/a%20b.png'), ['tex/a b.png', 'tex/a%20b.png'])
  assert.deepEqual(candidates('100%.png'), ['100%.png'])
  assert.deepEqual(candidates('file:///C:/art/a.png'), ['C:/art/a.png'])
  assert.deepEqual(candidates('https://example.com/a.png'), [])
  for (const url of ['http://x/a', 'HTTPS://x/a', 'ftp://x/a', '//cdn.example.com/a.png', 'data:image/png,']) assert.ok(isRemote(url), url)
  for (const path of ['C:/a.png', '../a.png', '//server/share/a.png', 'a.png']) assert.ok(!isRemote(path), path)
  assert.equal(extOf('C:\\a.b\\Model.FBX'), 'fbx')
})

test('neighbours are asked for in every form, and never by an address', async () => {
  const asked: string[] = []
  const ask = asker(async path => { asked.push(path); return null })
  assert.equal(await ask('..\\tex\\a%20b.png'), null)
  await ask('https://example.com/a.png')
  assert.deepEqual(asked, ['../tex/a b.png', '../tex/a%20b.png'])
})

test('FBX: the folder of a texture, unless two have its name', () => {
  const binary = (path: string) => join(ascii('RelativeFilename'), ascii('S'), u32(path.length, true), ascii(path))
  const found = fbxPaths(exact(join(ascii('Kaydara'), binary('..\\wood\\a.png'), binary('x\\same.png'), binary('y\\same.png'), ascii('RelativeFilename: "tex\\b.png"\n'))))
  assert.deepEqual([...found], [['a.png', '../wood/a.png'], ['b.png', 'tex/b.png']])
  assert.equal(fbxPaths(exact(join(ascii('RelativeFilenameS'), [255, 255, 255, 255]))).size, 0)
})

// ── glTF ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('glTF: endless trees and impossible counts are refused', () => {
  checkGltf({ nodes: [{ children: [1, 2] }, {}, { children: [3] }, {}] })
  assert.throws(() => checkGltf({ nodes: [{ children: [1] }, { children: [0] }] }), /damaged/)
  assert.throws(() => checkGltf({ nodes: [{ children: [7] }] }), /damaged/)
  // Every node twice under the one before: 2^40 of them.
  assert.throws(() => checkGltf({ nodes: Array.from({ length: 41 }, (_, i) => (i < 40 ? { children: [i + 1, i + 1] } : {})) }), /too large/)
  assert.throws(() => checkGltf({ accessors: [{ count: 4e9, type: 'VEC3' }] }), /too large/)
  assert.throws(() => checkGltf({ bufferViews: [{ extensions: { EXT_meshopt_compression: { count: 1e9, byteStride: 16 } } }] }), /too large/)
  checkGltf({ nodes: 'what', meshes: [null], accessors: 5 })
  // Deeper than the stack would go.
  checkGltf({ nodes: Array.from({ length: 200_000 }, (_, i) => (i < 199_999 ? { children: [i + 1] } : {})) })
})

test('glTF: a .glb is put back together after its JSON changed', () => {
  const file = { json: { asset: { version: '2.0' }, buffers: [{ byteLength: 3 }] }, bin: Uint8Array.of(1, 2, 3) }
  const again = readGltf(writeGlb(file))
  assert.deepEqual(again.json, file.json)
  assert.deepEqual([...again.bin!.subarray(0, 3)], [1, 2, 3])
  assert.throws(() => readGltf(exact(ascii('not json at all, no'))), /damaged/)
})

// ── Out of the worker ────────────────────────────────────────────────────────────────────────────────────────────────

test('a model survives packing: skeleton, morphs, shared geometry, materials, wanted pictures, clips', () => {
  const root = new Group()
  root.rotation.x = -Math.PI / 2
  const geometry = new BoxGeometry(1, 2, 3)
  const count = geometry.getAttribute('position').count
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(count * 4), 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4))
  const morph = new Float32BufferAttribute(new Float32Array(count * 3).fill(1), 3)
  morph.name = 'smile'
  geometry.morphAttributes.position = [morph]
  geometry.morphTargetsRelative = true
  const picture = new Texture({ ref: 'wood.png' } as never)
  picture.repeat.set(2, 3)
  const materials = [new MeshPhongMaterial({ color: 0x123456, map: picture }), new MeshPhongMaterial({ normalMap: picture, transparent: true, opacity: 0.5 })]
  const skinned = new SkinnedMesh(geometry, materials)
  const hip = new Bone(), knee = new Bone()
  hip.name = 'hip'; knee.name = 'knee'
  hip.position.y = 1; knee.position.y = 1
  hip.add(knee)
  root.add(hip, skinned, new Mesh(geometry, materials[0]))
  root.updateMatrixWorld(true)
  skinned.bind(new Skeleton([hip, knee]))
  skinned.morphTargetInfluences![0] = 0.25
  skinned.userData.callback = () => {} // could not be sent
  knee.position.y = 2 // posed after it was bound
  prepare(root)
  root.updateMatrixWorld(true)
  const p = new Vector3()
  const before = Array.from({ length: count }, (_, i) => skinned.getVertexPosition(i, p).toArray())
  const clips = [new AnimationClip('walk', 1, [new QuaternionKeyframeTrack('hip.quaternion', [0, 1], [0, 0, 0, 1, 0, 1, 0, 0]), new NumberKeyframeTrack('x.morphTargetInfluences[smile]', [0, 1], [0, 1])])]

  const { model, transfer } = packModel({ root, clips, blobs: new Map(), paths: new Map([['wood.png', 'tex/wood.png']]), missing: ['gone.mtl'] })
  assert.equal(new Set(transfer).size, transfer.length)
  assert.equal(model.geometries.length, 1)
  const back = unpackModel(structuredClone(model, { transfer }))

  assert.equal(geometry.getAttribute('position').array.length, 0, 'the vertices were handed over, not copied')
  back.root.updateMatrixWorld(true)
  const skin = back.root.children.find(c => (c as SkinnedMesh).isSkinnedMesh) as SkinnedMesh<typeof geometry, MeshPhongMaterial[]>
  const plain = back.root.children[2] as Mesh
  assert.equal(skin.geometry, plain.geometry)
  assert.equal(skin.material[0], plain.material)
  assert.equal(skin.material[0]!.color.getHex(), 0x123456)
  assert.equal(skin.material[1]!.opacity, 0.5)
  assert.deepEqual(skin.material[0]!.map!.source.data, { ref: 'wood.png' })
  assert.equal(skin.material[0]!.map!.source, skin.material[1]!.normalMap!.source)
  assert.deepEqual(skin.material[0]!.map!.repeat.toArray(), [2, 3])
  assert.equal(skin.geometry.groups.length, 6)
  assert.ok(skin.geometry.getAttribute('skinIndex').array instanceof Uint16Array)
  assert.equal(skin.morphTargetDictionary!.smile, 0)
  assert.equal(skin.morphTargetInfluences![0], 0.25)
  assert.equal(skin.skeleton.bones[1]!.name, 'knee')
  assert.ok(skin.geometry.boundingSphere!.radius > 1)
  for (let i = 0; i < count; i++) skin.getVertexPosition(i, p).toArray().forEach((v, k) => assert.ok(Math.abs(v - before[i]![k]!) < 1e-5))
  assert.deepEqual(back.clips[0]!.tracks.map(t => [t.name, t.ValueTypeName, [...t.values]]), [['hip.quaternion', 'quaternion', [0, 0, 0, 1, 0, 1, 0, 0]], ['x.morphTargetInfluences[smile]', 'number', [0, 1]]])
  assert.deepEqual([back.missing, back.paths.get('wood.png')], [['gone.mtl'], 'tex/wood.png'])
})

test('OBJ with its materials: read without a document, the pictures only named', async () => {
  const files: Record<string, string> = { 'my mats.mtl': 'newmtl a\nKd 1 0 0\nmap_Kd textures\\wood.png\n' }
  const obj = 'mtllib my mats.mtl\nmtllib gone.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl a\nf 1 2 3\n'
  const read = await parseModel('obj', 'x.obj', exact(ascii(obj)), async path => (files[path] ? new Blob([files[path]]) : null))
  const mesh = read.root.children[0] as Mesh<BoxGeometry, MeshPhongMaterial>
  assert.deepEqual(mesh.material.map!.source.data, { ref: 'textures\\wood.png' })
  assert.deepEqual(read.missing, ['gone.mtl'])
  assert.ok(mesh.geometry.getAttribute('normal'))
})

test('files that lie about their size end in an error', async () => {
  const stl = new Uint8Array(200)
  stl.set(u32(4e9, true), 80)
  const ply = ascii('ply\nformat binary_little_endian 1.0\nelement vertex 4000000000\nproperty float x\nproperty float y\nproperty float z\nend_header\nabcd')
  for (const [format, bytes] of [['stl', stl], ['ply', ply], ['vox', ply], ['fbx', ply]] as const) {
    await assert.rejects(parseModel(format, 'x', exact(bytes), async () => null), format)
  }
})

test('one broken vertex does not leave a model without a size', () => {
  const geometry = new BoxGeometry()
  ;(geometry.getAttribute('position') as BufferAttribute).setX(0, NaN)
  const root = new Group().add(new Mesh(geometry))
  prepare(root)
  assert.ok(Number.isFinite(geometry.boundingSphere!.radius))
})

// ── Small things ─────────────────────────────────────────────────────────────────────────────────────────────────────

test('pictures inside a file are kept, and the browser gets its own function back', async () => {
  const own = URL.createObjectURL
  const blobs = new Map<string, Blob>()
  const url = collectBlobs(blobs, () => URL.createObjectURL(new Blob(['a'])))
  assert.equal(await blobs.get(url)!.text(), 'a')
  assert.throws(() => collectBlobs(blobs, () => { throw new Error('no') }))
  assert.equal(URL.createObjectURL, own)
  assert.equal(await dataUriBlob('data:text/plain;base64,aGk=')!.text(), 'hi')
  assert.equal(dataUriBlob('data:text/plain;base64,***'), null)
  assert.equal(dataUriBlob('https://example.com'), null)
})

test('the camera takes every point in, as close as it gets', () => {
  const camera = new PerspectiveCamera(30, 1.5)
  camera.updateProjectionMatrix()
  const points = Float32Array.from({ length: 300 }, (_, i) => Math.sin(i * 12.9898) * (i % 3 + 1))
  fit(camera, points, VIEW, 0.1)
  let most = 0
  for (let i = 0; i < 300; i += 3) {
    const p = new Vector3().fromArray(points, i).project(camera)
    most = Math.max(most, Math.abs(p.x), Math.abs(p.y))
  }
  assert.ok(most <= 0.8001 && most > 0.79, String(most))
  fit(camera, [], VIEW, 0.1)
  assert.ok(Number.isFinite(camera.position.length()))
})

test('the grid steps in ones, twos and fives', () => {
  assert.deepEqual([8, 16, 40, 80, 0.001].map(n => Number(gridStep(n).toPrecision(3))), [1, 2, 5, 10, 0.0001])
  assert.equal(gridStep(0), 1)
})

test('aborting rejects at once, and errors become sentences', async () => {
  const stop = new AbortController()
  const never = bounded(new Promise(() => {}), stop.signal)
  stop.abort()
  await assert.rejects(never, isAbort)
  await assert.rejects(bounded(new Promise(() => {}), undefined, 5), /too long/)
  assert.match(sentence(new Error('THREE.FBXLoader: FBX version not supported, FileVersion: 6100')), /too old/)
  assert.match(sentence(new RangeError('Invalid array length')), /too large/)
  assert.doesNotMatch(sentence(new TypeError('x is undefined')), /undefined/)
})

test("Basis' transcoder does without `new Function`, which Mango Cloud's page forbids", () => {
  const js = readFileSync(new URL('../plugins/asset-browser/vendor/basis_transcoder.js', import.meta.url), 'utf8')
  assert.match(js, /newFunc\(Function,/)
  assert.doesNotMatch(withoutEval(js), /newFunc\(Function,/)
})

test('XML for the worker: what the Collada and 3MF loaders ask of a document', () => {
  const xml = parseXml('<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x "y">]><m:a k="1 &gt; 0" m:p=\'2\'><!-- <no> --><b id="q"><c>1 &amp; 2 &x;</c>\n<c/><![CDATA[<raw>]]></b><c>last</c></m:a>')
  const root = xml.documentElement!
  assert.deepEqual([root.nodeName, root.getAttribute('k'), root.getAttributeNS('any', 'p'), root.getAttribute('none')], ['m:a', '1 > 0', '2', null])
  assert.deepEqual(xml.getElementsByTagName('c').map(e => e.textContent), ['1 & 2 &x;', '', 'last'])
  assert.equal(xml.querySelectorAll('b c').length, 2)
  assert.equal(xml.querySelector('[id="q"]')!.children.length, 2)
  assert.equal(root.children[0]!.textContent, '1 & 2 &x;<raw>')
  for (const bad of ['', '<a>', '<a></b>', 'words', '<a><!--</a>']) assert.throws(() => parseXml(bad), bad)
})
