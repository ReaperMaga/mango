import { create } from 'zustand'
import type { AgentId, Attachment, BackgroundTask, LinkedItem, Message, Part, PermissionMode, QuestionAnswers, Thread, ThreadStatus } from '~/types/chat'
import { AGENTS, awaitsUser } from '~/types/chat'
import { createdBy, linkFromRef } from '~/utils/githubLinks'
import { replyPrompt } from '~/utils/replies'
import { isAsk, parseAsk, calledHistory, callLabel, finalReply, failureOf, addCarry, carryEntry, carryLead } from '~/utils/callAgent'
import { transcript, transcriptBody } from '~/utils/transcript'
import { createPrPrompt } from '~/utils/createPr'
import { createReleasePrompt } from '~/utils/createRelease'
import { continuedTitle, handoffHistory, handoffPrompt, handoffReply, isHandoff } from '~/utils/handoff'
import { branchFromMessage, untakenName, workdirOf, worktreeName } from '~/utils/worktrees'
import { t as tr } from '@/i18n'
import { backend } from '@/remote'
import { forgeOfProject, knownProvider } from '@/state/forges'
import { attachRemoteChats, envOf, noteSaved, syncEnv } from '@/remote/chatSync'
import { deviceId, runCursor, stopDue, stopRunOf } from '@/agents/chatRun'
import { cachedCatalog, modelLabel, refreshAgentModels } from '@/agents/models'
import { answerQuestion as answerRun, createBridge, interruptRun, isRunning, readAgentContext, respondApproval, resumeAgentTurn, runAgentTurn, steerRun, stopTask } from '@/agents/run'
import { type ChatFiles, ChatHistory } from '@/state/chatHistory'
import { chatFiles } from '@/state/chatFiles'
import { usePrefs } from '@/state/prefs'
import { missingModel, newChatDefaults, type FollowUp } from '@/state/prefsModel'
import { readOnlyChat, errorText, isBusy, isClear, isCommand, isSafeId, normalizeLoaded, runElsewhere, stillMarked, titleFrom, uid, type ElsewhereRun, type StatusMark } from '@/state/threadModel'

/**
 * The phone's chats: a zustand port of the desktop's `app/stores/threads.ts`, without what only a
 * desktop has (tabs, panes, the links panel). "New chat in a worktree" works as on the desktop: the
 * worktree is added inside the environment on the first send (`_addWorktreeFor`). A chat is the desktop's `Thread`,
 * stored and shaped the same, so either app shows and continues what the other wrote.
 *
 * Chats are immutable snapshots: change one only through `edit` (or the actions), which replaces
 * it with a changed copy, so a component that selects a chat or a message re-renders when it
 * changes. A selector that builds a list returns a new array each time: use it with `useShallow`
 * (`zustand/react/shallow`).
 *
 * Saving: every change marks the chat for the debounced save (`persist`), which writes the phone's
 * own copy (`chatHistory.ts`) and hands remote projects' chats to `chatSync` for their environment.
 */

export { isBusy }

/** A message written while the agent works: it waits for the turn to end unless the user sends it now. */
export interface QueuedMessage {
  id: string
  text: string
  attachments: Attachment[]
  /** Already in the chat (sent now, but the run could not take it): only its turn is still due. */
  shown?: boolean
  /** When the person wrote it. */
  replyTo?: string
  queuedAt?: number
}

/** What a running chat has going on besides its reply. Not saved: it dies with the run. */
export interface LiveState {
  /** Background commands and sub-agents of the run, finished ones included until it ends. */
  tasks: BackgroundTask[]
  /** The agent has answered and only waits on background tasks. */
  idle: boolean
  /**
   * The run's connection to its environment dropped and it is being attached again: the agent
   * keeps working there meanwhile, so the chat stays Working.
   */
  reconnecting?: boolean
}

export type { FollowUp }

export interface NewChat {
  projectPath: string
  agent: AgentId
  /** Left out, like the effort: what the agent's new chats start with (Settings > Chats). */
  model?: string
  mode?: PermissionMode
  effort?: string | null
  branch?: string | null
  /**
   * "New chat in a worktree": the chat runs nowhere until its first message, which names a new
   * branch and adds a linked worktree for it (inside the environment) before the agent starts.
   */
  fresh?: boolean
  inWorktree?: boolean
}

export interface ThreadsState {
  threads: Record<string, Thread>
  /** The saved chats have been read. */
  loaded: boolean
  /** Per chat id, while its run has background work (see LiveState). */
  live: Record<string, LiveState>
  /** Per chat id: messages waiting for the running turn to end. Not saved. */
  replying: Record<string, string | undefined>
  queue: Record<string, QueuedMessage[]>
  /** Per chat id: what is typed in its composer and not sent yet. Not saved. */
  drafts: Record<string, string>
  /** Chats whose context window is being read from the CLI (`readContext`). */
  contextReading: Record<string, true>
  /** The chat on screen: a turn that finishes there counts as seen. */
  viewing: string | null
  /**
   * Per chat id: a run another computer has going, read from the copy it saved. Not saved: it is
   * only what the phone last saw, and it goes when a newer copy says the run ended.
   */
  elsewhere: Record<string, ElsewhereRun>
  /**
   * Per chat id: the new chat its `/handoff` just started, for the screen showing the old one to go there.
   * Not saved, and the store never navigates: whoever acted on it calls `clearContinued`.
   */
  continued: Record<string, string>
  followUp: FollowUp

  /* ---- reading ---- */
  byId(id: string | null | undefined): Thread | null
  /** The sub-agent chats a chat (or a sub-agent) started, oldest first. */
  childrenOf(id: string): Thread[]
  /** The top-level chat a sub-agent chat belongs to (a top-level chat is its own). */
  rootOf(id: string): Thread | null
  /** The folder a chat works in: its top-level chat's worktree, or the project. */
  workdirFor(id: string | null | undefined): string | null
  liveOf(id: string): LiveState | undefined
  /** Chats that need the user: a question or approval open, or a finished turn not seen yet. */
  attentionCount(): number

  /* ---- loading and saving ---- */
  /** Read the saved chats (`files`: where; the platform's store by default) and start saving and syncing. */
  load(files?: ChatFiles): Promise<void>
  /** Save soon. With ids, only those chats are compared; without, all are, which also drops deleted ones. */
  persist(ids?: string | string[]): void
  /** Save what is pending now. */
  flush(): Promise<boolean>
  /** What `chatSync` reads and changes (its `RemoteSource`). */
  remoteSource(): {
    byId: (id: string) => Thread | null
    threads: () => Thread[]
    busy: (t: Thread) => boolean
    adopt: (threads: Thread[]) => Thread[]
    drop: (ids: string[]) => void
  }

  /* ---- chats ---- */
  create(opts: NewChat): Thread
  rename(id: string, title: string): void
  /** Put a chat away: it leaves the list, nothing is deleted. */
  archive(id: string): void
  unarchive(id: string): void
  /** Delete a chat, with the sub-agent chats under it. */
  remove(id: string): void
  /** Set a chat's status by hand: Working, or Settled. While an agent runs, the run owns the status. */
  setStatus(id: string, status: 'working' | 'done'): void
  /**
   * Put a chat's marks back as they were before a swipe (its undo). Only while the chat is still as
   * the swipe left it (`from`): if it was moved on since (a run, another change, another computer),
   * the undo is not the person's wish any more and does nothing.
   */
  restoreMark(id: string, mark: StatusMark, from: Pick<StatusMark, 'status' | 'archived'>): void
  setAgent(id: string, agent: AgentId): void
  /**
   * A chat shown without a context reading gets one from its CLI, without a turn: once per chat
   * while the app runs (the desktop's `readContext`). Codex chats wait for their next reply.
   */
  readContext(id: string): Promise<void>
  /** `efforts`: the levels the new model accepts; an effort it doesn't know is dropped. */
  setModel(id: string, model: string, efforts?: string[]): void
  setEffort(id: string, effort: string | null): void
  setMode(id: string, mode: PermissionMode): void
  setDraft(id: string, text: string): void
  markRead(id: string): void
  setViewing(id: string | null): void
  setFollowUp(followUp: FollowUp): void
  link(id: string, link: LinkedItem): boolean
  unlink(id: string, key: string): void

