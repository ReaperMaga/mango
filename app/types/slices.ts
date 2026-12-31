/**
 * An Orchestrator run (format 3): a goal, what must be true when it is reached, and the slices that get there. Saved as
 * JSON, mirrored into a remote project's environment (`utils/sharedRuns.ts`) and read by the phone. `PLAN.md` says how a
 * run goes, `slices/contract.ts` what its parts agree on, `slices/` holds the logic. The runs of the lead, worker and
 * reviewer team are `types/orchestration.ts`.
 *
 * Everything in it that an agent wrote (titles, briefs, commands, findings, replies) is untrusted text: shown as plain text
 * or through `ChatMarkdown`, never as HTML.
 */

import type { AgentId, Attachment, PermissionMode } from './chat'
import type { RunSource } from './orchestrationSource'

/** Who does a job: an agent, its model, and its effort (null: the model's own level). */
export interface Choice { agent: AgentId; model: string; effort: string | null }

/**
 * - `draft`: being set up.
 * - `running`: a driver is at work on it (this window, or the coordinator in its environment).
 * - `waiting`: nothing goes on without the person; `rest` says what for.
 * - `paused`: the person paused or stopped it, or its driver went away (`rest`). Resume goes on from the record.
 * - `done`: every slice landed or was left out, and everything that must be true is settled.
 */
export type SliceRunStatus = 'draft' | 'running' | 'waiting' | 'paused' | 'done'

export interface SliceSettings {
  builder: Choice
  /** Reads each change, and the whole at the end. Another model than the builder's, when there is one. */
  reviewer: Choice
  /** Writes the plan and takes the person's words for the whole run. Null: as the builder. */
  planner: Choice | null
  /** Slices in work side by side (1 to `LIMITS.atOnce`). */
  atOnce: number
  /** The plan waits for the person's yes before anything is built. Always so when `mode` is not `auto`. */
  askFirst: boolean
  /** A branch to make for the run when building starts. Null: the branch that is checked out. */
  newBranch: string | null
  /** What the agents may do. Always `auto` in an environment, where nobody answers an approval. */
  mode: PermissionMode
}

/** A command Mango ran, and how it went. */
export interface CommandRun {
  command: string
  /** Its exit code; 0 passed. Null: it did not end by itself (`stopped`). */
  code: number | null
  /** `time`: over its limit. `start`: it could not be started. */
  stopped?: 'time' | 'start'
  /** It failed first and passed when it was run again. */
  second?: true
  ms: number
  at: number
  /** The exact content it ran on (a Git tree). */
  tree: string
  /** The end of what it printed: no colours, no secrets, cut to `LIMITS.output` (`LIMITS.outputPassed` when it passed). */
  output: string
}

/** One thing that must be true when the goal is reached. */
export interface Check {
  id: string
  /** A sentence the person can answer with yes or no. */
  text: string
  /** Mango runs it, and exit code 0 means it is true. Null: someone has to look. */
  command: string | null
  /** The command the person agreed to, when a builder gave another one since. */
  planned?: string
  /**
   * A command that passed before anything was built for it, so it proves nothing and is not used. `command` is null then,
   * until its builder gives one that does. Without one somebody has to look.
   */
  hollow?: string
  /** True before the run, and has to stay true. Without it a command that passes before anything was built proves nothing. */
  already?: boolean
  /**
   * `open`: not proven yet, or not on what is there now. `passed`: its command, as it is now, passed on what landed, or the
   * person looked and said yes. `failed`: its command failed on what landed and nobody builds it any more, or the person
   * looked and said no (`said`). `accepted`: not proven, on the person's word. `left-out`: no slice builds it any more, or
   * the plan dropped it. It stays in sight.
   */
  state: 'open' | 'passed' | 'failed' | 'accepted' | 'left-out'
  /** When `state` last changed. */
  at?: number
  /** The newest run of its command that counts: before anything was built (`state` is `open`), then on what landed. */
  run?: CommandRun
  /** What the person said was wrong. */
  said?: string
}

/** A command of the project's own (types, tests, lint) that every slice has to pass. */
export interface ProjectCheck {
  command: string
  /** `untried`: not run yet. `works`: passed on a fresh copy. `broken`: fails without the run's doing, so it blocks nothing. */
  state: 'untried' | 'works' | 'broken'
  run?: CommandRun
}

