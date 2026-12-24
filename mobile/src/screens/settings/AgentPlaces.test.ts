import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentUsage } from '~/agents/types'
import type { AgentAuth } from '@/remote/auth'
import type { Env, Instance } from '@/remote/types'
import { usePrefs } from '@/state/prefs'
import {
  agentLine, agentView, checkAgents, limitsId, opencodeAccount, placeId, placeLabel, readLimits, setupCommand, signedOutNote,
  useAgentStates, whereToLook, type LimitsAt,
} from './AgentPlaces'

const remote = vi.hoisted(() => ({ agentAuth: vi.fn(), readUsage: vi.fn() }))
vi.mock('@/remote', () => ({ backend: { real: true, agentAuth: remote.agentAuth } }))
vi.mock('@/agents/usage', () => ({ hasUsage: () => true, readUsage: remote.readUsage }))
vi.mock('@/state/envs', () => ({ useEnvs: vi.fn() }))

const endpoint = { host: 'h', port: 22, user: 'u', keyId: 'k', hostKey: 'x' }
const server = (id: string): Env => ({ id, name: id, endpoint, server: { incusRemote: null }, addedAt: 0 })
const shared: Env = { id: 'shop', name: 'shop (shared)', endpoint, joined: { instance: 'main', sharedFrom: '', shareId: 's', expiresAt: null }, addedAt: 0 }
const run = (name: string, state: Instance['state'] = 'running'): Instance => ({ name, state, kind: null })
const forge = server('forge')
const lab = server('lab')

const auth = (over: Partial<AgentAuth>): AgentAuth =>
  ({ agent: 'claude', installed: true, version: null, loggedIn: true, account: null, plan: null, organization: null, method: null, detail: null, ...over })
const read = (u: Partial<AgentUsage>): LimitsAt => ({ usage: { plan: null, windows: [], ...u }, loading: false, error: null, at: 1 })

beforeEach(() => {
  remote.agentAuth.mockReset()
  remote.readUsage.mockReset().mockResolvedValue({ plan: null, windows: [] })
  usePrefs.setState({ locale: 'en' })
})
afterEach(() => {
  usePrefs.setState({ locale: 'system' })
  useAgentStates.setState({ agents: {}, limits: {} })
})

describe('whereToLook', () => {
  const known = (over: Partial<Parameters<typeof whereToLook>[0]>) => ({ loaded: true, envs: [forge, shared], instances: {}, status: {}, ...over })

  it('takes the first that runs, and the one asked for', () => {
    const at = known({ instances: { forge: [run('old', 'stopped'), run('dev'), run('sandbox')] } })
    expect(whereToLook(at, {})).toMatchObject({ kind: 'at', place: { instance: 'dev' } })
    expect(whereToLook(at, { env: 'forge', instance: 'sandbox' })).toMatchObject({ kind: 'at', place: { instance: 'sandbox' } })
    expect(whereToLook(at, { env: 'shop' })).toMatchObject({ kind: 'at', place: { env: { id: 'shop' }, instance: 'main' } })
  })

  it('never swaps the one asked for with another', () => {
    const at = known({ instances: { forge: [run('dev'), run('old', 'stopped')] } })
    expect(whereToLook(at, { env: 'forge', instance: 'old' })).toEqual({ kind: 'stopped', asked: true })
    expect(whereToLook(known({}), { env: 'forge', instance: 'dev' })).toEqual({ kind: 'looking' })
  })

  it('forgets a wish for an environment that is gone', () => {
    expect(whereToLook(known({}), { env: 'removed', instance: 'dev' })).toMatchObject({ kind: 'at', place: { env: { id: 'shop' } } })
  })

  it('says why there is none', () => {
    expect(whereToLook(known({ loaded: false }), {})).toEqual({ kind: 'looking' })
    expect(whereToLook(known({ envs: [] }), {})).toEqual({ kind: 'none' })
    expect(whereToLook(known({ envs: [forge], instances: { forge: [] } }), {})).toEqual({ kind: 'stopped', asked: false })
    const failed = { state: 'error', message: 'No route to host' } as const
    expect(whereToLook(known({ envs: [forge], status: { forge: failed } }), {})).toEqual({ kind: 'failed', env: forge, message: 'No route to host' })
    // Another server may still have one.
    expect(whereToLook(known({ envs: [forge, lab], status: { forge: failed } }), {})).toEqual({ kind: 'looking' })
  })

  it('names a place as the rest of the app does', () => {
    expect(placeLabel({ env: forge, instance: 'dev' })).toBe('dev on forge')
    expect(placeLabel({ env: shared, instance: 'main' })).toBe('shop (shared)')
  })
})

