/**
 * What the parts of the Orchestrator agree on beside the record (`types/slices.ts`): the limits, the steps of a run, the
 * turns of its agents, what the disk does, and what a driver has to provide. Types and constants only, so everything may
 * import it: the core, the desktop's store, the coordinator, the phone, the preview and the tests.
 *
 *   record.ts   a new run, reading a saved one, small questions about it
 *   next.ts     what can happen now, from the record alone
 *   prompts.ts  what an agent is told for a step
 *   replies.ts  what its reply says, or why it cannot be used
 *   apply.ts    what a result or the person changes in the record
 *   engine.ts   does the steps with a driver, until nothing goes on
 *
 * Only `apply.ts` and `record.ts` change a record. No Vue, Pinia, Tauri or `node:` in here; imports carry their `.ts`.
 */

import type { AgentId, Attachment, PermissionMode } from '../types/chat.ts'
import type { Change, Choice, CommandRun, Folder } from '../types/slices.ts'

/* ---------- limits ---------- */

const MINUTE = 60_000

/** Everything a run may do more than once, and everything an agent may send. The prompts print them, the readers hold to them. */
export const LIMITS = {
  /** Slices in work side by side, at most. */
  atOnce: 4,
  /** In one plan, and in a run with everything added on the way. */
  slices: 24,
  slicesEver: 60,
  checks: 24,
  /** Commands of the project's own that every slice passes. */
  project: 8,
  /** Questions of the planner about what it had to assume, and answers to choose from. */
  questions: 4,
  options: 4,

  /** Times the planner corrects its commands after they were tried. */
  corrections: 2,
  /** Failed checks in a row before a slice is set aside: the builder gets their output one time less. */
  checkTries: 4,
  /** Reviews that find something serious before a slice is set aside: the builder gets their findings one time less. */
  reviewRounds: 3,
  /** Conflicts its builder brings together. */
  conflicts: 2,
  /** Times the target may move under a slice while it lands. */
  moved: 5,
  /** Builder turns of a slice in all, whatever they were for. */
  turns: 16,
  /** Failures of an agent in a row (crashed, silent, unreadable) before the person is asked. */
  failures: 3,
  /** Times an unreadable reply is sent back in the same conversation, with the reason. */
  repairs: 1,
  /** Looks at the whole result, and slices one of them may add. */
  lasts: 2,
  lastSlices: 5,

  /** Characters. A command is one line. */
  command: 1000,
  title: 90,
  brings: 160,
  checkText: 240,
  brief: 6000,
  said: 1500,
  message: 2000,
  finding: 4000,
  findings: 20,
  words: 20_000,
  pictures: 6,
  /** Of the project's `REVIEW.md` that agents get, of one rule, and how many rules one last look may suggest. */
  rules: 8000,
  rule: 200,
  hints: 2,

  /** How long a command may take, and getting a copy ready. */
  commandMs: 15 * MINUTE,
  setupMs: 15 * MINUTE,
  /** A command that failed faster than this is run once more before it counts. */
  againUnderMs: 5 * MINUTE,
  /** Characters kept of what a command printed: the end of it. */
  output: 6000,
  outputPassed: 600,

  /** Waits for an agent that ran into a limit or has no network: minutes, the last one again and again. */
  holds: [5, 15, 30, 60],
  /** A run Mango closed on goes on by itself when its project opens again within this time. */
  goesOnMs: 12 * 60 * MINUTE,
  /** A turn this long is worth a word to the person (never to the agent). */
  longTurnMs: 45 * MINUTE,

  events: 400,
  notes: 200,
} as const

/* ---------- the review rules ---------- */

/**
 * The project's own rules for its reviews, in the project folder: the person writes them, there or in Mango, and every
 * review follows them as they are at that moment, committed or not. No agent changes the file unless the goal asks for it.
 */
export const RULES_FILE = 'REVIEW.md'

/* ---------- places and chats ---------- */

/** Copies of the project are named by what they are for: `plan`, `last`, a slice's id, `<slice>-undo`. */
export const PLAN = 'plan'
export const LAST = 'last'
export const undoPlace = (slice: string) => `${slice}-undo`

/** Chats: `plan`, a slice's id (its builder), `<slice>:review`, `last`. */
export const reviewChat = (slice: string) => `${slice}:review`

/**
 * Ids of slices, checks and findings: short, safe in a branch and a folder name, and none of the names above. Nor the one
 * name every object has already, because folders and chats are looked up by them.
 */
export const ID = /^[a-z][a-z0-9-]{0,27}$/
export const freeId = (id: string) => ID.test(id) && id !== PLAN && id !== LAST && id !== 'constructor' && !id.endsWith('-undo') && !id.endsWith('-')

/* ---------- steps ---------- */

/** Why the planner has work: no plan yet, commands to correct after they were tried, the person's words, their answers. */
export type PlanReason = 'new' | 'correct' | 'words' | 'answers'