export interface FileChange { path: string; added: number; removed: number; kind: 'added' | 'changed' | 'deleted' }

/**
 * - `waiting`: not started; others it needs have not landed, or there is no room.
 * - `building`, `checking`, `reviewing`, `merging`: in work (`now` says what is happening this moment).
 * - `merged`: landed on the target.
 * - `aside`: it waits for the person (`aside`).
 * - `dropped`: the person left it out, or took it out again after it had landed (`landed.undone`).
 */
export type SliceState = 'waiting' | 'building' | 'checking' | 'reviewing' | 'merging' | 'merged' | 'aside' | 'dropped'

/** What the builder's next turn is for. */
export type BuildReason = 'build' | 'checks' | 'findings' | 'conflict' | 'words'

/** Why a slice waits for the person. */
export type AsideReason =
  /** Its checks still fail after every try. */
  | 'checks'
  /** The reviewer still finds serious problems after the last round. */
  | 'findings'
  /** It could not be brought together with what landed meanwhile (`files`). */
  | 'conflict'
  /** Its builder asks something only the person can answer (`detail`). */
  | 'question'
  /** The person's own uncommitted changes in the project folder are in its way (`files`). */
  | 'yours'
  /** The builder wants to prove a check with another command, and the run may not use one unasked (`proposals`). */
  | 'command'
  /** Its builder finished without changing anything, and nothing proves that this is right. */
  | 'empty'
  /** The agent failed again and again (`detail`). */
  | 'agent'
  /** The person stopped its turn in its chat. */
  | 'stopped'
  /** Git or the disk refused (`detail`). */
  | 'folder'

export interface Aside {
  reason: AsideReason
  at: number
  /** What the agent, Git or the command said. */
  detail?: string
  files?: string[]
  /** Where it goes on when the person tries again. */
  back: 'waiting' | 'building' | 'checking' | 'reviewing' | 'merging'
}

/** What is happening this moment, for the person to see. `detail`: the command. */
export interface Now { doing: 'open' | 'setup' | 'build' | 'command' | 'review' | 'merge' | 'land' | 'undo' | 'close' | 'plan' | 'last'; at: number; detail?: string }

export interface Finding {
  id: string
  title: string
  detail: string
  /** `serious`: it blocks landing. `minor`: written down, and fixed when its builder is at it anyway. */
  severity: 'serious' | 'minor'
  file?: string
  line?: number
  /** A failing test, or exact steps with what is expected and what happens. Without it a finding is minor. */
  proof?: string
  /**
   * `disputed`: its builder says it is none (`answer`); the next review decides. `dismissed`: it is none (`by`).
   * `accepted`: the person let the slice land although it is there.
   */
  state: 'open' | 'fixed' | 'disputed' | 'dismissed' | 'accepted'
  /** Who said that it is none, with `dismissed`. Missing: a run of an older build, which did not note it. */
  by?: 'person' | 'reviewer'
  /** The test that now guards it, as its builder names it. */
  test?: string
  /** Why there is no test, or why its builder says it is no problem. */
  answer?: string
}

export interface Review {
  id: string
  at: number
  /** The change it read: this content (a Git tree) on this commit of the branch. */
  tree: string
  onto: string
  /** What the reviewer said in a sentence or two. */
  said: string
  /** What it found new. Earlier findings stay where they were found, with their state now. */
  findings: Finding[]
}

/** The person's words, or the planner's answer to them. */
export interface Note {
  id: string
  at: number
  by: 'person' | 'planner'
  text: string
  attachments?: Attachment[]
  /** For this slice's builder; missing: for the whole run (its planner). */
  slice?: string
  /** The planner's own words for a builder that never got them: its slice was over before. They wait for the planner. */
  back?: true
  /** It is in the prompt of its agent's turn that is going on, or was when that turn was cut off. */
  given?: true
  /** When an agent got it. A person's note without it still waits to be handed over. */
  taken?: number
}

/** A command a builder wants for a check, or to get a fresh copy ready (`check: null`), instead of the one there is. */
export interface CommandProposal { check: string | null; command: string }

