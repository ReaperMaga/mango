import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { SyncedEnv } from '~/types/mangoServer'
import { SignedOut, type Polled, type ServerClient } from '@/remote/mangoServer'

const HK = 'AAAAC3NzaC1lZDI1NTE5AAAAIAUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUF'
const h = vi.hoisted(() => ({ keys: new Set<string>(), reset: vi.fn(async () => {}) }))
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }))
vi.mock('@/ssh', () => ({ ssh: {
  real: true,
  generateKey: async (id: string) => { h.keys.add(id); return `ssh-ed25519 ${id}` },
  deleteKey: async (id: string) => { h.keys.delete(id) },
} }))
vi.mock('@/remote', () => ({ backend: { real: true, reset: h.reset, setEnvLookup() {}, watchConnections() {} } }))

const { createServerStore, isCutOff } = await import('./server')
const { useEnvs } = await import('./envs')
const { secrets } = await import('./secrets')

const URL_ = 'https://mango.example.com'
const ME = { id: 'per_1', handle: 'maria', name: 'Maria', role: 'admin' as const }
const LIST: SyncedEnv[] = [{ id: 'srv-1', rev: 1, updatedAt: 0, updatedBy: '', data: { kind: 'incus', name: 'forge', ssh: 'ops@forge.example.net', port: null, publicAddress: null, incusRemote: null, tailscaleTags: null, instance: null } }]
const OK: Polled = { status: 'ok', token: 'mgs_secret', deviceId: 'dev_1', me: ME }

type Mocked = { [K in keyof ServerClient]: Mock<ServerClient[K]> }
function make(over: Partial<Mocked> = {}) {
  const answers: Array<Polled | Error> = []
  const client: Mocked = {
    check: vi.fn(async () => {}),
    start: vi.fn(async () => ({ deviceCode: 'code_secret', userCode: 'ABCD-EFGH', expiresIn: 600, interval: 1 })),
    poll: vi.fn(async (): Promise<Polled> => { const a = answers.shift() ?? { status: 'pending' as const }; if (a instanceof Error) throw a; return a }),
    look: vi.fn(async () => ({ me: ME, version: '1', lore: null, envs: LIST })),
    access: vi.fn(async () => ({ user: 'ops', hostKeys: [`ssh-ed25519 ${HK}`] })),
    leave: vi.fn(async () => [] as string[]),
    ...over,
  }
  const store = () => createServerStore({ client, loopback: false, deviceName: () => 'Pixel' })
  return { client, answers, store, use: store() }
}
/** Connected, by the way a person takes. */
async function connected(m = make()) {
  await m.use.getState().connect('mango.example.com')
  m.answers.push(OK)
  m.use.getState().resume()
  await vi.waitFor(() => expect(m.use.getState().seen).not.toBeNull())
  return m
}

beforeEach(async () => {
  vi.spyOn(AsyncStorage, 'setItem').mockResolvedValue(undefined)
  h.keys.clear()
  await secrets.remove('account')
  await secrets.remove('waiting')
  useEnvs.setState({ envs: [], loaded: true })
})

describe('signing this phone in', () => {
  it('shows a code, and keeps token and codes out of what is drawn', async () => {
    const { use, client } = await connected()
    expect(client.start).toHaveBeenCalledWith(URL_, 'Pixel', expect.stringMatching(/^ssh-ed25519 /))
    const st = use.getState()
    expect(st).toMatchObject({ waiting: null, account: { url: URL_, me: ME, signedOut: false } })
    expect(JSON.stringify(st)).not.toMatch(/secret/)
    expect(h.keys).toEqual(new Set([st.account!.keyId]))
    expect(await secrets.get('waiting')).toBeNull()
  })
  it('goes on after the app was ended, and waits while it is in the background', async () => {
    const m = make()
    await m.use.getState().connect(URL_)
    m.use.getState().pause()
    const before = m.client.poll.mock.calls.length
    m.use.getState().resume()
    await vi.waitFor(() => expect(m.client.poll.mock.calls.length).toBe(before + 1))
    m.use.getState().pause()
    const again = m.store()
    m.answers.push(OK)
    await again.getState().load()
    await vi.waitFor(() => expect(again.getState().account?.me.handle).toBe('maria'))
    // The first one never asks once it is paused.
    expect(m.use.getState().account).toBeNull()
  })
  it('keeps asking while the server is out of reach', async () => {
    const m = make()
    await m.use.getState().connect(URL_)
    m.answers.push(new Error('Could not reach mango.example.com.'))
    m.use.getState().resume()
    await vi.waitFor(() => expect(m.use.getState().problem).toMatch(/Could not reach/))
    expect(m.use.getState().waiting).not.toBeNull()
    m.answers.push(OK)
    m.use.getState().resume()
    await vi.waitFor(() => expect(m.use.getState().account).not.toBeNull())
    expect(m.use.getState().problem).toBeNull()
  })
  it.each(['denied', 'expired'] as const)('says it was %s, and keeps no key', async (status) => {
    const m = make()
    await m.use.getState().connect(URL_)
    m.answers.push({ status })
    m.use.getState().resume()
    await vi.waitFor(() => expect(m.use.getState().ended).toBe(status))
    await vi.waitFor(() => expect(h.keys.size).toBe(0))
    expect(m.use.getState()).toMatchObject({ waiting: null, account: null })
    expect(await secrets.get('waiting')).toBeNull()
  })
  it('leaves nothing behind when cancelled, also when the server says yes just then', async () => {
    let say: (p: Polled) => void = () => {}
    const m = make({ poll: vi.fn(() => new Promise<Polled>((r) => { say = r })) })
    await m.use.getState().connect(URL_)
    m.use.getState().resume()
    await vi.waitFor(() => expect(m.client.poll).toHaveBeenCalled())
    await m.use.getState().cancel()
    say(OK)
    await vi.waitFor(() => expect(m.client.leave).toHaveBeenCalledWith({ url: URL_, token: 'mgs_secret' }, 'dev_1'))
    expect(m.use.getState().account).toBeNull()
    expect(h.keys.size).toBe(0)
  })
  it('is not signed in when the sign-in cannot be kept', async () => {
    const m = make()
    await m.use.getState().connect(URL_)
    const set = vi.spyOn(secrets, 'set').mockRejectedValue(new Error('Keychain is locked'))
    m.answers.push(OK)
    m.use.getState().resume()
    await vi.waitFor(() => expect(m.use.getState().problem).toBe('Could not keep the sign-in on this phone: Keychain is locked'))
    set.mockRestore()
    expect(m.client.leave).toHaveBeenCalled()
    expect(m.use.getState().account).toBeNull()
    expect(h.keys.size).toBe(0)
  })
  it('asks nobody before the address is right', async () => {
    const m = make({ check: vi.fn(async () => { throw new Error('x is not a Mango Server.') }) })
    await expect(m.use.getState().connect('http://mango.example.com')).rejects.toThrow(/https/)
    await expect(m.use.getState().connect(URL_)).rejects.toThrow(/not a Mango Server/)
    expect(m.client.start).not.toHaveBeenCalled()
    expect(h.keys.size).toBe(0)
  })
})

