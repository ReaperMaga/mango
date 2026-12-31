import { act, pauseRun, resumeRun, startRun } from '~/slices/apply'
import { LIMITS } from '~/slices/contract'
import { plannerOf } from '~/slices/record'
import { goneWhile, openSliceEnvelope, sliceEnvelope } from '~/slices/shared'
import { isProvider, type AgentId } from '~/types/chat'
import type { RunAction, SliceRun } from '~/types/slices'
import { fromShared, insideEnv, toShared } from '~/utils/envShared'
import { teamId, type TeamRun } from './teams'
import type { EnvRemote } from './types'

/**
 * Runs of slices as the phone finds them in a project's environment, and what the person does to them there
 * (`~/slices/shared.ts` says how they are kept). Pure: `sshBackend.ts` runs the scripts, `mockSlices.ts` plays the
 * environment in the preview.
 *
 * While a coordinator has a run (`held`), the phone writes nothing: what the person does goes into its inbox. Without one
 * the phone changes the record itself and, when that makes the run go on, starts the next coordinator.
 */

export interface SliceTeam {
  run: SliceRun
  /** Its coordinator has it, and is alive. */
  held: boolean
  rev: number
}

/** Both kinds of runs of an environment, or of one project, from one look. The newest first. */
export interface AllRuns { teams: TeamRun[]; slices: SliceTeam[] }

/** What the phone does to a run of slices. `team` is the copy the person looked at. */
export type SliceAction =
  /** A draft made on this phone starts. */
  | { kind: 'start'; run: SliceRun }
  | { kind: 'pause' | 'stop' | 'resume'; team: SliceTeam }
  | { kind: 'act'; team: SliceTeam; action: RunAction }
  /** It goes to the project's earlier runs, or comes back. */
  | { kind: 'archive'; team: SliceTeam; away: boolean }

/** Why nothing was done, in the person's words (English: the screens translate them). Nothing was written then. */
export const SLICE_REFUSED = {
  gone: 'This run is not there any more.',
  moved: 'This run has moved on in the meantime. Look at it again.',
  replanned: 'The plan has changed in the meantime. Read it again before you approve it.',
  provider: 'This run uses an API provider. Its key stays on your computers, so start or resume it there.',
  unfinished: 'This project already has a run that is not finished.',
  resting: 'Nothing is at work on this run right now.',
  working: 'This run is at work. Pause it first.',
  stays: 'This run has not ended in its environment yet. Try again in a moment.',
  noGoal: 'Say what you want first.',
  long: `That is too long. Shorten it to ${LIMITS.words} characters.`,
  large: 'That is too large to send. Attach fewer or smaller files.',
  agents: 'Install the selected agents in Settings first.',
  start: 'The run could not be started in its environment. It is paused, and Resume tries again.',
} as const

const copyOf = (run: SliceRun): SliceRun => JSON.parse(JSON.stringify(run)) as SliceRun
const PAYLOAD = 2_000_000

/* ---------- reading ---------- */

/** The run in a file of the environment. Null: it is none this build can read, or belongs elsewhere. Never throws. */
export function readSlices(at: EnvRemote, json: string, revisions: ReadonlyMap<string, number | null>): SliceTeam | null {
  let value: unknown
  try { value = JSON.parse(fromShared(json, at)) } catch { return null }
  const shared = openSliceEnvelope(value)
  const rev = shared && revisions.get(shared.run.id)
  if (!shared || !rev || !/^[A-Za-z0-9-]{1,48}$/.test(shared.run.id) || !insideEnv(shared.run.projectPath, at)) return null
  return { ...shared, rev }
}

/** Somebody would have to be at work on it, or waits there for the person: worth asking whether they still are. */
export const mayBeHeld = ({ run, held }: SliceTeam): boolean => held || goneWhile(run.status)

/** The run once nobody is there for it: one that was at work is paused as of its last sign of life. */
export function withoutCoordinator(team: SliceTeam): SliceTeam {
  if (!goneWhile(team.run.status)) return { ...team, held: false }
  const run = copyOf(team.run)
  pauseRun(run, 'gone', run.updatedAt)
  return { ...team, run, held: false }
}

/** The file for the environment, with its own name for the project in it. */
export const wrapSlices = (run: SliceRun, held: boolean, at: EnvRemote): string => toShared(sliceEnvelope(JSON.stringify(run), held), at)

/* ---------- questions about a run ---------- */

