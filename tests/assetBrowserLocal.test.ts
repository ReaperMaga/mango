/**
 * The Asset Browser's collections on this computer, over a stand-in for Mango's `assets_*` commands.
 *
 *   node --test tests/assetBrowserLocal.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LocalSource } from '../plugins/asset-browser/src/data/local.ts'
import { SourceError, type SourceEvent } from '../plugins/asset-browser/src/data/source.ts'
import { tick, until, upload } from './assetBrowserFakes.ts'

function setUp() {
  const files = new Map<string, { dir: boolean; size: number; modifiedMs: number; look?: unknown }>([
    ['Props', { dir: true, size: 0, modifiedMs: 1 }],
    ['Props/crate.png', { dir: false, size: 20 * 1024 * 1024, modifiedMs: 2, look: { info: { width: 8 }, thumb: true } }],
    ['Props/Deep', { dir: true, size: 0, modifiedMs: 1 }],
    ['Props/Deep/a.wav', { dir: false, size: 3, modifiedMs: 4 }],
  ])
  const calls: [string, any][] = []
  let progress: (p: unknown) => void = () => {}
  let held: ((e: Error) => void) | null = null
  const s = {
    files,
    calls,
    hold: false,
    /** What every command is refused with, as Tauri does it: a bare string. */
    refuse: null as string | null,
    progress: (p: unknown) => progress(p),
    async call(command: string, args: any): Promise<unknown> {
      calls.push([command, args])
      if (s.refuse) throw s.refuse
      switch (command) {
        case 'assets_folders': return [{ id: 'l1', name: 'Mine', dir: '/art', managed: false, missing: false }]
        case 'assets_list': return { files: [...files].map(([path, f]) => ({ path, look: null, ...f })), more: false }
        case 'assets_move':
          for (const { from, to } of args.moves) {
            if (files.has(to)) throw `exists: There is already a ${to}.`
            for (const [p, f] of [...files]) if (p === from || p.startsWith(`${from}/`)) { files.delete(p); files.set(to + p.slice(from.length), f) }
          }
          return null
        case 'assets_copy_in':
          progress({ jobId: args.jobId, done: 1, total: 3 })
          if (s.hold) await new Promise((_, no) => { held = no })
          if (files.has(args.path) && !args.replace) throw new Error(`exists: There is already a ${args.path}.`)
          files.set(args.path, { dir: false, size: 3, modifiedMs: 9 })
          return { path: args.path, dir: false, size: 3, modifiedMs: 9, look: null }
        case 'assets_cancel': held?.(new Error('Cancelled.')); return null
        case 'assets_read': return new ArrayBuffer(Math.max(0, Math.min(args.length, files.get(args.path)!.size - args.at)))
        case 'assets_thumbs': {
          const head = new TextEncoder().encode(JSON.stringify({ id: args.paths[0], version: 2, type: 'image/png', size: 2 }))
          const out = new Uint8Array(4 + head.length + 2)
          new DataView(out.buffer).setUint32(0, head.length)
          out.set(head, 4)
          return out.buffer
        }
        case 'assets_guids': return { [args.guids[0]]: ['Props/x.mat.meta'] }
        default: return null
      }
    },
    async on(_event: string, fn: (p: unknown) => void) { progress = fn; return { dispose() {} } },
  }
  const source = new LocalSource(s, { settleMs: 5 })
  const heard: SourceEvent[] = []
  source.listen(e => heard.push(e))
  return { s, source, heard }
}

test('a folder as a collection: paths are ids', async () => {
  const { source } = setUp()
  assert.equal((await source.collections())[0]!.files, null)
  const { entries } = await source.entries('l1')
  assert.deepEqual(entries.map(e => [e.id, e.parent, e.name, e.look]), [['Props', null, 'Props', 'none'], ['Props/crate.png', 'Props', 'crate.png', 'thumb'], ['Props/Deep', 'Props', 'Deep', 'none'], ['Props/Deep/a.wav', 'Props/Deep', 'a.wav', 'none']])
  assert.deepEqual([entries[3]!.version, entries[1]!.info], ['4-3', { width: 8 }])
  assert.deepEqual([(await source.collections())[0]!.files, (await source.collections())[0]!.access, await source.changes()], [2, 'manage', null])
})

test('renaming and moving answer with the new paths; a taken name is told apart', async () => {
  const { source, s, heard } = setUp()
  await source.entries('l1')
  const e = await source.rename('l1', 'Props', 'Things')
  assert.deepEqual([e.id, e.kind], ['Things', 'folder'])
  const [moved] = await source.move('l1', ['Things/Deep/a.wav', 'Things/Deep'], null)
  assert.deepEqual([moved!.id, moved!.parent], ['Deep', null], 'what is in a folder that moves goes with it')
  const wav = await source.rename('l1', 'Deep/a.wav', 'b.wav')
  assert.deepEqual([wav.version, wav.size], ['4-3', 3], 'still known by its new path')
  await assert.rejects(source.move('l1', ['Things/crate.png', 'x'], 'Things'), (e: SourceError) => e.kind === 'exists' && !e.message.startsWith('exists'))
  await until(() => heard.length)
  await tick(15)
  assert.deepEqual(heard, [{ type: 'entries', collection: 'l1' }], 'once, when it is quiet')
  await source.delete('l1', ['Things', 'Things/crate.png'])
  assert.deepEqual(s.calls.at(-1), ['assets_delete', { id: 'l1', paths: ['Things'] }])
})

