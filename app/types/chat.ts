import type { AgentQuestion, ApprovalAsk, ContextUsage, PermissionMode, PromptCache, QuestionAnswers } from '~/agents/types'
import type { RuleRef } from '~/utils/approvalRules'

export type { AgentQuestion, ApprovalAsk, ContextUsage, PermissionMode, QuestionAnswers }
/** The agent CLIs Mango runs. */
export type CliAgentId = 'claude' | 'codex' | 'opencode'
/**
 * Anthropic-compatible providers: each is Claude Code run against the provider's endpoint with its key
 * (the backend owns the endpoints and the env, `src-tauri/src/providers.rs`; the key lives in the OS keychain).
 * They show up as agents of their own, beside Claude Code on its own subscription.
 */
export type ProviderId = 'deepseek' | 'zai' | 'kimi' | 'minimax' | 'custom'
export type AgentId = CliAgentId | ProviderId

export const PROVIDER_IDS: readonly ProviderId[] = ['deepseek', 'zai', 'kimi', 'minimax', 'custom']
export const isProvider = (agent: string): agent is ProviderId => (PROVIDER_IDS as readonly string[]).includes(agent)
/** The CLI that runs an agent: a provider runs Claude Code. */
export const cliOf = (agent: AgentId): CliAgentId => agent === 'codex' || agent === 'opencode' ? agent : 'claude'

/** Ripeness: how far along a thread is. Drives the signature status dot. */
export type ThreadStatus =
  | 'queued'   // message sent, agent not started
  | 'running'  // agent working
  | 'working'  // in progress, no agent run active: new chats and every finished turn land here
  | 'waiting'  // agent needs the user (approval / question)
  | 'done'     // settled: only ever set by the user, with the mark in the sidebar
  | 'error'

/** 'other' covers anything without its own row style (sub-agents, plans, MCP tools); give it a `label`. */
export type ToolKind = 'read' | 'edit' | 'write' | 'bash' | 'search' | 'web' | 'other'

export interface DiffLine { kind: 'add' | 'del' | 'ctx' | 'hunk'; text: string }

/** Parts carry the agent's own block id (`id`) so streamed events can find them again. */
export type Part =
  | { type: 'text'; text: string; id?: string }
  | { type: 'thinking'; text: string; seconds: number; id?: string }
  | {
      type: 'tool'
      id?: string
      tool: ToolKind
      /** Overrides the verb shown for the row, e.g. "Delegated", "Listed". */
      label?: string
      /** e.g. file path or command */
      target: string
      /**
       * What the call says it does, in the agent's words, when its CLI gives one (Claude Code's Bash
       * `description`, OpenCode's): the row's label, with the target shown after it. Absent in older chats.
       */
      description?: string
      status: 'running' | 'ok' | 'error'
      /** Only when the adapter received a numeric process exit. */
      exitCode?: number
      /** With `exitCode`: the command ended in the foreground, so the exit is its result. Absent: unknown. */
      final?: true
      /** How long the command ran, when the CLI measured it. */
      durationMs?: number
      summary?: string
      output?: string
      diff?: DiffLine[]
      /** Images the tool produced (screenshots, images it read), kept in the attachment store. */
      images?: Attachment[]
      /** The sub-agent this call started: its own chat (a child thread). */
      childId?: string
    }
  /**
   * `ask`: what was asked, as data (absent in older chats): "Always allow" proposes a rule from it.
   * `rules`: the approval rules that decided it (`utils/approvalRules.ts`); with `added`, the user allowed it
   * and saved those rules with "Always allow".
   */
  | { type: 'approval'; id?: string; title?: string; command: string; reason: string; state: 'pending' | 'allowed' | 'denied' | 'cancelled'; ask?: ApprovalAsk; rules?: RuleRef[]; added?: true }
  /**
   * Questions from the agent or an MCP server, answered in the chat. `title` names who asks when
   * it is not the agent itself; `message` is what they say first. `answers` holds one entry per
   * question (secret ones are not kept).
   */
  | {
      type: 'question'
      id?: string
      questions: AgentQuestion[]
      title?: string
      message?: string
      state: 'pending' | 'answered' | 'dismissed' | 'cancelled'
      answers?: QuestionAnswers
    }
  /** A run-level problem shown inline (CLI missing, not signed in, crashed). */
  | { type: 'notice'; level: 'error' | 'info'; text: string }

