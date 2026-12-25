import { cleanRules, type ApprovalRule } from '~/utils/approvalRules'
import { enabledPlugins, type PluginId } from '@/plugins/catalog'
import type { PermissionMode } from '~/agents/types'
import { AGENTS, isProvider, type AgentId, type AgentModel } from '~/types/chat'
import { resolveChatDefaults, type AgentDefaults, type ChatDefaults, type ChatDefaultsModel } from '~/utils/chatDefaults'
import { withKnownModels } from '~/utils/modelLists'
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
  /** Projects closed on Home, by path, with when: nothing of theirs changes, and they come back by themselves (`comesBack`). */
  closedProjects: Record<string, number>
  /** A list of chats by status: whether its settled ones are put away behind their row. */
  foldedSections: { settled: boolean }
  toolCalls: ToolCalls
  /** The permission mode a new chat starts with. */
  defaultMode: PermissionMode
  /** Projects with their own mode for new chats, by project path; the others use `defaultMode`. */
  projectModes: Record<string, PermissionMode>
  /** The agent a new chat starts with; null asks every time. */
  defaultAgent: AgentId | null
  /** The model and effort each agent's new chats start with, as the desktop keeps them; a missing one follows the agent. */
  chatDefaults: Partial<Record<AgentId, AgentDefaults>>
  followUp: FollowUp
  /** Ask before a chat moves to Archived. */
  confirmArchive: boolean
  /** Ask before a chat and its messages are deleted. */
  confirmDelete: boolean
  notify: NotifyPrefs
}

/** Least to most independent. Their names are `general.modes`. */
export const MODES: readonly PermissionMode[] = ['plan', 'ask', 'edits', 'auto']
export const TOOL_CALLS: readonly ToolCalls[] = ['all', 'hide-ok', 'hide', 'zen']
export const HOME_VIEWS: readonly HomeView[] = ['projects', 'status']
export const FOLLOW_UPS: readonly FollowUp[] = ['queue', 'steer']
/** The agents a chat here can run: providers are the desktop's, whose keys never leave it. */
export const PHONE_AGENTS: readonly AgentId[] = (Object.keys(AGENTS) as AgentId[]).filter(a => !isProvider(a))

export const DEFAULT_PREFS: AppPrefs = {
  locale: 'system',
  rules: [],
  projectRules: {},
  plugins: [],
  homeView: 'projects',
  folds: {},
  closedProjects: {},
  // Settled is the quietest group: it starts folded, and keeps what the person chose after that.
  foldedSections: { settled: true },
  seenVersion: null,
  toolCalls: 'all',
  defaultMode: 'ask',
  projectModes: {},
  defaultAgent: null,
  chatDefaults: {},
  followUp: 'queue',
  confirmArchive: false,
  confirmDelete: true,
  // Notifications ask the system for permission, so they start off here (on the desktop they start on).
  notify: { ...notifyPrefsOf({}), enabled: false },
}

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback

const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)

/** The saved per-project modes, dropping anything that is not a known mode. */
function projectModesOf(v: unknown): Record<string, PermissionMode> {
  const out: Record<string, PermissionMode> = {}
  if (v && typeof v === 'object') {
    for (const [path, mode] of Object.entries(v as Record<string, unknown>)) {
      if (typeof mode === 'string' && (MODES as readonly string[]).includes(mode)) out[path] = mode as PermissionMode
    }
  }
  return out
}

/** When each closed project was closed, dropping anything that is no time. */
function closedProjectsOf(v: unknown): Record<string, number> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  return Object.fromEntries(Object.entries(v).filter(([path, at]) => path.startsWith('env://') && Number.isFinite(at) && at > 0))
}

/** Whether the settled chats of a list are folded away; the default for anything but a yes or no. */
function foldedOf(v: unknown): AppPrefs['foldedSections'] {
  const saved = v && typeof v === 'object' ? (v as Record<string, unknown>).settled : undefined
  return { settled: flag(saved, DEFAULT_PREFS.foldedSections.settled) }
}