/**
 * One thing the engine does. All of them can be cut off at any moment and are then done again from the record.
 *
 * - `start`: find out where the slices land.
 * - `plan`: a turn of the planner (`why`), in the copy `plan`.
 * - `try`: get a new copy of what is there now ready, and run what nobody else will run on it. Before approval: every command
 *   of the plan that has not run yet. Afterwards: commands that came with checks nobody has started on (one that passes there
 *   proves nothing), and those of open checks that nobody builds any more.
 * - `branch`: make the run's own branch.
 * - `open`: a copy for a slice, made ready.
 * - `build`: a turn of its builder.
 * - `check`: gather its change (with what landed meanwhile) and run what must pass.
 * - `review`: a turn of the reviewer in a new conversation, then the copy is put back.
 * - `merge`: gather again, run what is not proven on exactly that content, seal it, land it.
 * - `undo`: take a landed slice out, in a copy of its own, prove the rest without it, land that.
 * - `last`: a turn of the reviewer on the whole result, in the copy `last`.
 * - `close`: remove a copy nobody needs any more (`place`).
 */
export type StepKind = 'start' | 'plan' | 'try' | 'branch' | 'open' | 'build' | 'check' | 'review' | 'merge' | 'undo' | 'last' | 'close'

export interface Step {
  kind: StepKind
  /** For `open`, `build`, `check`, `review`, `merge`, `undo`. */
  slice?: string
  /** For `close`. */
  place?: string
  /** For `plan`. */
  why?: PlanReason
  /** The slice's `turn`, or the planner's, when the step was made: once that has moved on, the step is stale (`isCurrent`). */
  turn: number
}

/** One step of a part at a time. */
export const stepKey = (s: Step) => s.slice ?? (s.kind === 'close' ? `close ${s.place}` : s.kind === 'last' ? LAST : PLAN)

/**
 * What a step takes up. Agents work side by side (`nextSteps` keeps to `atOnce`). Commands run for one step at a time, so
 * that heavy test suites do not disturb each other and the target holds still while a slice lands. Copies are made and
 * removed one at a time.
 */
export type Lane = 'agent' | 'commands' | 'folders'
export const laneOf = (kind: StepKind): Lane =>
  kind === 'plan' || kind === 'build' || kind === 'review' || kind === 'last' ? 'agent'
    : kind === 'open' || kind === 'close' ? 'folders' : 'commands'

/* ---------- turns ---------- */

export interface TurnJob {
  /** The chat it goes to (see above). */
  who: string
  /** What that chat is called. */
  title: string
  choice: Choice
  mode: PermissionMode
  /** The copy it works in. No agent ever works in the project folder itself. */
  folder: Folder
  /**
   * A new conversation. The prompt always says all an agent needs that remembers nothing, so a driver may start a new one
   * whenever the old one cannot go on (another agent, a lost session).
   */
  fresh: boolean
  /** Standing instructions: short, one line for each sentence. */
  system: string
  prompt: string
  attachments: Attachment[]
}

export interface TurnOutcome {
  /** `stopped`: ended by the driver's signal, or by the person in the chat. */
  status: 'done' | 'error' | 'stopped'
  /** What the agent wrote after its last tool call, or all it wrote when nothing came after one. */
  text: string
  /** For `error`: why, in the agent's or Mango's words. */
  error?: string
  /** The agent never got the prompt. */
  notStarted?: boolean
}

/* ---------- the disk ---------- */

/** What the project folder is like, for setting a run up. */
export interface Look {
  /** Why no run can work here: no repository, one without a commit, a merge or rebase going on, Git missing or too old. */
  problem?: 'no-git' | 'empty' | 'busy' | 'git'
  /** Null: a commit is checked out, not a branch. */
  branch: string | null
  commit: string | null
  /** Files with changes that are not committed: a run does not see them. Not the review rules, which it reads there. */
  dirty: number
}

/**
 * A copy's content against the branch it lands on.
 * `brought`: files that came in from the branch since the copy was made ready, by `open` or by the setup command (which may
 * have to run again because of them). Said again until it has run, so that nothing is forgotten when Mango is ended in between.
 */
export type Gathered =
  | { how: 'change'; change: Change; brought: string[] }
  /** It has nothing the branch does not have. */
  | { how: 'empty'; commit: string; tree: string; left?: string[]; brought: string[] }
  /** Files that conflict with what landed, left in the copy with their markers for its builder. */
  | { how: 'conflict'; files: string[] }

export type Landed =
  /** Also when it was there already. */
  | { how: 'landed' }
  /** The branch went on in between. */
  | { how: 'moved' }
  /** Uncommitted or new files of the person's in the project folder would be overwritten. Nothing was changed. */
  | { how: 'yours'; files: string[] }

