import { cleanRules, type ApprovalRule } from '~/utils/approvalRules'
import { enabledPlugins, type PluginId } from '@/plugins/catalog'
import type { PermissionMode } from '~/agents/types'
import { AGENTS, isProvider, type AgentId } from '~/types/chat'
import { notifyPrefsOf, type NotifyPrefs } from '~/utils/notifications'
import { sidebarFoldsOf, type SidebarFolds } from '~/utils/sidebar'

/**
 * The phone's preferences (Settings), as plain data: the desktop's Preferences, Behaviour and
 * Notifications that make sense on a phone. Kept apart from the store so it runs in plain Node.
 */

/** What a chat shows of the tools an agent runs (the desktop's Settings > Behaviour). */
export type ToolCalls = 'all' | 'hide-ok' | 'hide' | 'zen'
/** What a message sent during a turn does: wait for the turn to end, or go to the agent right away. */
export type FollowUp = 'queue' | 'steer'

/** How Home lists chats: projects as folders with their chats under them, or every chat by its status. */
export type HomeView = 'projects' | 'status'

export interface AppPrefs {
  locale: 'system' | 'en' | 'de' | 'ru'
  rules: ApprovalRule[]
  projectRules: Record<string, ApprovalRule[]>
  plugins: PluginId[]
  homeView: HomeView
  /** The app version whose "What's new" the person has seen or dismissed; null before any. */
  seenVersion: string | null
  /** Per project path: folded on Home or not (open unless it says so), its settled and archived chats shown or not. */
  folds: Record<string, SidebarFolds>
  /** A list of chats by status: whether its settled ones are put away behind their row. */
  foldedSections: { settled: boolean }
  toolCalls: ToolCalls
  /** The permission mode a new chat starts with. */
  defaultMode: PermissionMode
  /** Projects with their own mode for new chats, by project path; the others use `defaultMode`. */
  projectModes: Record<string, PermissionMode>
  /** The agent a new chat starts with; null asks every time. */
  defaultAgent: AgentId | null
  followUp: FollowUp
  /** Ask before a chat moves to Archived. */
  confirmArchive: boolean
  /** Ask before a chat and its messages are deleted. */
  confirmDelete: boolean
  notify: NotifyPrefs
}

export const MODES: ReadonlyArray<{ value: PermissionMode; label: string; hint: string }> = [
  { value: 'plan', label: 'Plan', hint: 'Read-only. The agent explores and proposes a plan; it changes nothing.' },
  { value: 'ask', label: 'Ask first', hint: 'The agent asks before every edit and every command.' },
  { value: 'edits', label: 'Accept edits', hint: 'The agent edits files without asking, and still asks before commands.' },
  { value: 'auto', label: 'Full auto', hint: 'The agent never asks. It edits files and runs commands on its own.' },
]

export const TOOL_CALLS: ReadonlyArray<{ value: ToolCalls; label: string; hint: string }> = [
  { value: 'all', label: 'Show all', hint: 'Every command, edit and search an agent runs.' },
  { value: 'hide-ok', label: 'Hide successful', hint: 'Only the ones that failed.' },
  { value: 'hide', label: 'Hide all', hint: 'Just the conversation.' },
  { value: 'zen', label: 'Zen', hint: 'Only final answers.' },
]

export const HOME_VIEWS: ReadonlyArray<{ value: HomeView; label: string; hint: string }> = [
  { value: 'projects', label: 'By project', hint: 'A folder per project with its chats under it.' },
  { value: 'status', label: 'By status', hint: 'Needs you, Open and Settled, across every project.' },
]

export const DEFAULT_PREFS: AppPrefs = {
  locale: 'system',
  rules: [],
  projectRules: {},
  plugins: [],
  homeView: 'projects',
  folds: {},
  // Settled is the quietest group: it starts folded, and keeps what the person chose after that.
  foldedSections: { settled: true },
  seenVersion: null,
  toolCalls: 'all',
  defaultMode: 'ask',
  projectModes: {},
  defaultAgent: null,
  followUp: 'queue',
  confirmArchive: false,
  confirmDelete: true,
  // Notifications ask the system for permission, so they start off here (on the desktop they start on).
  notify: { ...notifyPrefsOf({}), enabled: false },
}

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback

