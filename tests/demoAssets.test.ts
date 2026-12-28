/**
 * The files the browser preview's asset collections are made of are what their names say. Plain Node:
 *
 *   node --test tests/demoAssets.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inflateSync } from 'node:zlib'
import { kitbash, png, pngSize, stressPicture, STRESS_BYTES } from '../app/utils/demoAssets.ts'

test('a PNG has the size said before it was made, and unpacks', () => {
  for (const [w, h, alpha] of [[3, 2, false], [200, 200, true], [64, 64, false]] as const) {
    const file = png(w, h, (x, y) => [x, y, 7, 9], alpha)
    assert.equal(file.length, pngSize(w, h, alpha))
    const view = new DataView(file.buffer)
    const raw = inflateSync(file.subarray(41, 41 + view.getUint32(33)))
    assert.equal(raw.length, h * (1 + w * (alpha ? 4 : 3)))
    assert.deepEqual([...raw.subarray(1, 4)], [0, 0, 7])
  }
  assert.equal(stressPicture(4321).length, STRESS_BYTES)
  assert.deepEqual(stressPicture(5), stressPicture(5))
})

test('the models hold together', () => {
  const files = kitbash()
  assert.ok(files.size >= 36)
  for (const [path, file] of files) {
    const view = new DataView(file.buffer, file.byteOffset)
    if (path.endsWith('.stl')) assert.equal(file.length, 84 + view.getUint32(80, true) * 50, path)
    if (!path.endsWith('.glb')) continue
    assert.equal(view.getUint32(8, true), file.length, path)
    const length = view.getUint32(12, true)
    const gltf = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + length)))
    assert.equal(view.getUint32(20 + length, true), gltf.buffers[0].byteLength, path)
    assert.equal(20 + length + 8 + gltf.buffers[0].byteLength, file.length, path)
    for (const v of gltf.bufferViews) assert.ok(v.byteOffset % 4 === 0 && v.byteOffset + v.byteLength <= gltf.buffers[0].byteLength, path)
  }
  const again = kitbash()
  for (const [path, file] of files) assert.deepEqual(again.get(path), file, path)
})
