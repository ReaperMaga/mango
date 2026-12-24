import { displayStatus, hasUnreadResult, type Thread } from '~/types/chat'
import { parseEnvPath } from '~/utils/envPath'
import { baseName } from '~/utils/paths'
import type { Env, InstanceState } from '@/remote/types'
import type { EnvStatus } from '@/state/envs'
import { formatLocale, t as tr } from '@/i18n'

/**
 * Small words and orderings the screens share. Project paths are `env://<envId>/<instance>/<dir>`
 * strings: read them with `parseEnvPath`, never by splitting on slashes. The words are in the language
 * shown when they are asked for: call these while rendering, in a component that reads `useT()`.
 */

/** A project's display name: its folder's name. */
export function projectName(path: string): string {
  const loc = parseEnvPath(path)
  return loc ? baseName(loc.dir) || loc.instance : baseName(path)
}

/** Where a project lives, for a subtitle: "dev on forge", or the joined env's name. */
export function placeOf(path: string, env: Env | null): string {
  const loc = parseEnvPath(path)
  if (!loc) return ''
  if (!env) return loc.instance
  return env.joined ? env.name : tr('envs.place.where', { instance: loc.instance, host: env.name })
}

/**
 * How much a chat asks for attention, highest first: needs you, failed, running, an unseen result,
 * then the rest. A project row shows the dot of its most urgent chat.
 */
export function urgency(t: Thread): number {
  if (t.archived) return 0
  if (t.status === 'waiting') return 6
  if (t.status === 'error') return 5
  if (t.status === 'running' || t.status === 'queued') return 4
  if (hasUnreadResult(t)) return 3
  return displayStatus(t) === 'working' ? 2 : 1
}

export function mostUrgent(threads: readonly Thread[]): Thread | null {
  let best: Thread | null = null
  for (const t of threads) if (!best || urgency(t) > urgency(best)) best = t
  return best
}

/** A connection status in words, and the tone to write it in. */
export function connectionText(s: EnvStatus | undefined): { text: string; tone: 'subtle' | 'faint' | 'error' | 'queued' } {
  switch (s?.state) {
    case 'ok': return { text: tr('envs.state.connected'), tone: 'queued' }
    case 'checking': return { text: tr('m.tools.envConnecting'), tone: 'subtle' }
    case 'reconnecting': return { text: tr('m.tools.envReconnecting'), tone: 'subtle' }
    case 'error': return { text: s.message ? tr('m.tools.cantConnectWhy', { why: s.message }) : tr('m.tools.cantConnect'), tone: 'error' }
    default: return { text: tr('m.tools.notChecked'), tone: 'faint' }
  }
}

/** An instance's state in words, read when it is shown. */
export const INSTANCE_STATE: Record<InstanceState, { text: string; tone: 'queued' | 'subtle' | 'faint' | 'error' }> = {
  running: { get text() { return tr('envs.status.running') }, tone: 'queued' },
  starting: { get text() { return tr('envs.status.starting') }, tone: 'subtle' },
  stopping: { get text() { return tr('envs.status.stopping') }, tone: 'subtle' },
  stopped: { get text() { return tr('envs.status.stopped') }, tone: 'faint' },
  frozen: { get text() { return tr('envs.status.frozen') }, tone: 'faint' },
  error: { get text() { return tr('envs.state.errorState') }, tone: 'error' },
  unknown: { get text() { return tr('m.tools.stateUnknown') }, tone: 'faint' },
}

/** "5 chats", "1 chat", "No chats". */
export const chatCount = (n: number) => (n === 0 ? tr('m.tools.noChats') : tr('m.tools.chats', undefined, n))

/** When a joined env's access ends, in words. */
export function expiryText(at: number | null, now = Date.now()): string {
  if (at === null) return tr('m.tools.noEnd')
  const when = new Date(at).toLocaleString(formatLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  return tr(at <= now ? 'm.tools.ended' : 'm.tools.until', { when })
}

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The banner while the phone has no network: calm, it is not the environment's fault. */
export const OFFLINE = {
  get title() { return tr('m.errors.offline') },
  get message() { return tr('m.errors.offlineHint') },
}

/** "Reconnecting to Lab…", "Reconnecting to Lab and dev…", "Reconnecting to 3 environments…". */
export function reconnectingText(names: string[]): string {
  if (names.length > 2) return tr('m.errors.reconnectingMany', undefined, names.length)
  return tr('m.errors.reconnecting', { names: names.length === 2 ? tr('m.tools.and', { a: names[0]!, b: names[1]! }) : names[0] ?? '' })
}