describe('what is known', () => {
  const place = { env: forge, instance: 'dev' }
  const state = () => useAgentStates.getState()
  const limits = () => state().limits[limitsId(place, 'claude')]

  it('asks once for the list and the page, and again when told to', async () => {
    const ask = remote.agentAuth.mockResolvedValue([auth({ loggedIn: false })])
    await Promise.all([checkAgents(place), checkAgents(place)])
    await checkAgents(place)
    expect(ask).toHaveBeenCalledTimes(1)
    await checkAgents(place, true)
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('keeps why a check failed, and tries again on the next visit', async () => {
    const ask = remote.agentAuth.mockRejectedValueOnce(new Error('No route to host'))
    await checkAgents(place)
    expect(state().agents[placeId(place)]).toMatchObject({ agents: null, error: 'No route to host' })
    expect(agentView(state().agents[placeId(place)], 'claude')).toBe('failed')
    ask.mockResolvedValue([auth({ loggedIn: false })])
    await checkAgents(place)
    expect(agentView(state().agents[placeId(place)], 'claude')).toBe('out')
  })

  it('lets only the latest check count', async () => {
    let first: (a: AgentAuth[]) => void = () => {}
    remote.agentAuth.mockImplementationOnce(() => new Promise((r) => { first = r })).mockResolvedValue([auth({ loggedIn: false })])
    const old = checkAgents(place)
    await checkAgents(place, true)
    first([auth({ installed: false })])
    await old
    expect(agentView(state().agents[placeId(place)], 'claude')).toBe('out')
  })

  it('reads limits for who is signed in, and drops them with the sign-in', async () => {
    const ask = remote.agentAuth.mockResolvedValue([auth({})])
    remote.readUsage.mockResolvedValue({ plan: 'Max', windows: [] })
    await checkAgents(place)
    await vi.waitFor(() => expect(limits()?.usage?.plan).toBe('Max'))
    ask.mockResolvedValue([auth({ loggedIn: false })])
    await checkAgents(place, true)
    expect(limits()).toBeUndefined()
  })

  it('keeps a failed reading to itself', async () => {
    remote.readUsage.mockRejectedValue(new Error('Took too long'))
    await readLimits(place, 'claude')
    expect(limits()).toMatchObject({ usage: null, error: 'Took too long', loading: false })
  })
})

describe('in words', () => {
  const week = { id: 'weekly', label: 'Weekly', percent: 84, resetsAt: null }

  it('is still checking until there is an answer', () => {
    expect(agentView(undefined, 'claude')).toBe('checking')
    expect(agentView({ agents: [auth({ installed: false })], loading: false, error: null, at: 1 }, 'claude')).toBe('missing')
  })

  it('says the plan and the fullest limit', () => {
    expect(agentLine(auth({ plan: 'max' }), read({ windows: [week] }))).toBe('Max plan · 84% weekly')
    expect(agentLine(auth({ method: 'ChatGPT' }), read({ plan: 'Plus' }))).toBe('Plus plan')
    expect(agentLine(auth({ method: 'API key' }), undefined)).toBe('API key')
    expect(agentLine(auth({ plan: 'max' }), { usage: null, loading: false, error: 'x', at: 0 })).toBe('Max plan · Could not read the plan limits')
    expect(agentLine(auth({ agent: 'opencode', account: 'OpenCode Go', opencodeGo: true }), read({ windows: [week] }))).toBe('OpenCode Go · 84% weekly')
    expect(agentLine(auth({ installed: false }), undefined)).toBeUndefined()
  })

  it('repeats a signed-out CLI only when it says more', () => {
    expect(signedOutNote(auth({ detail: 'Not logged in' }))).toBeUndefined()
    expect(signedOutNote(auth({ detail: 'Your session expired' }))).toBe('Your session expired')
  })

  it('names what OpenCode is connected to', () => {
    expect(opencodeAccount(auth({ account: 'OpenCode Go, Anthropic', opencodeGo: true }))).toBe('OpenCode Go connected · Anthropic')
    usePrefs.setState({ locale: 'de' })
    expect(opencodeAccount(auth({ account: 'Free models only', opencodeGo: false }))).toBe('Nur kostenlose Modelle')
  })

  it('shows the command that will run', () => {
    expect(setupCommand({ agent: 'codex', action: 'login' })).toBe('codex login --device-auth')
    expect(setupCommand({ agent: 'claude', action: 'install' })).toBe('curl -fsSL https://claude.ai/install.sh | bash')
  })
})