describe('connected', () => {
  it('takes an environment with its one key, which removing it leaves in place', async () => {
    const { use } = await connected()
    const env = await use.getState().take('srv-1')
    const { keyId } = use.getState().account!
    expect(env).toMatchObject({ id: 'srv-1', name: 'forge', server: { incusRemote: null }, endpoint: { user: 'ops', hostKey: HK, keyId }, fromServer: { envId: 'srv-1', url: URL_ } })
    // Again: the same entry, not a second one.
    await use.getState().take('srv-1')
    expect(useEnvs.getState().envs).toHaveLength(1)
    await useEnvs.getState().remove('srv-1')
    expect(h.keys).toEqual(new Set([keyId]))
  })
  it('adds nothing without a host key to pin', async () => {
    const { use } = await connected(make({ access: vi.fn(async () => ({ user: 'ops', hostKeys: [] })) }))
    await expect(use.getState().take('srv-1')).rejects.toThrow(/no Ed25519 host key/)
    expect(useEnvs.getState().envs).toEqual([])
    expect(use.getState().taking).toBeNull()
  })
  it('says when it was signed out elsewhere, over a restart too, and connects again with a new key', async () => {
    const m = await connected()
    const env = await m.use.getState().take('srv-1')
    const old = m.use.getState().account!.keyId
    m.client.look.mockRejectedValueOnce(new SignedOut())
    await m.use.getState().look()
    expect(m.use.getState()).toMatchObject({ account: { signedOut: true }, seen: null })
    expect(await secrets.get('account')).not.toContain('mgs_secret')
    await expect(m.use.getState().take('srv-1')).rejects.toBeInstanceOf(SignedOut)
    const later = m.store()
    await later.getState().load()
    expect(later.getState().account?.signedOut).toBe(true)
    await m.use.getState().connect(URL_)
    m.answers.push(OK)
    m.use.getState().resume()
    await vi.waitFor(() => expect(m.use.getState().account?.signedOut).toBe(false))
    const fresh = m.use.getState().account!.keyId
    expect(fresh).not.toBe(old)
    await vi.waitFor(() => expect(h.keys).toEqual(new Set([fresh])))
    expect(isCutOff(env, m.use.getState())).toBe(true)
    await vi.waitFor(() => expect(m.use.getState().seen).not.toBeNull())
    expect(isCutOff(await m.use.getState().take('srv-1'), m.use.getState())).toBe(false)
  })
  it('stays connected when the server is only out of reach', async () => {
    const m = await connected()
    m.client.look.mockRejectedValueOnce(new Error('Could not reach mango.example.com.'))
    await m.use.getState().look()
    expect(m.use.getState()).toMatchObject({ account: { signedOut: false }, problem: 'Could not reach mango.example.com.' })
  })
  it('disconnects there first, then forgets token and key and keeps the environments', async () => {
    const m = await connected(make({ leave: vi.fn(async () => ['studio']) }))
    const env = await m.use.getState().take('srv-1')
    m.client.leave.mockRejectedValueOnce(new Error('Could not reach mango.example.com.'))
    await expect(m.use.getState().disconnect()).rejects.toThrow(/Could not reach/)
    expect(m.use.getState().account).not.toBeNull()
    expect(h.keys.size).toBe(1)
    await m.use.getState().disconnect()
    expect(m.client.leave).toHaveBeenLastCalledWith({ url: URL_, token: 'mgs_secret' }, 'dev_1')
    expect(m.use.getState()).toMatchObject({ account: null, seen: null, left: ['studio'] })
    expect([h.keys.size, await secrets.get('account')]).toEqual([0, null])
    expect(useEnvs.getState().envs).toHaveLength(1)
    expect(isCutOff(env, m.use.getState())).toBe(true)
  })
  it('disconnects without the server when asked to', async () => {
    const m = await connected(make({ leave: vi.fn(async () => { throw new Error('down') }) }))
    await m.use.getState().disconnect(true)
    expect([m.use.getState().account, h.keys.size]).toEqual([null, 0])
  })
})