/** The agents a run needs, each once. */
export const agentsOf = (run: Pick<SliceRun, 'settings'>): AgentId[] =>
  [...new Set([run.settings.builder.agent, run.settings.reviewer.agent, plannerOf(run as SliceRun).agent])]

/** It works through an API provider. The phone has no keys, so it can never let such a run go on. */
export const needsKey = (run: Pick<SliceRun, 'settings'>): boolean => agentsOf(run).some(isProvider)

/** Work that is not over: a second run beside it would land on the same branch. */
export const isUnfinished = ({ run }: Pick<SliceTeam, 'run'>): boolean => !run.archived && run.status !== 'done' && run.status !== 'draft'

/* ---------- what the person does ---------- */

/** What an action says to a person who reads the file: never empty, never too long. */
function textOf(action: RunAction): string {
  const said = action.kind === 'say' || action.kind === 'look' ? action.text?.trim() : ''
  return (said || `Orchestrator: ${action.kind}`).slice(0, LIMITS.words)
}

function checked(action: RunAction): void {
  const text = action.kind === 'say' || action.kind === 'look' ? action.text ?? '' : ''
  if (text.length > LIMITS.words) throw new Error(SLICE_REFUSED.long)
  if (JSON.stringify(action).length > PAYLOAD) throw new Error(SLICE_REFUSED.large)
}

/** `latest` with the action in it. Throws when it does not fit any more. */
function acted(latest: SliceTeam, seen: SliceTeam, action: RunAction, now: number): SliceRun {
  checked(action)
  // A yes is to the plan that was read, not to one that was written since.
  if (action.kind === 'approve' && latest.run.plan?.at !== seen.run.plan?.at) throw new Error(SLICE_REFUSED.replanned)
  const run = copyOf(latest.run)
  if (!act(run, action, now)) throw new Error(SLICE_REFUSED.moved)
  return run
}

/** The inbox file for the coordinator that has `latest`, as `CONTROL_TEAM` puts it there. */
export function sliceMessage(latest: SliceTeam, seen: SliceTeam, action: RunAction, id: string, now: number) {
  // The coordinator drops what does not fit without a word, so it is asked here first.
  acted(latest, seen, action, now)
  return { v: 1, id, text: textOf(action), goal: false, steer: false, payload: { kind: 'slices' as const, action } }
}

/**
 * The record to save for a run nobody has. It is `running` when it has to go on: then it is saved as held and a
 * coordinator is started.
 */
export function restingRun(latest: SliceTeam, action: Exclude<SliceAction, { kind: 'start' }>, now: number): SliceRun {
  if (latest.held) throw new Error(SLICE_REFUSED.working)
  let run = copyOf(latest.run)
  switch (action.kind) {
    case 'act': run = acted(latest, action.team, action.action, now); break
    case 'resume': if (!resumeRun(run, now)) throw new Error(SLICE_REFUSED.moved); break
    case 'archive':
      if (action.away) run.archived = true
      else delete run.archived
      run.seq++
      run.updatedAt = Math.max(run.updatedAt, now)
      break
    default: throw new Error(SLICE_REFUSED.resting)
  }
  if (run.status === 'running' && needsKey(run)) throw new Error(SLICE_REFUSED.provider)
  return run
}

/** The draft as it is handed over. `others`: every run of the project. */
export function startingRun(draft: SliceRun, others: AllRuns, now: number): SliceRun {
  teamId(draft.id)
  if (!draft.goal.trim()) throw new Error(SLICE_REFUSED.noGoal)
  if (draft.goal.length > LIMITS.words) throw new Error(SLICE_REFUSED.long)
  if (needsKey(draft)) throw new Error(SLICE_REFUSED.provider)
  if (hasUnfinished(others)) throw new Error(SLICE_REFUSED.unfinished)
  const run = copyOf(draft)
  // Nobody answers an approval in an environment.
  run.settings.mode = 'auto'
  if (!startRun(run, now)) throw new Error(SLICE_REFUSED.moved)
  return run
}

/** Whether a run of either kind is not over yet. */
export const hasUnfinished = ({ teams, slices }: AllRuns): boolean =>
  slices.some(isUnfinished) || teams.some(({ run }) => !run.archived && run.status !== 'done' && run.status !== 'draft')

/** What to save when no coordinator came up for it: the run as it is, paused, with nothing lost of what the person did. */
export function notStarted(run: SliceRun, now: number): SliceRun {
  const copy = copyOf(run)
  pauseRun(copy, 'gone', now)
  return copy
}
