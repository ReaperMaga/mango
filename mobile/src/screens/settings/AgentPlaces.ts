import { useCallback, useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import type { AgentUsage } from '~/agents/types'
import type { AgentId } from '~/types/chat'
import { hasUsage, readUsage } from '@/agents/usage'
import { t } from '@/i18n'
import { backend } from '@/remote'
import type { AgentAuth } from '@/remote/auth'
import { sessionArgs, type Setup } from '@/remote/sessions'
import type { Env } from '@/remote/types'
import { placesOf, type Place } from '@/screens/places'
import { fullestLimit, planName } from '@/screens/usageText'
import { useServersRead } from '@/screens/useServersRead'
import { useEnvs, type EnvStatus } from '@/state/envs'

/**
 * Settings > Agents without its looks: which environment's agents are shown, and what is known about each of them
 * (`remote/auth.ts`, its plan's limits). The list and an agent's page share one answer, so opening a page asks nothing again.
 */

/* ---------- where ---------- */

/** The environment asked for: ids as `Env.id` and `Instance.name`. Without one, the first that runs. */
export interface Wanted { env?: string; instance?: string }

export type Where =
  | { kind: 'none' }
  | { kind: 'looking' }
  | { kind: 'failed'; env: Env; message: string }
  /** Nothing runs; `asked` when one environment was asked for and is the one that does not. */
  | { kind: 'stopped'; asked: boolean }
  | { kind: 'at'; place: Place }

export const placeId = (p: Place) => `${p.env.id}/${p.instance}`
export const placeLabel = (p: Place) => (p.env.joined ? p.env.name : t('envs.place.where', { instance: p.instance, host: p.env.name }))

interface Known {
  loaded: boolean
  envs: readonly Env[]
  instances: Record<string, Parameters<typeof placesOf>[1][string]>
  status: Record<string, EnvStatus | undefined>
}

/** Where to look, or why nowhere. An environment that was asked for is never quietly swapped for another one. */
export function whereToLook({ loaded, envs, instances, status }: Known, wanted: Wanted): Where {
  if (!loaded) return { kind: 'looking' }
  if (!envs.length) return { kind: 'none' }
  const places = placesOf(envs, instances)
  const asked = envs.find(e => e.id === wanted.env)
  const place = asked
    ? places.find(p => p.env.id === asked.id && (!wanted.instance || p.instance === wanted.instance))
    : places[0]
  if (place) return { kind: 'at', place }
  // Which instances a server has is known once it answered.
  const unread = (asked ? [asked] : envs).filter(e => !e.joined && !instances[e.id])
  if (unread.some(e => status[e.id]?.state !== 'error')) return { kind: 'looking' }
  const failed = unread[0]
  if (failed) return { kind: 'failed', env: failed, message: status[failed.id]?.message ?? t('m.tools.cantConnect') }
  return { kind: 'stopped', asked: !!asked }
}

/** The place shown, the others to choose from, and looking again. */
export function useAgentPlace(first: Wanted) {
  const { loaded, envs, instances, status } = useEnvs()
  const [wanted, want] = useState(first)
  const where = useMemo(() => whereToLook({ loaded, envs, instances, status }, wanted), [loaded, envs, instances, status, wanted])
  const places = useMemo(() => placesOf(envs, instances), [envs, instances])
  const place = where.kind === 'at' ? where.place : null
  const id = place && placeId(place)

  // The first place found stays the one shown when servers answer after it.
  useEffect(() => {
    if (place && !wanted.env) want({ env: place.env.id, instance: place.instance })
  }, [place, wanted.env])
  useServersRead(envs)
  useEffect(() => {
    if (place) void checkAgents(place)
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Ask again: the agents of the place shown, or the servers while there is none. */
  const again = useCallback(async () => {
    if (place) return checkAgents(place, true)
    await Promise.all(envs.filter(e => !e.joined).map(e => useEnvs.getState().refresh(e.id).catch(() => {})))
  }, [id, envs]) // eslint-disable-line react-hooks/exhaustive-deps
  return { where, place, places, wanted, want, again }
}

/* ---------- what is known there ---------- */

export interface AgentsAt {
  /** The last answer; null until there is one, and after a check that failed. */
  agents: AgentAuth[] | null
  loading: boolean
  error: string | null
  at: number
}
export interface LimitsAt {
  usage: AgentUsage | null
  loading: boolean
  error: string | null
  at: number
}

/** An answer this young is not asked for again when another page shows it. */
const FRESH_MS = 60_000
const reusable = (known: AgentsAt | LimitsAt | undefined) => !!known && (known.loading || (!known.error && Date.now() - known.at < FRESH_MS))

export const useAgentStates = create<{ agents: Record<string, AgentsAt | undefined>; limits: Record<string, LimitsAt | undefined> }>(() => ({ agents: {}, limits: {} }))
export const limitsId = (p: Place, agent: AgentId) => `${placeId(p)}|${agent}`

/** As it was thrown: whoever shows it puts it in words (`sayText`), in the language of that moment. */
const thrown = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Only the latest question's answer counts. */
const asked = new Map<string, number>()
function ask(id: string) {
  const turn = (asked.get(id) ?? 0) + 1
  asked.set(id, turn)
  return () => asked.get(id) === turn
}

const setAgents = (id: string, now: AgentsAt) => useAgentStates.setState(s => ({ agents: { ...s.agents, [id]: now } }))
const setLimits = (id: string, now: LimitsAt | undefined) => useAgentStates.setState(s => ({ limits: { ...s.limits, [id]: now } }))

/** Ask an environment's CLIs whether they are signed in, then those that are for their limits. */
export async function checkAgents(place: Place, force = false): Promise<void> {
  const id = placeId(place)
  const before = useAgentStates.getState().agents[id]
  if (!force && reusable(before)) return
  const latest = ask(id)
  setAgents(id, { agents: before?.agents ?? null, loading: true, error: null, at: before?.at ?? 0 })
  let agents: AgentAuth[]
  try {
    agents = await backend.agentAuth(place.env, place.instance)
  } catch (e) {
    if (latest()) setAgents(id, { agents: null, loading: false, error: thrown(e), at: 0 })
    return
  }
  if (!latest()) return
  setAgents(id, { agents, loading: false, error: null, at: Date.now() })
  for (const a of agents) {
    if (a.installed && a.loggedIn && hasUsage(a.agent)) void readLimits(place, a.agent, force)
    else {
      // Signed out: an answer still on its way was about the account that is gone.
      ask(limitsId(place, a.agent))
      setLimits(limitsId(place, a.agent), undefined)
    }
  }
}

/** Read an agent's plan limits. It spends none of them; a failure belongs to that agent only. */
export async function readLimits(place: Place, agent: AgentId, force = false): Promise<void> {
  const id = limitsId(place, agent)
  const before = useAgentStates.getState().limits[id]
  if (!force && reusable(before)) return
  const latest = ask(id)
  setLimits(id, { usage: before?.usage ?? null, loading: true, error: null, at: before?.at ?? 0 })
  try {
    const usage = await readUsage(agent, place.env.id, place.instance)
    if (latest()) setLimits(id, { usage, loading: false, error: null, at: Date.now() })
  } catch (e) {
    if (latest()) setLimits(id, { usage: null, loading: false, error: thrown(e), at: 0 })
  }
}

/* ---------- in words ---------- */

/** Where an agent stands, as the desktop's `authView`. */
export type AgentView = 'checking' | 'failed' | 'missing' | 'out' | 'in'
export function agentView(known: AgentsAt | undefined, agent: AgentId): AgentView {
  if (known?.error) return 'failed'
  const auth = known?.agents?.find(a => a.agent === agent)
  if (!auth) return 'checking'
  return !auth.installed ? 'missing' : auth.loggedIn ? 'in' : 'out'
}

/** What a signed-out CLI says, when it is more than that. */
export const signedOutNote = (a: AgentAuth): string | undefined =>
  (a.detail && !/^not (logged|signed) in\.?$/i.test(a.detail.trim()) ? a.detail : undefined)

/** What OpenCode is connected to. It works without any of it. */
export function opencodeAccount(a: AgentAuth): string {
  const others = (a.account ?? '').split(', ').filter(name => name && !(a.opencodeGo && name === 'OpenCode Go'))
  // `parseOpencode` says so in English when there is nothing.
  if (!a.opencodeGo && others.join() === 'Free models only') return t('m.device.freeModels')
  return [a.opencodeGo && t('agents.cli.goConnected'), ...others].filter(Boolean).join(' · ')
}

/** The plan, from the sign-in or from the limits, whichever names it. */
export const planOf = (a: AgentAuth, limits: LimitsAt | undefined): string | null => {
  const plan = a.plan ?? limits?.usage?.plan
  return plan ? planName(plan) : null
}

/** An agent's second line in the list: its plan and how full its fullest limit is. */
export function agentLine(a: AgentAuth | undefined, limits: LimitsAt | undefined, now = Date.now()): string | undefined {
  if (!a?.installed) return undefined
  if (!a.loggedIn) return signedOutNote(a)
  const plan = planOf(a, limits)
  // OpenCode Go is a plan of its own: its name says enough beside a limit.
  const what = a.agent === 'opencode' ? (a.opencodeGo ? a.account : opencodeAccount(a)) : plan ? t('agents.subscription.plan', { plan }) : a.method
  const limit = limits?.error ? t('m.usage.limitsFailed') : fullestLimit(limits?.usage?.windows ?? [], now)
  return [what, limit].filter(Boolean).join(' · ') || undefined
}

/** The command a setup runs, as it is shown before it starts. */
export function setupCommand(setup: Setup): string {
  if ('lore' in setup) return `lore login --no-browser ${setup.lore}`
  const args = sessionArgs(setup)
  return setup.action === 'install' ? args.at(-1)! : args.slice(args.indexOf(setup.agent)).join(' ')
}