/** An approval or a question still waiting for the user: while one is open, the chat needs them. */
export const awaitsUser = (p: Part) => (p.type === 'approval' || p.type === 'question') && p.state === 'pending'

/** What of a chat's messages is still going on, by message and place in it. */
export type OpenParts = Record<string, Record<number, Part>>

/**
 * Steps under way and, with `asks`, what waits for the user. Loading a chat ends all of it, because nothing runs here: while
 * another computer works in the chat this keeps it as that one saved it, for `withOpenParts` to show.
 */
export function openParts(messages: readonly Message[], asks: boolean): OpenParts {
  const open = (p: Part) => (p.type === 'tool' && p.status === 'running') || (asks && awaitsUser(p))
  return Object.fromEntries(messages.flatMap((m) => {
    const parts = m.parts.flatMap((p, i) => (open(p) ? [[i, p] as const] : []))
    return parts.length ? [[m.id, Object.fromEntries(parts)] as const] : []
  }))
}

/** The messages with those put back. Only to show, never to save. */
export const withOpenParts = (messages: Message[], open: OpenParts): Message[] =>
  messages.some(m => open[m.id]) ? messages.map(m => (open[m.id] ? { ...m, parts: m.parts.map((p, i) => open[m.id]![i] ?? p) } : m)) : messages

/** What a waiting chat waits for: an answer to a question, or an approval. */
export const waitingFor = (t: Pick<Thread, 'messages'>): 'answer' | 'approval' => {
  const last = t.messages[t.messages.length - 1]
  return last?.parts.some(p => p.type === 'question' && p.state === 'pending') ? 'answer' : 'approval'
}

/**
 * A file sent with a user message. The bytes live in Mango's attachment store on disk
 * (`attachment_save` / `attachment_import`); the message keeps only this and a small preview.
 */
export interface Attachment {
  id: string
  name: string
  /** Absolute path of the stored copy, which the agent reads. */
  path: string
  mime: string
  size: number
  /** 'image': PNG, JPEG, GIF or WebP, sent to the agent as a picture. 'file': handed over by path. */
  kind: 'image' | 'file'
  /** Original tool picture inside this chat’s environment, shared across devices. */
  environmentImage?: string
  /** Small preview of an image as a data URL. */
  thumb?: string
}

export interface Message {
  /** Native Mango run linked to this message. */
  orchestratorId?: string
  id: string
  role: 'user' | 'agent'
  parts: Part[]
  /** The earlier message in this chat that the user replied to. */
  replyTo?: string
  /** User messages: files sent along. */
  attachments?: Attachment[]
  createdAt: number
  /** Agent messages: how long the turn took, from the user's message to the end. */
  elapsedMs?: number
  /** Agent messages: how the turn ended. */
  outcome?: 'done' | 'stopped' | 'error'
  /** User messages in a sub-agent's or a called chat: the task the other agent wrote, not the person. */
  fromAgent?: boolean
  /** Agent messages: Mango compacted the chat during a break (Settings > Chats); nobody asked for it. */
  idle?: true
  /** Kept by the user: listed under "Pinned" in the message list. */
  pinned?: true
  /** Agent messages: what the turn used (tokens in, with cached ones, and out; the cost when the CLI says). */
  usage?: { input: number; output: number; costUsd?: number }
  /** User messages that waited in the queue: when the person wrote it (`createdAt` is when it went out). */
  writtenAt?: number
}

/**
 * Something an agent run keeps going in the background (a command, a sub-agent nobody waits
 * for). Lives only as long as the run: not saved.
 */
export interface BackgroundTask {
  id: string
  kind: 'command' | 'agent' | 'other'
  title: string
  /** The tool row that started it. */
  toolId?: string
  /** What it is doing now. */
  activity?: string
  status: 'running' | 'done' | 'error' | 'stopped'
  summary?: string
  startedAt: number
  endedAt?: number
}

/**
 * A pull request (GitLab: merge request) or issue linked to a chat: one the agent created during
 * it (`gh pr create`, `glab mr create`, a GitHub or GitLab MCP tool), or one the user linked by
 * hand. The details are read from GitHub or GitLab when shown; `title` and `state` keep the last ones seen so the list reads well offline.
 */
