import { describe, expect, it } from 'vitest'
import type { AgentId } from '~/types/chat'
import type { AgentAuth } from '@/remote/auth'
import type { InstanceState } from '@/remote/types'
import { envNext, instanceOf, outOfReach, type EnvFacts } from './envNext'

const NOW = 1_000_000
const agent = (id: AgentId, installed: boolean, loggedIn = false): AgentAuth =>
  ({ agent: id, installed, version: null, loggedIn, account: null, plan: null, organization: null, method: null, detail: null })
const shared = (expiresAt: number | null) => ({ joined: { instance: 'shop', sharedFrom: 'ana/shop', shareId: 's', expiresAt } })
const inst = (name: string, state: InstanceState) => ({ name, state, kind: 'container' })
const OK = { state: 'ok', message: null } as const
const ERROR = { state: 'error', message: 'Timed out.' } as const

/** An instance that is up, with one agent signed in. */
const next = (over: Partial<EnvFacts> = {}) => envNext({
  env: {}, online: true, status: OK, instances: [inst('dev', 'running')], instance: 'dev', agents: [agent('claude', true, true)], now: NOW, ...over,
})

describe('what is next for an environment', () => {
  it('is nothing when it is ready, or before anything is known', () => {
    expect(next()).toBeNull()
    expect(next({ online: null, status: undefined, instances: undefined, agents: null })).toBeNull()
    expect(next({ status: { state: 'checking', message: null } })).toBeNull()
  })

  it('says the most pressing thing first', () => {
    const all: Partial<EnvFacts> = { env: shared(NOW - 1), online: false, status: { state: 'reconnecting', message: null }, instances: [inst('dev', 'stopped')], agents: [] }
    expect(next(all)).toEqual({ kind: 'offline' })
    expect(next({ ...all, online: true })).toEqual({ kind: 'reconnecting' })
    expect(next({ ...all, online: true, status: ERROR, env: {} })).toEqual({ kind: 'unreachable', why: 'Timed out.' })
    expect(next({ ...all, online: true, status: OK })).toEqual({ kind: 'ended', at: NOW - 1 })
    expect(next({ ...all, online: true, status: OK, env: {} })).toEqual({ kind: 'stopped', instance: 'dev', broken: false })
    expect(next({ ...all, online: true, status: OK, env: {}, instances: [inst('dev', 'running')] })).toEqual({ kind: 'install', instance: 'dev' })
  })

  it('says that its key is gone before that it cannot be reached', () => {
    expect(next({ cut: true, status: ERROR })).toEqual({ kind: 'cut' })
    expect(next({ cut: true, online: false })).toEqual({ kind: 'offline' })
  })

  it('names ended access as the reason it cannot be reached', () => {
    expect(next({ env: shared(NOW), status: ERROR })).toEqual({ kind: 'ended', at: NOW })
    expect(next({ env: shared(NOW + 1), status: ERROR })?.kind).toBe('unreachable')
    expect(next({ env: shared(null), status: ERROR })?.kind).toBe('unreachable')
  })

  it('follows the state of the instance', () => {
    const of = (state: InstanceState) => next({ instances: [inst('dev', state)] })
    expect(of('frozen')).toEqual({ kind: 'stopped', instance: 'dev', broken: false })
    expect(of('error')).toEqual({ kind: 'stopped', instance: 'dev', broken: true })
    expect(of('starting')).toEqual({ kind: 'moving', to: 'starting' })
    expect(of('stopping')).toEqual({ kind: 'moving', to: 'stopping' })
    expect(of('unknown')).toBeNull()
    expect(next({ instances: [inst('other', 'running')] })).toEqual({ kind: 'gone' })
    expect(next({ instances: [] })).toEqual({ kind: 'gone' })
    expect(next({ env: shared(null), instances: [] })).toBeNull()
  })

  it('offers to start the only instance of a server, and leaves several to their rows', () => {
    const server = { instance: null, agents: null }
    expect(next({ ...server, instances: [inst('dev', 'stopped')] })).toEqual({ kind: 'stopped', instance: 'dev', broken: false })
    expect(next({ ...server, instances: [inst('dev', 'stopped'), inst('vm', 'stopped')] })).toBeNull()
    expect(next({ ...server, instances: [] })).toBeNull()
  })

  it('asks the only instance of a server about its agents, and none of several', () => {
    const server = { instance: null, agents: [agent('claude', true)] }
    expect(next({ ...server, instances: [inst('dev', 'running')] })).toEqual({ kind: 'sign', instance: 'dev', agents: ['claude'] })
    expect(next({ ...server, instances: [inst('dev', 'running')], agents: [agent('claude', false)] })).toEqual({ kind: 'install', instance: 'dev' })
    expect(next({ ...server, instances: [inst('dev', 'running'), inst('vm', 'running')] })).toBeNull()
    expect(instanceOf(null, [inst('dev', 'running')])).toBe('dev')
    expect(instanceOf(null, [inst('dev', 'running'), inst('vm', 'running')])).toBeNull()
    expect(instanceOf('vm', undefined)).toBe('vm')
  })

  it('wants one agent that can work', () => {
    expect(next({ agents: [agent('claude', false), agent('codex', false)] })).toEqual({ kind: 'install', instance: 'dev' })
    expect(next({ agents: [agent('claude', true), agent('codex', true), agent('opencode', false)] })).toEqual({ kind: 'sign', instance: 'dev', agents: ['claude', 'codex'] })
    expect(next({ agents: [agent('claude', true), agent('codex', true, true)] })).toBeNull()
    expect(next({ agents: null })).toBeNull()
  })

  it('knows when nothing can be read from it', () => {
    expect(outOfReach(null)).toBe(false)
    expect(outOfReach({ kind: 'install', instance: 'dev' })).toBe(false)
    expect(outOfReach({ kind: 'stopped', instance: 'dev', broken: false })).toBe(true)
  })
})
