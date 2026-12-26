/**
 * The planner's connection to a server: by an address and a token typed in, or through Mango Server. Plain Node:
 *
 *   node --test tests/plannerConnection.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createConnection } from '../plugins/planner/src/data/connection.ts'
import type { RoutedSource } from '../plugins/planner/src/data/routed.ts'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function setUp(good: string) {
  const kept = new Map<string, unknown>()
  const storage = { get: (k: string) => kept.get(k), set: (k: string, v: unknown) => { kept.set(k, v) }, delete: (k: string) => { kept.delete(k) }, keys: () => [...kept.keys()] }
  const before = globalThis.fetch
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    const token = new Headers(init?.headers).get('Authorization')
    return token === `Bearer ${good}` ? json(200, { server: 'planner', protocol: 1, space: { id: 's', name: 'Fruit' }, role: 'write', seq: 0 }) : json(401, { error: { code: 'unauthorized', message: 'no' } })
  }) as typeof fetch
  const routed = { setServer(r: { dispose?: () => void } | null) { r?.dispose?.() } } as unknown as RoutedSource
  let access: () => Promise<{ url: string; token: string }> = async () => ({ url: 'https://m.dev/planner', token: good })
  let current: object | null = { url: 'https://m.dev', host: 'm.dev', person: { id: 'p', handle: 'ada', name: 'Ada' } }
  const host = { storage, log: { info() {}, warn() {}, error() {} }, server: { current: () => current, plannerAccess: () => access(), registerService: () => ({ dispose() {} }) } }
  const make = () => createConnection(host as unknown as Parameters<typeof createConnection>[0], routed)
  return { kept, make, access: (f: typeof access) => { access = f }, current: (c: object | null) => { current = c }, done: () => { globalThis.fetch = before } }
}

test('through Mango Server: nothing is pasted, and it is known where the token came from', async () => {
  const t = setUp('pls_one')
  try {
    const c = t.make()
    assert.equal(await c.connectMango(), null)
    assert.deepEqual([c.url.value, c.viaMango.value], ['https://m.dev/planner', true])
    const again = t.make()
    assert.deepEqual([again.url.value, again.viaMango.value], ['https://m.dev/planner', true], 'after a restart too')
    t.access(async () => { throw new Error('m.dev did not answer in time.') })
    assert.equal(await again.connectMango(), 'm.dev did not answer in time.')
    assert.equal(again.url.value, 'https://m.dev/planner', 'what there was stays')
    again.disconnect()
    assert.deepEqual([again.url.value, again.viaMango.value, t.kept.has('server')], [null, false, false])
    t.current(null)
    assert.match((await again.connectMango())!, /Settings > Mango Server/)
  } finally { t.done() }
})

test('by hand, as before', async () => {
  const t = setUp('pls_hand')
  try {
    const c = t.make()
    assert.match((await c.connect('planner.dev', 'wrong'))!, /did not accept/)
    assert.equal(await c.connect('planner.dev', 'pls_hand'), null)
    assert.equal(c.viaMango.value, false)
    assert.ok(!JSON.stringify(t.kept.get('server')).includes('mango-server'))
  } finally { t.done() }
})
