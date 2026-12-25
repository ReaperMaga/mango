import { afterEach, describe, expect, it, vi } from 'vitest'
import AsyncStorage from '@react-native-async-storage/async-storage'

const ssh = vi.hoisted(() => ({
  generateKey: vi.fn(async () => 'ssh-ed25519 AAAA mango-phone'),
  deleteKey: vi.fn(async () => {}),
  probeHostKey: vi.fn(async () => ({ type: 'ssh-ed25519', key: 'AAAAC3NzaC1lZDI1NTE5AAAAIG1tbW1tbW1tbW1tbW1tbW1tbW1tbW1tbW1tbW1tbW1t', fingerprint: 'SHA256:x' })),
}))
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }))
vi.mock('@/ssh', () => ({ ssh }))
vi.mock('@/remote', () => ({ backend: { real: true, reset: async () => {}, setEnvLookup() {}, watchConnections() {} } }))

const { useEnvs } = await import('@/state/envs')

afterEach(() => { vi.restoreAllMocks() })

describe('a server being added', () => {
  it('is in the list only once it is saved, and says when it is not', async () => {
    const st = useEnvs.getState()
    const draft = await st.addServer({ name: '', ssh: 'ops@build.example.net', port: null, incusRemote: '' })
    const full = vi.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('disk full'))
    await expect(st.trustServer(draft)).rejects.toThrow('Could not save the environment: disk full')
    expect(useEnvs.getState().envs).toEqual([])
    // Given up now, it takes its key with it.
    await st.cancelServer(draft)
    expect(ssh.deleteKey).toHaveBeenCalledWith(draft.env.endpoint.keyId)

    full.mockResolvedValue(undefined)
    const env = await st.trustServer(draft)
    expect(useEnvs.getState().envs).toEqual([env])
  })

  it('keeps no key when the server cannot be asked', async () => {
    ssh.deleteKey.mockClear()
    ssh.probeHostKey.mockRejectedValueOnce(new Error('Connection refused by down.example.net port 22: the server may be down, or SSH is not running on that port.'))
    await expect(useEnvs.getState().addServer({ name: '', ssh: 'ops@down.example.net', port: null, incusRemote: '' }))
      .rejects.toThrow(/^Could not reach down\.example\.net at port 22: Connection refused/)
    expect(ssh.deleteKey).toHaveBeenCalledTimes(1)
  })
})