/**
 * A check's command that this slice's builder put in place of `was`. `judged`: the person agreed to it, or a reviewer has
 * looked whether it still proves the sentence. Before that nothing lands on it.
 */
export interface Swap { check: string; was: string | null; to: string; judged?: true }

/** A short-lived copy of the project (a Git worktree) that agents and commands work in. */
export interface Folder {
  /** Where the project is in it: absolute, on the computer that drives the run. */
  path: string
  branch: string
  /** The commit it was made from. */
  from: string
}

/** Its change as last committed in its folder. */
export interface Change {
  commit: string
  tree: string
  /** The branch's commit it is a change of. The same content on a later one is another change: it takes away what landed between. */
  onto: string
  /** One commit that holds the whole change against the target, to show it. */
  shown: string
  files: FileChange[]
  /** Files left out of the commit, and away while a command runs: they look like secrets, are ignored by Git, were made by the setup, are repositories of their own, or have names nobody can type. */
  left?: string[]
}

export interface Slice {
  id: string
  title: string
  /** What the person has from it, in one short sentence of plain words. Shown under its title while they read the plan. */
  brings?: string
  /** What to build, for its builder. */
  brief: string
  /** What it makes true: ids in `checks` of the run. A check several slices name is due with the last of them. */
  checks: string[]
  /** Slices that have to land first. One that was dropped holds nobody up. */
  after: string[]
  /** It came after the plan: from the last look, or from the person's words. */
  from?: 'last' | 'person'
  /** What it puts right: findings that were left in what has landed, by the slice they are about. */
  mends?: { slice: string; finding: string }[]
  state: SliceState
  /** Set while `building`, and while it is set aside from there: what the builder's turn is for. */
  why?: BuildReason
  /** The last turn was cut off (Mango closed, Stop): the next one goes on from what is there. */
  cut?: true
  aside?: Aside
  /**
   * It lands on the person's word although this was not settled, and only this: the commands that failed then (`checks`), the
   * findings that were open (`findings`, by id). Whatever else comes up blocks as before.
   */
  accepted?: { at: number; reason: 'checks' | 'findings' | 'empty'; what: string[] }
  now?: Now
  /** Rises whenever its way changes, by a result or by the person. A result that comes back with an older one is dropped. */
  turn: number
  /**
   * Counted here, so that neither a loop nor a restart gets more: failed checks in a row, reviews that found something
   * serious, conflicts, failures of the agent in a row, how often the target moved while it landed, and builder turns in all.
   */
  tries: { checks: number; reviews: number; conflicts: number; agent: number; moved: number; turns: number }
  /** How getting its copy ready went. */
  setup?: CommandRun
  change?: Change
  /** The newest run of each command, on whatever content it ran. */
  runs: CommandRun[]
  /** Files in conflict, while its builder brings them together (`why` is `conflict`). */
  conflict?: string[]
  /** Files that were in conflict, as its builder put them together. No reviewer has read that yet. */
  joined?: string[]
  reviews: Review[]
  proposals?: CommandProposal[]
  /** Until it lands. When it is left out, its checks have their commands back: what the new ones need never landed. */
  swapped?: Swap[]
  /** What its builder says it did. */
  did?: string
  /** The commit message its builder wrote, after the project's own rules. */
  message?: string
  pictures: Attachment[]
  /**
   * The commit its copy has to be put back to before anything else happens in it: a reviewer is in there, or was when the
   * review was cut off.
   */
  restore?: string
  /** Written and saved before the target moves, so that a crash in between is noticed. */
  landing?: { commit: string; onto: string }
  /** With `landing`: the person left it out before it was known whether that came through. Then it is dropped, or taken out again. */
  leave?: true
  landed?: { commit: string; at: number; files: number; added: number; removed: number; undone?: { commit: string; at: number } }
  /** The person asked to take it out again. With `problem` it could not be done, and stays in. `force`: although checks fail without it. */
  undo?: { at: number; force?: true; problem?: { reason: 'conflict' | 'checks' | 'yours' | 'folder'; files?: string[]; detail?: string } }
  startedAt?: number
  endedAt?: number
}