export interface LinkedItem {
  /**
   * The item, lower case: the same item however it was written. GitHub `host/owner/repo#12` (pull
   * requests and issues share numbers); GitLab `host/group/project!12` for a merge request and
   * `host/group/project#12` for an issue (`utils/githubLinks.ts`, `itemKey`).
   */
  key: string
  /** Where it lives (`ForgeProvider`, written out so the phone app needs only this file); absent is GitHub, as in links saved before GitLab support. */
  provider?: 'github' | 'gitlab'
  /** A GitLab merge request is a 'pr'. */
  kind: 'pr' | 'issue'
  url: string
  host: string
  /** On GitLab the whole namespace (`group/subgroup`). */
  owner: string
  repo: string
  number: number
  title?: string
  state?: 'open' | 'draft' | 'merged' | 'closed'
  source: 'agent' | 'user'
  linkedAt: number
}

/** How far a chat has read the turn that runs in its environment. A sub-agent's chat has its own `seen` and `at`. */
export interface RemoteRun {
  id: string
  /** The last line of the run's output applied to this chat, and the byte after it. */
  seen: number
  at: number
  /** The device that had the run when this copy was saved. */
  by?: string
  /** The run's first agent message. */
  from?: string
  /** The permission mode it runs in; the chat's may have been changed since. */
  mode?: PermissionMode
  /** How much of `Thread.carry` went along (its length). */
  carried?: number
  /** It answers a `/handoff`. */
  handoff?: true
}

export interface Thread {
  id: string
  projectPath: string
  title: string
  agent: AgentId
  model: string
  mode: PermissionMode
  /** Reasoning effort for the agent ("low" … "max"); null or missing leaves it to the CLI. */
  effort?: string | null
  status: ThreadStatus
  messages: Message[]
  createdAt: number
  updatedAt: number
  /** user has seen the latest agent output */
  seen: boolean
  /** true when the agent output in this thread came from the built-in mock, not a real CLI run */
  simulated?: boolean
  /** Position in the sidebar once the user has arranged a project's chats by hand; unset = newest activity first. */
  order?: number
  /** Put away by the user: hidden from the thread list, kept on disk. Its run status is remembered underneath. */
  archived?: boolean
  /** The CLI's own session id, used to resume the conversation on the next turn. */
  sessionId?: string | null
  /** The git branch the chat started on (for a worktree chat: its worktree's branch). */
  branch?: string | null
  /**
   * The linked git worktree (its folder) the chat works in, so it can run beside other chats of the
   * project without touching their files. Null or missing: the project folder itself.
   * Sub-agent chats leave it unset and work where their top-level chat does.
   */
  worktree?: string | null
  /**
   * A chat started as "New chat in a worktree" whose worktree is not made yet: it runs nowhere until
   * its first message, which names the branch and adds the worktree before the agent starts.
   */
  awaitingWorktree?: true
  /**
   * While `awaitingWorktree`: the branch its worktree will be made from, picked before the first message.
   * Missing: the project's current branch. Older builds and the phone may leave it out.
   */
  worktreeFrom?: string
  /**
   * The env files (`.env`, `apps/web/.env`, …) copied into the worktree when Mango made it for this chat,
   * and those it could not copy: names relative to the worktree, never their contents. Missing: none
   * (or a worktree made before this was kept, or elsewhere). `unread`: the folder could not be looked through.
   */
  worktreeEnv?: { copied: string[]; notCopied?: string[]; unread?: true }
  /**
   * Set on a sub-agent's chat: the chat (or sub-agent) that started it. Such a chat is read-only,
   * filled by the parent's run, and listed under its parent instead of on its own.
   */
  parentId?: string | null
  /**
   * Set on a fork ("Branch from here"): the chat it continues from. Unlike a sub-agent chat it is a normal,
   * writable chat; it is only listed under the original in the sidebar.
   */
  forkOf?: string
  /**
   * Set on a chat started by `/handoff`: the chat it continues. A normal chat listed on its own; its agent gets
   * the handoff (`history`) with the first message, not the earlier conversation.
   */
  continues?: string
  /**
   * Set on a called chat: the chat that asked this other agent something (`/ask`, or its agent through
   * the `mango-agents` tools). A normal, writable chat of its own agent, in the caller's folder; listed under
   * the caller in the sidebar, like a fork. It never gets the `mango-agents` tools itself (no chains).
   */
  callOf?: string
  /**
   * What happened in this chat that its agent's own session has not seen (a call to another agent and its
   * reply): put ahead of the next message to the agent, once, then deleted.
   */
  carry?: string
  /** Sub-agent chats: the tool call in the parent that started it. */
  toolId?: string
  /** Sub-agent chats: the kind of agent ("Explore", "general-purpose"). */
  agentType?: string
  /** Pull requests and issues linked to this chat, oldest first. Sub-agent chats link to their top-level chat. */
  links?: LinkedItem[]
  /**
   * The earlier messages as text, for the agent's next turn: set when the conversation was cut back
   * (edit, regenerate) or branched, since the CLI's own session cannot be rewound, or the handoff of the chat this one continues.
   * Sent once, ahead of the next message.
   */
  history?: string
  /** How full the conversation's context window was at its last reading; unset before the first reply or after `/clear`. */
  context?: ContextUsage
  /** The conversation's prompt cache, as of its last request; unset when unknown, and once it was compacted. */
  cache?: PromptCache
  /** Never offer to compact this chat after a break, nor do it. */
  keepContext?: true
  /**
   * A remote project's chat whose turn runs in its environment by itself (`chatRunner/protocol.ts`): there until
   * the turn's end was read, whatever the status says. Any device goes on reading it from here.
   */
  run?: RemoteRun
  /** A persona's chat in an orchestration (`types/orchestration.ts`): the run's id and the persona's. */
  team?: { run: string; persona: string }
}

