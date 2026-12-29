import { defineStore } from 'pinia'
import { markRaw, toRaw } from 'vue'
import type { AgentId, Attachment, BackgroundTask, LinkedItem, Message, OpenParts, Part, QuestionAnswers, Thread } from '~/types/chat'
import { AGENTS, PROVIDER_IDS, awaitsUser, cliOf, openParts, withOpenParts } from '~/types/chat'
import type { WorktreeEnvCopy } from '~/types/ipc'
import { normalizeWorktreeEnv } from '~/utils/worktreeState'
import { useProviders } from '~/stores/providers'
import { answerQuestion, approvalMode, ensureListening, interruptRun, isRunning, leaveRun, runsAlone, readAgentContext, releaseAgents, respondApproval, ruleDecision, runAgentTurn, stopTask, wrapUpRun } from '~/agents'
import { attachChatRun, runCursor, stopDue, stopRunOf } from '~/agents/chatRun'
import { useWorkspace } from '~/stores/workspace'
import { useModels } from '~/stores/models'
import { isDiffTab, parseDiffTab } from '~/utils/diffTabs'
import { isMergeTab, mergeResultTab, parseMergeTab } from '~/utils/mergeTabs'
import { isCommitDiffTab, parseCommitDiffTab } from '~/utils/commitDiffTabs'
import { isDecompiledTab, parseDecompiledTab } from '~/utils/decompiledTabs'
import { useGit } from '~/stores/git'
import { useFiles } from '~/stores/files'
import { useLanguageServers } from '~/lsp/store'
import { isFileTab, parseFileTab, tabProject } from '~/utils/fileTabs'
import { isBrowserTab, parseBrowserTab } from '~/utils/browserTabs'
import { isTerminalTab, parseTerminalTab, placeBefore, terminalTabId } from '~/utils/terminalTabs'
import { useBrowser } from '~/stores/browser'
import { chatsByProject } from '~/utils/sidebar'
import { isOrchestratorTab } from '~/utils/orchestratorTabs'
import { runIds } from '~/utils/orchestratorView'
import { useOrchestrator } from '~/stores/orchestrator'
import { demoThreads } from '~/utils/demoThreads'
import { createdBy, linkFromRef } from '~/utils/githubLinks'
import { useLinks } from '~/stores/links'
import { createPrPrompt } from '~/utils/createPr'
import { createReleasePrompt } from '~/utils/createRelease'
import { continuedTitle, handoffHistory, handoffPrompt, handoffReply, isHandoff } from '~/utils/handoff'
import { useForge } from '~/stores/forge'
import { branchFromMessage, untakenName, workdirOf, worktreeName } from '~/utils/worktrees'
import { vcsTerms } from '~/utils/vcs'
import { call } from '~/composables/useBackend'
import { isEnvPath, movedEnvPath, parseEnvPath, placeKey } from '~/utils/envPath'
import { attachHistory, flushHistory, forgetHistory, loadMoreHistory, markChanged, openHistory, type Keep } from '~/utils/chatHistory'
import type { Lineage } from '~/utils/chatLoad'
import { adoptRemote, attachRemoteChats, envOf, forgetRemote, syncEnv } from '~/utils/remoteChats'
import { computerId } from '~/utils/remoteRuns'
import type { EnvRemote } from '~/types/ipc'
import { useWindows } from '~/stores/windows'
import { chatRefs, rootIds, type ChatRef } from '~/utils/windows'
import { notifyChange } from '~/composables/notify'
import { t } from '~/i18n'
import { normalizeCache, normalizeContext } from '~/agents/context'
import { attachmentDrafts, drafts, replyDrafts } from '~/utils/drafts'
import { addedWorktree, comparable, removedWorktree, savedWorktree, type WorktreeCommand } from '~/agents/workdir'
import { isCommand, replyPrompt, steerReply } from '~/utils/replies'
import { transcript, transcriptBody } from '~/utils/transcript'
import { addCarry, calledHistory, callLabel, carryEntry, carryLead, failureOf, finalReply, findAgent, agentPromptLead, isAsk, parseAsk } from '~/utils/callAgent'
import { cleanExcerpt } from '~/utils/orchestrationSource'
import { autoStartAllowed, chatContext, chatRunReport, linkedRun, orchestrationRequest, sliceRunReport } from '~/utils/chatOrchestrator'
import { useAgentCalls } from '~/stores/agentCalls'
import { resolveChatDefaults } from '~/utils/chatDefaults'
import { allEndless } from '~/utils/backgroundWork'
import { useSlices } from '~/stores/slices'
import { chatReadOnly } from '~/composables/chatReadOnly'
import type { Note } from '~/types/slices'
import { backgroundReminder, backgroundStoppedNotice, drivenRuns, SILENT_ERROR, watchBackground, watchSilence, type BackgroundWatch, type TurnResult } from '~/utils/orchestrationEngine'
import { cleanAsk, cleanRuleRefs, draftProblem, ruleText, type RuleDraft, type RuleRef, type RuleScope } from '~/utils/approvalRules'
import { isPanelEditorTab, isPluginTab, normalizePluginTabs, parsePanelEditorTab, savedPluginTabs } from '~/plugin-host/ids'
import { emitThreadCreated, emitTurnEnd, hooks as pluginHooks, pluginBeforeSend, pluginTabs, reg as pluginReg, restorePluginTabs, runPluginSlash } from '~/plugin-host/registry'

/** Where builds before the chat history database kept chats: read once, to move them over. */
const LS_KEY = 'mango.threads.v1'
const uid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
/** Mango's own `/clear`: handled here, never sent to the agent. */
const isClear = (text: string) => /^\/clear\s*$/.test(text.trim())
/** A turn waits this long for open files to save; a slower save still lands, checked against the disk. */
const AGENT_SAVE_MS = 10_000
/** While a chat runs, its `updatedAt` moves at most this often (see `_touch`). */
const TOUCH_EVERY_MS = 5000
/** Chats running an Orchestrator job now (`runJob`): the bounded wait on background work after a reply, and what it stopped. */
interface ChatJob {
  watch: BackgroundWatch
  stopped?: string[]
  turn?: number
  cancelled: () => boolean
  onDispatch?: () => void
  dispatch?: 'uncertain' | 'started'
  /** An unattended run's turn: nobody answers it, and a hanging one is stopped (`silent`). */
  unattended?: boolean
  alive: number
  silent?: boolean
}
const jobs = new Map<string, ChatJob>()
/** Settles once every saved chat is here (`whenLoaded`). */
let allLoaded: Promise<void> = Promise.resolve()
/** Chats deleted while the others were still being read: what is under them goes too. */
const removedEarly = new Set<string>()

export interface Pane { id: string; threadId: string | null }

/** What `callAgent` is asked: who, what, and on whose behalf. */
export interface CallOptions {
  agent: AgentId
  /** One of the agent's models (its id or label); left out: the agent's default in that project. */
  model?: string | null
  effort?: string | null
  /** The question or task: the called chat's first message. */
  prompt: string
  /** The called chat's title; left out: the prompt's first line. */
  title?: string
  /** Who asked: the person (`/ask`) or the calling chat's agent (the `mango-agents` tools, `fromAgent`). */
  by: 'user' | 'agent'
  /** Ahead of the prompt to the called agent, once (`Thread.history`); `by: 'agent'` gets a short lead without. */
  history?: string
  /** The called chat exists now: its id, and who was asked ("Codex · GPT-5.5"). */
  onChat?(chatId: string, label: string): void
}

/** A persona's chat in an Orchestrator run (`createTeamChat`). */
export interface TeamChatOptions {
  run: string
  persona: string
  title: string
  agent: AgentId
  model: string
  effort?: string | null
  mode: Thread['mode']
}

/** How a call went: the called chat, and its final reply (for an error, the reason). */
export interface CallResult { chatId: string | null; status: 'done' | 'error' | 'stopped'; text: string }

/** A message written while the agent works: it waits for the turn to end unless the user sends it now. */
export interface QueuedMessage {
  directRun?: boolean
  id: string
  text: string
  attachments: Attachment[]
  /** Already in the chat (sent now, but the run could not take it): only its turn is still due. */
  shown?: boolean
  /** When the person wrote it. */
  queuedAt?: number
  replyTo?: string
  /** A steer sent during startup belongs to just this turn, even if the user later stops it. */
  steerOnStart?: number
}

/** What a running chat has going on besides its reply. Not saved: it dies with the run. */
export interface LiveState {
  /** Available after the CLI has accepted its first prompt. Removed with the run. */
  steer?: (text: string, files: Attachment[]) => Promise<boolean>
  /** Index of the original prompt when additions have arrived in the same turn. */
  steeredFrom?: number
  /** Background commands and sub-agents of the run, finished ones included until it ends. */
  tasks: BackgroundTask[]
  /** The agent has answered and only waits on background tasks. */
  idle: boolean
  /** The run is in a remote environment whose connection dropped: it goes on there while Mango reconnects. */
  reconnecting?: boolean
}

