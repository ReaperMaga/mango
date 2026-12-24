/**
 * The Orchestrator: a team of personas that builds a piece of software from a goal, phase by phase.
 * Types only, shared with the phone app: no Vue, Pinia or Tauri. The logic lives in `utils/orchestration.ts`,
 * the engine that runs it in `stores/orchestrator.ts`.
 */

import type { AgentId, Attachment, PermissionMode } from '~/types/chat'

/**
 * What a persona does in the run. One `lead` (the master worker: plans, briefs, builds, fixes, commits),
 * any number of `worker`s (do the tasks the lead hands out) and `reviewer`s (inspect each phase, never change files).
 */
export type PersonaRole = 'lead' | 'worker' | 'reviewer'

export interface Persona {
  groupId?: string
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
  /**
   * Reviewers only: how strict it is, 1 (relaxed) to 5 (relentless); missing is 3 (`STRICTNESS_LEVELS`). It changes its
   * prompt and which of its findings force a fix round (`roundNeedsFix`).
   */
  strictness?: 1 | 2 | 3 | 4 | 5
}

export type OrchestrationStatus = 'draft' | 'running' | 'paused' | 'done' | 'failed'

export interface OrchestrationSettings {
  /** Maximum wait for pending CI per submitted revision. Absent or zero disables polling. */
  ciWaitMs?: number
  planFirst?: boolean
  earlyReview?: boolean
  requireTests?: boolean
  holdBlockers?: boolean
  signOff?: boolean
  extraTurns?: number
  /**
   * "Decide for me": the run never waits for the person. Plans and questions are settled, failures repaired and, when
   * that runs out, a phase goes on with an exception that says what is not proven (`utils/runUnattended.ts`).
   */
  unattended?: boolean
  workspace?: 'shared' | 'isolated' | 'hybrid'
  /** The team's chats run in this mode. */
  mode: PermissionMode
  /** Review rounds per phase, 0..5 (0: no reviews). A fix happens only when another round can look at it. */
  reviewRounds: number
  /** Opt in per run. A Codex Daybreak refusal leaves that review incomplete, never approved. */
  continueBlockedReviews?: boolean
  /** Opt in per run. Reviewers who approved recheck when a fix changed files they approved (more review turns). */
  recheckApprovers?: boolean
  /** Tasks running at once, 1..4. */
  parallel: number
  /** The lead commits at the end of each phase. */
  commit: boolean
  /**
   * Each persona starts a new conversation with its first job of each phase (and the lead once more for the check and
   * the wrap-up), so a long run neither fills a context window nor re-reads the whole run on every turn. Within a phase a
   * conversation goes on. Older runs: off for one already started (it keeps the conversations it had), on for a draft.
   */
  freshPhases: boolean
  /**
   * Where a remote project's run is driven: `here` (this computer's window drives it; missing means this) or
   * `environment` (a coordinator inside the project's environment drives it, so the team goes on with Mango closed).
   * Chosen while a draft, changeable while paused. A project on this computer is always `here`.
   */
  where?: 'here' | 'environment'
}

export type FindingSeverity = 'blocker' | 'major' | 'minor'

export interface Finding {
  /** Reviewer level when raised. Older records use the owner's saved level. */
  strictness?: Persona['strictness']
  recheck?: { at: number; note: string; round: number }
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
  verdict: 'approve' | 'changes' | 'incomplete'
  summary: string
  /** The findings this review raised. Earlier ones it re-checked stay in their own round, with their status updated. */
  findings: Finding[]
  at: number
}

/** The phase diff a review round saw: one hash per file (at most 200). Absent: unknown, so a later fix rechecks broadly. */
export interface ReviewScope { files: { path: string; hash: string }[] }
export interface ReviewRound {
  /** The lead rebuilt the phase after this round. All reviewers must review the rewrite. */
  rewritten?: true
  /** What this round's reviewers looked at (`utils/runReviewImpact.ts`). */
  scope?: ReviewScope
  reviews: Review[]
  /** The lead has used this round's one handoff. Even an empty handoff goes back to it for integration. */
  delegated?: true
  /** The lead's answer to this round's findings, once it fixed them. */
  fixed?: string
}

/** A captured image is stored separately from the agent's text. A missing file means the copy failed. */
export interface ReportScreenshot {
  file?: Attachment
  caption: string
}