  /* ---- talking to the agent ---- */
  /**
   * Append a user message and start the agent. While the agent is working the message waits in the
   * chat's queue and goes out as the next turn; with `followUp` 'steer' (or `opposite` flipping it)
   * it goes to the running turn instead.
   */
  send(id: string, text: string, attachments?: Attachment[], opposite?: boolean): Promise<void>
  /** Give a waiting message to the running turn now; one it cannot take is answered next. */
  sendNow(id: string, queuedId: string): Promise<void>
  /** Take a waiting message back without sending it. */
  dropQueued(id: string, queuedId: string): void
  /** Keep a message (or let it go): the chat's message list shows pinned ones first. */
  togglePin(id: string, messageId: string): void
  /** Messages that would go if the chat were cut back at `messageId` (the message itself included). */
  cutCount(id: string, messageId: string): number
  /** Replace one of your messages and run it again: it and everything after it make way. */
  editMessage(id: string, messageId: string, text: string): Promise<void>
  /** Ask again: an answer and everything after it make way, and the message before it runs once more. */
  regenerate(id: string, messageId: string): Promise<void>
  /** A new chat that continues from a message (the earlier part goes to the agent as text). Null when it cannot. */
  branchFrom(id: string, messageId: string): Thread | null
  /** Answer an approval request inside a message. */
  resolveApproval(threadId: string, messageId: string, partIndex: number, allow: boolean): void
  /** Answer an agent's questions (null: dismissed without an answer). */
  answerQuestion(threadId: string, messageId: string, partIndex: number, answers: QuestionAnswers | null): void
  stop(id: string): void
  /** Stop one background task or sub-agent of the chat's run. */
  stopTask(threadId: string, taskOrToolId: string): void

  /** The screen went to the chat that continues `id` (or need not): forget it. */
  clearContinued(id: string): void

  /* ---- low level: the agent driver (`agents/turn.ts`) and chat sync ---- */
  /**
   * Change chat `id`: `fn` gets a copy of it (with the messages in `msgIds` copied too, and their
   * parts; 'all' for every message) to change in place, which then replaces the chat. Messages not
   * listed are shared with the old snapshot and must not be changed. Returns what `fn` returns.
   */
  edit<R>(id: string, fn: (draft: Thread) => R, msgIds?: readonly string[] | 'all'): R | undefined
  moveToWorktree(id: string, folder: string, branch: string | null): Promise<void>
  /**
   * Add the worktree a chat waits for: a new branch named after its first message (`-2`, `-3` …
   * when that branch or folder is taken), from the project's HEAD. Rejects with git's reason.
   */
  _addWorktreeFor(id: string): Promise<void>
  _adoptRemote(incoming: Thread[]): Thread[]
  _appendUser(id: string, text: string, attachments: Attachment[], writtenAt?: number, replyTo?: string): void
  _runTurn(id: string, text: string, attachments: Attachment[]): Promise<void>
  _sendFollowUps(id: string): Promise<void>
  /**
   * Go on with the turns that run in their environments by themselves (`Thread.run`): this phone's own, and those no
   * other device follows any more. The one on screen is taken from whichever device has it.
   */
  resumeRuns(): Promise<void>
  /** Take up a chat's running turn from where it was last read (the desktop's `resumeRun`). `force`: from any device. */
  resumeRun(id: string, force?: boolean): Promise<void>
  _attach(id: string, env: { hostId: string; instance: string }, device: string, turn: number, mine: boolean, force: boolean): Promise<void>
  /** The turn goes on in its environment without this phone: another device has it now. */
  _runLeft(id: string): void
  /** The chat's run is over without its end having been read. */
  _settleRun(id: string, status: Thread['status'], why?: string): void
  _turnDone(id: string, handoff: boolean): void
  /** `/handoff` answered: the new chat that goes on from it. Null when the reply is no handoff. */
  _continueIn(id: string): Thread | null
  _createSubagent(parentId: string, opts: { toolId: string; title: string; agentType?: string; prompt?: string }): Thread | null
  _linkCreated(id: string, part: Extract<Part, { type: 'tool' }>): void
  _taskStart(id: string, task: Omit<BackgroundTask, 'status' | 'startedAt'>): void
  _taskUpdate(id: string, taskId: string, patch: Partial<Pick<BackgroundTask, 'title' | 'activity'>>): void
  _taskEnd(id: string, taskId: string, status: BackgroundTask['status'], summary?: string): void
  _setIdle(id: string, idle: boolean): void
  /** The run lost its connection (true) or got it back (false). */
  _setReconnecting(id: string, on: boolean): void
  _clearLive(id: string): void
  _pushAgentMessage(id: string): Message | null
  _pushPart(id: string, msgId: string, part: Part): void
  /** `outcome` says how a run ended; a finished turn goes back to Working, never to Settled. */
  _setStatus(id: string, status: Thread['status'], outcome?: Message['outcome']): void
  /** The chat changed (an agent's output too): note the time, and save it soon. */
  _touch(id: string): void
}

/** A copy of `t` to change, with the listed messages (and their parts) copied as well. */
function draftOf(t: Thread, msgIds?: readonly string[] | 'all'): Thread {
  const own = msgIds === 'all' ? null : new Set(msgIds ?? [])
  return {
    ...t,
    messages: t.messages.map(m => (own === null || own.has(m.id) ? { ...m, parts: m.parts.map(p => ({ ...p })) } : m)),
  }
}

/** What a status change hands to whoever listens (the app listens to notify; tests and Node do not). */
export type StatusHook = (t: Thread, before: ThreadStatus, outcome: Message['outcome'] | undefined, ctx: { viewing: string | null; queued: number }) => void
let statusHook: StatusHook | null = null
/** Listen to chats' status changes (one listener; null stops). A listener that throws never breaks a chat. */
export function setStatusHook(hook: StatusHook | null) { statusHook = hook }

let history: ChatHistory | null = null
/** Chats whose queue waits for the user: the run was stopped, so nothing goes out by itself. */
const calls = new Map<string, string>()
const held = new Set<string>()
/** Chats whose turn in their environment is being taken up again (`resumeRun`), and which try of it. */
const resuming = new Map<string, number>()
let lastTry = 0
/** Chats whose `/handoff` runs: messages written meanwhile wait for the chat that follows. */
const handingOff = new Set<string>()
/** Chats whose context window was already read from the CLI while the app runs (`readContext`). */
const contextTried = new Set<string>()

/** The agents a chat here can ask. Providers run on the desktop only. */
const CALLABLE = (['claude', 'codex', 'opencode'] as const).map(id => ({ id, name: AGENTS[id].name }))

type Ask = { ok: true; agent: AgentId; model: string | null; question: string } | { ok: false; problem: string }