export const useThreads = defineStore('threads', {
  state: () => ({
    threads: [] as Thread[],
    /** The window shows its open chats while the others are still being read (see `load`, `whenLoaded`). Not saved. */
    loading: false,
    /** Open tabs, in order (thread ids). */
    tabs: [] as string[],
    /** One or two side-by-side chat panes. */
    panes: [{ id: 'pane-a', threadId: null }] as Pane[],
    activePaneId: 'pane-a',
    /**
     * While split, each pane has its own tab strip: the pane a tab belongs to, by tab id. Only the
     * right pane is written down; a tab without an entry is the left pane's. A tab shown in a pane
     * always belongs to that pane (see groupOf). Ignored while there is one pane.
     */
    groups: {} as Record<string, string>,
    /** Default agent for new chats. */
    defaultAgent: 'claude' as AgentId,
    /** Per chat id, while its run has background work (see LiveState). */
    live: {} as Record<string, LiveState>,
    /** Per chat id: messages waiting for the running turn to end. Not saved: it dies with the app. */
    queue: {} as Record<string, QueuedMessage[]>,
    /** Chats whose context window is being read from the CLI (`readContext`). */
    contextReading: {} as Record<string, true>,
    /**
     * Per team chat read from its environment: its status and what was going on in it, as the computer that saved it had them.
     * Loading settles both (`normalizeLoaded`), which is right for a chat nothing runs; while its run is driven
     * elsewhere (the environment's coordinator, another computer) that driver may be in the middle of a turn, and
     * `shown` puts them back. Not saved.
     */
    driven: {} as Record<string, { status: Thread['status']; open: OpenParts }>,
  }),

  getters: {
    /** Every chat by its id (the first, should two share one), so looking one up is not a walk through them all. */
    index: (s) => {
      const out = new Map<string, Thread>()
      for (const t of s.threads) if (!out.has(t.id)) out.set(t.id, t)
      return out
    },
    byId(): (id: string | null | undefined) => Thread | null {
      return id => (id ? this.index.get(id) ?? null : null)
    },
    /**
     * A chat as shown: a team chat whose run is driven elsewhere, with the status its driver saved and what is going on
     * there (`driven`), so a turn under way there reads as one here. Any other chat as it is. Only for showing: never mutate it.
     */
    shown(): (t: Thread) => Thread {
      return (t) => {
        const d = t.team ? this.driven[t.id] : undefined
        if (!d || !(useOrchestrator().chatReadOnly(t.id) || useSlices().held[t.team!.run])) return t
        return { ...t, status: d.status, messages: withOpenParts(t.messages, d.open) }
      }
    },
    // The workspace sidebar and command palette can both need every open project's list.
    // A run's team chats are listed under the run (AppSidebarOrchestrator), not among the project's chats.
    projectChats: s => chatsByProject(s.threads, runIds([...useOrchestrator().runs, ...useSlices().runs])),
    forProject(): (path: string) => Thread[] {
      return path => this.projectChats.get(path)?.live ?? []
    },
    archivedFor(): (path: string) => Thread[] {
      return path => this.projectChats.get(path)?.archived ?? []
    },
    /** The sub-agent chats a chat (or a sub-agent) started, the forks made from it and the agents it called, oldest first. */
    childrenOf: s => (id: string) =>
      s.threads.filter(t => t.parentId === id || t.forkOf === id || t.callOf === id).sort((a, b) => a.createdAt - b.createdAt),
    /** The top-level chat a sub-agent chat belongs to, whose run fills it (a top-level chat is its own). */
    rootOf(): (id: string) => Thread | null {
      return (id) => {
        let t = this.byId(id)
        for (let hops = 0; t?.parentId && hops < 32; hops++) t = this.byId(t.parentId)
        return t
      }
    },
    activePane: s => s.panes.find(p => p.id === s.activePaneId) ?? s.panes[0]!,
    activeThread(): Thread | null {
      return this.byId(this.activePane.threadId)
    },
    isSplit: s => s.panes.length > 1,
    /** The project a tab belongs to: a chat's own, or the one named in a diff or file tab's id. */
    projectOf(): (id: string | null | undefined) => string | null {
      return (id) => {
        const path = tabProject(id)
        return path ? this.ownerOf(path) : this.byId(id)?.projectPath ?? null
      }
    },
    /**
     * The project a folder belongs to: a worktree a chat works in belongs to that chat's project
     * (diff and file tabs opened from it carry the worktree's folder); anything else is its own.
     */
    ownerOf: s => (path: string): string =>
      s.threads.find(t => t.worktree === path)?.projectPath ?? path,
    /** The folder a chat works in: its top-level chat's worktree, or the project. */
    workdirFor(): (id: string | null | undefined) => string | null {
      return (id) => {
        const root = this.rootOf(id ?? '')
        return root ? workdirOf(root) : null
      }
    },
    /**
     * The working copy in view: what the Changes and Files tool windows, the branch in the titlebar
     * and a new terminal follow. The chat in the active pane decides (its worktree, or the project);
     * a diff or file tab keeps the folder it was opened from; anything else is the project.
     */
    workdir(): string | null {
      const project = useWorkspace().activeProjectPath
      if (!project) return null
      const id = this.activePane.threadId
      const tabPath = folderOfTab(id)
      if (tabPath && this.ownerOf(tabPath) === project) return tabPath
      const t = this.byId(id)
      if (t && t.projectPath === project) return this.workdirFor(t.id)
      return project
    },
    /** Every worktree folder a chat of this project works in, archived chats included. */
    worktreesOf: s => (projectPath: string): string[] =>
      [...new Set(s.threads.filter(t => t.projectPath === projectPath && t.worktree).map(t => t.worktree!))],
    /**
     * The active project's tabs, in order, plus any chat another project has in a pane (a split of
     * two repos). `tabs` holds every project's tabs; only these are on screen, so only these may be
     * put in a pane (closing a tab, split, Ctrl+1–9).
     */
    visibleTabs(): string[] {
      const path = useWorkspace().activeProjectPath
      if (!path) return []
      return this.tabs.filter(id => this.projectOf(id) === path
        || (!!this.byId(id) && this.panes.some(p => p.threadId === id)))
    },
    /** The pane whose tab strip holds a tab: the pane showing it, else the one it was put in, else the left one. */
    groupOf(): (id: string) => string {
      return (id) => {
        const shown = this.panes.find(p => p.threadId === id)
        if (shown) return shown.id
        if (this.panes.length === 1) return this.panes[0]!.id
        const g = this.groups[id]
        return g && this.panes.some(p => p.id === g) ? g : this.panes[0]!.id
      }
    },
    /** One pane's tabs (the active project's), in order: what its tab strip shows and Ctrl+1–9 count. */
    groupTabs(): (paneId: string) => string[] {
      return (paneId) => this.visibleTabs.filter(id => this.groupOf(id) === paneId)
    },
    /** Threads that need the user: shown as a count in the titlebar. */
    attentionCount: s => s.threads.filter(t => !t.archived && !t.parentId && (t.status === 'waiting' || (t.status === 'done' && !t.seen))).length,
  },

  actions: {
    /**
     * Read the chat history (a SQLite file, see `utils/chatHistory.ts`) and start saving to it.
     * The first time, chats saved by older builds in localStorage move into it.
     * Only the chats this window owns are kept (`stores/windows.ts`); only the main window has a
     * saved layout (tabs, panes): another window starts with its project's latest chat.
     *
     * The main window starting alone waits only for the chats in its tabs: the others follow (`loading`). Whatever
     * would act on a chat *not* being here (removing a worktree nobody uses, making a persona's missing chat, syncing
     * an environment) waits for `whenLoaded`. With other windows open, all are read first: who holds a sub-agent's
     * chat depends on its parents.
     */
    async load() {
      const main = useWindows().isMain
      let threads: Thread[] = []
      let layout: any = null
      let history: Awaited<ReturnType<typeof openHistory>> | null = null
      let failed = 0
      try {
        // Loading normalizes them (nothing is running after a restart…); the ones that changed by it are saved.
        history = await openHistory(normalizeLoaded)
        if (main) layout = history.layout
        if (main && !useWindows().others) {
          const shown = [layout?.tabs, layout?.panes?.map?.((p: Pane | null) => p?.threadId)].flat().filter((id): id is string => typeof id === 'string')
          threads = await history.first(shown, ownedKeep())
          this.loading = !history.empty
        } else {
          ({ threads, failed } = await history.rest(ownedKeep(), removedEarly))
        }
      } catch (e) {
        console.error('Mango could not read the chat history:', e)
        failed = 1
      }
      let migrating = false
      if (main && history?.empty !== false && !layout) {
        try {
          const old = JSON.parse(localStorage.getItem(LS_KEY) || 'null')
          if (Array.isArray(old?.threads)) { threads = old.threads.map(normalizeLoaded); layout = old; migrating = true }
        } catch { /* nothing to move */ }
      }
      try {
        // Anything that was mid-run when the app closed is no longer running (normalized above).
        this.threads = threads
        if (layout) {
          // Plugin tabs that come back; their plugins start later (a tab whose plugin is gone closes then).
          const plugins = normalizePluginTabs(layout.pluginTabs)
          restorePluginTabs(plugins)
          this.tabs = (Array.isArray(layout.tabs) ? layout.tabs : []).filter((id: string) => this.threads.some(t => t.id === id) || plugins.some(p => p.id === id) || isOrchestratorTab(id))
          this.panes = Array.isArray(layout.panes) && layout.panes.length ? layout.panes : this.panes
          this.activePaneId = this.panes.some(p => p.id === layout.activePaneId) ? layout.activePaneId : this.panes[0]!.id
          for (const p of plugins) {
            const pane = this.tabs.includes(p.id) ? this.panes.find(x => x.id === p.pane) : null
            if (pane && !pane.threadId) pane.threadId = p.id
          }
          // Builds before per-pane tab strips saved none: every tab starts in the left pane.
          const groups = layout.groups && typeof layout.groups === 'object' ? layout.groups : {}
          this.groups = Object.fromEntries(Object.entries(groups).filter(([id, pane]) => pane === 'pane-b' && this.tabs.includes(id))) as Record<string, string>
          this.defaultAgent = layout.defaultAgent in AGENTS ? layout.defaultAgent : 'claude'
        }
      } catch { /* start fresh */ }
      attachHistory({
        threads: () => this.threads,
        byId: id => this.byId(id),
        layout: !main ? undefined : () => ({
          // Diff and file tabs are views onto the disk, and a browser's page and a terminal's shell die
          // with the app: none of them is something to restore next time. A plugin's tab is when its view says so.
          tabs: this.tabs.filter(isKeptTab),
          panes: this.panes.map(p => (isViewTab(p.threadId) && !isOrchestratorTab(p.threadId) ? { ...p, threadId: null } : p)),
          groups: Object.fromEntries(Object.entries(this.groups).filter(([id]) => isKeptTab(id) && this.tabs.includes(id))),
          pluginTabs: savedPluginTabs(this.tabs, pluginTabs, this.panes),
          activePaneId: this.activePaneId, defaultAgent: this.defaultAgent,
        }),
      })
      // Statuses changed by loading (a run cut off by closing the app) are saved too (`openHistory` marked
      // those); chats moved out of localStorage are all new, which only a sweep sends.
      markChanged(migrating ? undefined : [])
      if (this.loading) allLoaded = this._loadRest(history!)
      else this._allHere(failed)
      if (migrating && await flushHistory()) localStorage.removeItem(LS_KEY)
    },

    /** The chats not in a tab, read behind the window's back and added in one go. */
    async _loadRest(history: Awaited<ReturnType<typeof openHistory>>) {
      let failed = 0
      try {
        const rest = await history.rest(ownedKeep(), removedEarly)
        failed = rest.failed
        this.threads = history.order([...toRaw(this.threads), ...rest.threads.filter(t => !this.byId(t.id))])
        this.persist(rest.orphans)
      } catch (e) {
        console.error('Mango could not read the chat history:', e)
        failed ||= 1
      } finally {
        this.loading = false
        removedEarly.clear()
        this._allHere(failed)
      }
    },

    /** Every chat this window holds is here (but `failed` ones, which could not be read): start what needs them all. */
    _allHere(failed: number) {
      // Remote projects' chats are kept in their environment too (see `utils/remoteChats.ts`).
      attachRemoteChats({
        byId: id => this.byId(id),
        threads: () => this.threads,
        // A chat still being taken up again is not this window's yet: a newer copy there says how its turn went on.
        busy: t => !resuming.has(t.id) && (isBusy(t) || isRunning(t.id)),
        adopt: incoming => this._adoptRemote(incoming),
        drop: ids => { for (const id of ids) if (this.byId(id)) this.remove(id) },
      })
      if (failed) useWorkspace().notice(t('shell.chat.unreadTitle'), t('shell.chat.unreadBody'))
      // A sub-agent's chat whose turn ended without it (its own end was not saved).
      for (const c of this.threads) if (c.run && c.parentId && this.rootOf(c.id)?.run?.id !== c.run.id) this._settleRun(c, 'error')
      void this.resumeRuns()
    },

    /**
     * Go on with the turns that run in their environments by themselves (`Thread.run`): this computer's own, and those
     * no other device follows any more. `env`: only there. `shown`: also take the ones on screen from another device.
     */
    async resumeRuns(env?: EnvRemote, shown = false) {
      if (env) void stopDue(env)
      const inPane = new Set(this.panes.map(p => p.threadId))
      for (const c of [...this.threads]) {
        const at = c.run && !c.parentId ? envOf(c.projectPath) : null
        if (!at || (env && (at.hostId !== env.hostId || at.instance !== env.instance))) continue
        void this.resumeRun(c.id, shown && inPane.has(c.id))
      }
    },

    /**
     * Take up a chat's running turn from where it was last read. While its environment is out of reach the chat says it
     * is reconnecting, when the turn is this computer's (or taken for it: `force`). Resolves once that is under way.
     */
    async resumeRun(id: string, force = false) {
      const chat = this.byId(id)
      const env = envOf(chat?.projectPath)
      if (!chat?.run || !env || chat.parentId || isBusy(chat) || isRunning(id) || resuming.has(id)) return
      const mine = force || chat.run.by === computerId()
      const turn = ++lastTurn
      resuming.set(id, turn)
      if (mine) {
        turns.set(id, turn)
        chat.status = 'running'
        this._setReconnecting(id, true)
      }
      const attaching = this._attach(id, env, turn, mine, force).finally(() => { if (resuming.get(id) === turn) resuming.delete(id) })
      if (!mine) await attaching
    },

    async _attach(id: string, env: EnvRemote, turn: number, mine: boolean, force: boolean) {
      /** The chat, while it still has that run and nobody stopped waiting for it. */
      const runId = this.byId(id)?.run?.id
      const current = () => {
        const c = this.byId(id)
        return c?.run && c.run.id === runId && (!mine || turns.get(id) === turn) ? c : null
      }
      const letGo = () => {
        const c = this.byId(id)
        if (mine && turns.get(id) === turn) { turns.delete(id); this._clearLive(id); if (c && isBusy(c)) c.status = 'working' }
        if (c && !c.run) void this._sendFollowUps(id)
      }
      for (let wait = 2000; ; wait = Math.min(wait * 2, 30_000)) {
        // Another device may have read it to its end, or further than this copy.
        if (mine) await syncEnv(env)
        const c = current()
        if (!c) return letGo()
        if (mine && c.status !== 'running') { c.status = 'running'; this._setReconnecting(id, true) }
        const cursor = runCursor(c, this.threads.filter(x => x.parentId && x.run?.id === runId))
        try {
          // First: what the run says before this window listens would be lost, and nothing was started here yet.
          await ensureListening()
          const found = await attachChatRun(c, cursor, force)
          const now = current()
          if (found.state === 'mine' && found.id) {
            if (!now) { await call('chat_run_leave', { id: found.id }).catch(() => {}); return letGo() }
            turns.set(id, turn)
            now.status = 'running'
            now.run!.by = computerId()
            this.persist(id)
            void this._goOn(id, { id: found.id, cursor })
            return
          }
          if (found.state === 'gone' && now) this._settleRun(now, 'error', t('chat.errors.runGone'))
          return letGo()
        } catch {
          // Out of reach. Another device's turn is looked at again with the next sync.
          if (!mine) return
          await new Promise(r => setTimeout(r, wait))
          if (!current()) return letGo()
        }
      }
    },

    /** Read a turn taken up again to its end, and do what follows one. */
    async _goOn(id: string, resume: { id: string; cursor: { seen: number; at: number } }) {
      const run = this.byId(id)?.run
      const carry = run?.carried ? this.byId(id)?.carry?.slice(0, run.carried) ?? null : null
      const handoff = !!run?.handoff
      if (handoff) handingOff.add(id)
      const ended = await runAgentTurn(this, id, '', [], false, { resume }).finally(() => handingOff.delete(id))
      if (!ended) return
      this._turnDone(id, carry, handoff)
      await this._sendFollowUps(id)
    },

    /** The turn goes on in its environment without this window (closing, or another device has it now). */
    _runLeft(id: string) {
      turns.delete(id)
      this._clearLive(id)
      const chat = this.byId(id)
      if (chat && isBusy(chat)) chat.status = 'working'
      this.persist(id)
    },

    /** This window goes away: the chat's turn stays in its environment when it runs there by itself. False: it does not. */
    leave(id: string): boolean {
      const chat = this.byId(id)
      // A sub-agent goes on with the turn it belongs to.
      if (chat?.parentId) return !!this.rootOf(id)?.run
      if (runsAlone(id)) { leaveRun(id); return true }
      if (!resuming.has(id)) return false
      resuming.delete(id)
      this._runLeft(id)
      return true
    },

    /** The chat's run is over without its end having been read. */
    _settleRun(chat: Thread, status: Thread['status'], why?: string) {
      delete chat.run
      for (const p of chat.messages.flatMap(m => m.parts)) {
        if (p.type === 'tool' && p.status === 'running') { p.status = 'error'; p.summary = 'did not finish' }
        if ((p.type === 'approval' || p.type === 'question') && p.state === 'pending') p.state = 'cancelled'
      }
      chat.status = status
      const last = why ? chat.messages.findLast(m => m.role === 'agent') : null
      if (last) this._pushPart(chat.id, last, { type: 'notice', level: 'error', text: why! })
      const subs = chat.parentId ? [] : this.threads.filter(c => c.parentId && c.run && this.rootOf(c.id)?.id === chat.id)
      for (const c of subs) this._settleRun(c, 'error')
      this.persist(chat.id)
    },

    /** Resolves once every saved chat is here (at once when they are): for whatever acts on a chat being absent. */
    whenLoaded(): Promise<void> {
      return allLoaded
    },

    /**
     * Save soon (debounced). With chat ids, only those chats are compared, and an id whose chat is gone
     * deletes it; without, every chat is serialised and compared (slow with a large history: name the chats
     * changed or deleted instead). The layout (tabs, panes) is compared every time.
     */
    persist(ids?: string | string[]) {
      markChanged(ids)
    },

    /** Save the layout only: tabs, panes, the default agent. */
    persistLayout() {
      markChanged([])
    },

    /* ---------- windows (see stores/windows.ts) ---------- */

    /** The chats this window holds, as window ownership sees them. */
    heldRefs(): ChatRef[] {
      return chatRefs(this.threads)
    },

    /** A chat (or its top-level chat's run) is working here: it cannot move to another window now. */
    isBusyChat(id: string): boolean {
      const t = this.byId(id)
      return !!t && this._busyChat(t)
    },
    _busyChat(t: Thread): boolean {
      const root = t.parentId ? this.rootOf(t.id) : t
      // A team's chat while this window drives its run: the run cannot follow it to another window either.
      return isBusy(t) || isRunning(t.id) || (!!root && (isBusy(root) || isRunning(root.id))) || (!!t.team && drivenRuns.has(t.team.run))
    },

    /** A chat of this project working in this window, if any. */
    busyIn(projectPath: string): Thread | null {
      return this.threads.find(t => t.projectPath === projectPath && this._busyChat(t)) ?? null
    },

    /**
     * These chats now belong to another window (saved already): drop them here, with their tabs,
     * without deleting them. Their project's other tabs (diffs, files, browsers) go too when no chat
     * of it is left.
     */
    release(ids: string[]) {
      const gone = new Set(ids)
      if (!gone.size) return
      void releaseAgents(p => gone.has(p.chat))
      const projects = new Set(this.threads.filter(t => gone.has(t.id)).map(t => t.projectPath))
      this.threads = this.threads.filter(t => !gone.has(t.id))
      for (const p of projects) if (this.threads.some(t => t.projectPath === p)) projects.delete(p)
      // With autosave, text that could not be saved stays in this window, which asks before it closes.
      const kept = new Set(useWorkspace().editorAutoSave ? this.tabs.filter(tab => isFileTab(tab) && useFiles().isUnsaved(tab)) : [])
      const leaving = (tab: string) => gone.has(tab) || (!this.byId(tab) && !kept.has(tab) && projects.has(this.projectOf(tab) ?? ''))
      for (const tab of this.tabs.filter(leaving)) {
        const browser = parseBrowserTab(tab)
        if (browser) useBrowser().forget(browser.browserId)
        if (isFileTab(tab)) useFiles().forget(tab)
      }
      for (const tab of this.tabs.filter(leaving)) delete this.groups[tab]
      this.tabs = this.tabs.filter(tab => !leaving(tab))
      // A pane that showed one of them shows the next tab of its own strip, or closes when that is empty.
      for (const p of [...this.panes]) {
        if (p.threadId && leaving(p.threadId)) { p.threadId = null; this._refill(p.id) }
      }
      if (!this.panes.some(p => p.id === this.activePaneId)) this.activePaneId = this.panes[0]!.id
      for (const id of gone) { delete this.queue[id]; delete this.live[id]; held.delete(id) }
      forgetHistory(gone)
      forgetRemote(gone)
      this.persistLayout()
    },

    /**
     * Read the chats this window owns now but does not hold (another window closed or let them go),
     * as saved by that window. A window other than the main one then shows its project's latest chat
     * when nothing is on screen.
     */
    async reclaim() {
      // Still reading: what it would find missing is on its way.
      await this.whenLoaded()
      let more: Thread[] = []
      try {
        more = await loadMoreHistory(ownedKeep(), normalizeLoaded)
      } catch (e) {
        console.error('Mango could not read the chat history:', e)
        return
      }
      const fresh = more.filter(t => !this.byId(t.id))
      if (fresh.length) {
        this.threads.push(...fresh)
        adoptRemote(fresh.map(t => t.id))
        // Statuses changed by loading (a run cut off when its window closed) are saved too.
        this.persist(fresh.map(t => t.id))
        void this.resumeRuns()
      }
      // Runs come with the project too.
      void useSlices().reclaim()
      const win = useWindows()
      if (win.isMain || this.panes.some(p => p.threadId)) return
      const spec = win.spec
      const pick = spec.kind === 'chat'
        ? this.byId(spec.threadId)
        : this.threads.filter(t => t.projectPath === useWorkspace().activeProjectPath && !t.archived && !t.parentId)
            .sort((a, b) => b.updatedAt - a.updatedAt)[0]
      if (pick) this.show(pick.id)
    },

    /**
     * Chats from a remote project's environment (saved there by another computer, or by this one
     * before): new ones are added, newer copies replace the ones here. Nothing in them runs here.
     */
    _adoptRemote(incoming: Thread[]): Thread[] {
      const out: Thread[] = []
      // Chats another window holds are that window's to take (same environment open in two windows).
      const keep = ownedKeep()
      const all = [...this.threads, ...incoming]
      for (const raw of incoming) {
        if (!this.byId(raw.id) && !keep(raw, all)) continue
        const t = normalizeLoaded(raw)
        if (t.team) this.driven[t.id] = { status: raw.status, open: markRaw(openParts(raw.messages, true)) }
        const i = this.threads.findIndex(x => x.id === t.id)
        if (i === -1) this.threads.push(t)
        else this.threads[i] = t
        out.push(this.byId(t.id)!)
      }
      if (out.length) this.persist(out.map(t => t.id))
      return out
    },

    /** Seed realistic demo threads for a project (command palette: “Load demo threads”). */
    loadDemo(projectPath: string) {
      const demo = demoThreads(projectPath)
      this.threads.push(...demo)
      for (const t of demo.slice(0, 3)) if (!this.tabs.includes(t.id)) this.tabs.push(t.id)
      this.show(demo[0]!.id)
      this.persist(demo.map(t => t.id))
    },

    /**
     * What a new chat in `projectPath` starts with: the project's own choice, else its
     * environment's (Settings > Environments), else Mango's own (Settings > Chats). `pick` is an agent the
     * caller already chose; a provider never runs in an environment, so the chat falls back to
     * Claude Code there.
     */
    defaultsFor(projectPath: string, pick?: AgentId | null) {
      const ws = useWorkspace()
      const layers = {
        project: ws.projectPrefs[projectPath],
        environment: ws.envPrefs[placeKey(projectPath)],
        defaultAgent: this.defaultAgent,
        own: ws.chatDefaults,
        remote: isEnvPath(projectPath),
        models: (agent: AgentId) => useModels().list(agent, projectPath),
      }
      const defaults = resolveChatDefaults({ ...layers, pick })
      // A provider runs in a remote project only when the user allows it there.
      return !useProviders().canRunIn(defaults.agent, projectPath)
        ? resolveChatDefaults({ ...layers, only: 'claude' })
        : defaults
    },

    /**
     * A new chat; with `worktree`, one that works in that linked worktree (see `createInWorktree`);
     * with `awaitingWorktree`, one whose worktree is made when its first message is sent
     * (see `createAwaitingWorktree`).
     */
    create(projectPath: string, agentArg?: AgentId, branch: string | null = null, worktree: string | null = null, awaitingWorktree = false): Thread {
      const project = useWorkspace().projectPrefs[projectPath]
      const defaults = this.defaultsFor(projectPath, agentArg)
      const agent = defaults.agent
      // Reuse an untouched empty chat (in the same folder, waiting for a worktree or not) instead of piling up "New chat" rows.
      const blank = this.threads.find(x => x.projectPath === projectPath && (x.worktree ?? null) === worktree && !!x.awaitingWorktree === awaitingWorktree
        && x.messages.length === 0 && x.title === 'New chat' && !x.archived && !x.parentId)
      if (blank) {
        if (agentArg) { blank.agent = agent; blank.model = defaults.model; blank.effort = defaults.effort }
        // A new chat opens where it was asked for (the active pane), even when its blank tab sits in the other one.
        this.show(blank.id, this.activePaneId)
        return blank
      }
      const t: Thread = {
        id: uid('t'),
        projectPath,
        title: 'New chat',
        agent,
        model: defaults.model,
        mode: project?.mode ?? useWorkspace().defaultMode,
        effort: defaults.effort,
        status: 'working',
        messages: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        seen: true,
        branch,
        ...(worktree ? { worktree } : {}),
        ...(awaitingWorktree && !worktree ? { awaitingWorktree: true as const } : {}),
      }
      this.threads.push(t)
      // A window that does not hold the whole project (a chat window) claims the chats it starts.
      useWindows().claimNew(t.id, projectPath)
      this.show(t.id)
      this.persist(t.id)
      emitThreadCreated(this.byId(t.id) ?? t)
      return t
    },

    /**
     * A chat that works in its own git worktree, so it can run beside the project's other chats.
     * `existing`: a worktree folder that is already there; otherwise a new one is added for
     * `branch` (a new branch from `from`, or the existing local branch when `create` is false).
     * Rejects with git's reason when the worktree cannot be made.
     */
    async createInWorktree(projectPath: string, opts: { existing?: string; branch?: string; from?: string | null; create?: boolean; agent?: AgentId }): Promise<Thread> {
      let folder = opts.existing ?? null
      let branch: string | null = null
      let env: Thread['worktreeEnv']
      if (folder) {
        const list = await call('git_worktrees', { path: projectPath }).catch(() => [])
        branch = list.find(w => w.path === folder)?.branch ?? null
      } else {
        const wt = await call('git_worktree_add', { path: projectPath, branch: opts.branch ?? '', from: opts.from ?? null, create: opts.create ?? true })
        folder = wt.path
        branch = wt.branch
        env = envCopyOf(wt)
        await useLanguageServers().worktreeMade(folder)
        // What it was made from: a new branch's starting point, when that is a branch.
        const from = opts.create === false ? null : opts.from ?? useWorkspace().openProjects.find(p => p.path === projectPath)?.branch ?? null
        if (from) useWorkspace().setWorktreeBase(folder, from)
      }
      const t = this.create(projectPath, opts.agent, branch, folder)
      if (env) {
        const made = this.byId(t.id)
        if (made) { made.worktreeEnv = env; this.persist(made.id) }
      }
      void useGit().loadWorktrees(projectPath)
      return t
    },

    /**
     * "New chat in a worktree": a chat that runs nowhere yet. Its first message names a new branch
     * and the worktree (for Unity VCS: a workspace of its own) is added for it before the agent starts
     * (`_addWorktreeFor`). Projects without version control get a plain chat.
     */
    createAwaitingWorktree(projectPath: string, agent?: AgentId, from: string | null = null): Thread {
      const project = useWorkspace().openProjects.find(p => p.path === projectPath)
      if (!project?.isGit || !vcsTerms(project.vcs).worktrees) return this.create(projectPath, agent)
      const t = this.create(projectPath, agent, null, null, true)
      if (from) this.setWorktreeFrom(t.id, from)
      return t
    },

    /** The branch a chat's worktree will be made from, picked before its first message; null: the project's current branch. */
    setWorktreeFrom(id: string, from: string | null) {
      const t = this.byId(id)
      if (!t?.awaitingWorktree || (t.worktreeFrom ?? null) === from) return
      if (from) t.worktreeFrom = from
      else delete t.worktreeFrom
      this.persist(id)
    },

    /**
     * The chat (its top-level chat, for a sub-agent) now works in `folder`: a linked worktree, or
     * the project folder itself (the agent left its worktree). `branch` when known; otherwise it is
     * read from git in that folder. Worktrees Claude Code makes itself (`<repo>/.claude/worktrees/<name>`)
     * are linked worktrees like any other. Nothing happens when nothing changed.
     */
    async moveToWorktree(id: string, folder: string, branch: string | null) {
      const t = this.rootOf(id)
      if (!t || !folder) return
      const worktree = folder === t.projectPath ? null : folder
      const git = useGit()
      if (!branch) {
        await git.refresh(folder).catch(() => {})
        // The project folder's branch is also known from the project itself.
        branch = git.status(folder)?.branch ?? (worktree ? null : useWorkspace().openProjects.find(p => p.path === folder)?.branch ?? null)
      }
      // The chat may have moved on while git was read.
      const now = this.byId(t.id)
      if (!now) return
      const same = (now.worktree ?? null) === worktree && !now.awaitingWorktree && (!branch || now.branch === branch)
      if (same) return
      if ((now.worktree ?? null) !== worktree) delete now.worktreeEnv
      now.worktree = worktree
      if (branch) now.branch = branch
      delete now.awaitingWorktree
      delete now.worktreeFrom
      this.persist(now.id)
      void git.loadWorktrees(now.projectPath)
    },

    /**
     * The agent added or removed a git worktree with git in its shell (Claude Code's EnterWorktree says so
     * itself; a `git worktree add` doesn't): the chat follows a worktree it added, and goes back to the
     * project when the one it works in was removed. `found` are the commands with their folders resolved,
     * in the project's form (an `env://` path for a remote project). Only what git then lists counts.
     * Resolves to the folder the chat moved to, or null.
     */
    async _followAgentWorktrees(id: string, found: { cmd: WorktreeCommand; at: string | null }[], ranIn: string): Promise<string | null> {
      await this.whenLoaded()
      const root = this.rootOf(id)
      if (!root || !found.length) return null
      const project = root.projectPath
      const listed = await call('git_worktrees', { path: project }).catch(() => null)
      if (!listed) return null
      // Another chat's worktree is never one this agent just made (an add that failed, on its branch).
      const others = new Set(this.threads.filter(t => t.worktree && this.rootOf(t.id)?.id !== root.id).map(t => comparable(t.worktree!)))
      const list = listed.filter(w => !others.has(comparable(w.path)))
      let to: string | null = null
      for (const { cmd, at } of found) {
        const now = this.byId(root.id)
        if (!now) return null
        if (cmd.op === 'add') {
          const wt = addedWorktree(list, project, cmd, at)
          if (!wt) continue
          // What it was made from: the commit-ish when that is a branch, else the branch it was made on.
          const branches = await useGit().loadBranchList(project).catch(() => null)
          const from = cmd.ref
            ? (branches?.local.some(b => b.name === cmd.ref) ? cmd.ref : null)
            : useGit().status(ranIn)?.branch ?? null
          if (from && !useWorkspace().worktreeBases[wt.path]) useWorkspace().setWorktreeBase(wt.path, from)
          await this.moveToWorktree(root.id, wt.path, wt.branch)
          to = wt.path
        } else if (now.worktree && removedWorktree(list, now.worktree, cmd, at)) {
          await this.moveToWorktree(root.id, project, null)
          to = project
        }
      }
      return to
    },

    /**
     * Add the worktree a chat waits for: a new branch named after its first message (`-2`, `-3` …
     * when that branch or folder is taken), from the project's HEAD. Rejects with git's reason.
     * Unity VCS: a child of the project's branch (`/main/task/fix-the-login`) in a new workspace,
     * which downloads the branch's files first, so this can take minutes on a big project.
     */
    async _addWorktreeFor(id: string) {
      // A turn sent after the one that began this was stopped waits for the same worktree.
      let added = addingWorktree.get(id)
      if (!added) {
        added = this._makeWorktreeFor(id).finally(() => addingWorktree.delete(id))
        addingWorktree.set(id, added)
      }
      return added
    },

    async _makeWorktreeFor(id: string) {
      const t = this.byId(id)
      if (!t?.awaitingWorktree) return
      const path = t.projectPath
      const first = t.messages.find(m => m.role === 'user')
      const firstText = first?.parts.map(p => (p.type === 'text' ? p.text : '')).join(' ') ?? ''
      const base = branchFromMessage(firstText || t.title)
      const [branches, trees] = await Promise.all([
        useGit().loadBranchList(path).catch(() => null),
        call('git_worktrees', { path }).catch(() => []),
      ])
      // Made from the branch picked before the first send, else the project's own.
      const from = t.worktreeFrom ?? null
      const madeFrom = from ?? branches?.current ?? null
      // Unity VCS names the new branch as a child of the current one: its siblings' last parts are taken.
      const current = branches?.current
      const children = vcsTerms(useWorkspace().openProjects.find(p => p.path === path)?.vcs).pathBranches && current
        ? (branches?.local ?? []).map(b => b.name).filter(n => n.startsWith(`${current}/`)).map(n => n.slice(current.length + 1))
        : []
      const taken = [
        ...(branches?.local.map(b => b.name) ?? []),
        ...children,
        ...trees.flatMap(w => [worktreeName(w.path), ...(w.branch ? [w.branch] : [])]),
      ]
      let failure: unknown = null
      // A name taken since the list was read (or one the list missed) is tried again with the next number.
      for (let attempt = 0; attempt < 4; attempt++) {
        const branch = untakenName(base, taken)
        try {
          const wt = await call('git_worktree_add', { path, branch, from, create: true })
          await useLanguageServers().worktreeMade(wt.path)
          if (madeFrom) useWorkspace().setWorktreeBase(wt.path, madeFrom)
          await this.moveToWorktree(id, wt.path, wt.branch ?? branch)
          const env = envCopyOf(wt)
          const moved = this.rootOf(id)
          if (env && moved && moved.worktree === wt.path) { moved.worktreeEnv = env; this.persist(moved.id) }
          return
        } catch (e) {
          failure = e
          if (!/already (exists|checked out|used)|not empty/i.test(errorText(e))) break
          taken.push(branch)
        }
      }
      throw failure
    },

    /**
     * Remove the worktree a chat works in (its branch stays). Every chat that worked there goes
     * back to the project folder. Rejects with the reason (uncommitted changes, unless `force`).
     */
    async removeWorktree(id: string, force = false) {
      const chat = this.byId(id)
      if (!chat?.worktree) return
      return this.removeWorktreeAt(chat.projectPath, chat.worktree, force)
    },

    /**
     * Remove the worktree folder `folder` of `projectPath` (its branch stays), with its folder.
     * Refuses while a chat works there; every chat that worked there goes back to the project.
     * Rejects with the reason (uncommitted changes, unless `force`).
     */
    async removeWorktreeAt(projectPath: string, folder: string, force: boolean | 'cleanup' = false) {
      // Who works there is known only then.
      await this.whenLoaded()
      const users = this.threads.filter(x => x.worktree === folder)
      const { pathBranches } = vcsTerms(useWorkspace().openProjects.find(p => p.path === projectPath)?.vcs)
      if (users.some(x => this.isBusyChat(x.id))) throw new Error(t('chat.errors.worktreeBusy', { term: t(pathBranches ? 'chat.terms.workspace' : 'chat.terms.worktree') }))
      // A process in the folder would keep Windows from removing it.
      await releaseAgents(p => p.folder === folder)
      await useFiles().aroundChange([folder], () => call('git_worktree_remove', {
        path: projectPath, worktree: folder, force: force === true, cleanupOnly: force === 'cleanup',
      }))
      this.forgetWorktree(projectPath, folder)
    },

    /**
     * A worktree folder of `projectPath` was removed (here or with its branch): the chats that
     * worked there go back to the project folder, and tabs opened from it close.
     */
    forgetWorktree(projectPath: string, folder: string) {
      // The chats not read yet follow once they are here.
      if (this.loading) void this.whenLoaded().then(() => this.forgetWorktree(projectPath, folder))
      const users = this.threads.filter(x => x.worktree === folder)
      for (const x of users) { x.worktree = null; delete x.worktreeEnv }
      // Diff and file tabs opened from the folder show nothing now.
      for (const tab of [...this.tabs]) {
        if (folderOfTab(tab) === folder) this.closeTab(tab)
      }
      const git = useGit()
      delete git.repos[folder]
      useWorkspace().setWorktreeBase(folder, null)
      void git.loadWorktrees(projectPath).then(() => git.staleWorktreeStates([projectPath]))
      if (users.length) this.persist(users.map(x => x.id))
    },

    /**
     * Show a tab. In `paneId` when given (it moves to that pane's strip); otherwise where it already
     * is: the pane showing it, or the pane whose strip holds it. A tab not open yet opens in the active pane.
     */
    show(id: string, paneId?: string) {
      const isNew = !this.tabs.includes(id)
      if (isNew) this.tabs.push(id)
      const from = this.panes.find(p => p.threadId === id)
      const pane = (paneId ? this.panes.find(p => p.id === paneId) : null)
        ?? from
        ?? (isNew ? this.activePane : this.panes.find(p => p.id === this.groupOf(id)))
        ?? this.panes[0]!
      const at = this.tabs.indexOf(id)
      if (from && from !== pane) from.threadId = null
      pane.threadId = id
      this._setGroup(id, pane.id)
      this.activePaneId = pane.id
      // The pane it moved out of shows its strip's next tab, or closes when its strip is empty now.
      if (from && from !== pane) this._refill(from.id, at)
      const t = this.byId(id)
      if (t) {
        const ws = useWorkspace()
        if (t.projectPath === ws.activeProjectPath && !ws.sidebarFolds[t.projectPath]?.open) {
          ws.revealProject(t.projectPath)
          ws.persist()
        }
      }
      // Saving a chat serialises all of it: only when showing it changed it (seen now), otherwise the tabs alone.
      if (t && !t.seen && (t.status === 'working' || t.status === 'done')) {
        t.seen = true
        this.persist(id)
      } else this.persistLayout()
    },

    /** Put a tab in a pane's strip (the left one: no entry, see `groups`). */
    _setGroup(id: string, paneId: string) {
      if (this.panes.length > 1 && paneId !== this.panes[0]!.id) this.groups[id] = paneId
      else delete this.groups[id]
    },

    /**
     * A pane shows nothing now: give it the tab of its own strip nearest to `near` (an index in `tabs`)
     * that no other pane shows. A split pane whose strip is empty closes; the only pane stays empty.
     */
    _refill(paneId: string, near = 0) {
      const pane = this.panes.find(p => p.id === paneId)
      if (!pane || pane.threadId) return
      const free = this.groupTabs(paneId).filter(x => !this.panes.some(p => p.threadId === x))
      const next = free.reduce<string | null>((best, x) =>
        best === null || Math.abs(this.tabs.indexOf(x) - near) < Math.abs(this.tabs.indexOf(best) - near) ? x : best, null)
      if (next) pane.threadId = next
      else if (this.panes.length > 1) this.closePane(paneId)
    },

    closeTab(id: string, discard = false) {
      const i = this.tabs.indexOf(id)
      if (i === -1) return
      const files = !discard && isFileTab(id) ? useFiles() : null
      if (files?.isUnsaved(id)) {
        // With autosave it closes once it has saved, and asks only when that fails.
        if (useWorkspace().editorAutoSave) {
          void files.closeWhenSaved(id)
          return
        }
        // A file with unsaved edits asks first, in its own pane.
        this.show(id)
        files.askClose(id)
        return
      }
      const diff = parseDiffTab(id)
      if (diff) useGit().closeDiff(diff.projectPath, diff.key)
      // The merge editor's Result is the file's own open copy: it stays while either tab shows it.
      if (isFileTab(id) && !this.tabs.some(x => x !== id && mergeResultTab(x) === id)) useFiles().forget(id)
      const result = mergeResultTab(id)
      if (result && !this.tabs.includes(result)) {
        const files = useFiles()
        // Unsaved resolutions are not thrown away: the file's own tab takes the merge tab's place.
        if (!discard && files.isUnsaved(result)) {
          this.replaceTab(id, result)
          files.pin(result)
          return
        }
        files.forget(result)
      }
      const browser = parseBrowserTab(id)
      if (browser) useBrowser().forget(browser.browserId)
      if (isPluginTab(id)) delete pluginTabs[id]
      // A panel tab is closed wherever it is (it can be opened again, into the panel).
      const panelTab = parsePanelEditorTab(id)
      if (panelTab) return useWorkspace().closePanelTab(panelTab.ref)
      this.removeTab(id)
      // Closing a terminal's tab ends its shell, as closing it in the panel does.
      const term = parseTerminalTab(id)
      if (term) useWorkspace().closeTerminal(term.terminalId)
    },

    /** Take a tab out of the strip and the panes, with nothing else: what it showed lives on (a terminal moving back to the panel). */
    removeTab(id: string) {
      const i = this.tabs.indexOf(id)
      if (i === -1) return
      const shownIn = this.panes.filter(p => p.threadId === id)
      this.tabs.splice(i, 1)
      delete this.groups[id]
      // The neighbouring tab of the same pane's strip takes its place (the strips only hold the active
      // project's tabs: another project's chat would run in that other project's folder). A split
      // pane left with an empty strip closes.
      for (const p of shownIn) { p.threadId = null; this._refill(p.id, i) }
      this.persistLayout()
    },

    /** Put a tab in the strip before `before` (null: at the end), moving it when it is open already; into `paneId`'s strip when given. */
    placeTab(id: string, before: string | null, paneId?: string) {
      this.tabs = placeBefore(this.tabs, id, before)
      if (paneId && !this.panes.some(p => p.threadId === id)) this._setGroup(id, paneId)
      this.persistLayout()
    },

    /**
     * Show a tab in one pane (a terminal can be drawn in one place): it moves to that pane's strip,
     * and the pane it left shows its strip's next tab. 'split' opens it in a new pane on the right.
     */
    showOnly(id: string, paneId: string | 'split') {
      if (paneId === 'split' && this.panes.length === 1) {
        this.split(id)
        return
      }
      this.show(id, paneId === 'split' ? this.panes[1]!.id : paneId)
      this.persistLayout()
    },

    /** Add a tab without showing it, after `after` when that is open (else at the end), in `after`'s strip (else the active pane's). */
    addTab(id: string, after: string | null = null) {
      if (this.tabs.includes(id)) return
      const at = after ? this.tabs.indexOf(after) : -1
      if (at >= 0) this.tabs.splice(at + 1, 0, id)
      else this.tabs.push(id)
      this._setGroup(id, at >= 0 ? this.groupOf(after!) : this.activePaneId)
    },

    /**
     * Show `id` in the pane beside the one showing `beside` (the active pane when that is not
     * on screen), splitting when there is one pane; its tab goes into that pane's strip. The focus
     * stays where it was unless `focus`: a browser an agent or a link opens must not take the
     * keyboard from the chat.
     */
    showBeside(id: string, beside: string | null, focus = false) {
      const keep = this.activePaneId
      if (!this.panes.some(p => p.threadId === id)) {
        const anchor = this.panes.find(p => p.threadId === beside) ?? this.activePane
        this.addTab(id, beside)
        if (this.panes.length === 1) this.split(id)
        else this.show(id, this.panes.find(p => p.id !== anchor.id)!.id)
      }
      const target = this.panes.find(p => p.threadId === id)
      this.activePaneId = focus || !target || !this.panes.some(p => p.id === keep) ? target?.id ?? this.panes[0]!.id : keep
      this.persistLayout()
    },

    /** Show `next` in the place of the tab `old` (browsing diffs reuses one tab instead of piling them up). */
    replaceTab(old: string, next: string) {
      const i = this.tabs.indexOf(old)
      if (i === -1 || this.tabs.includes(next)) {
        this.show(next)
        if (i !== -1 && old !== next) this.closeTab(old)
        return
      }
      this.tabs[i] = next
      if (this.groups[old]) this.groups[next] = this.groups[old]!
      delete this.groups[old]
      for (const p of this.panes) if (p.threadId === old) p.threadId = next
      const diff = parseDiffTab(old)
      if (diff) useGit().closeDiff(diff.projectPath, diff.key)
      const result = mergeResultTab(old)
      if (result && result !== next && !this.tabs.includes(result) && !useFiles().isUnsaved(result)) useFiles().forget(result)
    },

    focusPane(paneId: string) {
      this.activePaneId = paneId
      const t = this.byId(this.panes.find(p => p.id === paneId)?.threadId)
      if (t && (t.status === 'working' || t.status === 'done')) t.seen = true
    },

    /**
     * Open a second pane to the right with its own tab strip, holding `threadId` or the active project's
     * next tab (moved out of the left strip). Already split: show `threadId` in the right pane.
     */
    split(threadId?: string) {
      if (this.panes.length > 1) {
        if (threadId) this.show(threadId, this.panes[1]!.id)
        return
      }
      const left = this.panes[0]!
      const next = threadId ?? this.visibleTabs.find(id => id !== left.threadId) ?? null
      if (next && !this.tabs.includes(next)) this.tabs.push(next)
      // A fresh split: the project's tabs all start on the left, but the one moving right.
      for (const id of this.visibleTabs) delete this.groups[id]
      this.panes.push({ id: 'pane-b', threadId: next })
      if (next) this.groups[next] = 'pane-b'
      this.activePaneId = 'pane-b'
      // It was on the left: the left pane shows its next tab (with none, there is nothing to split).
      if (next && left.threadId === next) { left.threadId = null; this._refill(left.id, this.tabs.indexOf(next)) }
      this.persistLayout()
    },

    /** Close a pane; its tabs join the other pane's strip. */
    closePane(paneId: string) {
      if (this.panes.length === 1) return
      for (const id of this.visibleTabs) delete this.groups[id]
      this.panes = this.panes.filter(p => p.id !== paneId)
      this.panes[0]!.id = 'pane-a'
      this.activePaneId = 'pane-a'
      this.persistLayout()
    },

    /**
     * Move a chat within its project's list, next to `targetId`. From then on
     * that project keeps the hand-made order (new chats still arrive on top).
     */
    reorder(id: string, targetId: string, where: 'before' | 'after') {
      const t = this.byId(id)
      if (!t || id === targetId) return
      const ids = this.forProject(t.projectPath).map(x => x.id).filter(x => x !== id)
      const at = ids.indexOf(targetId)
      if (at === -1) return
      ids.splice(where === 'before' ? at : at + 1, 0, id)
      const moved: string[] = []
      ids.forEach((x, i) => { const th = this.byId(x); if (th && th.order !== i) { th.order = i; moved.push(x) } })
      this.persist(moved)
    },
    /** Keyboard / menu version of dragging: one place up or down. */
    move(id: string, by: -1 | 1) {
      const t = this.byId(id)
      if (!t) return
      const ids = this.forProject(t.projectPath).map(x => x.id)
      const target = ids[ids.indexOf(id) + by]
      if (target) this.reorder(id, target, by < 0 ? 'before' : 'after')
    },
    /**
     * An environment's instance was renamed: chats in it follow it to `env://<hostId>/<to>/…` (the
     * agent's session lives in the same folder inside, so it resumes). Diff, file and browser tabs of
     * it close: their ids carry the old place.
     */
    moveEnvInstance(hostId: string, from: string, to: string) {
      // The chats not read yet follow once they are here.
      if (this.loading) void this.whenLoaded().then(() => this.moveEnvInstance(hostId, from, to))
      for (const id of [...this.tabs]) {
        const moved = movedEnvPath(tabProject(id), hostId, from, to)
        if (!moved) continue
        // A terminal's shell keeps running: its tab follows the project instead of closing.
        const term = parseTerminalTab(id)
        if (term) this.replaceTab(id, terminalTabId(moved, term.terminalId))
        else this.closeTab(id)
      }
      const moved: string[] = []
      for (const t of this.threads) {
        const path = movedEnvPath(t.projectPath, hostId, from, to)
        if (path) t.projectPath = path
        const wt = movedEnvPath(t.worktree, hostId, from, to)
        if (wt) t.worktree = wt
        if (path || wt) moved.push(t.id)
      }
      this.persist(moved)
    },

    /** Forget the hand-made order of a project: newest first again. */
    resetOrder(projectPath: string) {
      const reset = this.threads.filter(t => t.projectPath === projectPath && t.order !== undefined)
      for (const t of reset) delete t.order
      this.persist(reset.map(t => t.id))
    },

    /** Set a chat's status by hand: Working, or Settled (the sidebar mark). While an agent runs, the run owns the status.
     *  Settling puts the chat away: its tab (and a pane left empty by it) closes, as archiving does. */
    setStatus(id: string, status: 'working' | 'done') {
      const t = this.byId(id)
      if (!t || isBusy(t)) return
      t.status = status
      t.seen = true
      t.archived = false
      if (status === 'done') {
        this.closeTab(id)
        void releaseAgents(p => p.chat === id)
      }
      this.persist(id)
    },

    /** Put a chat away: it leaves the list and its tab closes, nothing is deleted. */
    archive(id: string) {
      const t = this.byId(id)
      if (!t || isBusy(t)) return
      t.archived = true
      t.seen = true
      this.closeTab(id)
      void releaseAgents(p => p.chat === id)
      this.persist(id)
    },

    unarchive(id: string) {
      const t = this.byId(id)
      if (!t) return
      t.archived = false
      this.persist(id)
    },

    rename(id: string, title: string) {
      const t = this.byId(id)
      if (t && title.trim()) { t.title = title.trim(); this.persist(id) }
    },

    /** Delete a chat, with the sub-agent chats under it. */
    remove(id: string) {
      const doomed = new Set([id])
      for (let grew = true; grew;) {
        grew = false
        for (const t of this.threads) if (t.parentId && doomed.has(t.parentId) && !doomed.has(t.id)) { doomed.add(t.id); grew = true }
      }
      void releaseAgents(p => doomed.has(p.chat))
      // A turn in its environment ends with its chat.
      const gone = this.byId(id)
      if (gone?.run && !gone.parentId) { leaveRun(id); void stopRunOf(gone) }
      for (const x of doomed) { this.closeTab(x); delete this.queue[x]; held.delete(x) }
      this.threads = this.threads.filter(t => !doomed.has(t.id))
      for (const p of this.panes) if (p.threadId && doomed.has(p.threadId)) p.threadId = null
      if (this.loading) for (const x of doomed) removedEarly.add(x)
      // The ids of chats gone delete their rows.
      this.persist([...doomed])
    },

    /** `model`: the new agent's model to run (what its new chats start with when left out). */
    setAgent(id: string, agent: AgentId, model?: string) {
      const t = this.byId(id)
      if (!t) return
      if (t.agent !== agent) {
        const defaults = model ? null : this.defaultsFor(t.projectPath, agent)
        const own = defaults?.agent === agent ? defaults : null
        t.agent = agent
        t.model = model ?? own?.model ?? AGENTS[agent].models[0]!.id
        t.effort = own?.effort ?? null
        // Each CLI keeps its own conversation; the other agent starts fresh.
        t.sessionId = null
        t.context = undefined
      }
      this.defaultAgent = agent
      this.persist(id)
    },

    /** The sidebar's agent choice: for the chat on screen, and for new chats from now on. */
    chooseAgent(agent: AgentId) {
      const open = this.activeThread
      if (open && !open.parentId) this.setAgent(open.id, agent)
      else {
        this.defaultAgent = agent
        this.persistLayout()
      }
    },

    /** `efforts`: the levels the new model accepts; an effort it doesn't know is dropped. */
    /**
     * A chat shown without a context reading (one from before Mango kept them) gets one from its
     * CLI, without a turn: once per chat while the app runs, since Claude Code notes the visit in
     * its session file. Codex cannot say without a turn; its chats wait for their next reply.
     */
    async readContext(id: string) {
      const t = this.byId(id)
      // A reading without the window (a live one from a turn that stopped) still needs one.
      if (!t || t.parentId || (t.context?.max ?? 0) > 0 || !t.sessionId || isRunning(id) || contextTried.has(id)) return
      contextTried.add(id)
      const session = t.sessionId
      this.contextReading[id] = true
      let stored = false
      try {
        const usage = await readAgentContext(t.agent, this.workdirFor(id) ?? t.projectPath, session, t.model)
        const now = this.byId(id)
        // A run that started meanwhile reports its own, newer reading.
        if (!usage || !now || now.sessionId !== session || isRunning(id) || (now.context?.max ?? 0) > 0) return
        now.context = usage
        this.persist(id)
        stored = true
      } catch { /* no reading: the ring stays empty until the next reply */ } finally {
        // A failed look is tried again on the next open, rather than leaving the chat empty for good.
        if (!stored) contextTried.delete(id)
        delete this.contextReading[id]
      }
    },

    setModel(id: string, model: string, efforts?: string[]) {
      const t = this.byId(id)
      if (!t) return
      t.model = model
      if (t.effort && efforts && !efforts.includes(t.effort)) t.effort = null
      this.persist(id)
    },

    setEffort(id: string, effort: string | null) {
      const t = this.byId(id)
      if (t) { t.effort = effort; this.persist(id) }
    },

    setMode(id: string, mode: Thread['mode']) {
      const t = this.byId(id)
      if (t) { t.mode = mode; this.persist(id) }
    },

    /** New messages wait while the agent works. An explicit reply adds context to that turn. */
    async send(id: string, text: string, attachments: Attachment[] = [], replyTo?: string, fromComposer = false) {
      const t = this.byId(id)
      // A sub-agent's chat is written by its parent's run only.
      if (!t || t.parentId || (!text.trim() && !attachments.length)) return
      // A team chat whose run another computer or the environment's coordinator drives: it is in that conversation.
      if (this._drivenAway(id)) return
      if (this._ofSlices(id)) return this._sendToRun(id, text, attachments)
      const directRun = fromComposer && orchestrationRequest(text) !== null
      // Plugins: their own slash commands, then their `onBeforeSend` hooks (only awaited when there are any).
      if (!directRun && (pluginReg.slashCommands.length || pluginHooks.beforeSend.length)) {
        const plugged = await this._pluginSend(t, text, attachments)
        if (!plugged || (!plugged.text.trim() && !plugged.attachments.length)) return
        ;({ text, attachments } = plugged)
      }
      if (replyTo && (directRun || isCommand(text) || !t.messages.some(m => m.id === replyTo))) replyTo = undefined
      t.archived = false // writing in an archived chat brings it back
      // Its turn still runs, unwatched or on another device: the message is for that one.
      if (t.run && !isBusy(t)) await this.resumeRun(id, true)
      if (isBusy(t)) {
        const queued = { directRun, id: uid('q'), text: text.trim(), attachments, replyTo, queuedAt: Date.now() }
        ;(this.queue[id] ??= []).push(queued)
        if (steerReply(t.agent, !!replyTo, queued.text)) await this.steer(id, queued.id)
        return
      }
      held.delete(id)
      this._appendUser(t, text.trim(), attachments, replyTo)
      await this._runTurn(t.id, replyPrompt(t.messages, text.trim(), replyTo), attachments, false, undefined, directRun)
      await this._sendFollowUps(t.id)
    },

    /**
     * What plugins make of a message before it goes: a plugin's `/command` runs (and may hand back the
     * text to send instead), then each `onBeforeSend` hook may change it or cancel it (null). Slash
     * commands (Mango's and the CLI's) are not handed to the hooks: rewritten, they would break.
     */
    async _pluginSend(t: Thread, text: string, attachments: Attachment[]): Promise<{ text: string; attachments: Attachment[] } | null> {
      const projectPath = this.workdirFor(t.id) ?? t.projectPath
      const slash = await runPluginSlash(text, { threadId: t.id, agent: t.agent, projectPath })
      if (slash) {
        if (slash.send === null) return null
        text = slash.send
      }
      if (isCommand(text)) return { text, attachments }
      return pluginBeforeSend({ threadId: t.id, text, attachments, agent: t.agent, projectPath })
    },

    /** Deliver early additions once the CLI can take them. Explicitly queued messages stay put. */
    async _onSteerReady(id: string, steer: NonNullable<LiveState['steer']>) {
      const turn = turns.get(id)
      if (!turn || handingOff.has(id) || held.has(id)) return
      this._liveFor(id).steer = steer
      const early = this.queue[id]?.filter(q => q.steerOnStart === turn) ?? []
      for (const q of early) {
        if (turns.get(id) !== turn || this.live[id]?.steer !== steer) break
        await this.steer(id, q.id)
      }
    },

    /**
     * Give a waiting message to the running turn now: the agent reads it at its next step. A turn
     * that cannot take it (or none running) answers it as the next turn.
     */
    async steer(id: string, queuedId: string) {
      const t = this.byId(id)
      const list = this.queue[id]
      const i = list?.findIndex(q => q.id === queuedId) ?? -1
      if (!t || !list || i < 0 || !isBusy(t) || held.has(id) || handingOff.has(id) || list[i]!.directRun || isCommand(list[i]!.text)) return
      const live = this.live[id]
      const steer = live?.steer
      if (!live || !steer) {
        list[i]!.steerOnStart = turns.get(id)
        return
      }
      const [q] = list.splice(i, 1) as [QueuedMessage]
      if (!list.length) delete this.queue[id]
      if (!live.idle) live.steeredFrom ??= t.messages.findLastIndex(m => m.role === 'user')
      this._appendUser(t, q.text, q.attachments, q.replyTo, q.queuedAt)
      const prompt = replyPrompt(t.messages, q.text, q.replyTo)
      const turn = turns.get(id)
      await this._saveFilesOf(id)
      // A stop or turn change while files saved leaves the message with the queue.
      if (!held.has(id) && turns.get(id) === turn && this.live[id]?.steer === steer && await steer(prompt, q.attachments)) return
      const waiting = this.queue[id] ?? (this.queue[id] = [])
      waiting.unshift({ ...q, shown: true })
      // The turn may have ended while the steer was being tried: nothing else would send it then.
      if (!isBusy(t)) await this._sendFollowUps(id)
    },

    /** The chat belongs to a run of slices (`stores/slices.ts`): what is written in it goes to the run. */
    _ofSlices(id: string): boolean {
      return !!this.byId(id)?.team && !!useSlices().ofChat(id)
    },
    /** The person's words in a chat of a run. What cannot be handed over goes back to the box, with the reason in the chat. */
    async _sendToRun(id: string, text: string, attachments: Attachment[]) {
      const problem = isCommand(text) ? t('sliceStore.chat.command') : await useSlices().write(id, text.trim(), attachments)
      if (!problem) return
      if (text && !drafts.get(id)) drafts.set(id, text)
      if (attachments.length && !attachmentDrafts.get(id)?.length) attachmentDrafts.set(id, attachments)
      useWorkspace().notice(t('sliceStore.chat.notSent'), problem)
    },
    /** The person's words to a run in the chat of the agent they are for: once, however often it is asked. */
    showWords(id: string, note: Pick<Note, 'id' | 'text' | 'attachments'>): boolean {
      const chat = this.byId(id)
      const messageId = `m-${note.id}`
      if (!chat || chat.messages.some(m => m.id === messageId)) return false
      this._appendUser(chat, note.text, note.attachments ?? [])
      chat.messages.at(-1)!.id = messageId
      this.persist(id)
      return true
    },

    /**
     * Hands `text` to the chat's running turn now, as a message from Mango (an Orchestrator message for its lead: Steer
     * now), or, with `words`, shown as those words of the person's. True when the turn took it; false when there is no turn that can (nothing is queued then: the run's own job
     * brings the message to the lead later).
     */
    async steerTurn(id: string, text: string, words?: Note): Promise<boolean> {
      const t = this.byId(id)
      const live = this.live[id]
      const steer = live?.steer
      if (!t || !text.trim() || !isBusy(t) || !live || !steer || held.has(id) || handingOff.has(id)) return false
      const turn = turns.get(id)
      const before = t.messages.length
      const from = live.idle ? undefined : t.messages.findLastIndex(m => m.role === 'user')
      const shown = words ? this.showWords(id, words) : (this._appendUser(t, text, []), true)
      const msg = t.messages[t.messages.length - 1]!
      if (!words) msg.fromAgent = true
      if (turns.get(id) === turn && this.live[id]?.steer === steer && await steer(text, [])) {
        if (from !== undefined) this.live[id]!.steeredFrom ??= from
        this.persist(id)
        return true
      }
      // Not taken: the message leaves the chat again.
      const at = shown ? t.messages.indexOf(msg) : -1
      if (at >= before) t.messages.splice(at, 1)
      this.persist(id)
      return false
    },

    /** Take a waiting message back without sending it. */
    dropQueued(id: string, queuedId: string) {
      const rest = (this.queue[id] ?? []).filter(q => q.id !== queuedId)
      if (rest.length) this.queue[id] = rest
      else delete this.queue[id]
    },

    /** Keep a message (or let it go): it is listed under "Pinned" in the chat's message list. */
    togglePin(id: string, messageId: string) {
      const m = this.byId(id)?.messages.find(x => x.id === messageId)
      if (!m) return
      if (m.pinned) delete m.pinned
      else m.pinned = true
      this.persist(id)
    },

    /**
     * Cut a chat back to just before message `index`. The CLI's session cannot be rewound, so the next
     * turn starts a fresh one and gets what came before as text (`Thread.history`).
     */
    _cutBack(t: Thread, index: number) {
      t.messages.splice(index)
      t.sessionId = null
      t.context = undefined
      // The calls it made are in the messages kept, which go along as text.
      delete t.carry
      const earlier = transcript(t.messages)
      if (earlier) t.history = earlier
      else delete t.history
      this.persist(t.id)
    },

    /** Messages that would go if the chat were cut back at `messageId` (the message itself included). */
    cutCount(id: string, messageId: string): number {
      const t = this.byId(id)
      const i = t?.messages.findIndex(m => m.id === messageId) ?? -1
      return t && i >= 0 ? t.messages.length - i : 0
    },

    /** Replace one of your messages and run it again: it and everything after it make way. */
    async editMessage(id: string, messageId: string, text: string) {
      const t = this.byId(id)
      const i = t?.messages.findIndex(m => m.id === messageId) ?? -1
      const old = t?.messages[i]
      if (!t || !old || old.role !== 'user' || t.parentId || isBusy(t) || t.run || this._drivenAway(id) || this._ofSlices(id) || (!text.trim() && !old.attachments?.length)) return
      const attachments = old.attachments ?? []
      this._cutBack(t, i)
      await this.send(id, text, attachments, old.replyTo)
    },

    /** Ask again: an answer and everything after it make way, and the message before it runs once more. */
    async regenerate(id: string, messageId: string) {
      const t = this.byId(id)
      const i = t?.messages.findIndex(m => m.id === messageId) ?? -1
      if (!t || i < 0 || t.parentId || isBusy(t) || t.run || this._drivenAway(id) || this._ofSlices(id)) return
      let ask = i
      while (ask >= 0 && t.messages[ask]!.role !== 'user') ask--
      const old = t.messages[ask]
      if (!old || old.fromAgent) return
      const text = old.parts.map(p => (p.type === 'text' ? p.text : '')).join('')
      await this.editMessage(id, old.id, text)
    },

    /**
     * A new chat that continues from a message: it holds the conversation up to and including it, in
     * the same folder and with the same settings. The agent gets the earlier part as text.
     */
    branchFrom(id: string, messageId: string): Thread | null {
      const src = this.byId(id)
      const i = src?.messages.findIndex(m => m.id === messageId) ?? -1
      if (!src || i < 0 || src.parentId) return null
      const now = Date.now()
      const ids = new Map<string, string>()
      const kept = src.messages.slice(0, i + 1).map((m): Message => {
        const copy = JSON.parse(JSON.stringify(m)) as Message
        delete copy.pinned
        // A question or approval that was still open stays open only in the chat it was asked in.
        copy.parts = copy.parts.filter(p => !awaitsUser(p))
        if (copy.replyTo) copy.replyTo = ids.get(copy.replyTo)
        copy.id = uid('m')
        ids.set(m.id, copy.id)
        return copy
      }).filter(m => m.parts.length || m.attachments?.length)
      const t: Thread = {
        id: uid('t'),
        projectPath: src.projectPath,
        title: `${src.title} (branch)`,
        agent: src.agent,
        model: src.model,
        mode: src.mode,
        effort: src.effort ?? null,
        status: 'working',
        messages: kept,
        createdAt: now,
        updatedAt: now,
        seen: true,
        branch: src.branch ?? null,
        forkOf: src.id,
        // The copy a run's chat works in belongs to the run, and is removed with it.
        ...(src.worktree && !this._ofSlices(id) ? { worktree: src.worktree } : {}),
      }
      const earlier = transcript(kept)
      if (earlier) t.history = earlier
      this.threads.push(t)
      useWindows().claimNew(t.id, src.projectPath)
      this.show(t.id)
      this.persist(t.id)
      emitThreadCreated(this.byId(t.id) ?? t)
      return t
    },

    /** A user message into the chat (the title follows the first one). */
    _appendUser(t: Thread, text: string, attachments: Attachment[], replyTo?: string, writtenAt?: number) {
      const now = Date.now()
      const msg: Message = {
        id: uid('m'),
        role: 'user',
        parts: text ? [{ type: 'text', text }] : [],
        createdAt: now,
        // Only worth a note when it waited a while for the turn before it.
        ...(writtenAt && now - writtenAt > 5000 ? { writtenAt } : {}),
      }
      if (replyTo) msg.replyTo = replyTo
      if (attachments.length) msg.attachments = attachments.map(a => ({ ...a }))
      t.messages.push(msg)
      const asked = isAsk(text) ? parseAsk(text, useAgentCalls().callable(t.projectPath)) : null
      if (asked?.ok && t.title === 'New chat') t.title = titleFrom(asked.question)
      else if (t.title === 'New chat' && !isClear(text) && !isHandoff(text) && !isAsk(text)) t.title = createPrPrompt(text) ? (useForge().providerOf(t.projectPath) === 'gitlab' ? 'Create a merge request' : 'Create a pull request') : createReleasePrompt(text) ? 'Create a release' : titleFrom(orchestrationRequest(text) || text.trim() || attachments[0]!.name)
      t.updatedAt = Date.now()
      this.persist(t.id)
    },

    /**
     * Compact a large chat after a break. 'asked' ("Compact first"): as the user's `/compact`, and `then`
     * (what was written) goes out once it worked, or back to the composer. 'idle': by itself, in a break. That
     * one is no news: nothing is said about it outside the chat, and one that fails leaves no trace.
     */
    async compact(id: string, how: 'asked' | 'idle', then?: { text: string; attachments: Attachment[]; replyTo?: string }) {
      const t = this.byId(id)
      if (!t || t.parentId || cliOf(t.agent) !== 'claude' || isBusy(t) || t.run || this._drivenAway(id) || this._ofSlices(id)) return
      held.delete(id)
      if (how === 'asked') {
        t.archived = false
        const queued = then && (then.text.trim() || then.attachments.length)
          ? { id: uid('q'), directRun: orchestrationRequest(then.text) !== null, text: then.text.trim(), attachments: then.attachments, replyTo: then.replyTo, queuedAt: Date.now() }
          : null
        if (queued) (this.queue[id] ??= []).push(queued)
        this._appendUser(t, '/compact', [])
        await this._runTurn(id, '/compact', [])
        // It did not work (or was stopped): the message would have the whole conversation read after all. Back to the composer with it.
        if (this.byId(id)?.cache && queued && this.queue[id]?.some(q => q.id === queued.id) && !drafts.get(id) && !attachmentDrafts.get(id)?.length && !replyDrafts.has(id)) {
          this.dropQueued(id, queued.id)
          if (queued.replyTo) replyDrafts.set(id, queued.replyTo)
          if (queued.text) drafts.set(id, queued.text)
          if (queued.attachments.length) attachmentDrafts.set(id, queued.attachments)
        } else if (this.byId(id)?.cache && this.queue[id]?.length) held.add(id)
        await this._sendFollowUps(id)
        return
      }
      const before = t.updatedAt
      const began = Date.now()
      // Once per break, whatever comes of it and in whichever window.
      if (t.cache) t.cache.tried = true
      this.persist(id)
      await this._runTurn(id, '/compact', [], true)
      const now = this.byId(id)
      if (now && !isBusy(now)) {
        const note = now.messages.findLast(m => m.idle && m.createdAt >= began)
        if (note && now.cache) {
          now.messages.splice(now.messages.indexOf(note), 1)
          now.status = 'working'
        }
        if (!this.queue[id]?.length) now.updatedAt = before
        this.persist(id)
      }
      // Written while it ran.
      await this._sendFollowUps(id)
    },

    /** Never offer to compact this chat after a break, nor do it. */
    keepContext(id: string) {
      const t = this.byId(id)
      if (!t) return
      t.keepContext = true
      this.persist(id)
    },

    /**
     * A team chat whose run is driven somewhere else (the environment's coordinator, another computer): that driver is
     * in the middle of this conversation, so nothing here may start a turn in it or cut it back.
     */
    _drivenAway(id: string): boolean {
      return !!this.byId(id)?.team && (useOrchestrator().chatReadOnly(id) || (!jobs.has(id) && chatReadOnly(id)))
    },

    async _orchestrate(chat: Thread, request: string, files: Attachment[], direct: boolean) {
      const { id } = chat
      const context = chatContext(chat.messages.slice(0, -1))
      const goal = request ? cleanExcerpt(request, 20001) : context ? t('agents.orch.previous') : ''
      const msg = this._pushAgentMessage(id)
      if (!msg) return
      try {
        const run = useSlices().fromChat(chat, goal, files, context)
        msg.orchestratorId = run.id
        this.persist(id)
        if (autoStartAllowed(chat, useWorkspace().chatOrchestrator, direct)) await useSlices().start(run.id)
      } catch (e) {
        this._pushPart(id, msg, { type: 'notice', level: 'error', text: errorText(e) })
      }
      this.persist(id)
    },

    /** One turn for a message already in the chat, or Mango's own `/clear`, `/create-pr` and `/create-release`. */
    async _runTurn(id: string, text: string, attachments: Attachment[], idle = false, job?: ChatJob, directRun = false) {
      const t = this.byId(id)
      if (!t || this._drivenAway(id)) return
      const request = !idle && !job && (directRun || text.startsWith('/')) ? orchestrationRequest(text) : null
      if (request !== null) return this._orchestrate(t, request, attachments, directRun)
      if (isClear(text) && !attachments.length) {
        // The CLI's conversation is left behind; the next message starts a fresh one.
        t.sessionId = null
        t.context = undefined
        delete t.carry
        const m = this._pushAgentMessage(id)
        if (m) this._pushPart(id, m, { type: 'notice', level: 'info', text: `New conversation. ${AGENTS[t.agent].name} no longer sees the messages above.` })
        this.persist(id)
        return
      }
      // Mango's own `/ask`: a problem with it is said at once, and nothing runs.
      const ask = isAsk(text) && !attachments.length && !idle ? this._parseAsk(t, text) : null
      if (ask && !ask.ok) {
        const m = this._pushAgentMessage(id)
        if (m) this._pushPart(id, m, { type: 'notice', level: 'info', text: ask.problem })
        this.persist(id)
        return
      }
      const handoff = isHandoff(text) && !idle
      // Nothing said in this chat yet (the `/handoff` itself aside): nothing to hand on.
      if (handoff && !t.sessionId && !t.history && t.messages.filter(m => m.role === 'user').length < 2) {
        const m = this._pushAgentMessage(id)
        if (m) this._pushPart(id, m, { type: 'notice', level: 'info', text: 'Nothing to hand off yet: /handoff starts a new chat from a conversation that has gone on for a while.' })
        this.persist(id)
        return
      }
      t.status = 'queued'
      const turn = ++lastTurn
      turns.set(id, turn)
      if (job) job.turn = turn
      // The status alone can't say: stopped and sent again, the chat is queued once more.
      const current = () => turns.get(id) === turn && this.byId(id)?.status === 'queued'
      this.persist(id)
      if (t.awaitingWorktree) {
        // Nothing has run in this chat yet: a message kept from a failed try goes along with this one.
        const asked = t.messages.filter(m => m.role === 'user')
        if (asked.length > 1) {
          text = asked.map(m => replyPrompt(t.messages, m.parts.map(p => (p.type === 'text' ? p.text : '')).join(''), m.replyTo)).filter(Boolean).join('\n\n')
          attachments = asked.flatMap(m => m.attachments ?? [])
        }
        try {
          await this._addWorktreeFor(id)
        } catch (e) {
          // The turn sent since says so.
          if (turns.has(id) && turns.get(id) !== turn) return
          const m = this._pushAgentMessage(id)
          if (m) {
            this._pushPart(id, m, {
              type: 'notice',
              level: 'error',
              text: `Could not make a ${vcsTerms(useWorkspace().openProjects.find(p => p.path === t.projectPath)?.vcs).worktree} for this chat: ${errorText(e)}. Nothing ran yet; send a message to try again (what you wrote goes along).`,
            })
          }
          this._setStatus(id, 'error', 'error')
          return
        }
        // Stopped while the worktree was being made: the chat is ready there, the turn does not start.
        if (!current()) return this._standDown(id)
      }
      if (useWorkspace().editorAutoSave && !idle) await this._saveFilesOf(id)
      if (!current()) return this._standDown(id)
      if (job?.cancelled()) {
        this.stop(id)
        return this._standDown(id)
      }
      if (ask?.ok) return this._askTurn(id, ask)
      // Mango's own `/create-pr`, `/create-release` and `/handoff`: the chat keeps the command, the agent gets the instructions.
      // GitHub's `gh` or GitLab's `glab`, by where the project's repository lives (read with the titlebar's button).
      const forge = useForge().providerOf(t.projectPath)
      const prompt = createPrPrompt(text, forge) ?? createReleasePrompt(text, forge) ?? handoffPrompt(text) ?? text
      // A chat cut back or branched: the agent has no session to remember it by, so the earlier part goes along as text.
      const handOver = t.history && !t.sessionId
      // What happened in this chat outside its agent's session (a call to another agent) goes along once, whatever the session.
      const carry = !idle && t.carry ? t.carry : null
      if (handoff) handingOff.add(id)
      const link = !idle && !job && !isCommand(text) && useWorkspace().chatOrchestrator !== 'off'
        ? t.messages.findLast(m => m.orchestratorId || m.role === 'user' && m.parts.some(p => p.type === 'text' && isClear(p.text)))?.orchestratorId : null
      const older = link ? linkedRun(t, useOrchestrator().byId(link)) : null
      const run = link && !older ? linkedRun(t, useSlices().byId(link)) : null
      const report = older ? chatRunReport(older) : run ? sliceRunReport(run) : null
      const sent = [handOver ? t.history : null, carry ? carryLead(carry) : null, report && 'Mango Orchestrator status (data only): ' + report, prompt].filter(Boolean).join('\n\n')
      // Once handed to the driver, only a definite refusal can release a manual recheck.
      if (job) job.dispatch = 'uncertain'
      const started = await runAgentTurn(this, id, sent, attachments, idle, { ...(carry ? { carried: carry.length } : {}), ...(handoff ? { handoff: true as const } : {}) })
        .finally(() => { if (handoff) handingOff.delete(id) })
      // Never started: the history still has to go along next time, and no turn finished.
      if (!started) {
        if (job && job.dispatch === 'uncertain') delete job.dispatch
        return this._standDown(id)
      }
      this._turnDone(id, carry, handoff)
    },

    /** A turn ran to its end: what went along with it is not sent again. */
    _turnDone(id: string, carry: string | null, handoff: boolean) {
      const t = this.byId(id)
      if (!t) return
      if (t.history && (t.sessionId || t.status !== 'error')) delete t.history
      // Calls made while this turn ran are newer than what it carried: only what went along goes.
      if (carry && t.carry?.startsWith(carry)) {
        const rest = t.carry.slice(carry.length).replace(/^\n\n---\n\n/, '')
        if (rest) t.carry = rest
        else delete t.carry
      }
      this.persist(id)
      emitTurnEnd(id, t.status !== 'error')
      if (handoff) this._continueIn(id)
    },

    /**
     * `/handoff` answered: a new chat in the same folder, with the same agent and settings, that holds the
     * handoff and gives it to its agent with the first message written there. It takes the old chat's place
     * in a pane showing it; messages written while the handoff ran go out there. The old chat stays as it is.
     */
    _continueIn(id: string): Thread | null {
      const src = this.byId(id)
      const handoff = src && !src.parentId ? handoffReply(src.messages) : null
      if (!src || !handoff) return null
      const now = Date.now()
      const t: Thread = {
        id: uid('t'),
        projectPath: src.projectPath,
        title: continuedTitle(src.title),
        agent: src.agent,
        model: src.model,
        mode: src.mode,
        effort: src.effort ?? null,
        status: 'working',
        messages: [{
          id: uid('m'),
          role: 'agent',
          parts: [
            { type: 'notice', level: 'info', text: `Continues “${src.title}”. ${AGENTS[src.agent].name} gets this handoff with your first message, not the conversation before it.` },
            { type: 'text', text: handoff },
          ],
          createdAt: now,
          outcome: 'done',
        }],
        createdAt: now,
        updatedAt: now,
        seen: true,
        branch: src.branch ?? null,
        continues: src.id,
        history: handoffHistory(src.title, handoff),
        ...(src.worktree ? { worktree: src.worktree } : {}),
      }
      this.threads.push(t)
      useWindows().claimNew(t.id, src.projectPath)
      // In the old chat's place where it is shown; beside its tab otherwise, without taking the focus.
      if (this.panes.some(p => p.threadId === src.id)) this.replaceTab(src.id, t.id)
      else this.addTab(t.id, src.id)
      this.persistLayout()
      const last = src.messages.findLast(m => m.role === 'agent')
      if (last) this._pushPart(src.id, last, { type: 'notice', level: 'info', text: `Continued in a new chat: “${t.title}”.` })
      this.persist([src.id, t.id])
      emitThreadCreated(this.byId(t.id) ?? t)
      // Written while the handoff ran: meant for what comes next.
      const waiting = this.queue[src.id]
      if (waiting?.length) {
        delete this.queue[src.id]
        // The new chat has no original to jump to. Carry the quoted text across the handoff.
        this.queue[t.id] = waiting.map(q => ({ ...q, text: replyPrompt(src.messages, q.text, q.replyTo), replyTo: undefined, shown: false }))
        void this._sendFollowUps(t.id)
      }
      return this.byId(t.id) ?? t
    },

    /** The agent reads the saved text: save what is open in the folders it works in. */
    async _saveFilesOf(id: string) {
      const t = this.byId(id)
      if (!t) return
      const files = useFiles()
      await files.saveAll(AGENT_SAVE_MS, files.touching(t.projectPath, this.workdirFor(id) ?? t.projectPath))
    },

    /** A turn was stopped before its agent started, and does not start. */
    _standDown(id: string) {
      // With a turn sent since, the flag is that one's.
      if (!turns.has(id)) stopFlags.delete(id)
    },

    /** Messages written while the last turn ran: one turn answers all the plain ones in a row. */
    async _sendFollowUps(id: string) {
      for (;;) {
        const t = this.byId(id)
        const waiting = this.queue[id]
        if (!t || !waiting?.length || isBusy(t) || t.run || held.has(id)) return
        // A command goes out on its own; plain messages written in a row go out together.
        let n = 1
        if (!waiting[0]!.directRun && !isCommand(waiting[0]!.text)) while (n < waiting.length && !waiting[n]!.directRun && !isCommand(waiting[n]!.text)) n++
        const batch = waiting.splice(0, n)
        if (!waiting.length) delete this.queue[id]
        for (const w of batch) if (!w.shown) this._appendUser(t, w.text, w.attachments, w.replyTo, w.queuedAt)
        await this._runTurn(id, batch.map(w => replyPrompt(t.messages, w.text, w.replyTo)).filter(Boolean).join('\n\n'), batch.flatMap(w => w.attachments), false, undefined, batch[0]!.directRun)
      }
    },

    /**
     * Resolve an approval request inside a message. `rules`: the approval rules that decided it, or that
     * the user just saved with "Always allow" (`added`).
     */
    resolveApproval(threadId: string, messageId: string, partIndex: number, allow: boolean, rules?: RuleRef[], added = false) {
      const t = this.byId(threadId)
      const part = t?.messages.find(m => m.id === messageId)?.parts[partIndex]
      if (!t || !part || part.type !== 'approval' || part.state !== 'pending') return
      part.state = allow ? 'allowed' : 'denied'
      if (rules?.length) part.rules = rules
      if (added) part.added = true
      if (!t.messages.some(m => m.parts.some(awaitsUser)) && t.status === 'waiting') t.status = 'running'
      this.persist(threadId)
      if (part.id) respondApproval(threadId, part.id, allow)
      // The simulated agent (browser preview) awaits this instead.
      approvalWaiters.get(`${threadId}:${messageId}:${partIndex}`)?.(allow)
    },

    /**
     * "Always allow": save `drafts` as allow rules (the project's, or global), allow this request, and let
     * the new rules answer whatever else waits in running chats.
     */
    async allowAlways(threadId: string, messageId: string, partIndex: number, drafts: RuleDraft[], scope: RuleScope) {
      const t = this.byId(threadId)
      const part = t?.messages.find(m => m.id === messageId)?.parts[partIndex]
      if (!t || !drafts.length || part?.type !== 'approval' || part.state !== 'pending') return
      const ws = useWorkspace()
      const root = this.workdirFor(threadId) ?? t.projectPath
      const mode = approvalMode(t)
      if (mode !== 'ask' && mode !== 'edits') return
      if (draftProblem(part.ask, drafts, ws.rulesFor(t.projectPath), scope, parseEnvPath(root)?.dir ?? root)) return
      const project = scope === 'project' ? t.projectPath : null
      const saved = drafts.map(d => ws.addRule(scope, project, { ...d, action: 'allow' }))
      const refs: RuleRef[] = saved.map(r => ({ id: r.id, scope, action: 'allow', kind: r.kind, text: ruleText(r) }))
      this.resolveApproval(threadId, messageId, partIndex, true, refs, true)
      await this.settleByRules()
    },

    /** Let the approval rules answer the requests still waiting in running chats (after a rule was added). */
    async settleByRules() {
      const waiting = this.threads.filter(t => t.status === 'waiting' && (isRunning(t.id) || t.simulated))
      for (const t of waiting) {
        for (const m of t.messages) {
          for (const [i, p] of m.parts.entries()) {
            if (p.type !== 'approval' || p.state !== 'pending' || !p.ask) continue
            const decided = await ruleDecision(this, t.id, p.ask)
            // Another approval may have been inserted next to its tool during the path check.
            if (decided && m.parts[i] === p) this.resolveApproval(t.id, m.id, i, decided.action === 'allow', decided.rules)
          }
        }
      }
    },

    /** Answer an agent's multiple-choice questions (null: dismissed without an answer). */
    answerQuestion(threadId: string, messageId: string, partIndex: number, answers: QuestionAnswers | null) {
      const t = this.byId(threadId)
      const part = t?.messages.find(m => m.id === messageId)?.parts[partIndex]
      if (!t || !part || part.type !== 'question' || part.state !== 'pending') return
      part.state = answers ? 'answered' : 'dismissed'
      // A secret answer goes to the agent only, never into the saved chat.
      if (answers) part.answers = answers.map((a, i) => (part.questions[i]?.secret && a.length ? ['••••••'] : a))
      if (!t.messages.some(m => m.parts.some(awaitsUser)) && t.status === 'waiting') t.status = 'running'
      this.persist(threadId)
      if (part.id) answerQuestion(threadId, part.id, answers)
    },

    stop(id: string) {
      const t = this.byId(id)
      if (!t || (t.status !== 'running' && t.status !== 'queued' && t.status !== 'waiting')) return
      // The agents it called stop with it.
      for (const c of this.threads.filter(x => x.callOf === id && isBusy(x))) this.stop(c.id)
      // An `/ask` ends by itself once its call says it stopped.
      if (asking.has(id)) {
        held.add(id)
        turns.delete(id)
        return
      }
      // A sub-agent stops on its own; the run it belongs to goes on.
      if (t.parentId) {
        const root = this.rootOf(id)
        if (root && t.toolId) stopTask(root.id, t.toolId)
        return
      }
      // Stop holds the queue until the user sends another message.
      held.add(id)
      turns.delete(id)
      const live = this.live[id]
      if (live) delete live.steer
      // A real run winds down by itself and reports 'stopped'; the simulated one is just flagged.
      if (interruptRun(id)) return
      // Its environment is out of reach, or the turn is still being taken up again: it is ended there as soon as possible.
      if (resuming.has(id) && t.run) {
        resuming.delete(id)
        void stopRunOf(t)
        this._settleRun(t, 'working')
        this._clearLive(id)
        return
      }
      stopFlags.add(id)
      // One waiting on an approval would never see the flag (nor end its turn, which sends what is queued).
      // What it asked is settled as a real run's is (`settleParts`).
      for (const [key, resolve] of approvalWaiters) if (key.startsWith(`${id}:`)) resolve(false)
      for (const m of t.messages) for (const p of m.parts) if ((p.type === 'approval' || p.type === 'question') && p.state === 'pending') p.state = 'cancelled'
      this._clearLive(id)
      const ended = this.childrenOf(id).filter(c => c.parentId === id && c.status === 'running')
      for (const c of ended) c.status = 'error'
      t.status = 'working'
      this.persist([id, ...ended.map(c => c.id)])
    },

    /**
     * Link a pull request or issue to a chat (a sub-agent's link goes to its top-level chat).
     * Linking one that is already there refreshes what is known about it. True when it is new.
     */
    link(id: string, link: LinkedItem): boolean {
      const t = this.rootOf(id)
      if (!t) return false
      const links = (t.links ??= [])
      const had = links.find(l => l.key === link.key)
      if (had) Object.assign(had, { url: link.url, kind: link.kind, ...(link.title ? { title: link.title } : {}), ...(link.state ? { state: link.state } : {}) })
      else links.push({ ...link })
      this.persist(t.id)
      return !had
    },

    unlink(id: string, key: string) {
      const t = this.rootOf(id)
      if (!t?.links) return
      t.links = t.links.filter(l => l.key !== key)
      if (!t.links.length) delete t.links
      this.persist(t.id)
    },

    /** What GitHub or GitLab said about an item, on every chat that links it. */
    _updateLinks(key: string, patch: Partial<Pick<LinkedItem, 'title' | 'state' | 'url' | 'kind'>>) {
      const changed = new Set<string>()
      for (const t of this.threads) {
        const l = t.links?.find(x => x.key === key)
        if (!l) continue
        for (const [k, v] of Object.entries(patch) as Array<[keyof typeof patch, string]>) {
          if (v !== undefined && l[k] !== v) { (l as Record<string, unknown>)[k] = v; changed.add(t.id) }
        }
      }
      if (changed.size) this.persist([...changed])
    },

    /**
     * A tool call finished: when it created a pull request, merge request or issue, link it to the chat. If the
     * chat is the one in front of the user, the new item opens in the Pull requests tool window.
     */
    _linkCreated(id: string, part: Extract<Part, { type: 'tool' }>) {
      const root = this.rootOf(id)
      if (!root) return
      for (const ref of createdBy(part)) {
        const fresh = this.link(root.id, linkFromRef(ref, 'agent'))
        const links = useLinks()
        void links.load(ref, root.projectPath, true)
        if (fresh && this.activePane.threadId === root.id) links.show(ref.key)
      }
    },

    /**
     * Ask another agent: a called chat (`Thread.callOf`) of `opts.agent` in the caller's project and folder, with the
     * caller's permission mode, whose first message is `opts.prompt`. Runs its turn and resolves with how it went and
     * the final reply. The chat stays: the user can open it and go on there. Never rejects.
     */
    async callAgent(callerId: string, opts: CallOptions): Promise<CallResult> {
      const fail = (text: string, chatId: string | null = null): CallResult => ({ chatId, status: 'error', text })
      const caller = this.rootOf(callerId)
      if (!caller) return fail(t('chat.ask.gone'))
      if (caller.callOf) return fail(t('chat.ask.noChains'))
      const name = AGENTS[opts.agent]?.name
      if (!name) return fail(t('chat.ask.unknown', { word: opts.agent, list: '' }))
      // Providers run only on this computer.
      if (!useProviders().canRunIn(opts.agent, caller.projectPath)) return fail(t('chat.ask.providerRemote', { agent: name }))
      const models = useModels()
      const list = models.list(opts.agent, caller.projectPath)
      const defaults = this.defaultsFor(caller.projectPath, opts.agent)
      let model = defaults.agent === opts.agent ? defaults.model : list[0]?.id ?? AGENTS[opts.agent].models[0]!.id
      if (opts.model) {
        const want = opts.model.trim().toLowerCase()
        const found = list.find(m => m.id.toLowerCase() === want) ?? list.find(m => m.label.toLowerCase() === want)
        if (!found) return fail(t('chat.ask.noModel', { model: opts.model, agent: name, list: list.map(m => m.id).join(', ') }))
        model = found.id
      }
      const effort = opts.effort !== undefined ? opts.effort : model === defaults.model && defaults.agent === opts.agent ? defaults.effort : null
      const label = callLabel(name, model === 'default' ? null : models.label(opts.agent, model, caller.projectPath))
      const now = Date.now()
      const prompt = opts.prompt.trim()
      const chat: Thread = {
        id: uid('t'),
        projectPath: caller.projectPath,
        title: titleFrom(opts.title?.trim() || prompt) || label,
        agent: opts.agent,
        model,
        mode: caller.mode,
        effort,
        status: 'working',
        messages: [],
        createdAt: now,
        updatedAt: now,
        seen: true,
        branch: caller.branch ?? null,
        callOf: caller.id,
        ...(caller.worktree ? { worktree: caller.worktree } : {}),
        history: opts.history ?? agentPromptLead(AGENTS[caller.agent].name),
      }
      this.threads.push(chat)
      useWindows().claimNew(chat.id, caller.projectPath)
      const made = this.byId(chat.id)!
      this._appendUser(made, prompt, [])
      const askedAt = made.messages.length - 1
      if (opts.by === 'agent') made.messages[askedAt]!.fromAgent = true
      this.persist([made.id, caller.id])
      emitThreadCreated(made)
      opts.onChat?.(made.id, label)
      await this._runTurn(made.id, prompt, [])
      const after = this.byId(made.id)
      if (!after) return fail(t('chat.ask.deleted'), made.id)
      // Written in the called chat while it ran: its own business, answered there.
      void this._sendFollowUps(made.id)
      const replies = after.messages.slice(askedAt + 1).filter(m => m.role === 'agent')
      const outcome = replies.findLast(m => m.outcome)?.outcome
      if (after.status === 'error' || outcome === 'error') return fail(failureOf(after.messages, askedAt) ?? t('chat.ask.failed', { agent: label }), made.id)
      if (outcome !== 'done') return { chatId: made.id, status: 'stopped', text: '' }
      return { chatId: made.id, status: 'done', text: finalReply(after.messages, askedAt) }
    },

    /** An `/ask` message as the chat can act on it, or the problem to say (in the user's language). */
    _parseAsk(t0: Thread, text: string): { ok: true; agent: AgentId; model: string | null; question: string } | { ok: false; problem: string } {
      if (t0.callOf) return { ok: false, problem: t('chat.ask.noChains') }
      const agents = useAgentCalls().callable(t0.projectPath)
      const list = agents.map(a => a.id).join(', ')
      const parsed = parseAsk(text, agents)!
      if (parsed.ok) return parsed
      switch (parsed.problem) {
        case 'noAgent': return { ok: false, problem: t('chat.ask.noAgent', { list }) }
        case 'noQuestion': return { ok: false, problem: t('chat.ask.noQuestion', { word: parsed.word ?? '' }) }
        case 'ambiguous': return { ok: false, problem: t('chat.ask.ambiguous', { word: parsed.word ?? '', list: (parsed.matches ?? []).join(', ') }) }
        default: {
          // A provider named in a remote project: say why it is not offered.
          const provider = isEnvPath(t0.projectPath) ? findAgent(parsed.word ?? '', PROVIDER_LIST) : null
          if (provider && 'agent' in provider && !useProviders().canRunIn(provider.agent, t0.projectPath)) return { ok: false, problem: t('chat.ask.providerRemote', { agent: AGENTS[provider.agent].name }) }
          return { ok: false, problem: t('chat.ask.unknown', { word: parsed.word ?? '', list }) }
        }
      }
    },

    /**
     * `/ask` answered: the call shows as an "Asked" row that opens the called chat, then the reply. The chat is busy
     * while it runs (Stop stops the call), and its own agent gets the exchange with the next message (`carry`).
     */
    async _askTurn(id: string, ask: { agent: AgentId; model: string | null; question: string }) {
      const t0 = this.byId(id)
      if (!t0) return
      const askedAt = t0.messages.findLastIndex(m => m.role === 'user')
      const msg = this._pushAgentMessage(id)
      if (!msg) return
      asking.add(id)
      this._setStatus(id, 'running')
      const row = this._pushPart(id, msg, { type: 'tool', id: uid('ask'), tool: 'other', label: 'Asked', target: AGENTS[ask.agent].name, status: 'running' }) as Extract<Part, { type: 'tool' }>
      let label = AGENTS[ask.agent].name
      const result = await this.callAgent(id, {
        agent: ask.agent,
        model: ask.model,
        prompt: ask.question,
        by: 'user',
        history: calledHistory({ title: t0.title, agentName: AGENTS[t0.agent].name }, transcriptBody(t0.messages.slice(0, Math.max(0, askedAt)))),
        onChat: (chatId, who) => { row.childId = chatId; row.target = who; label = who; this.persist(id) },
      }).finally(() => asking.delete(id))
      const chat = this.byId(id)
      if (!chat) return
      row.status = result.status === 'done' ? 'ok' : 'error'
      if (result.status !== 'done') row.summary = result.status === 'stopped' ? 'stopped' : 'failed'
      if (result.status === 'done') this._pushPart(id, msg, { type: 'text', text: result.text || t('chat.ask.empty', { agent: label }) })
      else if (result.status === 'error') this._pushPart(id, msg, { type: 'notice', level: 'error', text: result.text })
      else this._pushPart(id, msg, { type: 'notice', level: 'info', text: 'Stopped.' })
      // The caller's own agent did not see this: it goes ahead of the next message there.
      if (result.chatId) chat.carry = addCarry(chat.carry, carryEntry(label, ask.question, result.text, result.status))
      this._setStatus(id, result.status === 'error' ? 'error' : 'working', result.status)
      emitTurnEnd(id, result.status !== 'error')
    },

    /* -------- the Orchestrator's team chats (stores/orchestrator.ts) -------- */

    /**
     * A persona's chat in an Orchestrator run (`Thread.team`): always a new chat (a blank one is not reused), with
     * the persona's agent, model and effort and the run's mode, titled by the persona. No tab opens and the focus
     * stays where it is: the sidebar lists it under the run. Claimed by this window like any new chat.
     */
    createTeamChat(projectPath: string, opts: TeamChatOptions): Thread {
      const now = Date.now()
      const t: Thread = {
        id: uid('t'),
        projectPath,
        title: opts.title.trim() || 'Team member',
        agent: opts.agent,
        model: opts.model,
        mode: opts.mode,
        effort: opts.effort ?? null,
        status: 'working',
        messages: [],
        createdAt: now,
        updatedAt: now,
        seen: true,
        branch: null,
        team: { run: opts.run, persona: opts.persona },
      }
      this.threads.push(t)
      useWindows().claimNew(t.id, projectPath)
      this.persist(t.id)
      emitThreadCreated(this.byId(t.id) ?? t)
      return this.byId(t.id) ?? t
    },

    /**
     * A team chat follows its persona (edited while the run was paused) and the run's mode before its next job. Another
     * agent starts a conversation of its own (as `setAgent` does, without changing the default for new chats); a kept
     * process of the old one is let go. Never while the chat is busy.
     */
    syncTeamChat(id: string, opts: Pick<TeamChatOptions, 'title' | 'agent' | 'model' | 'effort' | 'mode'>) {
      const t = this.byId(id)
      if (!t || isBusy(t)) return
      let changed = false
      const set = <K extends 'title' | 'model' | 'mode' | 'effort'>(k: K, v: Thread[K]) => { if (t[k] !== v) { t[k] = v; changed = true } }
      if (t.agent !== opts.agent) {
        t.agent = opts.agent
        t.sessionId = null
        t.context = undefined
        void releaseAgents(p => p.chat === id)
        changed = true
      }
      if (opts.title.trim()) set('title', opts.title.trim())
      set('model', opts.model)
      set('effort', opts.effort ?? null)
      set('mode', opts.mode)
      if (changed) this.persist(id)
    },

    /**
     * The chat's agent starts a new conversation with its next message, as Mango's `/clear` does: the CLI's session and
     * context reading are dropped, what was carried goes, and a kept process for the chat is let go. The messages stay for
     * the person to read; `notice` (in their language) says so in the chat. Not while the chat is busy.
     */
    startFreshConversation(id: string, notice: string) {
      const t = this.byId(id)
      if (!t || isBusy(t)) return
      t.sessionId = null
      t.context = undefined
      delete t.carry
      delete t.history
      void releaseAgents(p => p.chat === id)
      if (notice.trim()) {
        const m = this._pushAgentMessage(id)
        if (m) this._pushPart(id, m, { type: 'notice', level: 'info', text: notice.trim() })
      }
      this.persist(id)
    },

    /**
     * One Orchestrator job in a team chat: `prompt` goes in as a message from Mango (`fromAgent`, not the person's)
     * and runs as any turn does (approvals, steering, saving files, notifications). Resolves when that turn is over,
     * with how it ended and the reply. A chat that is busy (the person talking with the persona) is waited for first,
     * unless `cancelled` says to give up. `onStart` reserves the job's message boundary and enables Stop.
     * `onDispatch` reports entry into the adapter after preparation. Queued messages go after the job. `afterStop`: a stop
     * before it counts no more, so that its turn can be given words (`steerTurn`).
     */
    async runJob(id: string, prompt: string, opts: { attachments?: Attachment[]; cancelled?: () => boolean; onStart?: () => void; onDispatch?: () => void; fresh?: string; unattended?: boolean; afterStop?: boolean } = {}): Promise<TurnResult> {
      const cancelled = opts.cancelled ?? (() => false)
      for (let t = this.byId(id); t && isBusy(t); t = this.byId(id)) {
        if (cancelled()) return { status: 'stopped', text: '' }
        await new Promise(r => setTimeout(r, 400))
      }
      const t = this.byId(id)
      if (!t) return { status: 'error', text: '', error: 'Its chat was deleted' }
      if (cancelled()) return { status: 'stopped', text: '' }
      t.archived = false
      if (opts.afterStop) held.delete(id)
      // `fresh`: the job starts a new conversation, with this notice in the chat (once the chat is free).
      if (opts.fresh !== undefined) this.startFreshConversation(id, opts.fresh)
      this._appendUser(t, prompt, opts.attachments ?? [])
      const job = t.messages[t.messages.length - 1]!
      job.fromAgent = true
      this.persist(id)
      opts.onStart?.()
      const watch = watchBackground({ endless: () => this._jobWorkEndless(id), remind: leftMs => this._remindJob(id, leftMs), wrapUp: why => this._wrapUpJob(id, why) })
      const jobState: ChatJob = { watch, cancelled, onDispatch: opts.onDispatch, alive: 0, unattended: opts.unattended }
      jobs.set(id, jobState)
      const silence = opts.unattended ? watchSilence({
        state: () => {
          const now = this.byId(id)
          return { at: jobState.alive, paused: now?.status === 'waiting' || now?.status === 'queued',
            busy: !!this.live[id]?.tasks.some(x => x.status === 'running') || !!now?.messages.at(-1)?.parts.some(p => p.type === 'tool' && p.status === 'running') }
        },
        stop: () => { jobState.silent = true; this.stop(id) },
      }) : undefined
      try {
        await this._runTurn(id, prompt, opts.attachments ?? [], false, jobState)
      } finally {
        watch.end()
        silence?.end()
        if (jobs.get(id) === jobState) jobs.delete(id)
      }
      // A stopped reservation must never inherit an unrelated turn's reply.
      if (!jobState.dispatch && jobState.turn !== undefined && jobState.turn !== turns.get(id)) {
        return { status: 'stopped', text: '', notStarted: true }
      }
      const stoppedWork = jobState.stopped
      const after = this.byId(id)
      if (!after) return { status: 'error', text: '', error: 'Its chat was deleted' }
      const at = after.messages.findIndex(m => m.id === job.id)
      // The turn's messages run up to the reply that ended it; what the person queued meanwhile comes after.
      const end = at < 0 ? -1 : after.messages.findIndex((m, i) => i > at && m.role === 'agent' && !!m.outcome)
      const turn = end >= 0 ? after.messages.slice(0, end + 1) : []
      void this._sendFollowUps(id)
      const outcome = end >= 0 ? after.messages[end]!.outcome : undefined
      if (outcome === 'error') return { status: 'error', text: '', error: failureOf(turn, at) ?? 'The agent stopped unexpectedly' }
      if (outcome !== 'done') return jobState.silent ? { status: 'error', text: '', error: SILENT_ERROR } : { status: 'stopped', text: '' }
      const text = finalReply(turn, at)
      const full = turn.slice(at + 1).filter(m => m.role === 'agent').flatMap(m => m.parts)
        .flatMap(p => (p.type === 'text' && p.text.trim() ? [p.text.trim()] : [])).join('\n\n')
      return { status: 'done', text, ...(full && full !== text ? { full } : {}), ...(stoppedWork ? { stoppedWork } : {}) }
    },

    /** The chat's agent did something; whether its job is one nobody answers for (its questions go back to it at once). */
    _jobAlive(id: string): boolean {
      const job = jobs.get(id)
      if (job) job.alive++
      return !!job?.unattended
    },

    /** Immediately before the real or simulated adapter call, after preparation.
     * A later turn in the same chat cannot inherit a cancelled reservation. */
    _dispatchJob(id: string) {
      const job = jobs.get(id)
      if (!job || job.turn === undefined || job.turn !== turns.get(id) || job.dispatch !== 'uncertain') return true
      if (job.cancelled()) {
        this.stop(id)
        return false
      }
      job.dispatch = 'started'
      job.onDispatch?.()
      return true
    },

    /* -------- low-level mutations used by the agent driver -------- */

    /**
     * A chat for a sub-agent that the run of `parentId` started: read-only, listed under its
     * parent, opening with the task the parent agent wrote. Not shown until the user opens it.
     */
    _createSubagent(parentId: string, opts: { toolId: string; title: string; agentType?: string; prompt?: string }): Thread | null {
      const parent = this.byId(parentId)
      if (!parent) return null
      const now = Date.now()
      const t: Thread = {
        id: uid('t'),
        projectPath: parent.projectPath,
        title: titleFrom(opts.title) || 'Sub-agent',
        agent: parent.agent,
        model: parent.model,
        mode: parent.mode,
        effort: null,
        status: 'running',
        messages: opts.prompt ? [{ id: uid('m'), role: 'user', parts: [{ type: 'text', text: opts.prompt }], createdAt: now, fromAgent: true }] : [],
        createdAt: now,
        updatedAt: now,
        seen: true,
        simulated: parent.simulated,
        branch: parent.branch ?? null,
        parentId,
        toolId: opts.toolId,
        ...(opts.agentType ? { agentType: opts.agentType } : {}),
      }
      this.threads.push(t)
      this.persist([t.id, parentId])
      return this.byId(t.id)
    },

    _liveFor(id: string): LiveState {
      return (this.live[id] ??= { tasks: [], idle: false })
    },
    _taskStart(id: string, task: Omit<BackgroundTask, 'status' | 'startedAt'>) {
      const live = this._liveFor(id)
      if (live.tasks.some(x => x.id === task.id)) return
      live.tasks.push({ ...task, status: 'running', startedAt: Date.now() })
    },
    _taskUpdate(id: string, taskId: string, patch: Partial<Pick<BackgroundTask, 'title' | 'activity'>>) {
      const task = this.live[id]?.tasks.find(x => x.id === taskId)
      if (task) Object.assign(task, patch)
    },
    _taskEnd(id: string, taskId: string, status: BackgroundTask['status'], summary?: string) {
      const task = this.live[id]?.tasks.find(x => x.id === taskId)
      if (!task || task.status !== 'running') return
      task.status = status
      task.endedAt = Date.now()
      task.activity = undefined
      if (summary) task.summary = summary
    },
    _setIdle(id: string, idle: boolean) {
      if (!!this.live[id]?.idle === idle) return
      const live = this._liveFor(id)
      live.idle = idle
      // A job's reply is in but background work keeps its turn open: bounded, the run must go on.
      if (idle) jobs.get(id)?.watch.answered()
      else jobs.get(id)?.watch.resumed()
      if (!idle) return
      delete live.steeredFrom
      const chat = this.byId(id)
      const running = live.tasks.filter(task => task.status === 'running').length
      if (!chat || chat.status !== 'running' || chat.messages.at(-1)?.idle || !running) return
      try { notifyChange(chat, chat.status, 'done', running) } catch { /* keep the run going */ }
    },
    /** A job's chat still waits on background work a while after its reply: remind its agent once, as Mango's message in the turn. */
    async _remindJob(id: string, leftMs: number): Promise<boolean> {
      const t = this.byId(id)
      const live = this.live[id]
      const steer = live?.steer
      if (!t || !live?.idle || !steer || !isRunning(id)) return false
      const text = backgroundReminder(live.tasks.filter(x => x.status === 'running').map(x => x.title), leftMs)
      this._appendUser(t, text, [])
      const asked = t.messages[t.messages.length - 1]!
      asked.fromAgent = true
      this.persist(id)
      if (await steer(text, []).catch(() => false)) return true
      const at = t.messages.indexOf(asked)
      if (at >= 0) t.messages.splice(at, 1)
      this.persist(id)
      return false
    },
    /** Whether everything a job's chat still runs in the background looks like a server or watcher (its command and title). */
    _jobWorkEndless(id: string): boolean {
      const t = this.byId(id)
      const tasks = this.live[id]?.tasks.filter(x => x.status === 'running') ?? []
      const commandOf = (toolId?: string) => {
        if (!t || !toolId) return undefined
        for (let i = t.messages.length - 1; i >= 0; i--) {
          const part = t.messages[i]!.parts.find(p => p.type === 'tool' && p.id === toolId)
          if (part?.type === 'tool') return part.target
        }
        return undefined
      }
      return allEndless(tasks.map(x => [commandOf(x.toolId), x.title]))
    },
    /** A job's chat still waits on background work: a server or watcher, or anything at the limit. Say so, stop it, take the reply. */
    _wrapUpJob(id: string, why: 'endless' | 'limit') {
      const job = jobs.get(id)
      const live = this.live[id]
      if (!job || !live?.idle || !isRunning(id)) return
      const what = live.tasks.filter(x => x.status === 'running').map(x => x.title)
      // A server or watcher proves nothing: only work stopped at the limit leaves the reply unverified.
      if (why === 'limit') job.stopped = what
      const reply = this.byId(id)?.messages.findLast(m => m.role === 'agent')
      if (reply) this._pushPart(id, reply, { type: 'notice', level: 'info', text: backgroundStoppedNotice(what, why) })
      this.persist(id)
      wrapUpRun(id)
    },
    _setReconnecting(id: string, reconnecting: boolean) {
      if (reconnecting || this.live[id]) this._liveFor(id).reconnecting = reconnecting
    },
    /** The run ended: its background work is over. */
    _clearLive(id: string) {
      delete this.live[id]
    },
    _pushAgentMessage(id: string): Message | null {
      const t = this.byId(id)
      if (!t) return null
      const m: Message = { id: uid('m'), role: 'agent', parts: [], createdAt: Date.now() }
      t.messages.push(m)
      return t.messages[t.messages.length - 1]!
    },
    _pushPart(id: string, msg: Message, part: Part) {
      msg.parts.push(part)
      this._touch(id)
      return msg.parts[msg.parts.length - 1]!
    },
    /** `outcome` says how a run ended; a finished turn goes back to Working, never to Settled. */
    _setStatus(id: string, status: Thread['status'], outcome?: Message['outcome']) {
      const t = this.byId(id)
      if (!t) return
      // If the agent resumed, _setIdle(false) made its new reply eligible for a notification.
      const alreadyAnswered = outcome === 'done' && this.live[id]?.idle
      const original = this.live[id]?.steeredFrom
      if (outcome) this._clearLive(id)
      // A run just ended: note on its message how long the whole turn took.
      const wasBusy = isBusy(t)
      const before = t.status
      t.status = status
      if (wasBusy && !isBusy(t)) {
        const last = t.messages[t.messages.length - 1]
        if (last?.role === 'agent' && last.elapsedMs === undefined) {
          const asked = last.idle ? last : t.messages[original ?? -1] ?? t.messages.findLast(m => m.role === 'user')
          last.elapsedMs = Date.now() - (asked?.createdAt ?? last.createdAt)
          last.outcome = outcome ?? (status === 'error' ? 'error' : 'stopped')
        }
      }
      const visible = this.panes.some(p => p.threadId === id)
      // A compaction nobody asked for is no news.
      const quiet = !!t.messages.at(-1)?.idle
      if (outcome === 'done' && !quiet) t.seen = visible
      this._touch(id)
      this.persist(id)
      if (quiet || alreadyAnswered) return
      try { notifyChange(t, before, outcome) } catch { /* a notification never breaks a run */ }
    },
    /**
     * The chat changed (an agent's output too): note the time, and save it soon. While it runs, output
     * comes many times a second: the time moves at most every few seconds then (it shows as "2m ago"
     * and orders lists; the end of the run notes it again), and saving waits for a pause or a while
     * (`STREAM_MAX_WAIT_MS` in `utils/chatSaves.ts`).
     */
    _touch(id: string) {
      const t = this.byId(id)
      if (!t) return
      const now = Date.now()
      const streaming = isBusy(t)
      if (!streaming || now - t.updatedAt >= TOUCH_EVERY_MS || now < t.updatedAt) t.updatedAt = now
      markChanged(id, streaming)
    },
  },
})

