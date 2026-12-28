import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layoutOf } from '../plugins/asset-browser/src/shell/layout.ts'

const grid = (folders: number, files: number, width = 1000) => layoutOf({ folders, files, width, mode: 'grid', size: 'm' })

test('every entry is where `range` and `hits` look for it, and none overlap', () => {
  for (const [folders, files, width] of [[0, 1], [7, 2], [3, 5000], [12, 0]].flatMap(([a, b]) => [200, 694, 1126].map(w => [a!, b!, w]))) {
    const l = grid(folders!, files!, width)
    for (let i = 0; i < l.count; i += Math.max(1, Math.floor(l.count / 97))) {
      const r = l.rect(i)
      const [first, end] = l.range(r.y, r.y + r.h)
      assert.ok(first <= i && i < end, `${i} is in view at its own height`)
      assert.deepEqual(l.hits(r), [i])
      assert.ok(r.x + r.w <= width! && r.y + r.h <= l.height)
    }
  }
})

test('the slots are enough for whatever is in view, so no two tiles have the same one', () => {
  const l = grid(30, 5000)
  const { folders, files } = l.slots(700)
  for (let top = 0; top < l.height; top += 333) {
    const [first, end] = l.range(top, top + 700)
    const inFolders = Math.max(0, Math.min(end, 30) - first)
    assert.ok(inFolders <= folders && end - Math.max(first, 30) <= files)
  }
})

test('arrows go through folders and files as they stand', () => {
  const l = grid(3, 20)
  assert.equal(l.step(-1, 'ArrowDown', 700), 0)
  assert.equal(l.step(0, 'ArrowUp', 700), 0)
  assert.equal(l.step(0, 'ArrowDown', 700), 3, 'from the folders to the first file')
  assert.equal(l.step(3, 'ArrowUp', 700), 0)
  assert.equal(l.step(2, 'ArrowRight', 700), 3)
  assert.equal(l.step(5, 'End', 700), 22)
  const list = layoutOf({ folders: 1, files: 3, width: 500, mode: 'list', size: 'm' })
  assert.equal(list.step(1, 'ArrowRight', 700), 1)
  assert.equal(list.step(0, 'ArrowDown', 700), 1)
  assert.equal(grid(0, 0).step(-1, 'Home', 700), -1)
})

test('a tile has room for its two lines in every size of text', () => {
  const height = (scale?: number) => layoutOf({ folders: 0, files: 1, width: 600, mode: 'grid', size: 'm', scale }).rect(0).h
  const w = layoutOf({ folders: 0, files: 1, width: 600, mode: 'grid', size: 'm' }).rect(0).w
  // Around the picture 8 on each side, 6 under it, then a line of 20 and one of 16.
  assert.equal(height(), w + 6 + 36)
  for (const scale of [0.92, 1.08, 1.16]) assert.ok(height(scale) >= w + 6 + 36 * scale, String(scale))
})

test('folders get wider for a long name, up to a point, and stay one line high', () => {
  const at = (folderWidth: number, width = 5000) => layoutOf({ folders: 9, files: 0, width, mode: 'grid', size: 'm', folderWidth }).rect(0)
  assert.ok(at(0).w < at(260).w && at(260).w >= 260 && at(900).w < 400)
  assert.equal(at(900).h, at(0).h)
  assert.ok(at(900, 250).w <= 250, 'never wider than the tab')
})
