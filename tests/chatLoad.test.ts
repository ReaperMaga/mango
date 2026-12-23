/**
 * Reading the chat history in batches: small reads, the open chats first, nothing lost or read twice. Plain Node:
 *
 *   node --test tests/chatLoad.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Thread } from '../app/types/chat.ts'
import { BATCH_BYTES, createChatLoad, planBatches, withDescendants } from '../app/utils/chatLoad.ts'

const chat = (id: string, parentId: string | null = null, more = {}) =>
  ({ id, projectPath: '/p', parentId, status: 'working', messages: [], ...more }) as unknown as Thread

/** A history on a pretend disk, noting what was asked for. */
function disk(chats: Thread[], fail: (ids: string[]) => boolean = () => false) {
  const rows = new Map(chats.map(t => [t.id, JSON.stringify(t)]))
  const reads: string[][] = []
  return {
    rows, reads,
    entries: [...rows].map(([id, json]) => ({ id, size: json.length })),
    read: async (ids: string[]) => {
      reads.push(ids)
      if (fail(ids)) throw new Error('disk')
      return ids.flatMap(id => rows.get(id) ?? [])
    },
  }
}
const same = (t: Thread) => t

test('batches stay under the limit, keep the order and leave nothing out', () => {
  const entries = [3, 3, 5, 12, 1, 1, 9].map((size, i) => ({ id: `c${i}`, size }))
  assert.deepEqual(planBatches(entries, 10), [['c0', 'c1'], ['c2'], ['c3'], ['c4', 'c5'], ['c6']])
  assert.deepEqual(planBatches([], 10), [])
  assert.deepEqual(planBatches([{ id: 'x', size: 0 }], 10), [['x']])
})

test('a history past what one string can hold is read in small parts', () => {
  const entries = Array.from({ length: 2000 }, (_, i) => ({ id: `c${i}`, size: 400_000 }))
  const size = new Map(entries.map(e => [e.id, e.size]))
  const batches = planBatches(entries)
  assert.equal(batches.flat().length, 2000)
  for (const b of batches) assert.ok(b.reduce((n, id) => n + size.get(id)!, 0) <= BATCH_BYTES)
})

test('the open chats come first, with the chats they are under; the rest reads each other one once', async () => {
  const d = disk([chat('a'), chat('b', 'a'), chat('c', 'b'), chat('d'), chat('e')])
  const load = createChatLoad(d.entries, d.read, same)
  assert.deepEqual((await load.first(['c', 'c', 'gone'])).map(r => r.t.id), ['c', 'b', 'a'])
  assert.deepEqual((await load.rest()).map(r => r.t.id), ['d', 'e'])
  assert.deepEqual(d.reads.flat().sort(), ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(await load.rest(), [])
  assert.deepEqual(load.lineage().map(t => t.id).sort(), ['a', 'b', 'c', 'd', 'e'])
})

test('chats go back into the order they are saved in, ones made meanwhile last', async () => {
  const load = createChatLoad(disk([chat('a'), chat('b'), chat('c')]).entries, async () => [], same)
  assert.deepEqual(load.order(['new1', 'c', 'new2', 'a', 'b'].map(id => ({ id }))).map(t => t.id), ['a', 'b', 'c', 'new1', 'new2'])
})

test('chats loading changed are marked, and damaged ones are skipped without taking others along', async () => {
  const d = disk([chat('ok'), chat('cut', null, { status: 'running' }), chat('odd')])
  d.rows.set('odd', '{"id":"odd","messages":[{}]}')
  d.rows.set('ok', JSON.stringify(chat('ok')))
  const load = createChatLoad([...d.entries, { id: 'broken', size: 1 }], async ids => [...await d.read(ids), '{nope'], (t) => {
    for (const m of t.messages) m.parts.map(x => x)
    return { ...t, status: t.status === 'running' ? 'working' : t.status }
  })
  assert.deepEqual((await load.rest()).map(r => [r.t.id, r.changed]), [['ok', false], ['cut', true]])
  assert.equal(load.failed(), 0)
})

test('a read that fails is tried chat by chat: only the unreadable one is missing, and counted', async () => {
  const d = disk([chat('a'), chat('bad'), chat('c')], ids => ids.includes('bad'))
  const load = createChatLoad(d.entries, d.read, same)
  assert.deepEqual((await load.rest()).map(r => r.t.id), ['a', 'c'])
  assert.equal(load.failed(), 1)
})

test('what is under a deleted chat is found however deep, and a loop does not hang', () => {
  const all = [chat('a'), chat('b', 'a'), chat('c', 'b'), chat('d'), chat('x', 'y'), chat('y', 'x')]
  assert.deepEqual([...withDescendants(all, ['a'])].sort(), ['a', 'b', 'c'])
  assert.deepEqual([...withDescendants(all, [])], [])
  assert.deepEqual([...withDescendants(all, ['d'])], ['d'])
})