/** The mode a new chat in this project starts with: the project's own, else the default. */
export const modeForProject = (prefs: Pick<AppPrefs, 'defaultMode' | 'projectModes'>, path: string): PermissionMode =>
  prefs.projectModes[path] ?? prefs.defaultMode

/** Each agent's model and effort for new chats, only in a shape this build reads. 'default' is no choice of its own. */
function chatDefaultsOf(v: unknown): AppPrefs['chatDefaults'] {
  let out: AppPrefs['chatDefaults'] = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '')
  for (const agent of PHONE_AGENTS) {
    const raw = (v as Record<string, unknown>)[agent]
    if (!raw || typeof raw !== 'object') continue
    const { model, effort } = raw as Record<string, unknown>
    out = withChatDefaults(out, agent, text(model) === 'default' ? '' : text(model), text(effort))
  }
  return out
}

/** What `agent`'s new chats start with; empty values leave it to the agent. */
export function withChatDefaults(all: AppPrefs['chatDefaults'], agent: AgentId, model: string, effort: string): AppPrefs['chatDefaults'] {
  const { [agent]: _, ...rest } = all
  return model || effort ? { ...rest, [agent]: { ...(model ? { model } : {}), ...(effort ? { effort } : {}) } } : rest
}

/** The model and effort a new chat with `agent` starts with, by the desktop's rules. `models`: what the chat's environment offers. */
export const newChatDefaults = (prefs: Pick<AppPrefs, 'chatDefaults'>, agent: AgentId, models: ChatDefaultsModel[]): ChatDefaults =>
  resolveChatDefaults({ defaultAgent: agent, pick: agent, own: prefs.chatDefaults, remote: true, models: () => models })

/** The chosen model of `agent` when `models` does not have it: a new chat there starts with the agent's own. */
export function missingModel(prefs: Pick<AppPrefs, 'chatDefaults'>, agent: AgentId, models: readonly ChatDefaultsModel[]): string | null {
  const own = prefs.chatDefaults[agent]?.model
  return own && !models.some(m => m.id === own) ? own : null
}

/** The models to choose a default from: what each environment's CLI listed, then the ones Mango knows. */
export function modelsAcross(lists: ReadonlyArray<readonly AgentModel[]>, known: AgentModel[]): AgentModel[] {
  const byId = new Map<string, AgentModel>()
  for (const m of lists.flat()) if (!byId.has(m.id)) byId.set(m.id, m)
  return withKnownModels([...byId.values()], known)
}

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
    homeView: oneOf(o.homeView, HOME_VIEWS, DEFAULT_PREFS.homeView),
    folds: { ...sidebarFoldsOf(o.folds) },
    closedProjects: closedProjectsOf(o.closedProjects),
    foldedSections: foldedOf(o.foldedSections),
    seenVersion: typeof o.seenVersion === 'string' && /^\d+\.\d+\.\d+$/.test(o.seenVersion) ? o.seenVersion : null,
    toolCalls: oneOf(o.toolCalls, TOOL_CALLS, DEFAULT_PREFS.toolCalls),
    defaultMode: oneOf(o.defaultMode, MODES, DEFAULT_PREFS.defaultMode),
    projectModes: projectModesOf(o.projectModes),
    defaultAgent: typeof o.defaultAgent === 'string' && o.defaultAgent in AGENTS && !isProvider(o.defaultAgent) ? (o.defaultAgent as AgentId) : null,
    chatDefaults: chatDefaultsOf(o.chatDefaults),
    followUp: oneOf(o.followUp, FOLLOW_UPS, DEFAULT_PREFS.followUp),
    confirmArchive: flag(o.confirmArchive, DEFAULT_PREFS.confirmArchive),
    confirmDelete: flag(o.confirmDelete, DEFAULT_PREFS.confirmDelete),
    notify: { ...notifyPrefsOf(notify), enabled: flag(notify.enabled, DEFAULT_PREFS.notify.enabled) },
  }
}
