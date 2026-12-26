/**
 * The planner's own client against a real Mango Server: set up, two computers signed in, a board they share, and one of them
 * revoked. Skipped unless `MANGO_SERVER` names the program:
 *
 *   (cd server && cargo build)
 *   MANGO_SERVER=server/target/debug/mango-server node --test tests/mangoServerLive.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { RemoteSource } from '../plugins/planner/src/data/remote.ts'
import type { SourceDoc, SourceOp } from '../plugins/planner/src/data/source.ts'

const BIN = process.env.MANGO_SERVER && resolve(process.env.MANGO_SERVER)

async function until(what: () => boolean, ms = 5000) {
  const end = Date.now() + ms
  while (!what()) {
    if (Date.now() > end) throw new Error('Waited too long')
    await new Promise(r => setTimeout(r, 10))
  }
}

const freePort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number }
    s.close(() => done(port))
  })
})

/** An `ssh-ed25519 AAAA…` line of a new key. */
function publicKey(): string {
  const raw = generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)
  const field = (b: Buffer) => Buffer.concat([Buffer.from([0, 0, 0, b.length]), b])
  return `ssh-ed25519 ${Buffer.concat([field(Buffer.from('ssh-ed25519')), field(raw)]).toString('base64')}`
}

test('two computers share boards through Mango Server', { skip: !BIN && 'MANGO_SERVER is not set' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mango-server-'))
  const port = await freePort()
  const url = `http://localhost:${port}`
  const server = spawn(BIN!, ['serve', '--data-dir', dir, '--public-url', url, '--listen', `127.0.0.1:${port}`, '--no-update-check'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  for (const out of [server.stdout, server.stderr]) out.on('data', d => { log += d })
  const sources: RemoteSource[] = []
  t.after(async () => {
    sources.forEach(s => s.dispose())
    if (server.exitCode === null) {
      server.kill()
      await new Promise(r => server.once('exit', r))
    }
    rmSync(dir, { recursive: true, force: true })
  })

  let cookie = ''
  async function ask(method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    else Object.assign(headers, { Origin: url, Cookie: cookie })
    const r = await fetch(url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    const set = r.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]!
    const answer = await r.json() as Record<string, any>
    assert.ok(r.ok, `${method} ${path}: ${r.status} ${JSON.stringify(answer)}`)
    return answer
  }

  for (let i = 0; !await fetch(`${url}/api/state`).then(r => r.ok, () => false); i++) {
    if (i > 100 || server.exitCode !== null) throw new Error(`Mango Server did not start.\n${log}`)
    await new Promise(r => setTimeout(r, 50))
  }
  const code = execFileSync(BIN!, ['setup-code', '--data-dir', dir], { encoding: 'utf8' }).trim()
  const password = 'a long enough password'
  await ask('POST', '/api/setup', { code, handle: 'ana', name: 'Ana', password })

  /** Sign a computer in as the desktop does, allowed in the browser. */
  async function signIn(name: string) {
    const { deviceCode, userCode } = await ask('POST', '/api/device/start', { name, kind: 'desktop', publicKey: publicKey() })
    await ask('POST', `/api/device/requests/${userCode}`, { allow: true })
    const got = await ask('POST', '/api/device/poll', { deviceCode })
    assert.equal(got.status, 'ok')
    const planner = await ask('POST', '/api/planner/token', undefined, got.token)
    assert.equal(planner.url, `${url}/planner`)
    const kept = new Map<string, unknown>()
    const storage = { get: <T>(k: string) => kept.get(k) as T | undefined, set: (k: string, v: unknown) => { kept.set(k, v) } }
    const source = new RemoteSource({ url: planner.url, token: planner.token }, { storage, log: { warn() {} } }, { retryMs: 50 })
    sources.push(source)
    const heard: SourceDoc[] = []
    source.subscribe((docs) => { heard.push(...docs) })
    await until(() => source.status().online)
    return { source, heard, id: got.deviceId as string, token: got.token as string }
  }
  const a = await signIn('Laptop')
  const b = await signIn('Tower')

  const board: SourceOp = { op: 'create', kind: 'collection', id: 'c1', collectionId: 'c1', data: { name: 'Shared', views: {} } }
  const item: SourceOp = { op: 'create', kind: 'item', id: 'i1', collectionId: 'c1', data: { title: 'Write it', values: {} } }
  await a.source.write([board, item], 'm1')
  await until(() => b.heard.some(d => d.id === 'i1'))
  assert.equal((await b.source.loadCollections())[0]!.data!.name, 'Shared')

  // Different fields of one item, at once: both changes stay.
  await Promise.all([
    a.source.write([{ op: 'patch', kind: 'item', id: 'i1', collectionId: 'c1', patch: [{ path: ['title'], value: 'Write the server' }] }], 'm2'),
    b.source.write([{ op: 'patch', kind: 'item', id: 'i1', collectionId: 'c1', patch: [{ path: ['values', 'p1'], value: 0.1 }] }], 'm3'),
  ])
  const [now] = await a.source.loadItems('c1')
  assert.deepEqual([now!.data!.title, now!.data!.values], ['Write the server', { p1: 0.1 }])
  await b.source.write([{ op: 'delete', kind: 'item', id: 'i1', collectionId: 'c1' }], 'm4')
  await until(() => a.heard.some(d => d.id === 'i1' && d.data === null))

  // The tower is revoked: its board goes quiet, the laptop's goes on.
  await ask('DELETE', `/api/devices/${b.id}`)
  await until(() => !b.source.status().online)
  await assert.rejects(b.source.loadCollections())
  assert.equal((await a.source.loadCollections()).length, 1)

  // No secret reached the log.
  for (const secret of [password, a.token, 'pls_', 'mgs_']) assert.ok(!log.includes(secret), 'a secret is in the log')
  server.kill('SIGTERM')
  assert.equal(await new Promise(r => server.once('exit', r)), 0, log)
})