export interface PhaseTask {
  /** Failed prerequisite retained when the lead takes over the unresolved work. */
  handoff?: { persona: string; report: string; at: number }
  workspace?: TaskWorkspace
  key?: string
  dependsOn?: string[]
  reads?: string[]
  writes?: string[]
  resources?: string[]
  criteria?: string[]
  groupId?: string
  startedAt?: number
  endedAt?: number
  dispatch?: string
  /** The phase's `revision` at the last dispatch. An isolated result from an older revision is never integrated. */
  revision?: number
  assigned?: OrchestrationDefaults
  isolated?: boolean
  integration?: 'pending' | 'integrating' | 'integrated' | 'conflict'
  resolvedTree?: string
  changes?: RunChanges
  issue?: IssueRef
  issueClosed?: true
  /** An unstarted task retained its issue across a scope change. */
  issueStale?: true
  id: string
  /** The persona doing it: a worker, or the lead. */
  persona: string
  title: string
  brief: string
  /** A review fix uses the same worker queue and chat as an implementation task. */
  fix?: { round: number; findings: string[]; files: string[]; batch?: string }
  status: 'pending' | 'working' | 'done' | 'failed'
  /** The worker's report (its reply), or why it failed. */
  report?: string
  screenshot?: ReportScreenshot
}

/** Parsed only from the user's instructions. Missing switches retain the run settings. */
export interface ExecutionPolicy {
  original: string
  issues: boolean
  taskIssues?: boolean
  branches: boolean
  pullRequests: boolean
  commit?: boolean
  push?: boolean
  merge: boolean
  validation: boolean
  ci: boolean
  review: boolean
  base?: string
  /** Requested repository and independently observed project remote. */
  repo?: string
  origin?: string
  /**
   * Why an unattended run stopped delivering through Git and GitHub (`giveUpDelivery`): it goes on as an ordinary run that
   * publishes nothing more and never ends as complete. A new request to deliver from the person clears it.
   */
  dropped?: string
}

/** A bounded wait for the GitHub checks of one submitted commit. Progress only: it never authorizes publication. */
export interface CiWait {
  head: string
  state: 'pending' | 'passed' | 'failed' | 'missing' | 'incomplete' | 'changed' | 'timeout' | 'cancelled'
  startedAt: number
  /** Fixed when the wait starts, so a restart never extends it. */
  deadline: number
  checkedAt?: number
  total?: number
  pending?: number
  /** Names of failed checks, bounded. */
  failed?: string[]
}

export interface PhaseDelivery {
  branch: string
  base: string
  start: string
  head?: string
  round?: number
  /** Lead turn in flight, possibly interrupted after committing but before reporting. */
  integrating?: 'build' | 'fix'
  validation?: string
  pushed?: string
  /** Last revision observed passing every required GitHub check. Never authorizes publication or skips a live audit. */
  ciPassedHead?: string
  ci?: CiWait
  pull?: IssueRef
  merged?: true
}

export interface Phase {
  /**
   * Why an unattended run goes on without the rest of this phase's reviews and proof (`waive` in `runUnattended.ts`). It
   * clears every hold of the phase, never counts as verified, and its pull request is never merged by Mango.
   */
  waived?: string
  /** Work on it began before the person asked for delivery: it joins the branch made at its next review (`adopt`). */
  undelivered?: true
  /** Inputs at assignment time. Absent for legacy splits. Never grants plan approval. */
  assignment?: AssignmentProvenance
  /** Proposal produced by the most recent replacement assignment. */
  assignmentRevision?: number
  /** A missing workspace snapshot cannot establish disjoint inputs for later tasks. */
  incompleteDiff?: boolean
  /** Approved to start isolated tasks alongside the preceding phase. */
  independent?: boolean
  /** One optional read-only lead turn, durably claimed before spending quota. */
  earlyReview?: { at: number; notes?: string }
  changes?: RunChanges
  criteria?: Criterion[]
  evidence?: Evidence[]
  revision?: number
  signOff?: boolean
  closure?: { revision: number; at: number; exception?: string }
  stage?: string
  revisionRequested?: string
  delivery?: PhaseDelivery
  id: string
  title: string
  goal: string
  /** Conventional GitHub subject, independent of the short name shown in Mango. */
  issueTitle?: string
  /** Observable acceptance criteria from the plan or the phase's issue. */
  checks?: string[]
  status: 'pending' | 'working' | 'reviewing' | 'fixing' | 'done'
  /** Undefined: not assigned yet (or the team has no workers). Empty: the lead assigned nothing. */
  tasks?: PhaseTask[]
  /** The lead's summary of what it built (its build reply, without the structured block). */
  summary?: string
  /** Latest screenshot copied into Mango's attachment store. Round 0 is the build, before fixes. */
  screenshot?: ReportScreenshot & { round: number }
  rounds: ReviewRound[]
  /** Added by a completion check. */
  added?: true
  startedAt?: number
  endedAt?: number
  /** The phase's issue, when the run plans on GitHub (`Orchestration.tracker`). */
  issue?: IssueRef
  /** Mango closed that issue (with the phase's summary). */
  issueClosed?: true
  /** What people with write access wrote on the phase's issue, read when the phase starts: goes to the lead with the phase. */
  notes?: string
  /** The person closed the phase's issue before the phase started: it is left out. */
  skipped?: true
  /**
   * The lead changed the phase's title or goal after its issue was written (`applySteer`): the issue is written again
   * before it is read, so the issue's old text does not undo the change.
   */
  issueStale?: true
}

