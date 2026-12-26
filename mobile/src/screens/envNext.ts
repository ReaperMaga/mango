import type { AgentId } from '~/types/chat'
import type { AgentAuth } from '@/remote/auth'
import type { Env, Instance, InstanceState } from '@/remote/types'
import type { EnvStatus } from '@/state/envs'

/**
 * The one thing to do next for an environment, or for one instance of a server (the desktop's `envNext` and `trouble`,
 * for what a phone can do). Plain TypeScript: the words and the buttons are `NextStrip`'s (`EnvActions.tsx`).
 */
export type EnvStep =
  | { kind: 'offline' }
  | { kind: 'reconnecting' }
  /** Mango can't reach it; `why` in the words of what failed. */
  | { kind: 'unreachable'; why: string | null }
  | { kind: 'ended'; at: number }
  /** From a Mango Server this phone is not signed in to with that key any more. */
  | { kind: 'cut' }
  /** It is not on its server any more. */
  | { kind: 'gone' }
  | { kind: 'stopped'; instance: string; broken: boolean }
  /** On its way up or down: nothing to press. */
  | { kind: 'moving'; to: 'starting' | 'stopping' }
  /** Of `instance`: a server with a single one stands for it. */
  | { kind: 'install'; instance: string }
  | { kind: 'sign'; instance: string; agents: AgentId[] }

export interface EnvFacts {
  env: Pick<Env, 'joined'>
  /** Its key went with the sign-in at Mango Server (`isCutOff`). */
  cut?: boolean
  /** Null until the phone has said whether it has a network. */
  online: boolean | null
  status: EnvStatus | undefined
  /** The instances of its server as last read; undefined before that. */
  instances: readonly Instance[] | undefined
  /** The instance the page is about; null on the page of a server. */
  instance: string | null
  /** Its agents' sign-ins; null while they are not known. */
  agents: readonly AgentAuth[] | null
  now: number
}

/** The instance a page speaks for: its own, or a server's only one (that server is as good as it). With several, each says it in its row. */
export const instanceOf = (instance: string | null, instances: readonly Instance[] | undefined): string | null =>
  instance ?? (instances?.length === 1 ? instances[0]!.name : null)

/** Access that has ended (an own server's never does). */
export const accessEnded = (env: Pick<Env, 'joined'>, now: number): boolean => env.joined?.expiresAt != null && env.joined.expiresAt <= now

/** It can be started. */
export const startable = (state: InstanceState): boolean => state === 'stopped' || state === 'frozen' || state === 'error'

/**
 * Most pressing first: offline, reconnecting, cannot connect, access ended, instance stopped, no agent installed or signed
 * in. Null when it is ready to work in. Access that has ended is also why it cannot be reached, so then that is said:
 * trying again would never help.
 */
export function envNext(f: EnvFacts): EnvStep | null {
  if (f.online === false) return { kind: 'offline' }
  if (f.cut) return { kind: 'cut' }
  if (f.status?.state === 'reconnecting') return { kind: 'reconnecting' }
  const ended = accessEnded(f.env, f.now)
  if (f.status?.state === 'error' && !ended) return { kind: 'unreachable', why: f.status.message }
  if (ended) return { kind: 'ended', at: f.env.joined!.expiresAt! }

  const at = instanceOf(f.instance, f.instances)
  const inst = f.instances?.find(i => i.name === at)
  if (f.instance !== null && f.instances && !inst && !f.env.joined) return { kind: 'gone' }
  if (inst && startable(inst.state)) return { kind: 'stopped', instance: inst.name, broken: inst.state === 'error' }
  if (inst && (inst.state === 'starting' || inst.state === 'stopping')) return { kind: 'moving', to: inst.state }

  // One agent that can work is enough: the others are not in the way.
  if (at === null || !f.agents) return null
  const installed = f.agents.filter(a => a.installed)
  if (!installed.length) return { kind: 'install', instance: at }
  return installed.some(a => a.loggedIn) ? null : { kind: 'sign', instance: at, agents: installed.map(a => a.agent) }
}

/** Nothing can be read from it now, so what is missing on its page is no news of its own. */
export const outOfReach = (step: EnvStep | null): boolean => !!step && step.kind !== 'install' && step.kind !== 'sign'
