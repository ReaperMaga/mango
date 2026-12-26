import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { createServerClient } from '@/remote/mangoServer'

/**
 * This phone's side against a real Mango Server on this computer. Skipped unless `MANGO_SERVER` names the program:
 *
 *   (cd ../server && cargo build) && MANGO_SERVER=../server/target/debug/mango-server npx vitest run src/state/serverLive.test.ts
 */
const BIN = process.env.MANGO_SERVER && resolve(process.env.MANGO_SERVER)
const keys = vi.hoisted(() => new Set<string>())
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }))
vi.mock('@/ssh', () => ({ ssh: {
  real: true,
  async generateKey(id: string, comment: string) {
    keys.add(id)
    // SPKI ends with the 32 bytes of the key.
    const raw = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)
    return `ssh-ed25519 ${Buffer.concat([Buffer.from([0, 0, 0, 11]), Buffer.from('ssh-ed25519'), Buffer.from([0, 0, 0, 32]), raw]).toString('base64')} ${comment}`
  },
  async deleteKey(id: string) { keys.delete(id) },
} }))
vi.mock('@/remote', () => ({ backend: { real: true, reset: async () => {}, setEnvLookup() {}, watchConnections() {} } }))

let url = ''
let dir = ''
let server: ChildProcess | null = null
let cookie = ''
const env = () => ({ PATH: process.env.PATH, HOME: dir }) as unknown as NodeJS.ProcessEnv

/** What the person does in the dashboard. */
async function dashboard(method: string, path: string, body?: unknown) {
  const r = await fetch(url + path, { method, headers: { origin: url, cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const set = r.headers.getSetCookie().map(c => c.split(';')[0]!).filter(c => !c.endsWith('='))
  if (set.length) cookie = set.join('; ')
  expect(r.status, `${method} ${path}`).toBeLessThan(300)
  return r.json()
}

beforeAll(async () => {
  if (!BIN) return
  const port = await new Promise<number>((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => done(port)) }) })
  url = `http://127.0.0.1:${port}`
  dir = mkdtempSync(join(tmpdir(), 'mango-phone-'))
  server = spawn(BIN, ['serve', '--data-dir', dir, '--public-url', url, '--listen', `127.0.0.1:${port}`, '--no-update-check'], { env: env(), stdio: 'ignore' })
  await vi.waitFor(async () => { expect((await fetch(`${url}/api/state`)).ok).toBe(true) }, 10_000)
})
afterAll(async () => {
  if (server && server.exitCode === null) await new Promise((done) => { server!.once('exit', done); server!.kill() })
  if (dir) rmSync(dir, { recursive: true, force: true })
})

it.runIf(BIN)('signs in, lists, is refused what is not there, notices a revoke and signs itself out', async () => {
  const { createServerStore } = await import('./server')
  const use = createServerStore({ client: createServerClient(fetch), loopback: true, deviceName: () => 'Test phone' })
  const st = () => use.getState()
  await expect(st().connect(url)).rejects.toThrow('not set up yet')
  const code = execFileSync(BIN!, ['setup-code', '--data-dir', dir], { env: env() }).toString().match(/[A-Z0-9]{4}(?:-[A-Z0-9]{4})+/)![0]
  await dashboard('POST', '/api/setup', { code, handle: 'maria', name: 'Maria', password: 'long enough words' })

  const signIn = async (allow: boolean) => {
    await st().connect(url)
    const { userCode } = st().waiting!
    expect(await dashboard('GET', `/api/device/requests/${userCode}`)).toMatchObject({ kind: 'phone', name: 'Test phone', userCode })
    await dashboard('POST', `/api/device/requests/${userCode}`, { allow })
    st().resume()
  }
  await signIn(false)
  await vi.waitFor(() => expect(st().ended).toBe('denied'), 10_000)
  expect(keys.size).toBe(0)

  await signIn(true)
  await vi.waitFor(() => expect(st().seen).not.toBeNull(), 10_000)
  expect(st()).toMatchObject({ account: { url, me: { handle: 'maria', role: 'owner' }, signedOut: false }, seen: { envs: [], lore: null } })
  expect(keys).toEqual(new Set([st().account!.keyId]))
  const devices = await dashboard('GET', '/api/devices') as Array<{ id: string; kind: string }>
  expect(devices.map(d => d.kind)).toEqual(['phone'])

  // Access to a machine the server does not have: this phone's own client is refused, and stays signed in.
  const { secrets } = await import('./secrets')
  const { token } = JSON.parse((await secrets.get('account'))!) as { token: string }
  await expect(createServerClient(fetch).access({ url, token }, 'no-such-machine')).rejects.toThrow('There is no such environment on this server.')
  await expect(st().take('no-such-machine')).rejects.toThrow('no longer on Mango Server')

  // Revoked in the dashboard.
  await dashboard('DELETE', `/api/devices/${devices[0]!.id}`)
  await st().look()
  expect(st()).toMatchObject({ account: { signedOut: true }, seen: null })

  // Connected again, and signed out from the phone.
  await signIn(true)
  await vi.waitFor(() => expect(st().account?.signedOut).toBe(false), 10_000)
  await vi.waitFor(() => expect(st().seen).not.toBeNull(), 10_000)
  await st().disconnect()
  expect(st().account).toBeNull()
  expect(keys.size).toBe(0)
  expect(await dashboard('GET', '/api/devices')).toEqual([])
}, 60_000)