/** An issue on the project's forge, as a run keeps it. */
export interface IssueRef {
  number: number
  url: string
}

/**
 * Planning on GitHub: chosen while the run is a draft, never turned on later. The plan is written there as issues (one
 * per phase, and the run's own with the phases as a task list), kept current as the run goes, and read back when a
 * phase starts. The record stays the source of what happens next; the issues are how people see and steer it.
 */
export interface OrchestrationTracker {
  /** Durable create intent. Reconcile against its marker before issuing any further writes. */
  creating?: { token: string; phase?: string; task?: string; title: string; at: number; candidate?: number }
  /** One stable marker per issue awaiting a closing comment or confirmation of closure. */
  closing?: { number: number; token: string }[]
  kind: 'github'
  /** The lead's proposed issue title, separate from the person's run name. */
  issueTitle?: string
  /** `owner/repo` on its host, read from the project's remotes when the run starts. */
  repo?: string
  /** Explicit opt-in. A failed push stays pending across Pause, Resume and coordinator handoff. */
  push?: true
  pushPending?: true
  /** The run's own issue. */
  issue?: IssueRef
  /** Mango closed the run's issue (with the final summary). */
  issueClosed?: true
  /** Why the last write to GitHub failed, in words for the person; cleared by the next one that works. */
  problem?: string
  /** The run's issue lists phases that changed since it was written (a revised plan): it is written again. */
  stale?: true
  /** Issues of phases and tasks dropped before launch. Close each as not planned. */
  dropped?: IssueRef[]
}

/**
 * A message from the person to the team while the run goes on (`addMessage`). The lead takes the waiting ones in a turn
 * of its own (the `steer` job: it may revise the phases not done yet), or in the plan when they came before it. Kept
 * after that: later prompts carry the latest ones (`messageLines`), since they outrank the goal and the plan.
 */
export interface TeamMessage {
  recipient?: string
  sender?: string
  task?: string
  attachments?: Attachment[]
  delivered?: string[]
  batch?: string
  id: string
  /** The person's words; for a `goal` message, the new goal. */
  text: string
  at: number
  /** The person changed the goal with it: `text` is the new goal (the run's goal was set to it). */
  goal?: true
  /** It was also pushed into the lead's turn going at the time (Steer now): when. */
  steered?: number
  /** When the lead took it (its `steer` turn, or the plan). Missing: waiting. */
  answered?: number
  /** What the lead said it does about it (that turn's reply, without the block). */
  answer?: string
}

/** What a new persona of the run starts on (added by hand, from a template, or generated). */
export interface OrchestrationDefaults {
  agent: AgentId
  model: string
  effort?: string | null
}

export type OrchestrationEventKind =
  | 'started' | 'planned' | 'phase-started' | 'assigned' | 'task-started' | 'task-done' | 'task-failed' | 'work-stopped' | 'repaired'
  | 'built' | 'reviewed' | 'fixed' | 'deferred' | 'phase-done' | 'checked'
  | 'paused' | 'resumed' | 'stopped' | 'done' | 'failed' | 'message' | 'steered'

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
 * - `daybreak`: Codex blocked this turn for possible cybersecurity risk.
 * - `turnError`: `persona`'s turn failed; `detail` is the agent's error, in its words.
 * - `turnStopped`: `persona`'s turn was stopped in its chat.
 * - `unreadable`: `persona` twice replied without a readable `tag` block.
 * - `noLead`: the team has no lead to give the job to.
 * - `trackerFailed`: writing the plan's issues on GitHub failed; `detail` is why (`gh`'s words).
 * - `coordinatorGone`: the run was driven in its environment and the coordinator there is no longer running.
 */