export interface AgentModel {
  id: string
  label: string
  hint?: string
  /** Effort levels the model accepts, lowest first; empty or missing when it has none to pick. */
  efforts?: string[]
  /** The level the CLI uses when none is chosen. */
  defaultEffort?: string
  /** On "Default": the listed model the CLI runs when none is chosen, when it says. A project's own settings may name another. */
  runs?: string
}

/**
 * A slash command the composer offers. Most come from the agent's CLI (built-ins, the user's
 * own commands and skills) and are sent as the message text, `/name args`; the adapter or the
 * CLI acts on them. `mango` ones are handled by the app itself (`/clear`, `/create-pr`, `/create-release`, `/handoff`).
 */
export interface AgentCommand {
  /** Without the slash: "compact", "gsap-skills:gsap-core" */
  name: string
  description?: string
  /** What goes after the name, e.g. "[instructions]"; empty when it takes nothing. */
  argumentHint?: string
  /** Other names that run the same command. */
  aliases?: string[]
  mango?: boolean
  /** Added by a plugin (its name): Mango runs it, the composer tags it with the name. */
  plugin?: string
}

/** Names for the effort levels the CLIs use. Unknown ones show as they are. */
export const EFFORT_LABELS: Record<string, string> = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
  ultra: 'Ultra',
  persistent: 'Persistent',
}

const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const CODEX_EFFORTS = ['low', 'medium', 'high', 'xhigh']

/**
 * Known agents. `models[0]` is the default. Model ids are what the adapter in
 * app/agents/ passes to the CLI; 'default' means "let the CLI decide".
 * The models store asks each installed CLI for its own list (stores/models.ts);
 * an entry here is a fallback until a CLI answers, and is offered beside the
 * CLI's list when that list lacks it (a newer model than the installed CLI).
 */