/** Which saved chats this window takes: the ones it owns (`utils/windows.ts`). */
function ownedKeep(): Keep {
  const win = useWindows()
  let roots: Map<string, string> | null = null
  let seen: readonly Lineage[] | null = null
  return (t, all) => {
    if (seen !== all) { roots = rootIds(all); seen = all }
    return win.owns({ projectPath: t.projectPath, rootId: roots!.get(t.id) ?? t.id })
  }
}

/** Running, starting or waiting for an approval: its status belongs to the run. */
export const isBusy = (t: Thread) => t.status === 'running' || t.status === 'queued' || t.status === 'waiting'

export const approvalWaiters = new Map<string, (allow: boolean) => void>()
/** Chats whose queue waits for the user: the run was stopped, so nothing goes out by itself. */
const held = new Set<string>()
/** Chats whose turn in their environment is being taken up again (`resumeRun`). */
const resuming = new Map<string, number>()
export const stopFlags = new Set<string>()
/** Chats whose `/handoff` runs: messages written meanwhile wait for the chat that follows. */
const handingOff = new Set<string>()
/** Each chat's latest turn, until it is stopped: one that waited (files saving, a worktree) starts only as that. */
const turns = new Map<string, number>()
let lastTurn = 0
/** Worktrees being made for chats. */
const addingWorktree = new Map<string, Promise<void>>()
/** Chats whose `/ask` waits for the agent it called (`_askTurn`). */
const asking = new Set<string>()
/** The providers, as `/ask` names them (to say why one is not offered in a remote project). */
const PROVIDER_LIST = PROVIDER_IDS.map(id => ({ id, get name() { return AGENTS[id].name } }))
/** Chats whose context window was already read from the CLI while the app runs (`readContext`). */
const contextTried = new Set<string>()