const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)

const MODE_VALUES = MODES.map(m => m.value)

/** The saved per-project modes, dropping anything that is not a known mode. */
function projectModesOf(v: unknown): Record<string, PermissionMode> {
  const out: Record<string, PermissionMode> = {}
  if (v && typeof v === 'object') {
    for (const [path, mode] of Object.entries(v as Record<string, unknown>)) {
      if (typeof mode === 'string' && (MODE_VALUES as string[]).includes(mode)) out[path] = mode as PermissionMode
    }
  }
  return out
}

/** Whether the settled chats of a list are folded away; the default for anything but a yes or no. */
function foldedOf(v: unknown): AppPrefs['foldedSections'] {
  const saved = v && typeof v === 'object' ? (v as Record<string, unknown>).settled : undefined
  return { settled: flag(saved, DEFAULT_PREFS.foldedSections.settled) }
}

/** The mode a new chat in this project starts with: the project's own, else the default. */
export const modeForProject = (prefs: Pick<AppPrefs, 'defaultMode' | 'projectModes'>, path: string): PermissionMode =>
  prefs.projectModes[path] ?? prefs.defaultMode

/** Preferences from whatever was saved, tolerating missing, old or hand-edited data. */
export function normalizePrefs(raw: unknown): AppPrefs {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const notify = (o.notify && typeof o.notify === 'object' ? o.notify : {}) as Record<string, unknown>
  return {
    locale: o.locale === 'de' || o.locale === 'ru' || o.locale === 'en' ? o.locale : 'system',
    rules: cleanRules(o.rules),
    projectRules: Object.fromEntries(Object.entries(o.projectRules && typeof o.projectRules === 'object' ? o.projectRules : {})
      .filter(([path]) => path.startsWith('env://')).map(([path, value]) => [path, cleanRules(value)])),
    plugins: enabledPlugins(o.plugins),
    // The older 'latest' (every chat in one list) becomes the projects on purpose: they show the same chats now.
    homeView: oneOf(o.homeView, HOME_VIEWS.map(v => v.value), DEFAULT_PREFS.homeView),
    folds: { ...sidebarFoldsOf(o.folds) },
    foldedSections: foldedOf(o.foldedSections),
    seenVersion: typeof o.seenVersion === 'string' && /^\d+\.\d+\.\d+$/.test(o.seenVersion) ? o.seenVersion : null,
    toolCalls: oneOf(o.toolCalls, TOOL_CALLS.map(t => t.value), DEFAULT_PREFS.toolCalls),
    defaultMode: oneOf(o.defaultMode, MODES.map(m => m.value), DEFAULT_PREFS.defaultMode),
    projectModes: projectModesOf(o.projectModes),
    defaultAgent: typeof o.defaultAgent === 'string' && o.defaultAgent in AGENTS && !isProvider(o.defaultAgent) ? (o.defaultAgent as AgentId) : null,
    followUp: oneOf(o.followUp, ['queue', 'steer'] as const, DEFAULT_PREFS.followUp),
    confirmArchive: flag(o.confirmArchive, DEFAULT_PREFS.confirmArchive),
    confirmDelete: flag(o.confirmDelete, DEFAULT_PREFS.confirmDelete),
    notify: { ...notifyPrefsOf(notify), enabled: flag(notify.enabled, DEFAULT_PREFS.notify.enabled) },
  }
}

/** A mode in a few words, for the end of a line ("Opus · asks before edits"). */
export const MODE_SHORT: Record<PermissionMode, string> = {
  plan: 'plans only',
  ask: 'asks before edits',
  edits: 'accepts edits',
  auto: 'never asks',
}

export const modeLabel = (mode: PermissionMode) => MODES.find(m => m.value === mode)?.label ?? mode
