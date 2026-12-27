import type { ServerPerson, SyncedEnv, SyncedEnvData } from '~/types/mangoCloud'
import type { Secrets } from '@/state/secrets'
import type { ServerClient } from './mangoCloud'
import { answered, pageMockState } from './mockStates'

/**
 * The preview's Mango Cloud: nothing is sent anywhere. `?server=admin|member|old|out|waiting` (`old`: a member of a server that
 * has no environments for them) starts the page connected, signed
 * out there, or with a sign-in under way; without it the phone knows no server. Any address answers, and lets this phone
 * in a few seconds after it was asked; one that begins with `denied.` or `expired.` ends that way, `down.` does not answer.
 */
const URL_ = 'https://mango.example.com'
const PERSON: ServerPerson = { id: 'per_maria', handle: 'maria', name: 'Maria Ortiz', role: 'admin' }
const HOST_KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUF'
const LET_IN_MS = 5000

export type MockServerPage = 'admin' | 'member' | 'old' | 'out' | 'waiting'
const asked = new URLSearchParams((globalThis as { location?: { search?: string } }).location?.search ?? '').get('server')
const page: MockServerPage | null = asked === 'admin' || asked === 'member' || asked === 'old' || asked === 'out' || asked === 'waiting' ? asked : null

const data = (d: Partial<SyncedEnvData> & Pick<SyncedEnvData, 'kind' | 'name' | 'ssh'>): SyncedEnvData =>
  ({ port: null, publicAddress: null, incusRemote: null, tailscaleTags: null, instance: null, ...d })
const entry = (id: string, d: SyncedEnvData | null, owner: string | null = null): SyncedEnv =>
  ({ id, rev: 1, updatedAt: 0, updatedBy: 'per_maria', data: d, access: { owner: owner ? { handle: owner.toLowerCase(), name: owner } : null, people: [] } })
const ENVS: SyncedEnv[] = [
  // The same as the preview's own server: recognized, not offered again.
  entry('srv-forge', data({ kind: 'incus', name: 'forge', ssh: 'ops@forge.example.net' })),
  entry('srv-studio', data({ kind: 'machine', name: 'studio', ssh: 'maria@studio.example.net', instance: 'studio' })),
  entry('srv-build', data({ kind: 'incus', name: 'build-server-frankfurt-with-a-long-name', ssh: 'ops@build.example.net', port: 2222 })),
  entry('srv-lab', data({ kind: 'machine', name: 'lab', ssh: 'maria@lab.example.net', instance: 'lab' }), 'Jonas'),
]

let role: ServerPerson['role'] = page === 'member' || page === 'old' ? 'member' : 'admin'
let startedAt = Date.now()
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
const read = <T>(answer: () => T) => wait(200).then(() => answered(pageMockState, answer))

export const mockServer: ServerClient = {
  async check(url) {
    await wait(400)
    if (url.includes('//down.')) throw new Error(`Could not reach ${url.replace(/^https?:\/\//, '')}. Check the address and this phone's connection.`)
  },
  async start() {
    startedAt = Date.now()
    role = 'admin'
    return { deviceCode: 'mock', userCode: 'KTRW-MHXP', expiresIn: 600, interval: 1 }
  },
  async poll(url) {
    await wait(150)
    if (page === 'waiting' || Date.now() - startedAt < LET_IN_MS) return { status: 'pending' }
    if (url.includes('//denied.')) return { status: 'denied' }
    if (url.includes('//expired.')) return { status: 'expired' }
    return { status: 'ok', token: 'mock', deviceId: 'mock', me: { ...PERSON, role } }
  },
  look: () => read(() => ({
    me: { ...PERSON, role },
    version: '0.63.0',
    lore: 'lores://mango.example.com:41337',
    envs: page === 'old' && role === 'member' ? null : pageMockState === 'empty' ? [] : ENVS.filter(e => role === 'admin' || e.access?.owner),
  })),
  async access(_at, envId) {
    await wait(900)
    // A machine whose host key the server has not seen.
    if (envId === 'srv-lab') return { user: 'agent', hostKeys: ['ssh-rsa AAAAB3NzaC1yc2E='] }
    return { user: ENVS.find(e => e.id === envId)?.data?.kind === 'machine' ? 'agent' : 'ops', hostKeys: [HOST_KEY] }
  },
  async leave() {
    await wait(500)
    if (pageMockState === 'fail') throw new Error('Could not reach mango.example.com. Check the address and this phone\'s connection.')
    return ['studio']
  },
}

/** What the page starts with (`?server=`). */
export async function seedServer(secrets: Secrets) {
  if (!page) return
  if (page === 'waiting') {
    await secrets.set('waiting', JSON.stringify({ url: URL_, userCode: 'KTRW-MHXP', deviceCode: 'mock', keyId: 'server-mock', interval: 1, expiresAt: Date.now() + 600_000 }))
    return
  }
  await secrets.set('account', JSON.stringify({ url: URL_, token: page === 'out' ? null : 'mock', deviceId: 'mock', keyId: 'server-mock', me: { ...PERSON, role } }))
}
