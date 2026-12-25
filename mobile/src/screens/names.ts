import { displayStatus, hasUnreadResult, type Thread } from '~/types/chat'
import { parseEnvPath } from '~/utils/envPath'
import { baseName } from '~/utils/paths'
import { SCHEME_PREFIX } from '@/remote/shareLink'
import type { Env, InstanceState } from '@/remote/types'
import type { EnvStatus } from '@/state/envs'
import type { StatusTone } from '@/ui/Status'
import { formatLocale, t as tr } from '@/i18n'
import { keyOfText, sayText } from '@/i18n/ofText'
import { accessEnded } from './envNext'
import { problemOf } from './tools/files'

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

/** How an environment stands, in a word or two and with the dot's tone (the desktop's `directState`). */
export function connectionWord(env: Pick<Env, 'joined'>, s: EnvStatus | undefined, now = Date.now()): { label: string; tone: StatusTone } {
  if (accessEnded(env, now)) return { label: tr('envs.state.accessEnded'), tone: 'warn' }
  switch (s?.state) {
    case 'ok': return { label: tr('envs.state.connected'), tone: 'good' }
    case 'checking': return { label: tr('envs.state.checking'), tone: 'busy' }
    case 'reconnecting': return { label: tr('m.tools.envReconnecting'), tone: 'busy' }
    case 'error': return { label: tr('envs.state.cantReach'), tone: 'bad' }
    default: return { label: tr('envs.state.notChecked'), tone: 'idle' }
  }
}

/** An instance's state in a word, read when it is shown. */
export const INSTANCE_STATE: Record<InstanceState, { label: string; tone: StatusTone }> = {
  running: { get label() { return tr('envs.status.running') }, tone: 'good' },
  starting: { get label() { return tr('envs.status.starting') }, tone: 'busy' },
  stopping: { get label() { return tr('envs.status.stopping') }, tone: 'busy' },
  stopped: { get label() { return tr('envs.status.stopped') }, tone: 'idle' },
  frozen: { get label() { return tr('envs.status.frozen') }, tone: 'idle' },
  error: { get label() { return tr('envs.state.errorState') }, tone: 'bad' },
  unknown: { get label() { return tr('m.tools.stateUnknown') }, tone: 'idle' },
}

/** "5 chats", "1 chat", "No chats". */
export const chatCount = (n: number) => (n === 0 ? tr('m.tools.noChats') : tr('m.tools.chats', undefined, n))

/** A day, for "Your access ended on …". */
export const dayText = (at: number) => new Date(at).toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short', year: 'numeric' })

/** What stands after "Access ends": the moment, that it is over, or that only the owner ends it. */
export function expiryText(at: number | null, now = Date.now()): string {
  if (at === null) return tr('envs.common.whenRevoked')
  if (at <= now) return tr('envs.join.expired', { day: dayText(at) })
  return new Date(at).toLocaleString(formatLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** Why a pasted text can't be joined, from what `decode` (`remote/shareLink.ts`) said about it. Null while its start is still being typed. */
export function linkProblem(text: string, why: string): string | null {
  const link = text.replace(/\s+/g, '')
  if (SCHEME_PREFIX.startsWith(link)) return null
  if (!link.startsWith(SCHEME_PREFIX)) return tr('envs.join.notALink', { prefix: SCHEME_PREFIX })
  return tr(keyOfText(why) === 'm.problems.linkNewer' ? 'm.envs.newerLink' : 'm.envs.badLink')
}

/**
 * What went wrong, for the person: Mango's own words in the language shown, git's or a server's as they came. Compare the
 * error's own message, never this. What the file screens tell apart by its English (`problemOf` in `tools/files.ts`: a
 * file that is too large, no text, read-only) stays as it is: they say it in their own words.
 */
export function messageOf(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e)
  const { kind } = problemOf(text)
  return kind === 'other' || kind === 'denied' || /no such file or directory/i.test(text) ? sayText(text, tr) : text
}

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
