import { LAST, PLAN, reviewChat } from '../slices/contract.ts'
import { isSettled } from '../slices/record.ts'
import type { Orchestration } from '../types/orchestration.ts'
import type { Folder, Slice, SliceRun } from '../types/slices.ts'
import { redactCredentials } from './runRedaction.ts'

/**
 * The run a project is at, of either kind: `slices` (`types/slices.ts`), or `team`, the earlier kind
 * (`types/orchestration.ts`). One rule for the Orchestrator's tab and for everything around it that names a run
 * (`composables/projectRun.ts` puts it in words).
 */
export type ProjectRun = { kind: 'team'; run: Orchestration } | { kind: 'slices'; run: SliceRun }

/** A run of the earlier kind stands before one of slices: while it works, and while nothing newer was started. */
export function teamStands(team: Orchestration | null | undefined, slices: SliceRun | null | undefined): boolean {
  if (!team || team.archived || team.status === 'draft') return false
  return team.status === 'running' || !slices || slices.status === 'draft' || team.createdAt > slices.createdAt
}

/** `team` and `slices`: what each kind has as the project's current run. A draft of the earlier kind only until the tab takes it over. */
export function projectRunOf(team: Orchestration | null | undefined, slices: SliceRun | null | undefined): ProjectRun | null {
  if (team && (!slices || teamStands(team, slices))) return { kind: 'team', run: team }
  return slices ? { kind: 'slices', run: slices } : null
}

/**
 * Something in it may be a secret: a value after a colon or an equals sign, letters with digits, or a long word that is no
 * word. Without one, "how often one API key may call" is what it says, and stays.
 */
const SECRETIVE = /[:=]\s*\S{4,}|(?=\S*\d)(?=\S*\p{L})\S{6,}|(?=\S*[^\p{L}\s-])\S{20,}/u

/** What a run of slices is called: by its plan, before that by how its goal begins. '' for one nobody wrote in. */
export function sliceRunTitle(run: Pick<SliceRun, 'title' | 'goal'>): string {
  const title = run.title.trim() || run.goal.trim().split('\n', 1)[0]!
  return (SECRETIVE.test(title) ? redactCredentials(title) : title).trim()
}

/* ---------- a run's chats ---------- */

/** Whose chat it is. `slice` is missing when the run has it no more. */
export type ChatSeat = { role: 'plan' | 'last' } | { role: 'builder' | 'reviewer'; slice?: Slice }

/** `who`: a key of `run.chats`. */
export function chatSeat(run: Pick<SliceRun, 'slices'>, who: string): ChatSeat {
  if (who === PLAN || who === LAST) return { role: who }
  const slice = run.slices.find(s => s.id === who || reviewChat(s.id) === who)
  return { role: who.endsWith(reviewChat('')) ? 'reviewer' : 'builder', slice }
}

/** The copy its agent works in, while there is one. */
export function chatCopy(run: Pick<SliceRun, 'slices' | 'folders'>, who: string): Folder | undefined {
  const seat = chatSeat(run, who)
  const place = 'slice' in seat ? seat.slice?.id : who
  return place !== undefined && Object.hasOwn(run.folders, place) ? run.folders[place] : undefined
}

/** Why nobody writes in a chat of a run: what never changes any more comes first. Null: the person can. */
export type ChatClosed = 'runOver' | 'sliceOver' | 'reviewer' | 'environment'

/** `held`: the coordinator in its environment drives the run. */
export function chatClosed(run: SliceRun, who: string, held: boolean): ChatClosed | null {
  if (run.archived) return 'runOver'
  const seat = chatSeat(run, who)
  if ('slice' in seat && (!seat.slice || isSettled(seat.slice))) return 'sliceOver'
  if (seat.role === 'reviewer' || seat.role === 'last') return 'reviewer'
  return held ? 'environment' : null
}
