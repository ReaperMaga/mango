import { describe, expect, it, vi } from 'vitest'
import { allowPage, createServerClient, serverAddress, SignedOut } from './mangoCloud'

const AT = 'https://mango.example.com'
const ME = { id: 'per_1', handle: 'maria', name: 'Maria', role: 'admin' }
const STATE = { version: '0.63.0', publicUrl: AT, needsSetup: false, me: null, github: false }

/** Answers by path; every request is kept. */
function server(answers: Record<string, [number, unknown] | (() => [number, unknown])>, url?: string) {
  const asked: Array<{ path: string; init: RequestInit }> = []
  const send = vi.fn(async (input: unknown, init: RequestInit = {}) => {
    const path = String(input).slice(AT.length)
    asked.push({ path, init })
    const a = answers[path] ?? [404, null]
    const [status, body] = typeof a === 'function' ? a() : a
    return { status, url: url ?? String(input), text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) }
  })
  return { asked, client: createServerClient(send as unknown as typeof fetch) }
}

describe('the address of a Mango Cloud', () => {
  it('is cleaned up from what a person types or copies', () => {
    expect(serverAddress(' Mango.Example.com ')).toBe(AT)
    expect(serverAddress('https://mango.example.com:443/devices?all=1#x')).toBe(AT)
    expect(serverAddress('https://mango.example.com:8443/')).toBe(`${AT}:8443`)
    expect(serverAddress('[2001:db8::1]:8443')).toBe('https://[2001:db8::1]:8443')
  })
  it('is https, but for this device itself in development', () => {
    expect(() => serverAddress('http://mango.example.com')).toThrow(/needs https/)
    expect(() => serverAddress('http://mango.example.com', true)).toThrow(/needs https/)
    expect(() => serverAddress('http://localhost:8480')).toThrow(/needs https/)
    expect(() => serverAddress('http://localhost.evil.example', true)).toThrow(/needs https/)
    expect(serverAddress('http://127.0.0.1:8480', true)).toBe('http://127.0.0.1:8480')
  })
  it('is nothing else', () => {
    for (const bad of ['', 'ftp://x.example', 'https://user:pass@mango.example.com', 'mango example.com', 'https://', 'x.example:99999', 'javascript:alert(1)', '-x.example']) {
      expect(() => serverAddress(bad), bad).toThrow(/not an address/)
    }
  })
})

describe('asking a Mango Cloud', () => {
  it('sends the token only with what needs it, refuses redirects and sends no cookies', async () => {
    const { client, asked } = server({
      '/api/state': [200, { ...STATE, me: ME }], '/api/sync/envs?since=0': [200, { rev: 1, envs: [] }], '/api/lore': [200, { state: 'running', url: 'lores://mango.example.com:41337' }],
      '/api/device/start': [200, { deviceCode: 'd', userCode: 'ABCD-EFGH', expiresIn: 600, interval: 5 }],
    })
    await client.start(AT, 'Pixel', 'ssh-ed25519 AAAA')
    expect(JSON.stringify(asked[0]!.init.headers)).not.toContain('uthorization')
    expect(await client.look({ url: AT, token: 'mgs_secret' })).toMatchObject({ me: ME, envs: [], lore: 'lores://mango.example.com:41337' })
    for (const { init } of asked) expect(init).toMatchObject({ redirect: 'error', credentials: 'omit' })
    for (const { init, path } of asked.slice(1)) {
      expect(init.headers).toMatchObject({ authorization: 'Bearer mgs_secret' })
      expect(path).not.toContain('mgs_')
    }
  })
  it('refuses an answer that came from elsewhere, and says nothing of the token in an error', async () => {
    const moved = server({ '/api/state': [200, { ...STATE, me: ME }] }, 'https://evil.example/api/state')
    await expect(moved.client.look({ url: AT, token: 'mgs_secret' })).rejects.toThrow('Could not reach mango.example.com.')
    const broken = createServerClient((async () => { throw new Error('failed with Bearer mgs_secret') }) as typeof fetch)
    const e = await broken.look({ url: AT, token: 'mgs_secret' }).catch(x => x as Error)
    expect(`${(e as Error).message} ${(e as Error).stack}`).not.toContain('mgs_secret')
  })
  it('tells a Mango Cloud from anything else, and from one at another address', async () => {
    await expect(server({ '/api/state': [200, STATE] }).client.check(AT)).resolves.toBeUndefined()
    await expect(server({ '/api/state': [200, '<html>'] }).client.check(AT)).rejects.toThrow('mango.example.com is not a Mango Cloud.')
    await expect(server({ '/api/state': [404, 'nope'] }).client.check(AT)).rejects.toThrow('is not a Mango Cloud')
    await expect(server({ '/api/state': [502, 'bad gateway'] }).client.check(AT)).rejects.toThrow('answered with an error (502)')
    await expect(server({ '/api/state': [200, { ...STATE, needsSetup: true }] }).client.check(AT)).rejects.toThrow('not set up yet')
    await expect(server({ '/api/state': [200, { ...STATE, publicUrl: 'https://other.example' }] }).client.check(AT)).rejects.toThrow('reached at https://other.example.')
  })
  it('knows when it is signed out', async () => {
    await expect(server({ '/api/state': [200, STATE] }).client.look({ url: AT, token: 't' })).rejects.toBeInstanceOf(SignedOut)
    await expect(server({ '/api/x': [200, 1], '/api/sync/envs/e/access': [401, { error: { code: 'unauthorized', message: 'x' } }] }).client.access({ url: AT, token: 't' }, 'e')).rejects.toBeInstanceOf(SignedOut)
    // Signed out there already is as good as leaving.
    expect(await server({ '/api/devices/d': [401, null] }).client.leave({ url: AT, token: 't' }, 'd')).toEqual([])
    expect(await server({ '/api/devices/d': [404, { error: { message: 'gone' } }] }).client.leave({ url: AT, token: 't' }, 'd')).toEqual([])
    await expect(server({ '/api/devices/d': [500, null] }).client.leave({ url: AT, token: 't' }, 'd')).rejects.toThrow('(500)')
  })
  it('reads the list for a member too, and none from an older server that refuses it', async () => {
    const lore = [200, { state: 'stopped', url: 'lores://x' }] as [number, unknown]
    const member = { ...STATE, me: { ...ME, role: 'member' } }
    const given = { id: 'e', rev: 1, updatedAt: 0, updatedBy: 'ada', data: { kind: 'incus', name: 'forge', ssh: 'ops@forge.dev' }, access: { owner: { handle: 'ada', name: 'Ada' }, people: [] } }
    const list = [200, { rev: 1, envs: [given] }] as [number, unknown]
    expect(await server({ '/api/state': [200, member], '/api/lore': lore, '/api/sync/envs?since=0': list }).client.look({ url: AT, token: 't' }))
      .toMatchObject({ lore: null, envs: [{ id: 'e', access: { owner: { name: 'Ada' } } }] })
    const refused = server({ '/api/state': [200, member], '/api/lore': lore, '/api/sync/envs?since=0': [403, { error: { message: 'no' } }] })
    expect(await refused.client.look({ url: AT, token: 't' })).toMatchObject({ envs: null })
    // An unknown role may do the least.
    expect(await server({ '/api/state': [200, { ...STATE, me: { ...ME, role: 'root' } }], '/api/lore': lore, '/api/sync/envs?since=0': list }).client.look({ url: AT, token: 't' })).toMatchObject({ me: { role: 'member' } })
  })
  it('opens only its own page', () => {
    expect(allowPage(AT, 'ABCD-EFGH')).toBe(`${AT}/device?code=ABCD-EFGH`)
  })
})