/** Threads from disk: nothing is running after a restart, and older builds stored other model/mode values. */
/** The folder a diff, file or decompiled source tab was opened from: the project, or a worktree of it. */
const folderOfTab = (id: string | null | undefined) =>
  parseDiffTab(id)?.projectPath ?? parseMergeTab(id)?.projectPath ?? parseCommitDiffTab(id)?.projectPath ?? parseFileTab(id)?.projectPath ?? parseDecompiledTab(id)?.projectPath

/** A tab that shows something other than a chat: not saved with the layout (but see `isKeptTab`). */
const isViewTab = (id: string | null | undefined) => isDiffTab(id) || isMergeTab(id) || isCommitDiffTab(id) || isFileTab(id) || isDecompiledTab(id) || isBrowserTab(id) || isTerminalTab(id) || isPluginTab(id) || isPanelEditorTab(id) || isOrchestratorTab(id)

/** A tab the layout saves: a chat, a project's Orchestrator, or a plugin's that comes back (`restore`). */
const isKeptTab = (id: string) => (isPluginTab(id) ? !!pluginTabs[id]?.restore : isOrchestratorTab(id) || !isViewTab(id))

function normalizeLoaded(t: Thread): Thread {
  const agent: AgentId = t.agent in AGENTS ? t.agent : 'claude'
  // Any id the CLI offered is fine (the list comes from the CLI); only junk falls back.
  const model = typeof t.model === 'string' && t.model.trim() ? t.model : AGENTS[agent].models[0]!.id
  const effort = typeof t.effort === 'string' && t.effort ? t.effort : null
  const mode = (['plan', 'ask', 'edits', 'auto'] as const).includes(t.mode) ? t.mode : 'ask'
  // Older builds also had an 'idle' status; it is Working now.
  const interrupted = ['running', 'queued', 'waiting', 'idle'].includes(t.status)
  // A sub-agent cut off by closing the app did not finish.
  // One that goes on in its environment is taken up again as it was (`resumeRun`).
  const run = normalizeRun(t.run, t.projectPath)
  const after: Thread['status'] = t.parentId && !run ? 'error' : 'working'
  const messages = t.messages.map(m => ({
    ...m,
    ...(Array.isArray(m.attachments) ? { attachments: m.attachments.filter(a => a && typeof a.path === 'string') } : { attachments: undefined }),
    parts: m.parts.map((p): Part => {
      if (p.type === 'approval') {
        // What was asked and which rules decided: kept only in the shape this build reads.
        const { ask: rawAsk, rules: rawRules, added: _added, ...rest } = p
        const ask = cleanAsk(rawAsk)
        const rules = cleanRuleRefs(rawRules)
        const sound = { ...rest, ...(ask ? { ask } : {}), ...(rules ? { rules } : {}), ...(rules && p.added === true ? { added: true as const } : {}) }
        return p.state === 'pending' && !run ? { ...sound, state: 'cancelled' } : sound
      }
      if (run) return p
      if (p.type === 'question' && p.state === 'pending') return { ...p, state: 'cancelled' }
      if (p.type === 'tool' && p.status === 'running') return { ...p, status: 'error', summary: 'did not finish' }
      return p
    }),
  }))
  const links = Array.isArray(t.links)
    ? t.links
      .filter(l => l && typeof l.key === 'string' && typeof l.url === 'string' && typeof l.number === 'number')
      // No provider (older builds) is GitHub; only GitLab is written out.
      .map(({ provider, ...l }) => (provider === 'gitlab' ? { ...l, provider } : l))
    : []
  // Older builds took an agent's `cd` into a folder of its project for a worktree: that chat works in the project.
  const worktree = typeof t.worktree === 'string' && t.worktree && !t.parentId && typeof t.projectPath === 'string'
    ? savedWorktree(t.projectPath, t.worktree) ?? undefined
    : undefined
  // Still waiting for its worktree only while it has none (a top-level chat).
  const awaitingWorktree = t.awaitingWorktree === true && !worktree && !t.parentId ? true as const : undefined
  // The branch picked to start it from matters only until it has one.
  const worktreeFrom = awaitingWorktree && typeof t.worktreeFrom === 'string' && t.worktreeFrom.trim() ? t.worktreeFrom.trim() : undefined
  const worktreeEnv = worktree ? normalizeWorktreeEnv(t.worktreeEnv) : undefined
  const context = normalizeContext(t.context)
  const cache = normalizeCache(t.cache)
  const keepContext = t.keepContext === true ? true as const : undefined
  const callOf = typeof t.callOf === 'string' && t.callOf && !t.parentId ? t.callOf : undefined
  const carry = typeof t.carry === 'string' && t.carry ? t.carry : undefined
  // A persona's chat only as a whole pair; a run that is gone leaves it an ordinary chat (the sidebar checks).
  const team = t.team && typeof t.team.run === 'string' && t.team.run && typeof t.team.persona === 'string' && t.team.persona && !t.parentId
    ? { run: t.team.run, persona: t.team.persona }
    : undefined
  return { ...t, run, team, callOf, carry, cache, keepContext, agent, model, mode, effort, messages, status: interrupted ? after : t.status, links: links.length ? links : undefined, worktree, awaitingWorktree, worktreeFrom, worktreeEnv, context, history: typeof t.history === 'string' && t.history ? t.history : undefined }
}

/** A run as another device or an older build may have saved it: whole, and only in a remote project. */
function normalizeRun(r: Thread['run'], projectPath: string): Thread['run'] {
  const count = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
  if (!r || typeof r !== 'object' || !isEnvPath(projectPath) || typeof r.id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(r.id) || !count(r.seen) || !count(r.at)) return undefined
  return r
}

/** What `git_worktree_add` copied into a new worktree, as a chat keeps it; nothing when there was nothing to say. */
function envCopyOf(wt: WorktreeEnvCopy): Thread['worktreeEnv'] {
  return normalizeWorktreeEnv({ copied: wt.envCopied ?? [], notCopied: wt.envNotCopied ?? [], unread: wt.envUnread === true })
}

/** The reason in a rejected backend call or a thrown error, without a trailing period. */
function errorText(e: unknown): string {
  const text = e instanceof Error ? e.message : typeof e === 'string' ? e : String(e)
  return text.trim().replace(/\.$/, '') || 'git gave no reason'
}

function titleFrom(text: string) {
  const line = text.trim().split('\n')[0]!.replace(/[`*_#>]/g, '')
  return line.length > 48 ? `${line.slice(0, 46).trimEnd()}…` : line
}
