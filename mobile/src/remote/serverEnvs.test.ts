import { describe, expect, it } from 'vitest'
import type { SyncedEnv, SyncedEnvData } from '~/types/mangoCloud'
import { endpointFrom, serverRows } from './serverEnvs'
import { asAgent, inInstance, isOwner } from './shell'
import type { Env } from './types'

const HK = 'AAAAC3NzaC1lZDI1NTE5AAAAIAUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUF'
const AT = { url: 'https://mango.example.com', keyId: 'server-new' }
const data = (d: Partial<SyncedEnvData> = {}): SyncedEnvData =>
  ({ kind: 'incus', name: 'forge', ssh: 'ops@forge.example.net', port: null, publicAddress: null, incusRemote: null, tailscaleTags: null, instance: null, ...d })
const entry = (id: string, d: SyncedEnvData | null): SyncedEnv => ({ id, rev: 1, updatedAt: 0, updatedBy: '', data: d })
const own = (e: Partial<Env> = {}): Env =>
  ({ id: 'mine', name: 'x', endpoint: { host: 'forge.example.net', port: 22, user: 'ops', keyId: 'k', hostKey: HK }, server: { incusRemote: null }, addedAt: 0, ...e })
const access = (hostKeys = [`ssh-ed25519 ${HK} root@x`], user = 'ops') => ({ user, hostKeys })
const machine = data({ kind: 'machine', name: 'studio', ssh: 'maria@studio.example.net', instance: 'studio' })

describe('the server\'s environments beside this phone\'s', () => {
  const state = (d: SyncedEnvData, envs: Env[], id = 'srv-1') => serverRows([entry(id, d)], envs, AT).rows[0]?.state

  it('recognizes one the phone already has, by where it is or by its id', () => {
    expect(state(data(), [])).toBe('add')
    expect(state(data({ port: 22, ssh: 'ops@FORGE.example.net' }), [own()])).toBe('here')
    expect(state(data({ port: 2222 }), [own()])).toBe('add')
    expect(state(data({ incusRemote: 'other' }), [own()])).toBe('add')
    expect(state(data({ port: 2222 }), [own({ id: 'srv-1' })])).toBe('here')
    // A machine shared by link, reached as `agent`.
    const joined = own({ server: undefined, joined: { instance: 'studio', sharedFrom: 'm', shareId: 's', expiresAt: null }, endpoint: { ...own().endpoint, host: 'studio.example.net', user: 'agent' } })
    expect(state(machine, [joined])).toBe('here')
    expect(state(data({ ...machine, instance: 'other' }), [joined])).toBe('add')
  })
  it('says when a taken one needs this phone\'s new key or has moved, and leaves another server\'s alone', () => {
    const taken = (keyId: string, d = data()) => own({ id: 'srv-1', endpoint: { ...own().endpoint, keyId }, fromServer: { url: AT.url, envId: 'srv-1', data: d } })
    expect(state(data(), [taken('server-new')])).toBe('here')
    expect(state(data(), [taken('server-old')])).toBe('again')
    expect(state(data({ ssh: 'ops@new.example.net' }), [taken('server-new')])).toBe('moved')
    expect(state(data({ name: 'renamed' }), [taken('server-new')])).toBe('here')
  })
  it('names what was removed there, not what is merely missing', () => {
    const taken = own({ id: 'srv-1', fromServer: { url: AT.url, envId: 'srv-1', data: data() } })
    expect(serverRows([entry('srv-1', null)], [taken], AT)).toEqual({ rows: [], gone: [taken] })
    expect(serverRows([], [taken], AT)).toEqual({ rows: [], gone: [] })
    expect(serverRows([entry('srv-1', null)], [own({ id: 'srv-1' })], AT).gone).toEqual([])
  })
  it('says whose one is when it is someone else\'s', () => {
    const at = (access: SyncedEnv['access']) => serverRows([{ ...entry('srv-1', data()), access }], [], AT).rows[0]?.owner
    expect([at({ owner: { handle: 'ada', name: 'Ada' }, people: [] }), at({ owner: null, people: ['Ben'] }), at(undefined)]).toEqual(['Ada', null, null])
  })
  it('leaves out an id that cannot be part of a path', () => {
    expect(serverRows([entry('../x', data())], [], AT).rows).toEqual([])
  })
})

describe('reaching one', () => {
  it('is an ordinary Incus server, or a machine as its agent user', () => {
    expect(endpointFrom(data({ port: 2222, incusRemote: 'lab' }), access(), 'k')).toEqual({ endpoint: { host: 'forge.example.net', port: 2222, user: 'ops', keyId: 'k', hostKey: HK }, server: { incusRemote: 'lab' } })
    const reached = endpointFrom(machine, access(undefined, 'agent'), 'k')
    expect(reached).toMatchObject({ endpoint: { host: 'studio.example.net', port: 22, user: 'agent' }, joined: { instance: 'studio', expiresAt: null } })
    const env: Env = { id: 'a', name: 'studio', addedAt: 0, ...reached, fromServer: { url: AT.url, envId: 'a', data: machine } }
    expect(inInstance(env, 'studio', 'batch', asAgent(null, [], ['git']))[0]).toBe('env')
    expect(inInstance(env, 'studio', 'batch', ['id'])).toEqual(['sudo', '-n', '--', 'id'])
    // An admin's machine may be installed to; one shared by link may not.
    expect([isOwner(env), isOwner({ ...env, fromServer: undefined }), isOwner(own())]).toEqual([true, false, true])
  })
  it('is refused without a host key to pin', () => {
    for (const keys of [[], ['ssh-rsa AAAAB3NzaC1yc2E='], ['ssh-ed25519 AAAA'], ['ssh-ed25519'], [`ecdsa-sha2-nistp256 ${HK}`]]) {
      expect(() => endpointFrom(data(), access(keys), 'k'), keys.join()).toThrow(/no Ed25519 host key of forge/)
    }
    expect(endpointFrom(data(), access(['ssh-rsa AAAA', `ssh-ed25519 ${HK}`]), 'k').endpoint.hostKey).toBe(HK)
  })
  it('takes nothing odd from the server', () => {
    for (const ssh of ['ops@-oProxyCommand=x', 'ops@a b', 'ops@$(id)', 'ops@', 'ops@x;id']) expect(() => endpointFrom(data({ ssh }), access(), 'k'), ssh).toThrow(/not one this phone can use/)
    expect(() => endpointFrom(data({ port: 70000 }), access(), 'k')).toThrow(/not one this phone/)
    expect(() => endpointFrom(data(), access(undefined, '-x'), 'k')).toThrow(/not one this phone/)
    expect(() => endpointFrom(data({ incusRemote: 'a;b' }), access(), 'k')).toThrow(/Incus remote/)
    expect(() => endpointFrom(machine, access(undefined, 'root'), 'k')).toThrow(/not set up for agents/)
    expect(() => endpointFrom({ ...machine, instance: null }, access(undefined, 'agent'), 'k')).toThrow(/instance name/)
  })
})