test('adding copies from the disk, numbers a taken name, and can be cancelled', async () => {
  const { source, s } = setUp()
  const file = upload('crate.png', 'abc', { path: '/home/a/crate.png' })
  const seen: number[] = []
  const e = await source.upload('l1', 'Props', file, 'number', { progress: d => seen.push(d) })
  assert.deepEqual([e.id, e.parent, seen[0]], ['Props/crate (2).png', 'Props', 1])
  await assert.rejects(source.upload('l1', 'Props', file, 'refuse'), (e: SourceError) => e.kind === 'exists')
  await source.upload('l1', 'Props', file, 'replace')
  s.hold = true
  const abort = new AbortController()
  const going = source.upload('l1', null, file, 'number', { signal: abort.signal })
  await until(() => s.calls.at(-1)![1].path === 'crate.png')
  abort.abort()
  await assert.rejects(going, (e: SourceError) => e.kind === 'cancelled')
  assert.ok(!s.files.has('crate.png'))
})

test('bytes without a path are written in pieces, with what they are in front', async () => {
  const { source, s } = setUp()
  const got: { head: any; bytes: Uint8Array }[] = []
  const call = s.call
  let refuse = 0
  s.call = async (command: string, args: any) => {
    if (command !== 'assets_write') return call(command, args)
    const from = 4 + new DataView(args.buffer).getUint32(0)
    const head = JSON.parse(new TextDecoder().decode(args.subarray(4, from)))
    if (refuse-- > 0) throw new Error('exists: There is one.')
    got.push({ head, bytes: args.subarray(from) })
    return head.last ? { path: head.path, dir: false, size: head.at + args.length - from, modifiedMs: 5 } : null
  }
  const big = new Uint8Array(9 * 1024 * 1024).fill(7)
  refuse = 1
  const seen: number[] = []
  const e = await source.upload('l1', 'Props', upload('big.bin', big), 'number', { progress: d => seen.push(d) })
  assert.deepEqual([e.id, e.size, seen.length], ['Props/big (2).bin', big.length, 3])
  assert.deepEqual(got.map(g => [g.head.at / 1024 / 1024, g.bytes.length / 1024 / 1024, g.head.last, g.head.replace]), [[0, 4, false, false], [4, 4, false, false], [8, 1, true, false]])
  assert.equal(new Set(got.map(g => g.head.jobId)).size, 1)
  await source.upload('l1', null, upload('empty', ''), 'replace')
  assert.deepEqual([got.at(-1)!.bytes.length, got.at(-1)!.head.last, got.at(-1)!.head.replace], [0, true, true])
  await assert.rejects(source.upload('l1', null, { ...upload('short', 'abc'), size: 9 }, 'number'), (e: SourceError) => e.kind === 'invalid')
  assert.equal(s.calls.at(-1)![0], 'assets_cancel')
})

test('reading in pieces of 16 MiB, and thumbnails', async () => {
  const { source, s } = setUp()
  const { entries } = await source.entries('l1')
  const blob = await source.read('l1', entries[1]!)
  assert.deepEqual([blob.size, blob.type], [20 * 1024 * 1024, 'image/png'])
  assert.deepEqual(s.calls.filter(c => c[0] === 'assets_read').map(c => c[1].at), [0, 16 * 1024 * 1024])
  assert.deepEqual([...(await source.thumbs('l1', [entries[1]!])).keys()], ['Props/crate.png'])
  await source.look('l1', entries[1]!, { info: { width: 1 }, thumb: new Blob(['hi']) })
  assert.deepEqual([s.calls.at(-1)![1].thumb, s.calls.at(-1)![1].modifiedMs], ['aGk=', 2])
})

test('files by the ids in their .meta', async () => {
  const id = 'a'.repeat(32)
  const { s, source } = setUp()
  assert.deepEqual(await source.guids('l1', [id]), new Map([[id, ['Props/x.mat.meta']]]))
  assert.deepEqual(s.calls.at(-1), ['assets_guids', { id: 'l1', guids: [id] }])
  // A Mango that is older than the plugin has no such command.
  s.refuse = 'Command assets_guids not found'
  assert.deepEqual(await source.guids('l1', [id]), new Map())
  s.refuse = 'The folder is gone.'
  await assert.rejects(source.guids('l1', [id]), SourceError)
})

test('the window gets the focus back: only the watched collection is read again', async () => {
  const listeners = new Map<string, () => void>()
  const g = globalThis as { window?: unknown }
  g.window = { addEventListener: (n: string, f: () => void) => listeners.set(n, f), removeEventListener: (n: string) => listeners.delete(n) }
  try {
    const { source, heard } = setUp()
    source.watch('l1')
    listeners.get('focus')!()
    listeners.get('focus')!()
    await tick(20)
    assert.deepEqual(heard, [{ type: 'collections' }, { type: 'entries', collection: 'l1' }])
    source.dispose()
    assert.equal(listeners.size, 0)
  } finally {
    delete g.window
  }
})