/**
 * What a driver's disk does (`coordinator/sliceDisk.ts`, in plain Node). Every call names its run; copies are named by
 * place, never by path. All are safe to repeat. They reject with a sentence for the person.
 */
export interface DiskOps {
  /** Changes nothing. */
  look: { args: Record<never, never>; result: Look }
  /** The review rules as they are in the project folder now (`RULES_FILE`), cut to `LIMITS.rules`. Empty: there are none. */
  rules: { args: Record<never, never>; result: { text: string } }
  /** Where slices land: the branch that is checked out, or `branch`, made from it and checked out in the project folder. */
  begin: { args: { branch: string | null }; result: { branch: string; start: string } }
  /** A copy at the tip of `branch`, on a branch of its own. The one there is, when it was made before. */
  open: { args: { place: string; branch: string }; result: Folder }
  /**
   * Everything in the copy becomes a commit on its own branch (`message`), a merge whose conflicts are resolved is
   * finished, and what is new on `branch` is merged in.
   */
  gather: { args: { place: string; branch: string; message: string }; result: Gathered }
  /** Puts the copy at the tip of `branch` and takes the change of `commit` out again there. */
  revert: { args: { place: string; branch: string; commit: string }; result: Gathered }
  /** The copy is as `commit` has it again. Ignored files and what the setup command made stay. */
  restore: { args: { place: string; commit: string }; result: Record<string, never> }
  /**
   * Runs one command in the copy, on exactly `commit`: put back before and after. `setup`: the command that gets the
   * copy ready; what it makes stays and never becomes part of a change.
   */
  run: { args: { place: string; commit: string | null; command: string; limitMs: number; setup?: boolean }; result: CommandRun }
  /** One commit with the copy's content on top of `branch`. Null: the branch has gone on since it was gathered. */
  seal: { args: { place: string; branch: string; message: string }; result: { commit: string; onto: string } | null }
  /** Moves `branch` from `onto` to `commit`, with the files of wherever it is checked out. */
  land: { args: { branch: string; commit: string; onto: string }; result: Landed }
  /** A PNG or JPEG an agent made: a path in the copy, or anywhere. `data` is base64. */
  picture: { args: { place: string; path: string }; result: { name: string; mime: string; data: string } }
  /** Removes the copy and its branch. Nothing to do when it is gone. */
  close: { args: { place: string }; result: Record<string, never> }
  /** Removes every copy of this run that is not in `keep` (left by a crash, or by a run that is deleted). */
  tidy: { args: { keep: string[] }; result: { closed: string[] } }
}
export type OpName = keyof DiskOps

/** The wire form of a call: what `slice_op` hands to the helper, with the run it is for. */
export type OpRequest = { [K in OpName]: { op: K; run: string } & DiskOps[K]['args'] }[OpName]

/* ---------- a driver ---------- */

/** The run is somebody else's now: the driver stops and writes nothing more. */
export class Lost extends Error {
  constructor(message = 'Another computer drives this run now.') { super(message) }
}

/** What the engine needs of whoever drives a run: this window (`stores/slices.ts`) or the coordinator. */
export interface Driver {
  /** One turn in the chat `job.who`, which the driver makes and names in `run.chats`. The signal ends it (`stopped`). */
  turn(job: TurnJob, signal: AbortSignal): Promise<TurnOutcome>
  /** Hands words to a turn going on now. False: it cannot take them, they wait for the next one. */
  steer(who: string, text: string): Promise<boolean>
  /** Does something on the disk. The signal ends a command with everything it started; other calls finish. */
  op<K extends OpName>(name: K, args: DiskOps[K]['args'], signal?: AbortSignal): Promise<DiskOps[K]['result']>
  /** Keeps a picture an agent made with the chats. Null: it is none. */
  picture(place: string, path: string): Promise<Attachment | null>
  /** The record changed. Written soon. */
  save(): void
  /** Resolves once the record is written. Tries again while the disk or the network refuses; rejects only with `Lost`. */
  checkpoint(): Promise<void>
  now(): number
  sleep(ms: number, signal: AbortSignal): Promise<void>
  log?(line: string): void
}

/** How driving ended: with the status the record has now, or `lost`. */
export type DriveEnd = 'done' | 'waiting' | 'paused' | 'lost'

export interface Engine {
  /** Never rejects. */
  done: Promise<DriveEnd>
  /** Agents finish their turns, commands are cut off, then the run is paused. */
  pause(): void
  /** Everything is cut off, then the run is paused (`stopped`). `why`: Mango closes, or the coordinator has to end. */
  stop(why?: 'stopped' | 'closed' | 'gone'): void
  /** The person changed the record (`act`): what is stale is cut off, words are handed over, new steps start. */
  poke(): void
}

/** The coordinator's inbox carries an action like this, beside the words it shows (`coordinator_message`). */
export interface ActionPayload { kind: 'slices'; action: import('../types/slices.ts').RunAction }

export type { AgentId }