export const AGENTS: Record<AgentId, { name: string; models: AgentModel[] }> = {
  claude: {
    name: 'Claude Code',
    models: [
      { id: 'default', label: 'Default', hint: 'Whatever Claude Code is configured to use', efforts: CLAUDE_EFFORTS },
      { id: 'fable', label: 'Fable', hint: 'Most capable, for the hardest and longest tasks', efforts: CLAUDE_EFFORTS },
      { id: 'opus', label: 'Opus', hint: 'Best for everyday, complex tasks', efforts: CLAUDE_EFFORTS },
      { id: 'sonnet', label: 'Sonnet', hint: 'Efficient for routine tasks', efforts: CLAUDE_EFFORTS },
      { id: 'haiku', label: 'Haiku', hint: 'Fastest', efforts: CLAUDE_EFFORTS },
    ],
  },
  codex: {
    name: 'Codex',
    models: [
      { id: 'default', label: 'Default', hint: 'Whatever Codex is configured to use', efforts: CODEX_EFFORTS },
      { id: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', hint: 'Most capable and intuitive', efforts: CODEX_EFFORTS, defaultEffort: 'low' },
      { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', hint: 'Fast, for coding and everyday work', efforts: CODEX_EFFORTS, defaultEffort: 'low' },
      { id: 'gpt-6.2-astra', label: 'GPT-6.2-Astra', hint: 'Previous generation, for complex coding', efforts: CODEX_EFFORTS, defaultEffort: 'low' },
      { id: 'gpt-5.5', label: 'GPT-5.5', hint: 'Frontier model for complex coding', efforts: CODEX_EFFORTS, defaultEffort: 'medium' },
      { id: 'gpt-5.4', label: 'GPT-5.4', hint: 'Strong model for everyday coding', efforts: CODEX_EFFORTS, defaultEffort: 'medium' },
      { id: 'gpt-5.4-mini', label: 'GPT-5.4-Mini', hint: 'Small, fast and cost-efficient', efforts: CODEX_EFFORTS, defaultEffort: 'medium' },
    ],
  },
  // OpenCode: real model ids are `provider/model` and come from the CLI (stores/models.ts); this is the fallback.
  opencode: {
    name: 'OpenCode',
    models: [
      { id: 'default', label: 'Default', hint: 'Whatever OpenCode is configured to use' },
    ],
  },
  // Providers: Claude Code against another endpoint. Their lists are fixed (the CLI would list Anthropic's),
  // and they offer no effort: the backend sets the one each vendor recommends.
  deepseek: {
    name: 'DeepSeek',
    models: [
      { id: 'deepseek-flash[1m]', label: 'V4.1 Flash', hint: 'Recommended: fast and cheap, 1M context, sees images' },
      { id: 'deepseek-v4-pro[1m]', label: 'V4 Pro', hint: 'Most capable, about 4x the price, no images' },
    ],
  },
  zai: {
    name: 'GLM Coding Plan',
    models: [
      { id: 'glm-5.4[1m]', label: 'GLM-5.4', hint: 'Most capable' },
      { id: 'glm-5.3[1m]', label: 'GLM-5.3', hint: 'The previous generation' },
      { id: 'glm-5.3-flash[1m]', label: 'GLM-5.3 Flash', hint: 'Fastest' },
    ],
  },
  kimi: {
    name: 'Kimi Code',
    models: [
      { id: 'k3.1-pro', label: 'K3.1 Pro', hint: 'Most capable' },
      { id: 'k3', label: 'K3', hint: 'The previous generation' },
      { id: 'kimi-for-coding', label: 'Kimi for Coding', hint: 'Kimi\'s coding model' },
    ],
  },
  minimax: {
    name: 'MiniMax',
    models: [
      { id: 'MiniMax-M3.1-Flash[1m]', label: 'M3.1 Flash', hint: 'Fast, 1M context' },
    ],
  },
  // What the user set up replaces this (`setCustomProvider`); until then it lets the backend pick.
  custom: {
    name: 'Custom provider',
    models: [{ id: 'default', label: 'Default', hint: 'The first model you set up' }],
  },
}

/**
 * The custom provider's entry, filled from what the user set up (`providers_list`): its name, and its models
 * with the first the default. Unset, it goes back to the placeholder.
 */
export function setCustomProvider(custom: { name: string; models: string[] } | null) {
  const models = (custom?.models ?? []).map(id => id.trim()).filter(Boolean)
  AGENTS.custom.name = custom?.name.trim() || 'Custom provider'
  AGENTS.custom.models = models.length
    ? models.map(id => ({ id, label: id }))
    : [{ id: 'default', label: 'Default', hint: 'The first model you set up' }]
}

export const modelLabel = (agent: AgentId, id: string) =>
  AGENTS[agent].models.find(m => m.id === id)?.label ?? id

/**
 * What a chat's status reads as. Three of them are the chat's life: Working (a
 * new chat, an agent running, or a turn that finished and waits for more),
 * Settled (only when you press the mark: finished, nothing pending) and
 * Archived. Two more only come from a run and need to be visible: "Needs you"
 * (an approval is open) and "Failed".
 */
export type DisplayStatus = 'working' | 'waiting' | 'done' | 'error' | 'archived'

export function displayStatus(t: Pick<Thread, 'status' | 'archived'>): DisplayStatus {
  if (t.archived) return 'archived'
  if (t.status === 'running' || t.status === 'queued' || t.status === 'working') return 'working'
  return t.status
}

/** A finished turn nobody has looked at yet. */
export const hasUnreadResult = (t: Pick<Thread, 'status' | 'archived' | 'seen'>) =>
  !t.archived && !t.seen && (t.status === 'working' || t.status === 'done')

export const STATUS_LABELS: Record<DisplayStatus, string> = {
  working: 'Working',
  waiting: 'Needs you',
  done: 'Settled',
  error: 'Failed',
  archived: 'Archived',
}

export const statusLabel = (t: Pick<Thread, 'status' | 'archived'>) => STATUS_LABELS[displayStatus(t)]