export type OrchestrationNoteCode = 'closed' | 'stopped' | 'daybreak' | 'turnError' | 'turnStopped' | 'unreadable' | 'noLead' | 'trackerFailed' | 'pushFailed' | 'workflow' | 'coordinatorGone'

export interface OrchestrationNote {
  code: OrchestrationNoteCode
  /** The persona it is about (id: the interface shows its current name). */
  persona?: string
  /** The block that was missing (`mango-plan`, …). */
  tag?: string
  /** An agent's error message, untranslated. */
  detail?: string
  /** Other Codex reviews blocked in the same parallel batch. */
  blockedReviewers?: string[]
}

/** Superseded checks consumed a turn but their replies cannot authorize completion. */
export type CheckOutcome = 'complete' | 'added' | 'stuck' | 'superseded'

/** Details supplement the transport status. A summary alone is never a completion check. */
export interface RunOutcome {
  kind: 'complete' | 'exceptions' | 'unverified' | 'incomplete'
  /** Unknown when recovering an unreadable outcome. */
  at?: number
  reason?: 'noProgress' | 'checkLimit' | 'phaseLimit' | 'verification' | 'exception'
  detail?: string
}

/** One observed interval, identified by (run.id, id). Retries get new ids even within a dispatch.
 * Phase, task and persona are historical ids. Round is zero-based like Job.round.
 * Missing measurements are unknown. Never store prompts, tool output or private messages here. */
export interface RunAttempt {
  id: string
  /** Goal generation at dispatch for checks, summaries and final pushes. */
  cycle?: number
  /** The managed job gated by this checkout verification. */
  before?: 'review' | 'close' | 'build' | 'fix'
  /** Publication substep. Contains no issue text, URLs or repository coordinates. */
  operation?: 'create' | 'comment' | 'edit' | 'close' | 'publish' | 'open' | 'merge'
  kind: 'plan' | 'steer' | 'assign' | 'work' | 'build' | 'review' | 'fix' | 'check' | 'wrap'
    | 'earlyReview' | 'integration' | 'verification' | 'ci' | 'publication' | 'repair' | 'decision' | 'idle'
  phase?: string
  task?: string
  round?: number
  persona?: string
  dispatch?: string
  revision?: number
  model?: string
  startedAt: number
  endedAt?: number
  status: 'running' | 'finished' | 'failed' | 'interrupted' | 'superseded' | 'unverified' | 'timedOut'
  wait?: 'dependency' | 'reservation' | 'resource' | 'capacity' | 'decision' | 'integration' | 'ci'
  tokensIn?: number
  tokensOut?: number
  costUsd?: number
}

export interface TaskWorkspace {
  key: string
  branch: string
  path: string
  head: string
  base: string
  result?: string
}

export interface Orchestration {
  outcome?: RunOutcome
  attempts?: RunAttempt[]
  /** High water mark for run-wide a0, a1, ... allocation. Never reset on eviction. */
  attemptSequence?: number
  attemptsTruncated?: true
  /** Some optional metadata was unreadable on restore. */
  observationsPartial?: true
  source?: import('./orchestrationSource.ts').RunSource
  /** Optional quoted history for the lead. Kept out of the goal and publication policy. */
  chatContext?: string
  /** Absent in the original, persona-assigned format. */
  format?: 2
  revision?: number
  waiting?: true
  workerGroups?: WorkerGroup[]
  workflow?: Workflow
  decisions?: Decision[]
  /** Bounded coordinator delivery receipts. Clients can distinguish receipt from merely writing the inbox file. */
  receipts?: { id: string; accepted: boolean }[]
  plan?: { revision: number; approved?: number; history: { revision: number; phases: Phase[] }[]; request?: string; refresh?: string[] }
  batches?: ReviewBatch[]
  policy?: ExecutionPolicy
  id: string
  projectPath: string
  title: string
  goal: string
  /** Files for each new conversation. For remote projects the stored copies live in the environment. */
  goalAttachments?: Attachment[]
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
  /** Display history only. The scheduler uses checks and lastCheck exclusively.
   * after counts the locked phases before this check. */
  completionCycle?: number
  checkHistory?: { cycle: number; n: number; after: number; result: CheckOutcome; summarized?: true }[]
  /** How the last completion check ended. */
  lastCheck?: CheckOutcome
  /** Input fingerprint at the positive check. Older runs have no stamp. */
  checkedRevision?: string
  /** Sanitized explanation while finishing work from the last allowed check. */
  checkDetail?: string
  /** Explicit consent to use the remaining check without commissioning more work. */
  recheckRequested?: true
  /** Durable one-shot claim before dispatch. Independent of evictable observations. */
  recheckInFlight?: true
  /** The final summary. */
  summary?: string
  /** Persona id -> chat id. */
  chats: Record<string, string>
  /**
   * Persona id -> the part of the run its current conversation belongs to (`talkKey`): -1 the plan, a phase's index,
   * `AFTER_PHASES` the check and wrap-up. Recorded when a job starts, so a resume in the same phase goes on talking.
   */
  talks?: Record<string, number>
  /** What "Decide for me" already tried, so it stays bounded over restarts (`utils/runUnattended.ts`). */
  unattended?: UnattendedState
  /** Newest last, capped (`MAX_EVENTS`). */
  events: OrchestrationEvent[]
  archived?: true
  /** Present: the run plans on GitHub. */
  tracker?: OrchestrationTracker
  /** The person's messages to the team, oldest first, capped (`MAX_MESSAGES`). */
  messages?: TeamMessage[]
  /** What new personas start on; missing in older runs (then the project's chat defaults). */
  defaults?: OrchestrationDefaults
  createdAt: number
  updatedAt: number
  startedAt?: number
  endedAt?: number
  /** Time actually spent running, pauses excluded (up to `runningSince`). */
  activeMs: number
  /** While running: when the clock last started. Not meaningful after loading (a saved run loads paused). */
  runningSince?: number
}

