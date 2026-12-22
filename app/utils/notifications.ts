import type { Message, Part } from '~/types/chat'

export interface NotifyPrefs {
  /** Master switch. */
  enabled: boolean
  /** A chat finished its turn. */
  done: boolean
  /** A chat needs an approval or an answer. */
  needsYou: boolean
  /** A chat's run failed. */
  failed: boolean
  /** Only while Mango's window is in the background or minimised. */
  backgroundOnly: boolean
  /** Name the chat and quote the reply; off, the notification only says what happened. */
  preview: boolean
  /** The system's notification sound. */
  sound: boolean
}

/** Preferences from whatever was saved: every switch has a default, so older data loads. */
export const notifyPrefsOf = (raw: unknown): NotifyPrefs => {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<NotifyPrefs>
  const on = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)
  return {
    enabled: on(o.enabled, true),
    done: on(o.done, true),
    needsYou: on(o.needsYou, true),
    failed: on(o.failed, true),
    backgroundOnly: on(o.backgroundOnly, true),
    preview: on(o.preview, true),
    sound: on(o.sound, false),
  }
}

/**
 * What is worth a desktop notification, and what it says (pure: `composables/notify.ts` sends it).
 * Three things happen to a chat while you are somewhere else: it finishes, it needs you, it fails.
 */
export type NotifyKind = 'done' | 'needsYou' | 'failed'

export interface NotifyContext {
  /** A ready reply while tasks keep the run open. Contains only the task count. */
  backgroundReply?: string
  /** Mango's window is in front and has the keyboard. */
  windowFocused: boolean
  /** The chat is on screen in a pane. */
  chatVisible: boolean
}

/** Markdown reduced to the plain words a notification can show. */
export function plainExcerpt(markdown: string, max = 160): string {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_#>~|]/g, '')
    .replace(/^\s*[-+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
}

const lastAgent = (messages: Message[]): Message | undefined => [...messages].reverse().find(m => m.role === 'agent')

/** The agent's last words in a turn: its final text part. */
function lastReply(messages: Message[]): string {
  const parts = lastAgent(messages)?.parts ?? []
  const text = [...parts].reverse().find((p): p is Extract<Part, { type: 'text' }> => p.type === 'text' && !!p.text.trim())
  return text ? plainExcerpt(text.text) : ''
}

/** What the agent asks of you: the approval waiting in the last message. */
function pendingAsk(messages: Message[]): string {
  const parts = lastAgent(messages)?.parts ?? []
  const ask = [...parts].reverse().find((p): p is Extract<Part, { type: 'approval' }> => p.type === 'approval' && p.state === 'pending')
  return ask ? plainExcerpt(ask.title || ask.command, 120) : ''
}

/** What went wrong: the last problem the run reported. */
function lastProblem(messages: Message[]): string {
  const parts = lastAgent(messages)?.parts ?? []
  const note = [...parts].reverse().find((p): p is Extract<Part, { type: 'notice' }> => p.type === 'notice' && p.level === 'error')
  return note ? plainExcerpt(note.text, 140) : ''
}

/** What a notification says in its own words: alone (`plain`), or before the chat's (`lead`). */
export interface NotifyWords {
  plain: Record<NotifyKind, string>
  lead: Record<NotifyKind, string>
}

const ENGLISH: NotifyWords = {
  plain: { done: 'A chat finished.', needsYou: 'A chat is waiting for you.', failed: 'A chat failed.' },
  lead: { done: 'Finished', needsYou: 'Needs your approval', failed: 'Failed' },
}

/**
 * The notification for `kind`, or null when the preferences (or what is on screen) say to stay quiet.
 * You never hear about the chat you are looking at in a window you are using.
 */
export function notificationFor(
  kind: NotifyKind,
  thread: { title: string; messages: Message[] },
  prefs: NotifyPrefs,
  ctx: NotifyContext,
  words: NotifyWords = ENGLISH,
): { title: string; body: string } | null {
  if (!prefs.enabled || !prefs[kind]) return null
  if (ctx.windowFocused && (prefs.backgroundOnly || ctx.chatVisible)) return null
  if (kind === 'done' && ctx.backgroundReply) {
    return { title: prefs.preview ? thread.title : 'Mango', body: ctx.backgroundReply }
  }
  if (!prefs.preview) return { title: 'Mango', body: words.plain[kind] }
  const detail = kind === 'done' ? lastReply(thread.messages) : kind === 'needsYou' ? pendingAsk(thread.messages) : lastProblem(thread.messages)
  const lead = words.lead[kind]
  return { title: thread.title, body: detail ? `${lead}: ${detail}` : `${lead}.` }
}

/** What happened to an Orchestrator run: it finished, paused by itself (it needs the person), or failed. */
export type RunNotifyKind = 'done' | 'paused' | 'failed' | 'exceptions' | 'unverified' | 'incomplete'

/** A run's own words: alone (`plain`), or before the run's note (`lead`). */
export interface RunNotifyWords {
  plain: Record<RunNotifyKind, string>
  lead: Record<RunNotifyKind, string>
}

const outcomes = { exceptions: 'Done with exceptions', unverified: 'Ended unverified', incomplete: 'Incomplete' }
const RUN_ENGLISH: RunNotifyWords = {
  plain: { ...outcomes, done: 'A team finished its work.', paused: 'A team paused and needs you.', failed: 'A team\'s run failed.' },
  lead: { ...outcomes, done: 'Team finished', paused: 'Team paused', failed: 'Team failed' },
}

/** Which chat switch a run's moment answers to. */
const RUN_PREF: Record<RunNotifyKind, NotifyKind> = {
  done: 'done', exceptions: 'done', paused: 'needsYou', failed: 'failed', unverified: 'needsYou', incomplete: 'needsYou',
}

/**
 * The notification for an Orchestrator run (its `title`; `note`: why it paused or failed), or null when the preferences
 * say to stay quiet. A run is never on screen the way a chat is: in a window in use, only `backgroundOnly` off lets it through.
 */
export function runNotificationFor(
  kind: RunNotifyKind,
  title: string,
  prefs: NotifyPrefs,
  windowFocused: boolean,
  words: RunNotifyWords = RUN_ENGLISH,
  note?: string,
): { title: string; body: string } | null {
  if (!prefs.enabled || !prefs[RUN_PREF[kind]]) return null
  if (windowFocused && prefs.backgroundOnly) return null
  if (!prefs.preview) return { title: 'Mango', body: words.plain[kind] }
  const detail = note ? plainExcerpt(note, 160) : ''
  return { title: title || 'Mango', body: detail ? `${words.lead[kind]}: ${detail}` : `${words.lead[kind]}.` }
}