/** An `/ask` message as the chat can act on it, or the problem to say (the desktop's `_parseAsk`, in the user's language). */
function askOf(t: Thread, text: string): Ask {
  if (t.callOf) return { ok: false, problem: tr('chat.ask.noChains') }
  const list = CALLABLE.map(a => a.id).join(', ')
  const parsed = parseAsk(text, CALLABLE)!
  if (!parsed.ok) {
    const word = parsed.word ?? ''
    switch (parsed.problem) {
      case 'noAgent': return { ok: false, problem: tr('chat.ask.noAgent', { list }) }
      case 'noQuestion': return { ok: false, problem: tr('chat.ask.noQuestion', { word }) }
      case 'ambiguous': return { ok: false, problem: tr('chat.ask.ambiguous', { word, list: (parsed.matches ?? []).join(', ') }) }
      case 'unknown': return { ok: false, problem: tr('chat.ask.unknown', { word, list }) }
    }
  }
  if (!parsed.model) return parsed
  const want = parsed.model.toLowerCase()
  const { models, fetchedAt } = cachedCatalog(parsed.agent, t.projectPath)
  const known = models.find(m => m.id.toLowerCase() === want) ?? models.find(m => m.label.toLowerCase() === want)
  // Until the environment's own list was read, a model that only looks like one is the CLI's to judge.
  if (known || (!fetchedAt && MODEL_ID.test(parsed.model))) return { ...parsed, model: known?.id ?? parsed.model }
  return { ok: false, problem: tr('chat.ask.noModel', { model: parsed.model, agent: AGENTS[parsed.agent].name, list: models.map(m => m.id).join(', ') }) }
}
const MODEL_ID = /^[a-zA-Z0-9][a-zA-Z0-9_./:+-]{0,127}$/

/** What an `/ask` that went nowhere asked, for a message that takes it along to the chat's own agent. */
function withoutAsk(text: string): string {
  const ask = isAsk(text) ? parseAsk(text, CALLABLE) : null
  return ask ? (ask.ok ? ask.question : '') : text
}

/** What a chat made without a model starts with: Settings > Chats, by the models its environment offers. */
const defaultsFor = (projectPath: string, agent: AgentId) =>
  newChatDefaults(usePrefs.getState(), agent, cachedCatalog(agent, projectPath).models)

/** How long a new chat waits for an environment's model list. Without an answer it starts with the agent's own model. */
export const MODELS_WAIT_MS = 15_000

/** Read an environment's models before a chat is made there, when only that list can tell whether the chosen default runs. */
async function readDefaultModel(projectPath: string, agent: AgentId): Promise<void> {
  const { models, fetchedAt } = cachedCatalog(agent, projectPath)
  if (fetchedAt || !missingModel(usePrefs.getState(), agent, models)) return
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([refreshAgentModels(agent, projectPath), new Promise<void>((done) => { timer = setTimeout(done, MODELS_WAIT_MS) })])
  clearTimeout(timer)
}