/**
 * Something the planner had to assume. The plan stands on `assumed`; another `answer` changes it. `given`: the answer that is
 * in the prompt of the planner's turn. One that comes during that turn is handed over with the next.
 */
export interface PlanQuestion { id: string; text: string; options: string[]; assumed: string; answer?: string; given?: string }

export interface Plan {
  at: number
  /** The planner's words on it, in a sentence or two. */
  said: string
  /** Asked for, answered or not. Gone when the planner has taken the answers. */
  questions: PlanQuestion[]
  /** When the person approved it, or the run went on without asking. */
  approvedAt?: number
  /** How often the planner corrected its commands after they were tried. */
  corrections: number
  /** Slices and checks the person took out by hand, in their own words, so that a new plan does not bring them back. */
  removed?: string[]
  /** What the person decided when the planner asked: the plan stands on it, and it is not asked again. */
  settled?: { text: string; answer: string }[]
  /** Checks and slices that say something else, or are new, since the person last had the plan changed. */
  changed?: { checks: string[]; slices: string[] }
}

/**
 * Something the last look says every later review should watch for, because the reviews of this run found it more than once
 * or it was expensive. Only the person makes a rule of it (`answer`): it goes into the project's `REVIEW.md` then.
 */
export interface RuleHint { id: string; text: string; /** Why, in a short sentence. */ why?: string; answer?: 'yes' | 'no' }

/** An agent that cannot work for a while. Its jobs wait; the others go on. `until` null: until the person signed in. */
export interface Hold { agent: AgentId; reason: 'limit' | 'network' | 'signin'; since: number; until: number | null; tries: number; detail: string }

/**
 * Why the run rests.
 * `waiting`: a `plan` to approve, slices set `aside`, something to `look` at, an agent that needs a `signin` (`agent`), the
 * planner `failed` (`detail`), the project's `folder` cannot be used (`detail`).
 * `paused`: the `person` paused it, or `stopped` it, Mango was `closed`, the coordinator is `gone`.
 */
export type RestReason = 'plan' | 'aside' | 'look' | 'signin' | 'failed' | 'folder' | 'person' | 'stopped' | 'closed' | 'gone'

export interface Rest { reason: RestReason; at: number; detail?: string; agent?: AgentId }

export type SliceEventKind =
  | 'started' | 'planned' | 'tried' | 'corrected' | 'approved' | 'changed'
  | 'opened' | 'built' | 'passed' | 'failed' | 'reviewed' | 'conflict' | 'landed' | 'aside' | 'again' | 'accepted' | 'dropped' | 'undone'
  | 'command' | 'held' | 'looked' | 'said' | 'last' | 'paused' | 'stopped' | 'resumed' | 'done'

/** One line of what happened. `n` is what it counts (findings, commands, slices); `detail` is somebody's text, never Mango's. */
export interface SliceEvent { at: number; kind: SliceEventKind; slice?: string; n?: number; detail?: string }

export interface SliceRun {
  format: 3
  /** `o-…`: letters, digits and `-`, at most 48. */
  id: string
  projectPath: string
  /** Empty until the plan names it or the person does. */
  title: string
  goal: string
  attachments?: Attachment[]
  source?: RunSource
  /** What the chat it was started from had said (`utils/chatOrchestrator.ts`), for the planner. */
  chatContext?: string
  settings: SliceSettings
  status: SliceRunStatus
  rest?: Rest
  /** The person paused or stopped it, and its agents are still ending. When Mango ends before they have, it rests for this reason. */
  resting?: 'person' | 'stopped'
  holds: Hold[]
  /** Rises with every change, whoever makes it: of two copies the one with the lower one is behind. */
  seq: number
  createdAt: number
  updatedAt: number
  startedAt?: number
  endedAt?: number
  /** Since when it runs now, and how long it ran before that. */
  runningSince?: number
  activeMs: number
  /** Where slices land: the branch, and the commit it was on at the start. */
  target?: { branch: string; start: string }
  plan?: Plan
  /** The planner's: as a slice's `turn`, `cut` and failures in a row. */
  planner: { turn: number; cut?: true; tries: number }
  /** Makes a fresh copy of the project ready to work in. Null: nothing to do. */
  setup: string | null
  /** The newest run of it on a copy without changes. */
  setupRun?: CommandRun
  project: ProjectCheck[]
  checks: Check[]
  /** In the order they start in, when nothing else decides. */
  slices: Slice[]
  notes: Note[]
  /** The look at the whole result: how often, when last, on how many landed slices, and what it said. */
  last?: { rounds: number; at: number; landed: number; said: string }
  /** Rules the last look suggests, answered or not. */
  hints?: RuleHint[]
  /** Rules the person did not want in earlier runs of the project: they are not suggested again. */
  refused?: string[]
  /** When the person said that what reviewers still see may stay: only what a later review finds is asked about again. */
  leftAt?: number
  /** What was built and what is not proven, once there is something to say. */
  summary?: string
  /** What the planner or the last look is doing this moment. */
  now?: Now
  /** The copies there are now, by place: `plan`, `last`, a slice's id, `<slice>-undo`. */
  folders: Record<string, Folder>
  /** The chat of each part: `plan`, a slice's id (its builder), `<slice>:review`, `last`. */
  chats: Record<string, string>
  events: SliceEvent[]
  archived?: boolean
}

