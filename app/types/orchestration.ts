/**
 * The Orchestrator: a team of personas that builds a piece of software from a goal, phase by phase.
 * Types only, shared with the phone app: no Vue, Pinia or Tauri. The logic lives in `utils/orchestration.ts`,
 * the engine that runs it in `stores/orchestrator.ts`.
 */

import type { AgentId, PermissionMode } from '~/types/chat'

/**
 * What a persona does in the run. One `lead` (the master worker: plans, briefs, builds, fixes, commits),
 * any number of `worker`s (do the tasks the lead hands out) and `reviewer`s (inspect each phase, never change files).
 */
export type PersonaRole = 'lead' | 'worker' | 'reviewer'

export interface Persona {
  id: string
  name: string
  role: PersonaRole
  /** One line: what it looks after. */
  focus: string
  /** Its instructions, written by the user (or generated, then edited). */
  brief: string
  agent: AgentId
  model: string
  /** Reasoning effort; null or missing leaves it to the CLI. */
  effort?: string | null
  /** The template it started from (`PERSONA_TEMPLATES`), if any: the interface translates its name and focus by it until edited. */
  template?: string
}

export type OrchestrationStatus = 'draft' | 'running' | 'paused' | 'done' | 'failed'

export interface OrchestrationSettings {
  /** The team's chats run in this mode. */
  mode: PermissionMode
  /** Review rounds per phase, 0..5 (0: no reviews). A fix happens only when another round can look at it. */
  reviewRounds: number
  /** Tasks running at once, 1..4. */
  parallel: number
  /** The lead commits at the end of each phase. */
  commit: boolean
}

export type FindingSeverity = 'blocker' | 'major' | 'minor'

export interface Finding {
  id: string
  severity: FindingSeverity
  title: string
  detail: string
  /** `path:line`, when the reviewer named a place. */
  where?: string
  /** `fixed`: the reviewer said so (or stopped listing it); `deferred`: still open when its phase closed. */
  status: 'open' | 'fixed' | 'deferred'
}

export interface Review {
  /** The reviewer's persona id. */
  persona: string
  verdict: 'approve' | 'changes'
  summary: string
  /** The findings this review raised. Earlier ones it re-checked stay in their own round, with their status updated. */
  findings: Finding[]
  at: number
}

export interface ReviewRound {
  reviews: Review[]
  /** The lead's answer to this round's findings, once it fixed them. */
  fixed?: string
}

export interface PhaseTask {
  id: string
  /** The persona doing it: a worker, or the lead. */
  persona: string
  title: string
  brief: string
  status: 'pending' | 'working' | 'done' | 'failed'
  /** The worker's report (its reply), or why it failed. */
  report?: string
}

export interface Phase {
  id: string
  title: string
  goal: string
  status: 'pending' | 'working' | 'reviewing' | 'fixing' | 'done'
  /** Undefined: not assigned yet (or the team has no workers). Empty: the lead assigned nothing. */
  tasks?: PhaseTask[]
  /** The lead's summary of what it built (its build reply, without the structured block). */
  summary?: string
  rounds: ReviewRound[]
  /** Added by a completion check. */
  added?: true
  startedAt?: number
  endedAt?: number
}

export type OrchestrationEventKind =
  | 'started' | 'planned' | 'phase-started' | 'assigned' | 'task-started' | 'task-done' | 'task-failed'
  | 'built' | 'reviewed' | 'fixed' | 'deferred' | 'phase-done' | 'checked'
  | 'paused' | 'resumed' | 'stopped' | 'done' | 'failed'

export interface OrchestrationEvent {
  at: number
  kind: OrchestrationEventKind
  /** The persona it is about (id). */
  persona?: string
  /** The phase it is about (index into `phases`). */
  phase?: number
  /** A short line for the log, in English (agents' words or ids, never the interface's). */
  text?: string
}

/**
 * Why the engine paused or failed a run, as a code (translated as `orchestrator.engine.notes.<code>`):
 * - `closed`: Mango closed while the team worked.
 * - `stopped`: the person stopped the run.
 * - `turnError`: `persona`'s turn failed; `detail` is the agent's error, in its words.
 * - `turnStopped`: `persona`'s turn was stopped in its chat.
 * - `unreadable`: `persona` twice replied without a readable `tag` block.
 * - `noLead`: the team has no lead to give the job to.
 */
export type OrchestrationNoteCode = 'closed' | 'stopped' | 'turnError' | 'turnStopped' | 'unreadable' | 'noLead'

export interface OrchestrationNote {
  code: OrchestrationNoteCode
  /** The persona it is about (id: the interface shows its current name). */
  persona?: string
  /** The block that was missing (`mango-plan`, …). */
  tag?: string
  /** An agent's error message, untranslated. */
  detail?: string
}

/** How the last completion check ended: the goal is met, it added phases, or it wanted more and no room was left. */
export type CheckOutcome = 'complete' | 'added' | 'stuck'

export interface Orchestration {
  id: string
  projectPath: string
  title: string
  goal: string
  status: OrchestrationStatus
  /** Why it is paused or failed, for the person (English; `noteCode` is the same note for the interface to translate). */
  note?: string
  /** The note as a code and its values, when the engine wrote it: set and cleared together with `note`. */
  noteCode?: OrchestrationNote
  personas: Persona[]
  settings: OrchestrationSettings
  /** Empty until planned. */
  phases: Phase[]
  planned?: true
  /** Completion checks done. */
  checks: number
  /** How the last completion check ended. */
  lastCheck?: CheckOutcome
  /** The final summary. */
  summary?: string
  /** Persona id -> chat id. */
  chats: Record<string, string>
  /** Newest last, capped (`MAX_EVENTS`). */
  events: OrchestrationEvent[]
  archived?: true
  createdAt: number
  updatedAt: number
  startedAt?: number
  endedAt?: number
  /** Time actually spent running, pauses excluded (up to `runningSince`). */
  activeMs: number
  /** While running: when the clock last started. Not meaningful after loading (a saved run loads paused). */
  runningSince?: number
}
