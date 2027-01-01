import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sliceBeside, sliceMap } from '../app/utils/sliceMap.ts'

const slice = (id: string, ...after: string[]) => ({ id, after })
const plan = [
  slice('start'), slice('a', 'start'), slice('b', 'start'), slice('c', 'start'),
  slice('a2', 'a'), slice('b2', 'b'), slice('finish', 'a2', 'b2', 'c'),
]

function checkBoxes(map: ReturnType<typeof sliceMap>) {
  const { w, h, nodes, boxW, boxH } = map
  assert.ok(boxW >= 144 && boxH >= 58)
  for (const [i, node] of nodes.entries()) {
    assert.ok(node.x >= boxW / 2 && node.x <= w - boxW / 2)
    assert.ok(node.y >= boxH / 2 && node.y <= h - boxH / 2)
    for (const other of nodes.slice(i + 1)) {
      assert.ok(Math.abs(other.x - node.x) > boxW || Math.abs(other.y - node.y) > boxH)
    }
  }
}

test('the same fork and join turn upright in a narrow pane, keeping a clear lane for the long dependency', () => {
  for (const [w, h, vertical] of [[1020, 520, false], [480, 350, true]] as const) {
    const map = sliceMap(plan, w, h)
    assert.equal(map.vertical, vertical)
    assert.equal(map.w, w)
    assert.equal(map.h, h)
    checkBoxes(map)
    const at = (id: string) => map.nodes.find(n => n.id === id)!
    const cross = vertical ? 'x' : 'y'
    assert.equal(at('a')[cross], at('a2')[cross])
    assert.equal(at('b')[cross], at('b2')[cross])
    assert.equal(at('start')[cross], at('finish')[cross])
    assert.equal(at('start').entry, false)
    assert.equal(at('finish').exit, false)
    assert.equal(map.paths.length, 8)
    const wire = map.paths.find(p => p.from === 'c' && p.to === 'finish')!
    const channel = vertical
      ? [at('c').x, at('a2').y + map.boxH / 2]
      : [at('a2').x + map.boxW / 2, at('c').y]
    assert.ok(wire.d.includes('L' + channel.join(',')))
  }
})

test('links use ids even for forward references, input order and disconnected slices survive', () => {
  const items = [slice('last', 'middle'), slice('alone'), slice('first'), slice('middle', 'first')]
  const original = structuredClone(items)
  const map = sliceMap(items, 940, 400)
  const node = (id: string) => map.nodes.find(n => n.id === id)!
  assert.equal(map.paths.length, 2)
  assert.equal(node('alone').entry, false)
  assert.equal(node('alone').exit, false)
  assert.ok(node('first').x < node('middle').x && node('middle').x < node('last').x)
  assert.deepEqual(items, original)
  checkBoxes(map)
})

test('the arrows move in screen directions, and stop at the edge', () => {
  const wide = sliceMap(plan, 1000, 520)
  const narrow = sliceMap(plan, 480, 350)
  assert.equal(sliceBeside(wide, 'start', 'ArrowRight'), 'b')
  assert.equal(sliceBeside(wide, 'b', 'ArrowUp'), 'a')
  assert.equal(sliceBeside(wide, 'a', 'ArrowUp'), undefined)
  assert.equal(sliceBeside(narrow, 'start', 'ArrowDown'), 'b')
  assert.equal(sliceBeside(narrow, 'b', 'ArrowRight'), 'c')
  assert.equal(sliceBeside(narrow, 'finish', 'ArrowUp'), 'b2')
  assert.equal(sliceBeside(narrow, 'finish', 'ArrowDown'), undefined)
})

test('empty, single, independent, deep and broad plans retain every slice without shrinking labels to fit', () => {
  const many = Array.from({ length: 60 }, (_, i) => String(i))
  for (const items of [
    [], [slice('one')], many.map(id => slice(id)),
    many.map((id, i) => i ? slice(id, String(i - 1)) : slice(id)),
    many.map((id, i) => i ? slice(id, '0') : slice(id)),
    many.map((id, i) => slice(id, ...many.slice(0, i))),
  ]) {
    for (const [w, h] of [[960, 490], [315, 220]] as const) {
      const map = sliceMap(items, w, h)
      assert.deepEqual(map.nodes.map(s => s.id).sort(), items.map(s => s.id).sort())
      assert.equal(map.paths.length, items.reduce((n, item) => n + item.after.length, 0))
      if (items.length === 60) assert.ok(map.w > w || map.h > h)
      checkBoxes(map)
    }
  }
})