export const useThreads = create<ThreadsState>()((set, get) => ({
  threads: {},
  loaded: false,
  live: {},
  replying: {},
  queue: {},
  drafts: {},
  contextReading: {},
  viewing: null,
  elsewhere: {},
  continued: {},
  followUp: 'queue',

  byId: id => (id ? get().threads[id] ?? null : null),
  childrenOf: id => Object.values(get().threads).filter(t => t.parentId === id).sort((a, b) => a.createdAt - b.createdAt),
  rootOf(id) {
    let t = get().byId(id)
    for (let hops = 0; t?.parentId && hops < 32; hops++) t = get().byId(t.parentId)
    return t
  },
  workdirFor(id) {
    const root = get().rootOf(id ?? '')
    return root ? workdirOf(root) : null
  },
  liveOf: id => get().live[id],
  attentionCount: () => Object.values(get().threads).filter(t => !t.archived && !t.parentId && (t.status === 'waiting' || (t.status === 'done' && !t.seen))).length,

  async load(files = chatFiles) {
    history?.dispose()
    const h = new ChatHistory(files, (changed, removed) => noteSaved(changed, removed))
    history = h
    let raw: Thread[] = []
    try {
      raw = await h.load()
    } catch (e) {
      console.error('Mango could not read its chats:', e)
    }
    const threads: Record<string, Thread> = {}
    for (const t of raw) {
      // Anything that was mid-run when the app closed is no longer running.
      try { threads[t.id] = normalizeLoaded(t) } catch { /* a chat that cannot be read is left out */ }
    }
    held.clear()
    resuming.clear()
    set({ threads, loaded: true, live: {}, queue: {}, elsewhere: {}, continued: {} })
    h.attach({ threads: () => Object.values(get().threads), byId: id => get().byId(id) })
    // Remote projects' chats are kept in their environment too (see `remote/chatSync.ts`).
    attachRemoteChats(get().remoteSource())
    // Statuses changed by loading (a run cut off by closing the app) are saved too.
    h.markChanged()
    // A sub-agent's chat whose turn ended without it (its own end was not saved).
    for (const c of Object.values(threads)) if (c.run && c.parentId && get().rootOf(c.id)?.run?.id !== c.run.id) get()._settleRun(c.id, 'error')
    void get().resumeRuns()
  },

  persist(ids) {
    history?.markChanged(ids)
  },

  flush() {
    return history?.flush() ?? Promise.resolve(true)
  },

  remoteSource() {
    return {
      byId: (id: string) => get().byId(id),
      threads: () => Object.values(get().threads),
      // A chat still being taken up again is not this phone's yet: a newer copy there says how its turn went on.
      busy: (t: Thread) => !resuming.has(t.id) && (isBusy(t) || isRunning(t.id)),
      adopt: (incoming: Thread[]) => get()._adoptRemote(incoming),
      drop: (ids: string[]) => { for (const id of ids) if (get().byId(id)) get().remove(id) },
    }
  },

  /**
   * Chats from a remote project's environment (saved there by another computer, or by this phone
   * before): new ones are added, newer copies replace the ones here. Nothing in them runs here.
   */
  _adoptRemote(incoming) {
    const adopted: Thread[] = []
    const elsewhere = { ...get().elsewhere }
    for (const raw of incoming) {
      if (!raw || !isSafeId(raw.id) || !Array.isArray(raw.messages)) continue
      try {
        adopted.push(normalizeLoaded(raw))
        // Nothing runs here, but the copy says whether the computer that saved it still has a run going.
        const run = runElsewhere(raw)
        if (run) elsewhere[raw.id] = run
        else delete elsewhere[raw.id]
      } catch { /* unreadable: left out */ }
    }
    if (!adopted.length) return []
    set(s => ({ threads: { ...s.threads, ...Object.fromEntries(adopted.map(t => [t.id, t])) }, elsewhere }))
    get().persist(adopted.map(t => t.id))
    return adopted.map(t => get().byId(t.id)!)
  },

  create({ projectPath, agent, model, mode, effort, branch, fresh, inWorktree = false }) {
    const own = defaultsFor(projectPath, agent)
    const pick = model ?? own.model
    // The chosen effort belongs to the chosen model.
    const level = effort !== undefined ? effort : pick === own.model ? own.effort : null
    // Reuse an untouched empty chat of the project (waiting for a worktree or not, as asked) instead of piling up "New chat" rows.
    const blank = Object.values(get().threads).find(x => x.projectPath === projectPath && !x.worktree && !!x.awaitingWorktree === inWorktree
      && x.messages.length === 0 && x.title === 'New chat' && !x.archived && !readOnlyChat(x) && !get().elsewhere[x.id])
    if (blank && !fresh) {
      get().edit(blank.id, (d) => {
        d.agent = agent
        d.model = pick
        d.effort = level
        if (mode) d.mode = mode
        d.seen = true
      })
      get().persist(blank.id)
      return get().byId(blank.id)!
    }
    const now = Date.now()
    const t: Thread = {
      id: uid('t'),
      projectPath,
      title: 'New chat',
      agent,
      model: pick,
      mode: mode ?? 'ask',
      effort: level,
      status: 'working',
      messages: [],
      createdAt: now,
      updatedAt: now,
      seen: true,
      branch: branch ?? null,
      ...(inWorktree ? { awaitingWorktree: true as const } : {}),
    }
    set(s => ({ threads: { ...s.threads, [t.id]: t } }))
    get().persist(t.id)
    return t
  },

  rename(id, title) {
    if (!title.trim()) return
    get().edit(id, (d) => { d.title = title.trim() })
    get().persist(id)
  },

  archive(id) {
    const t = get().byId(id)
    if (!t || isBusy(t)) return
    get().edit(id, (d) => { d.archived = true; d.seen = true })
    get().persist(id)
  },

  unarchive(id) {
    get().edit(id, (d) => { d.archived = false })
    get().persist(id)
  },

  remove(id) {
    const all = Object.values(get().threads)
    const doomed = new Set([id])
    for (let grew = true; grew;) {
      grew = false
      for (const t of all) if (t.parentId && doomed.has(t.parentId) && !doomed.has(t.id)) { doomed.add(t.id); grew = true }
    }
    // Where each was, before it is gone: the environment has to hear about the deletion even
    // when this phone never saved the chat itself (it came from the environment a moment ago).
    const gone = [...doomed].flatMap((x) => {
      const t = get().byId(x)
      return t ? [{ id: x, projectPath: t.projectPath }] : []
    })
    // A turn in its environment ends with its chat.
    const own = get().byId(id)
    if (own?.run && !own.parentId) stopRunOf(own)
    for (const x of doomed) { held.delete(x); resuming.delete(x) }
    const without = <T>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).filter(([k]) => !doomed.has(k)))
    set(s => ({
      threads: without(s.threads),
      queue: without(s.queue),
      drafts: without(s.drafts),
      elsewhere: without(s.elsewhere),
      continued: Object.fromEntries(Object.entries(s.continued).filter(([from, to]) => !doomed.has(from) && !doomed.has(to))),
      viewing: s.viewing && doomed.has(s.viewing) ? null : s.viewing,
    }))
    // At once, not at the next sweep: a poll must not adopt the copy the environment still holds.
    history?.remove(gone)
  },

  setStatus(id, status) {
    const t = get().byId(id)
    if (!t || isBusy(t)) return
    get().edit(id, (d) => { d.status = status; d.seen = true; d.archived = false })
    get().persist(id)
  },

  restoreMark(id, mark, from) {
    const t = get().byId(id)
    if (!t || isBusy(t) || !stillMarked(t, from)) return
    get().edit(id, (d) => { d.status = mark.status; d.seen = mark.seen; d.archived = mark.archived })
    get().persist(id)
  },

  setAgent(id, agent) {
    get().edit(id, (d) => {
      if (d.agent === agent) return
      const own = defaultsFor(d.projectPath, agent)
      d.agent = agent
      d.model = own.model
      d.effort = own.effort
      // Each CLI keeps its own conversation; the other agent starts fresh.
      d.sessionId = null
      d.context = undefined
    })
    get().persist(id)
  },

  async readContext(id) {
    const t = get().byId(id)
    // A reading without the window (a live one from a turn that stopped) still needs one.
    if (!t || readOnlyChat(t) || (t.context?.max ?? 0) > 0 || !t.sessionId || isRunning(id) || contextTried.has(id)) return
    contextTried.add(id)
    const session = t.sessionId
    set(s => ({ contextReading: { ...s.contextReading, [id]: true } }))
    let stored = false
    try {
      const usage = await readAgentContext(t.agent, get().workdirFor(id) ?? t.projectPath, session, t.model)
      const now = get().byId(id)
      // A run that started meanwhile reports its own, newer reading.
      if (!usage || !now || now.sessionId !== session || isRunning(id) || (now.context?.max ?? 0) > 0) return
      get().edit(id, (d) => { d.context = usage })
      get().persist(id)
      stored = true
    } catch { /* no reading: the ring stays empty until the next reply */ } finally {
      // A failed look is tried again on the next open, rather than leaving the chat empty for good.
      if (!stored) contextTried.delete(id)
      set(s => ({ contextReading: Object.fromEntries(Object.entries(s.contextReading).filter(([k]) => k !== id)) }))
    }
  },

  setModel(id, model, efforts) {
    get().edit(id, (d) => {
      d.model = model
      if (d.effort && efforts && !efforts.includes(d.effort)) d.effort = null
    })
    get().persist(id)
  },

  setEffort(id, effort) {
    get().edit(id, (d) => { d.effort = effort })
    get().persist(id)
  },

  setMode(id, mode) {
    get().edit(id, (d) => { d.mode = mode })
    get().persist(id)
  },

  setDraft(id, text) {
    set(s => {
      const drafts = { ...s.drafts }
      if (text) drafts[id] = text
      else delete drafts[id]
      return { drafts }
    })
  },

  setViewing(id) {
    set({ viewing: id })
    if (!id) return
    get().markRead(id)
    // Its turn is followed where the person looks at it.
    void get().resumeRun(id, true)
  },

  markRead(id) {
    if (get().elsewhere[id]) return
    const t = get().byId(id)
    if (t && !t.seen && (t.status === 'working' || t.status === 'done')) {
      get().edit(t.id, (d) => { d.seen = true })
      get().persist(t.id)
    }
  },

  setFollowUp(followUp) {
    set({ followUp })
  },

  link(id, link) {
    const root = get().rootOf(id)
    if (!root) return false
    const had = root.links?.some(l => l.key === link.key) ?? false
    get().edit(root.id, (d) => {
      d.links = had
        ? d.links!.map(l => (l.key === link.key ? { ...l, url: link.url, kind: link.kind, ...(link.title ? { title: link.title } : {}), ...(link.state ? { state: link.state } : {}) } : l))
        : [...(d.links ?? []), { ...link }]
    })
    get().persist(root.id)
    return !had
  },

  unlink(id, key) {
    const root = get().rootOf(id)
    if (!root?.links) return
    get().edit(root.id, (d) => {
      const rest = (d.links ?? []).filter(l => l.key !== key)
      if (rest.length) d.links = rest
      else delete d.links
    })
    get().persist(root.id)
  },

  async send(id, text, attachments = [], opposite = false) {
    const t = get().byId(id)
    // The run owner is the only writer of team and sub-agent chats.
    if (!t || readOnlyChat(t) || (!text.trim() && !attachments.length)) return
    const replyTo = isCommand(text) ? undefined : get().replying[id]
    if (replyTo) set(s => ({ replying: { ...s.replying, [id]: undefined } }))
    if (t.archived) get().edit(id, (d) => { d.archived = false }) // writing in an archived chat brings it back
    // Its turn still runs, unwatched or on another device: the message is for that one.
    if (t.run && !isBusy(t)) await get().resumeRun(id, true)
    if (isBusy(get().byId(id) ?? t)) {
      const queued: QueuedMessage = { id: uid('q'), replyTo, text: text.trim(), attachments, queuedAt: Date.now() }
      set(s => ({ queue: { ...s.queue, [id]: [...(s.queue[id] ?? []), queued] } }))
      // Steer: hand it to the running turn now. Queue: it waits for the turn to end. `opposite` flips the
      // setting for this one message. When the agent has answered and only background tasks keep the
      // run open there is nothing to disturb, so it goes straight in unless queueing was asked for.
      const steer = (get().followUp === 'steer') !== opposite
      if ((steer || (get().live[id]?.idle && !opposite)) && !isCommand(queued.text)) await get().sendNow(id, queued.id)
      return
    }
    held.delete(id)
    // This phone drives the chat from here on: whatever another computer had going is no longer the story.
    if (get().elsewhere[id]) set(s => ({ elsewhere: Object.fromEntries(Object.entries(s.elsewhere).filter(([k]) => k !== id)) }))
    get()._appendUser(id, text.trim(), attachments, undefined, replyTo)
    await get()._runTurn(id, replyPrompt(t.messages, text.trim(), replyTo), attachments)
    await get()._sendFollowUps(id)
  },

  async sendNow(id, queuedId) {
    const t = get().byId(id)
    const list = get().queue[id]
    const q = list?.find(x => x.id === queuedId)
    if (!t || readOnlyChat(t) || !list || !q) return
    // No run to hand it to (between turns): it stays queued. A handoff being written takes none: it goes to the chat that follows.
    if (!isRunning(id) || handingOff.has(id)) return
    const rest = list.filter(x => x.id !== queuedId)
    set(s => {
      const queue = { ...s.queue }
      if (rest.length) queue[id] = rest
      else delete queue[id]
      return { queue }
    })
    held.delete(id)
    get()._appendUser(id, q.text, q.attachments, q.queuedAt, q.replyTo)
    if (!isBusy(get().byId(id)!)) {
      await get()._runTurn(id, replyPrompt(t.messages, q.text, q.replyTo), q.attachments)
      await get()._sendFollowUps(id)
      return
    }
    // A command waits for the turn to end and then runs on its own; anything else steers.
    if (!isCommand(q.text) && await steerRun(id, replyPrompt(t.messages, q.text, q.replyTo), q.attachments)) return
    set(s => ({ queue: { ...s.queue, [id]: [{ ...q, shown: true }, ...(s.queue[id] ?? [])] } }))
    // The turn may have ended while the steer was being tried: nothing else would send it then.
    const now = get().byId(id)
    if (now && !isBusy(now)) await get()._sendFollowUps(id)
  },

  dropQueued(id, queuedId) {
    set(s => {
      const rest = (s.queue[id] ?? []).filter(q => q.id !== queuedId)
      const queue = { ...s.queue }
      if (rest.length) queue[id] = rest
      else delete queue[id]
      return { queue }
    })
  },

  togglePin(id, messageId) {
    const m = get().byId(id)?.messages.find(x => x.id === messageId)
    if (!m) return
    get().edit(id, (d) => {
      const x = d.messages.find(y => y.id === messageId)
      if (!x) return
      if (x.pinned) delete x.pinned
      else x.pinned = true
    }, [messageId])
    get().persist(id)
  },

  cutCount(id, messageId) {
    const t = get().byId(id)
    const i = t?.messages.findIndex(m => m.id === messageId) ?? -1
    return t && i >= 0 ? t.messages.length - i : 0
  },

  async editMessage(id, messageId, text) {
    const t = get().byId(id)
    const i = t?.messages.findIndex(m => m.id === messageId) ?? -1
    const old = t?.messages[i]
    if (!t || !old || old.role !== 'user' || readOnlyChat(t) || isBusy(t) || t.run || (!text.trim() && !old.attachments?.length)) return
    const attachments = old.attachments ?? []
    // The CLI's session cannot be rewound: the next turn starts a fresh one and gets what came before as text.
    get().edit(id, (d) => {
      d.messages.splice(i)
      d.sessionId = null
      d.context = undefined
      const earlier = transcript(d.messages)
      if (earlier) d.history = earlier
      else delete d.history
    }, 'all')
    get().persist(id)
    await get().send(id, text, attachments)
  },

  async regenerate(id, messageId) {
    const t = get().byId(id)
    const i = t?.messages.findIndex(m => m.id === messageId) ?? -1
    if (!t || i < 0 || readOnlyChat(t) || isBusy(t) || t.run) return
    let ask = i
    while (ask >= 0 && t.messages[ask]!.role !== 'user') ask--
    const old = t.messages[ask]
    if (!old || old.fromAgent) return
    const text = old.parts.map(p => (p.type === 'text' ? p.text : '')).join('')
    await get().editMessage(id, old.id, text)
  },

  branchFrom(id, messageId) {
    const src = get().byId(id)
    const i = src?.messages.findIndex(m => m.id === messageId) ?? -1
    if (!src || i < 0 || readOnlyChat(src)) return null
    const now = Date.now()
    const kept = src.messages.slice(0, i + 1).map((m): Message => {
      const copy = JSON.parse(JSON.stringify(m)) as Message
      delete copy.pinned
      // A question or approval that was still open stays open only in the chat it was asked in.
      copy.parts = copy.parts.filter(p => !awaitsUser(p))
      return { ...copy, id: uid('m') }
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
      ...(src.worktree ? { worktree: src.worktree } : {}),
    }
    const earlier = transcript(kept)
    if (earlier) t.history = earlier
    set(s => ({ threads: { ...s.threads, [t.id]: t } }))
    get().persist(t.id)
    return t
  },

  /** A user message into the chat (the title follows the first one). */
  _appendUser(id, text, attachments, writtenAt, replyTo) {
    const now = Date.now()
    const msg: Message = {
      id: uid('m'),
      role: 'user',
      parts: text ? [{ type: 'text', text }] : [],
      createdAt: now,
      // Only worth a note when it waited a while for the turn before it.
      ...(replyTo ? { replyTo } : {}),
      ...(writtenAt && now - writtenAt > 5000 ? { writtenAt } : {}),
    }
    if (attachments.length) msg.attachments = attachments.map(a => ({ ...a }))
    get().edit(id, (d) => {
      d.messages.push(msg)
      const asked = isAsk(text) ? parseAsk(text, CALLABLE) : null
      if (asked?.ok && d.title === 'New chat') d.title = titleFrom(asked.question)
      else if (d.title === 'New chat' && !isClear(text) && !isHandoff(text) && !isAsk(text)) d.title = createPrPrompt(text) ? (knownProvider(d.projectPath) === 'gitlab' ? 'Create a merge request' : 'Create a pull request') : createReleasePrompt(text) ? 'Create a release' : titleFrom(text.trim() || attachments[0]!.name)
      d.updatedAt = Date.now()
    })
    get().persist(id)
  },

  /** One turn for a message already in the chat, or Mango's own `/clear`, `/create-pr`, `/create-release` and `/handoff`. */
  async _runTurn(id, text, attachments) {
    const t = get().byId(id)
    if (!t || readOnlyChat(t)) return
    if (isClear(text) && !attachments.length) {
      // The CLI's conversation is left behind; the next message starts a fresh one.
      get().edit(id, (d) => { d.sessionId = null; d.context = undefined; delete d.carry })
      const m = get()._pushAgentMessage(id)
      if (m) get()._pushPart(id, m.id, { type: 'notice', level: 'info', text: `New conversation. ${AGENTS[t.agent].name} no longer sees the messages above.` })
      get().persist(id)
      return
    }
    // Mango's own `/ask`: a problem with it is said at once, and nothing runs.
    const ask = isAsk(text) && !attachments.length ? askOf(t, text) : null
    if (ask && !ask.ok) {
      const m = get()._pushAgentMessage(id)
      if (m) get()._pushPart(id, m.id, { type: 'notice', level: 'info', text: ask.problem })
      get().persist(id)
      return
    }
    const handoff = isHandoff(text)
    // Nothing said in this chat yet (the `/handoff` itself aside): nothing to hand on.
    if (handoff && !t.sessionId && !t.history && t.messages.filter(m => m.role === 'user').length < 2) {
      const m = get()._pushAgentMessage(id)
      if (m) get()._pushPart(id, m.id, { type: 'notice', level: 'info', text: 'Nothing to hand off yet: /handoff starts a new chat from a conversation that has gone on for a while.' })
      get().persist(id)
      return
    }
    get().edit(id, (d) => { d.status = 'queued' })
    get().persist(id)
    if (t.awaitingWorktree) {
      // Nothing has run in this chat yet: a message kept from a failed try goes along with this one.
      const asked = t.messages.filter(m => m.role === 'user')
      if (asked.length > 1) {
        text = asked.map(m => withoutAsk(m.parts.map(p => (p.type === 'text' ? p.text : '')).join(''))).filter(Boolean).join('\n\n')
        attachments = asked.flatMap(m => m.attachments ?? [])
      }
      try {
        await get()._addWorktreeFor(id)
      } catch (e) {
        const m = get()._pushAgentMessage(id)
        if (m) {
          get()._pushPart(id, m.id, {
            type: 'notice',
            level: 'error',
            text: `Could not make a worktree for this chat: ${errorText(e)}. Nothing ran yet; send a message to try again (what you wrote goes along).`,
          })
        }
        get()._setStatus(id, 'error', 'error')
        return
      }
      // Stopped while the worktree was being made: the chat is ready there, the turn does not start.
      if (get().byId(id)?.status !== 'queued') return
    }
    if (ask?.ok) {
      if (!ask.model) {
        await readDefaultModel(t.projectPath, ask.agent)
        // Stopped meanwhile, or deleted: nobody is asked.
        if (get().byId(id)?.status !== 'queued') return
      }
      const row = get()._pushAgentMessage(id)
      if (!row) return
      const child = get().create({ fresh: true, projectPath: t.projectPath, mode: t.mode, agent: ask.agent, model: ask.model ?? undefined, branch: t.branch })
      get().edit(child.id, d => {
        d.worktree = get().byId(id)?.worktree
        d.callOf = id
        d.history = calledHistory({ title: t.title, agentName: AGENTS[t.agent].name }, transcriptBody(t.messages.slice(0, -1)))
      })
      calls.set(id, child.id)
      get()._setStatus(id, 'running')
      const known = AGENTS[ask.agent]
      const who = callLabel(known.name, cachedCatalog(ask.agent, t.projectPath).models.find(m => m.id === child.model)?.label ?? modelLabel(child.model))
      // The desktop's `_askTurn`: an "Asked" row that opens the called chat, then the reply under it.
      const step = uid('ask')
      get()._pushPart(id, row.id, { type: 'tool', id: step, tool: 'other', label: 'Asked', target: who, status: 'running', childId: child.id })
      get().persist(id)
      const end = (status: 'done' | 'error' | 'stopped', text: string) => {
        if (!get().byId(id)) return
        get().edit(id, (d) => {
          const part = d.messages.find(m => m.id === row.id)?.parts.find(p => p.type === 'tool' && p.id === step)
          if (part?.type === 'tool') {
            part.status = status === 'done' ? 'ok' : 'error'
            if (status !== 'done') part.summary = status === 'stopped' ? 'stopped' : 'failed'
          }
          // The caller's own agent did not see this: it goes ahead of the next message there.
          d.carry = addCarry(d.carry, carryEntry(who, ask.question, text, status))
        }, [row.id])
        get()._pushPart(id, row.id, status === 'done'
          ? { type: 'text', text: text || tr('chat.ask.empty', { agent: who }) }
          : status === 'error' ? { type: 'notice', level: 'error', text } : { type: 'notice', level: 'info', text: 'Stopped.' })
        get()._setStatus(id, status === 'error' ? 'error' : 'working', status)
      }
      try {
        await get().send(child.id, ask.question)
        const answer = get().byId(child.id)
        const outcome = answer?.messages.findLast(m => m.role === 'agent' && m.outcome)?.outcome
        if (!answer) end('error', tr('chat.ask.deleted'))
        else if (answer.status === 'error' || outcome === 'error') end('error', failureOf(answer.messages, 0) ?? tr('chat.ask.failed', { agent: who }))
        else if (held.has(id) || outcome !== 'done') end('stopped', '')
        else end('done', finalReply(answer.messages, 0))
      } catch (error) { end('error', errorText(error)) }
      finally { calls.delete(id) }
      return
    }
    // Mango's own `/create-pr`, `/create-release` and `/handoff`: the chat keeps the command, the agent gets the instructions.
    // On GitLab the instructions are GitLab's (`glab`, merge requests, pipelines), as on the desktop.
    const own = createPrPrompt(text) !== null || createReleasePrompt(text) !== null
    const forge = own ? (await forgeOfProject(t.projectPath))?.provider ?? 'github' : 'github'
    let prompt = createPrPrompt(text, forge) ?? createReleasePrompt(text, forge) ?? handoffPrompt(text) ?? text
    // A chat cut back or branched: the agent has no session to remember it by, so the earlier part goes along as text.
    const handOver = t.history && !t.sessionId
    if (t.carry) {
      prompt = carryLead(t.carry) + '\n\n' + prompt
      get().edit(id, d => { delete d.carry })
    }
    if (handoff) handingOff.add(id)
    const ended = await runAgentTurn(id, handOver ? `${t.history}\n\n${prompt}` : prompt, attachments, handoff)
      .finally(() => { if (handoff) handingOff.delete(id) })
    if (ended) get()._turnDone(id, handoff)
  },

  _turnDone(id, handoff) {
    const after = get().byId(id)
    if (after?.history && (after.sessionId || after.status !== 'error')) get().edit(id, (d) => { delete d.history })
    if (handoff) get()._continueIn(id)
  },

  async resumeRuns() {
    if (!backend.chatRuns) return
    void stopDue().catch(() => {})
    await Promise.all(Object.values(get().threads).filter(t => t.run && !t.parentId).map(t => get().resumeRun(t.id, get().viewing === t.id)))
  },

  async resumeRun(id, force = false) {
    const chat = get().byId(id)
    const env = envOf(chat?.projectPath)
    if (!backend.chatRuns || !chat?.run || !env || readOnlyChat(chat) || isBusy(chat) || isRunning(id) || resuming.has(id)) return
    const turn = ++lastTry
    resuming.set(id, turn)
    const device = await deviceId()
    const mine = force || chat.run.by === device
    if (mine) {
      get().edit(id, (d) => { d.status = 'running' })
      get()._setReconnecting(id, true)
    }
    const attaching = get()._attach(id, env, device, turn, mine, force).finally(() => { if (resuming.get(id) === turn) resuming.delete(id) })
    if (!mine) await attaching
  },

  async _attach(id, env, device, turn, mine, force) {
    const runId = get().byId(id)?.run?.id
    /** The chat, while it still has that run and nobody stopped waiting for it. */
    const current = () => {
      const c = get().byId(id)
      return c?.run && c.run.id === runId && resuming.get(id) === turn ? c : null
    }
    const letGo = () => {
      if (resuming.get(id) !== turn) return
      resuming.delete(id)
      const c = get().byId(id)
      if (mine && c) {
        get()._clearLive(id)
        if (isBusy(c)) get().edit(id, (d) => { d.status = 'working' })
      }
      if (c && !c.run) void get()._sendFollowUps(id)
    }
    for (let wait = 2000; ; wait = Math.min(wait * 2, 30_000)) {
      // Another device may have read it to its end, or further than this copy.
      if (mine) await syncEnv(env).catch(() => {})
      const c = current()
      if (!c) return letGo()
      if (mine && c.status !== 'running') { get().edit(id, (d) => { d.status = 'running' }); get()._setReconnecting(id, true) }
      const cursor = runCursor(c, Object.values(get().threads))
      const bridge = createBridge()
      try {
        const found = await backend.chatRuns!.attach(env, runId!, device, cursor.at, force, bridge.handlers)
        if (typeof found === 'string') {
          if (found === 'gone' && current()) get()._settleRun(id, 'error', tr('chat.errors.runGone'))
          return letGo()
        }
        if (!current()) { found.leave(); return letGo() }
        get().edit(id, (d) => { d.status = 'running'; d.run = { ...d.run!, by: device } })
        set(s => ({ elsewhere: Object.fromEntries(Object.entries(s.elsewhere).filter(([k]) => k !== id)) }))
        get().persist(id)
        const run = get().byId(id)!.run!
        const handoff = !!run.handoff
        const { carried } = run
        const carry = carried ? get().byId(id)!.carry?.slice(0, carried) : undefined
        if (handoff) handingOff.add(id)
        void resumeAgentTurn(id, env, device, found, bridge.attach, cursor).finally(() => handingOff.delete(id)).then((ended) => {
          if (!ended) return
          // What went along with the desktop's message is not sent again; what was added since is.
          if (carry && get().byId(id)?.carry?.startsWith(carry)) {
            get().edit(id, (d) => {
              const rest = d.carry!.slice(carry.length).replace(/^\n\n---\n\n/, '')
              if (rest) d.carry = rest
              else delete d.carry
            })
          }
          get()._turnDone(id, handoff)
          get().persist(id)
          return get()._sendFollowUps(id)
        })
        return
      } catch {
        // Out of reach. Another device's turn is looked at again with the next catching up.
        if (!mine) return letGo()
        await new Promise(done => setTimeout(done, wait))
        if (!current()) return letGo()
      }
    }
  },

  _runLeft(id) {
    get()._clearLive(id)
    const t = get().byId(id)
    if (t && isBusy(t)) {
      const run = runElsewhere(t)
      get().edit(id, (d) => { d.status = 'working' })
      if (run) set(s => ({ elsewhere: { ...s.elsewhere, [id]: run } }))
    }
    get().persist(id)
  },

  _settleRun(id, status, why) {
    const t = get().byId(id)
    if (!t) return
    get().edit(id, (d) => {
      delete d.run
      for (const p of d.messages.flatMap(m => m.parts)) {
        if (p.type === 'tool' && p.status === 'running') { p.status = 'error'; p.summary = 'did not finish' }
        if ((p.type === 'approval' || p.type === 'question') && p.state === 'pending') p.state = 'cancelled'
      }
      if (why) d.messages.findLast(m => m.role === 'agent')?.parts.push({ type: 'notice', level: 'error', text: why })
      d.status = status
    }, 'all')
    if (get().elsewhere[id]) set(s => ({ elsewhere: Object.fromEntries(Object.entries(s.elsewhere).filter(([k]) => k !== id)) }))
    get().persist(id)
    if (!t.parentId) for (const c of Object.values(get().threads)) if (c.parentId && c.run && get().rootOf(c.id)?.id === id) get()._settleRun(c.id, 'error')
  },

  /**
   * `/handoff` answered: a new chat in the same folder, with the same agent and settings, that holds the
   * handoff and gives it to its agent with the first message written there. The old chat stays as it is;
   * messages written while the handoff ran go out in the new one. The notices are the desktop's to the
   * letter: they are part of the chat, which both apps share.
   */
  _continueIn(id) {
    const src = get().byId(id)
    const handoff = src && !readOnlyChat(src) ? handoffReply(src.messages) : null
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
    // Written while the handoff ran: meant for what comes next. The new chat has no original to jump to,
    // so a quoted text goes along in the message itself.
    const waiting = (get().queue[id] ?? []).map((q): QueuedMessage => ({ ...q, text: replyPrompt(src.messages, q.text, q.replyTo), replyTo: undefined, shown: false }))
    set((s) => {
      const queue = { ...s.queue }
      delete queue[id]
      if (waiting.length) queue[t.id] = waiting
      return { threads: { ...s.threads, [t.id]: t }, queue, continued: { ...s.continued, [id]: t.id } }
    })
    const last = src.messages.findLast(m => m.role === 'agent')
    if (last) get()._pushPart(id, last.id, { type: 'notice', level: 'info', text: `Continued in a new chat: “${t.title}”.` })
    get().persist([id, t.id])
    if (waiting.length) void get()._sendFollowUps(t.id)
    return get().byId(t.id)
  },

  clearContinued(id) {
    set(s => (id in s.continued ? { continued: Object.fromEntries(Object.entries(s.continued).filter(([k]) => k !== id)) } : {}))
  },

  /** Messages written while the last turn ran: one turn answers all the plain ones in a row. */
  async _sendFollowUps(id) {
    for (;;) {
      const t = get().byId(id)
      const waiting = get().queue[id]
      if (!t || readOnlyChat(t) || !waiting?.length || isBusy(t) || t.run || held.has(id)) return
      // A command goes out on its own; plain messages written in a row go out together.
      let n = 1
      if (!isCommand(waiting[0]!.text)) while (n < waiting.length && !isCommand(waiting[n]!.text)) n++
      const batch = waiting.slice(0, n)
      set(s => {
        const queue = { ...s.queue }
        const rest = waiting.slice(n)
        if (rest.length) queue[id] = rest
        else delete queue[id]
        return { queue }
      })
      for (const w of batch) if (!w.shown) get()._appendUser(id, w.text, w.attachments, w.queuedAt, w.replyTo)
      await get()._runTurn(id, batch.map(w => replyPrompt(t.messages, w.text, w.replyTo)).filter(Boolean).join('\n\n'), batch.flatMap(w => w.attachments))
    }
  },

  resolveApproval(threadId, messageId, partIndex, allow) {
    const part = get().byId(threadId)?.messages.find(m => m.id === messageId)?.parts[partIndex]
    if (!part || part.type !== 'approval' || part.state !== 'pending') return
    get().edit(threadId, (d) => {
      const p = d.messages.find(m => m.id === messageId)!.parts[partIndex] as typeof part
      p.state = allow ? 'allowed' : 'denied'
      if (!d.messages.some(m => m.parts.some(awaitsUser)) && d.status === 'waiting') d.status = 'running'
    }, [messageId])
    get().persist(threadId)
    if (part.id) respondApproval(threadId, part.id, allow)
  },

  answerQuestion(threadId, messageId, partIndex, answers) {
    const part = get().byId(threadId)?.messages.find(m => m.id === messageId)?.parts[partIndex]
    if (!part || part.type !== 'question' || part.state !== 'pending') return
    get().edit(threadId, (d) => {
      const p = d.messages.find(m => m.id === messageId)!.parts[partIndex] as typeof part
      p.state = answers ? 'answered' : 'dismissed'
      // A secret answer goes to the agent only, never into the saved chat.
      if (answers) p.answers = answers.map((a, i) => (p.questions[i]?.secret && a.length ? ['••••••'] : a))
      if (!d.messages.some(m => m.parts.some(awaitsUser)) && d.status === 'waiting') d.status = 'running'
    }, [messageId])
    get().persist(threadId)
    if (part.id) answerRun(threadId, part.id, answers)
  },

  stop(id) {
    const t = get().byId(id)
    if (!t || t.team || (t.status !== 'running' && t.status !== 'queued' && t.status !== 'waiting')) return
    // A sub-agent stops on its own; the run it belongs to goes on.
    if (t.parentId) {
      const root = get().rootOf(id)
      if (root && t.toolId) stopTask(root.id, t.toolId)
      return
    }
    // Stop means stop: messages waiting for the next turn stay in the queue but are not sent.
    held.add(id)
    const child = calls.get(id)
    if (child) return get().stop(child)
    // A run winds down by itself and reports 'stopped'.
    if (interruptRun(id)) return
    // Its environment is out of reach, or the turn is still being taken up again: it is ended there as soon as possible.
    if (t.run && resuming.delete(id)) {
      stopRunOf(t)
      get()._clearLive(id)
      get()._settleRun(id, 'working')
      return
    }
    // No run behind the status (it was cut off): just put the chat back.
    get()._clearLive(id)
    for (const c of get().childrenOf(id)) if (c.status === 'running') get().edit(c.id, (d) => { d.status = 'error' })
    get().edit(id, (d) => { d.status = 'working' })
    get().persist()
  },

  stopTask(threadId, taskOrToolId) {
    stopTask(threadId, taskOrToolId)
  },

  edit(id, fn, msgIds) {
    const t = get().threads[id]
    if (!t) return undefined
    const draft = draftOf(t, msgIds)
    const result = fn(draft)
    set(s => (s.threads[id] ? { threads: { ...s.threads, [id]: draft } } : {}))
    return result
  },

  /**
   * The chat (its top-level chat, for a sub-agent) now works in `folder`: a linked worktree inside
   * its environment, or the project folder itself. `branch` when known; otherwise it is read from git.
   */
  async moveToWorktree(id, folder, branch) {
    const t = get().rootOf(id)
    if (!t || !folder) return
    const worktree = folder === t.projectPath ? null : folder
    if (!branch) branch = await backend.gitState(folder).then(s => s.branch, () => null)
    // The chat may have moved on while git was read.
    const now = get().byId(t.id)
    if (!now) return
    const same = (now.worktree ?? null) === worktree && !now.awaitingWorktree && (!branch || now.branch === branch)
    if (same) return
    get().edit(now.id, (d) => {
      d.worktree = worktree
      if (branch) d.branch = branch
      delete d.awaitingWorktree
    })
    get().persist(now.id)
  },

  async _addWorktreeFor(id) {
    const t = get().byId(id)
    if (!t?.awaitingWorktree) return
    const path = t.projectPath
    const first = t.messages.find(m => m.role === 'user')
    const firstText = first?.parts.map(p => (p.type === 'text' ? p.text : '')).join(' ') ?? ''
    const base = branchFromMessage(firstText || t.title)
    // Unreadable is not fatal: the add itself says when a name is taken, and the next one is tried.
    const known = await backend.gitWorktrees(path).catch(() => null)
    const taken = [
      ...(known?.branches ?? []),
      ...(known?.worktrees ?? []).flatMap(w => [worktreeName(w.path), ...(w.branch ? [w.branch] : [])]),
    ]
    let failure: unknown = null
    // A name taken since the list was read (or one the list missed) is tried again with the next number.
    for (let attempt = 0; attempt < 4; attempt++) {
      const branch = untakenName(base, taken)
      try {
        const wt = await backend.gitWorktreeAdd(path, branch)
        await get().moveToWorktree(id, wt.path, wt.branch ?? branch)
        return
      } catch (e) {
        failure = e
        if (!/already (exists|checked out|used)|not empty/i.test(errorText(e))) break
        taken.push(branch)
      }
    }
    throw failure
  },

  _createSubagent(parentId, opts) {
    const parent = get().byId(parentId)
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
    set(s => ({ threads: { ...s.threads, [t.id]: t } }))
    get().persist([t.id, parentId])
    return t
  },

  /** A tool call finished: when it created a pull request, merge request or issue, link it to the chat. */
  _linkCreated(id, part) {
    const root = get().rootOf(id)
    if (!root) return
    for (const ref of createdBy(part)) get().link(root.id, linkFromRef(ref, 'agent'))
  },

  _taskStart(id, task) {
    set((s) => {
      const live = s.live[id] ?? { tasks: [], idle: false }
      if (live.tasks.some(x => x.id === task.id)) return {}
      return { live: { ...s.live, [id]: { ...live, tasks: [...live.tasks, { ...task, status: 'running', startedAt: Date.now() }] } } }
    })
  },

  _taskUpdate(id, taskId, patch) {
    set((s) => {
      const live = s.live[id]
      if (!live?.tasks.some(x => x.id === taskId)) return {}
      return { live: { ...s.live, [id]: { ...live, tasks: live.tasks.map(x => (x.id === taskId ? { ...x, ...patch } : x)) } } }
    })
  },

  _taskEnd(id, taskId, status, summary) {
    set((s) => {
      const live = s.live[id]
      const task = live?.tasks.find(x => x.id === taskId)
      if (!live || !task || task.status !== 'running') return {}
      const ended: BackgroundTask = { ...task, status, endedAt: Date.now(), activity: undefined, ...(summary ? { summary } : {}) }
      return { live: { ...s.live, [id]: { ...live, tasks: live.tasks.map(x => (x.id === taskId ? ended : x)) } } }
    })
  },

  _setIdle(id, idle) {
    set((s) => {
      if (!idle && !s.live[id]) return {}
      return { live: { ...s.live, [id]: { ...(s.live[id] ?? { tasks: [] }), idle } } }
    })
  },

  _setReconnecting(id, on) {
    set((s) => {
      if (!!s.live[id]?.reconnecting === on || (!on && !s.live[id])) return {}
      return { live: { ...s.live, [id]: { ...(s.live[id] ?? { tasks: [], idle: false }), reconnecting: on } } }
    })
  },

  /** The run ended: its background work is over. */
  _clearLive(id) {
    if (!get().live[id]) return
    set((s) => {
      const live = { ...s.live }
      delete live[id]
      return { live }
    })
  },

  _pushAgentMessage(id) {
    if (!get().byId(id)) return null
    const m: Message = { id: uid('m'), role: 'agent', parts: [], createdAt: Date.now() }
    get().edit(id, (d) => { d.messages.push(m) })
    return m
  },

  _pushPart(id, msgId, part) {
    get().edit(id, (d) => { d.messages.find(m => m.id === msgId)?.parts.push(part) }, [msgId])
    get()._touch(id)
  },

  _setStatus(id, status, outcome) {
    const t = get().byId(id)
    if (!t) return
    // A run just ended: note on its message how long the whole turn took.
    const wasBusy = isBusy(t)
    const before = t.status
    const last = t.messages[t.messages.length - 1]
    get().edit(id, (d) => {
      d.status = status
      if (wasBusy && !isBusy(d)) {
        const lastDraft = d.messages[d.messages.length - 1]
        if (lastDraft?.role === 'agent' && lastDraft.elapsedMs === undefined) {
          const asked = [...d.messages].reverse().find(m => m.role === 'user')
          lastDraft.elapsedMs = Date.now() - (asked?.createdAt ?? lastDraft.createdAt)
          lastDraft.outcome = outcome ?? (status === 'error' ? 'error' : 'stopped')
        }
      }
      if (outcome === 'done') d.seen = get().viewing === id
      d.updatedAt = Date.now()
    }, last ? [last.id] : [])
    get().persist(id)
    const now = get().byId(id)
    if (now && statusHook) {
      try { statusHook(now, before, outcome, { viewing: get().viewing, queued: get().queue[id]?.length ?? 0 }) } catch { /* a notification must never break the chat */ }
    }
  },

  _touch(id) {
    get().edit(id, (d) => { d.updatedAt = Date.now() })
    get().persist(id)
  },
}))
