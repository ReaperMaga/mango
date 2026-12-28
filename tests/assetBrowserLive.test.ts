/**
 * The Asset Browser's own client and store against a real Mango Cloud: two computers share a collection, a third person looks on.
 * Skipped unless `MANGO_CLOUD` names the program:
 *
 *   (cd server && cargo build)
 *   MANGO_CLOUD=server/target/debug/mango-cloud node --test tests/assetBrowserLive.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { CloudSource } from '../plugins/asset-browser/src/data/cloud.ts'
import type { SourceError } from '../plugins/asset-browser/src/data/source.ts'
import { createCollections } from '../plugins/asset-browser/src/store/collections.ts'
import { createUploads } from '../plugins/asset-browser/src/store/uploads.ts'
import { fakeHost, tick, until, upload } from './assetBrowserFakes.ts'

const BIN = process.env.MANGO_CLOUD && resolve(process.env.MANGO_CLOUD)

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

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('a team shares a collection on Mango Cloud', { skip: !BIN && 'MANGO_CLOUD is not set' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mango-cloud-'))
  const port = await freePort()
  const url = `http://localhost:${port}`
  const server = spawn(BIN!, ['serve', '--data-dir', dir, '--public-url', url, '--listen', `127.0.0.1:${port}`, '--no-update-check'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  for (const out of [server.stdout, server.stderr]) out.on('data', d => { log += d })
  const sources: CloudSource[] = []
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
    if (i > 100 || server.exitCode !== null) throw new Error(`Mango Cloud did not start.\n${log}`)
    await new Promise(r => setTimeout(r, 50))
  }
  const code = execFileSync(BIN!, ['setup-code', '--data-dir', dir], { encoding: 'utf8' }).trim()
  const password = 'a long enough password'
  await ask('POST', '/api/setup', { code, handle: 'ana', name: 'Ana', password })

  /** A computer of whoever the cookie is of, allowed in the browser, and the Asset Browser on it. */
  async function computer(name: string) {
    const { deviceCode, userCode } = await ask('POST', '/api/device/start', { name, kind: 'desktop', publicKey: publicKey() })
    await ask('POST', `/api/device/requests/${userCode}`, { allow: true })
    const got = await ask('POST', '/api/device/poll', { deviceCode })
    const token = async () => await ask('POST', '/api/assets/token', undefined, got.token) as { url: string; token: string }
    let access = await token()
    assert.equal(access.url, `${url}/api/assets`)
    const source = new CloudSource({
      base: access.url,
      headers: () => ({ Authorization: `Bearer ${access.token}` }),
      renew: async () => { access = await token(); return true },
    }, { retryMs: 50, tries: 3 })
    sources.push(source)
    const host = fakeHost()
    const store = createCollections({ host, sources: [source], settleMs: 10 })
    t.after(() => store.dispose())
    await until(() => store.places.value[0]!.online && store.places.value[0]!.ready)
    return { source, store, host, id: got.deviceId as string, token, secret: () => access.token }
  }
  const a = await computer('Laptop')
  const { url: invite } = await ask('POST', '/api/invites', { label: 'Ben', role: 'member', expiresInDays: 7 })
  const ana = cookie
  cookie = ''
  await ask('POST', '/api/invites/accept', { token: invite.split('#')[1], handle: 'ben', name: 'Ben', password })
  const b = await computer('Tower')
  cookie = ana

  // Ana makes a collection; Ben sees it once he is let in.
  const made = await a.store.createCollection('cloud', { name: 'Game', description: 'Everything' })
  const key = `cloud:${made.id}`
  assert.deepEqual([made.access, made.description, b.store.collections.value.length], ['manage', 'Everything', 0])
  const { others } = await a.source.people.list(made.id)
  const ben = others.find(p => p.handle === 'ben')!
  await a.source.people.set(made.id, ben.id, 'view')
  await until(() => b.store.collections.value[0]?.access === 'view')
  await Promise.all([a.store.open(key), b.store.open(key)])
  const [here, there] = [a.store.contents.value!, b.store.contents.value!]

  // Files with folders, a small one and one in pieces (limits.small is 8 MiB).
  const uploads = createUploads({ ...a.store, tickMs: 10 })
  t.after(() => uploads.dispose())
  const large = randomBytes(17 * 1024 * 1024 + 5)
  assert.equal(await uploads.add(key, null, [
    upload('wood.png', PNG, { folder: 'Props/Crates' }), upload('crate2.glb', 'two', { folder: 'Props' }), upload('crate10.glb', large, { folder: 'Props' }),
  ], async () => null), 3)
  await until(() => !uploads.state.value.active, 30_000)
  assert.deepEqual(uploads.state.value.items.map(i => i.error), [null, null, null])
  await until(() => there.tally(null).files === 3)
  const props = there.named(null, 'props')!
  assert.deepEqual(there.children(props.id).map(e => [e.name, e.by]), [['Crates', 'Ana'], ['crate2.glb', 'Ana'], ['crate10.glb', 'Ana']])
  const [big] = there.search('crate10')
  assert.ok(large.equals(Buffer.from(await (await b.source.read(made.id, big!)).arrayBuffer())))

  // Names: numbered, refused, replaced with the versions kept.
  const again = await a.source.upload(made.id, props.id, upload('crate2.glb', 'other'), 'number')
  assert.equal(again.name, 'crate2 (2).glb')
  await assert.rejects(a.source.upload(made.id, props.id, upload('CRATE2.glb', 'x'), 'refuse'), (e: SourceError) => e.kind === 'exists')
  const replaced = await a.source.upload(made.id, props.id, upload('crate2.glb', 'three'), 'replace')
  const versions = await a.source.history.list(made.id, replaced.id)
  assert.deepEqual([versions.length, versions[0]!.current, versions[0]!.by, replaced.versions], [2, true, 'Ana', 2])
  assert.equal(await (await a.source.read(made.id, replaced, { version: versions[1]!.id })).text(), 'two')
  assert.equal(await (await a.source.read(made.id, (await a.store.restoreVersion(key, replaced.id, versions[1]!.id))!)).text(), 'two')

  // An upload given up is gone from the server.
  const abort = new AbortController()
  await assert.rejects(a.source.upload(made.id, null, upload('no.bin', large), 'number', { signal: abort.signal, progress: (d) => { if (d) abort.abort() } }), (e: SourceError) => e.kind === 'cancelled')

  // A thumbnail Ana made is Ben's too.
  const wood = here.search('wood')[0]!
  assert.equal(wood.look, 'none')
  await a.source.look(made.id, wood, { info: { width: 1, height: 1 }, thumb: new Blob([PNG], { type: 'image/png' }) })
  await until(() => there.entry(wood.id)!.look === 'thumb')
  assert.deepEqual(there.entry(wood.id)!.info, { width: 1, height: 1 })
  const thumbs = await b.source.thumbs(made.id, [there.entry(wood.id)!, big!])
  assert.deepEqual([[...thumbs.keys()], thumbs.get(wood.id)!.size], [[wood.id], PNG.length])

  // Ben may only look: his rename is taken back.
  assert.equal(await b.store.rename(key, wood.id, 'mine.png'), null)
  assert.deepEqual([there.entry(wood.id)!.name, b.host.toasts.length], ['wood.png', 1])
  await a.source.people.set(made.id, ben.id, 'edit')
  await until(() => b.store.collection.value?.access === 'edit')
  assert.equal((await b.store.rename(key, wood.id, 'Oak.png'))!.name, 'Oak.png')
  await until(() => here.entry(wood.id)!.name === 'Oak.png')

  // A folder deleted with everything in it, for both, and brought back.
  assert.ok(await b.store.remove(key, [props.id]))
  await until(() => here.size === 0)
  assert.deepEqual((await a.source.bin.list(made.id)).map(d => [d.name, d.by]), [['Props', 'Ben']])
  b.host.toasts.at(-1)!.action!.run()
  await until(() => there.size === 6 && here.size === 6)
  const crates = here.named(props.id, 'Crates')!
  assert.ok(await a.store.move(key, [crates.id], null))
  await until(() => there.entry(crates.id)!.parent === null)
  assert.equal(await a.store.move(key, [props.id], null), true)
  assert.equal((await a.store.createFolder(key, crates.id, 'x/y'))!.name, 'y')

  // Ben finds what a prefab names by the id in its .meta.
  const id = 'ab'.repeat(16)
  const mat = await a.source.upload(made.id, crates.id, upload('Wood.mat', 'x'), 'number')
  const meta = await a.source.upload(made.id, crates.id, upload('Wood.mat.meta', `fileFormatVersion: 2\nguid: ${id}\n`), 'number')
  assert.deepEqual(await b.source.guids(made.id, [id, 'cd'.repeat(16)]), new Map([[id, [meta.id]]]))
  await until(() => there.ownerOf(meta.id)?.id === mat.id)

  // Another token takes this one's place: the source gets a new one by itself.
  await a.token()
  assert.equal((await a.source.collections()).length, 1)

  // Ben leaves the server: his computer hears nothing more.
  await ask('DELETE', `/api/people/${ben.id}`)
  await until(() => !b.store.places.value[0]!.online)
  await a.store.removeCollection(key)
  assert.deepEqual([a.store.collections.value, a.store.contents.value], [[], null])

  await tick(20)
  for (const secret of [password, a.secret(), 'mga_', 'mgs_']) assert.ok(!log.includes(secret), 'a secret is in the log')
})