export interface WorkerGroup extends OrchestrationDefaults { id: string; count: number }
export interface AssignmentProvenance {
  version: 1
  requirements: string
  scopes: { id: string; signature: string }[]
}
export interface RunChanges { base: string; current: string; patch: string; files: string[] }
export interface Workflow {
  id: string
  name: string
  version: 1
  readOnly: boolean
  stages: { type: string; instructions?: string; signOff?: boolean; checks?: string[] }[]
}
export interface Criterion {
  id: string
  description: string
  method: 'manual' | 'test' | 'review'
  required: boolean
  result: 'pending' | 'passed' | 'failed' | 'unverified'
}
export interface Evidence {
  /** Tool observation only. The optional fingerprint covers the exact command, workspace contents,
   * dependencies, configuration, working directory and environment. Never persist raw environment values. */
  observation?: {
    attempt: string
    durationMs?: number
    state: 'exited' | 'interrupted' | 'unknown'
    fingerprint?: string
    /** Original evidence id if this observation was reused. */
    reusedFrom?: string
  }
  id: string
  criterion?: string
  task?: string
  actor: string
  at: number
  source: 'agent' | 'manual' | 'tool' | 'reviewer'
  revision: number
  summary: string
  file?: Attachment
  round?: number
  stale?: boolean
  command?: string
  exit?: number
}
export type DecisionAction = 'approve' | 'answer' | 'changes' | 'accept' | 'draft' | 'clarify'
export interface UnattendedState {
  /** Tries per cause and phase, and in the whole run. */
  tries: Record<string, number>
  total: number
  /** The run waits until then before it sends a job again (a usage limit). */
  retryAt?: number
  /** Why it waits, in the engine's or the agent's words. */
  waiting?: string
  /** The goal check could not confirm the goal and nothing more can be tried: the run ends unverified, saying this. */
  unconfirmed?: string
  /** The run's own number of review rounds, raised for this one phase. */
  rounds?: { phase: string; was: number }
}
export interface Decision {
  /** Settled by "Decide for me", not by the person. */
  auto?: true
  deliveredAt?: number
  /** An optional single advisory turn. An unanswered attempt escalates to the person. */
  adviser?: string
  attempted?: number
  id: string
  kind: 'plan' | 'question' | 'closure' | 'dependency' | 'publication'
  revision: number
  phase?: string
  task?: string
  persona?: string
  question: string
  options?: string[]
  at: number
  status: 'pending' | 'answered' | 'cancelled'
  answer?: string
  action?: DecisionAction
  attachments?: Attachment[]
  answeredAt?: number
}
export interface ReviewBatch { id: string; items: FeedbackItem[]; at: number; delegated?: string }
export interface FeedbackItem {
  responseAttachments?: Attachment[]
  id: string
  text: string
  priority: 'low' | 'normal' | 'high'
  phase?: string
  task?: string
  path?: string
  side?: 'before' | 'after'
  revision?: string
  start?: number
  end?: number
  context?: string
  evidence?: string
  x?: number
  y?: number
  width?: number
  height?: number
  attachments?: Attachment[]
  status: 'open' | 'addressed' | 'verified' | 'dismissed'
  response?: string
}