/**
 * What the person does to a run. Applied by `act` (`slices/apply.ts`) on whichever computer drives it: here, or through the
 * coordinator's inbox. A driver at work takes it into account at once.
 */
export type RunAction =
  /** The plan is right: build it. */
  /** `plan`: when the plan was made that the person read (`Plan.at`). Another one that came since is not approved with it. */
  | { kind: 'approve'; plan?: number }
  | { kind: 'answer'; answers: Record<string, string> }
  /** Words for a slice's builder, or for the whole run. */
  | { kind: 'say'; id: string; text: string; slice?: string; attachments?: Attachment[] }
  /** A slice that was set aside goes on, with new tries. */
  | { kind: 'again'; slice: string }
  /** It lands although this is not settled. */
  | { kind: 'accept'; slice: string }
  /** Leave these out; their copies go. */
  | { kind: 'drop'; slices: string[] }
  /** Take a landed slice out again. `force`: although checks fail without it. */
  | { kind: 'undo'; slice: string; force?: true }
  /** Leave a landed slice in after all. */
  | { kind: 'keep'; slice: string }
  /** A finding is no problem. */
  | { kind: 'dismiss'; slice: string; finding: string }
  /** The builder's other command is fine, or it is not. */
  | { kind: 'command'; slice: string; ok: boolean }
  /** The person looked: it is right, or this is wrong with it. */
  | { kind: 'look'; check: string; ok: boolean; text?: string; attachments?: Attachment[] }
  /** What reviewers still see in what has landed is put right, by one more slice. `title`: its name, in the person's language. */
  | { kind: 'mend'; title: string }
  /** It may stay as it is: nothing is built, and it is not asked about again. */
  | { kind: 'leave' }
  /** The suggested rule is one from now on, or it is not. Whoever sends a yes has written it into the project's `REVIEW.md` before. */
  | { kind: 'hint'; id: string; ok: boolean }
  | { kind: 'edit'; edit: PlanEdit }
  | { kind: 'settings'; patch: Partial<Pick<SliceSettings, 'builder' | 'reviewer' | 'planner' | 'atOnce'>> }
  /** Do not wait for an agent that is held: try now (after a sign-in, or when a limit was lifted). Also what failed. */
  | { kind: 'now' }

/** A change of the plan by hand: anything while it waits for approval, later only what has not started. */
export type PlanEdit =
  | { what: 'title'; title: string }
  | { what: 'check'; id: string; text?: string; command?: string | null }
  | { what: 'add-check'; id: string; text: string; command: string | null }
  | { what: 'remove-check'; id: string }
  | { what: 'slice'; id: string; title?: string; brings?: string; brief?: string; checks?: string[]; after?: string[] }
  | { what: 'add-slice'; id: string; title: string; brings?: string; brief: string; checks?: string[]; after?: string[] }
  | { what: 'remove-slice'; id: string }
  | { what: 'move-slice'; id: string; to: number }
  | { what: 'project'; setup?: string | null; commands?: string[] }
