import type { Attachment } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { GOAL_MAX } from '~/utils/orchestration'
import type { SteerAction, TeamRun } from '@/remote/teams'

/** A new goal being written for a run (the desktop's `OrchestratorGoal.vue`). Pure: what it says and saves, without a screen. */

type Goal = Pick<Orchestration, 'goal' | 'goalAttachments'>

/** The goal as it stands, to compare with later. */
const seen = (run: Goal): Goal => ({ goal: run.goal, goalAttachments: run.goalAttachments })

export interface GoalDraft {
  text: string
  files: Attachment[]
  /** The goal it replaces, as the person last saw it: another one now means that somebody changed it meanwhile. */
  from: Goal
}

const ids = (files: readonly Attachment[] | undefined) => (files ?? []).map(f => f.id).join()
/** The goal as it stands, to tell one from another. */
export const goalMark = (run: Goal) => JSON.stringify([run.goal.trim(), ids(run.goalAttachments)])

export const goalDraft = (run: Goal): GoalDraft => ({ text: run.goal, files: [...(run.goalAttachments ?? [])], from: seen(run) })
/** The person has the goal as it is now before them. */
export const lookedAt = (run: Goal, draft: GoalDraft): GoalDraft => ({ ...draft, from: seen(run) })

/** Nothing of the person's is in it. */
export const pristine = (draft: GoalDraft) => goalMark({ goal: draft.text, goalAttachments: draft.files }) === goalMark(draft.from)

export type GoalProblem = 'empty' | 'long' | 'same' | 'stale'

/** What keeps a new goal from being saved. `stale` comes last: the text is fine, but the person has not seen the goal it replaces. */
export function goalProblem(run: Goal, draft: GoalDraft): GoalProblem | null {
  const text = draft.text.trim()
  if (!text) return 'empty'
  if (text.length > GOAL_MAX) return 'long'
  if (goalMark({ goal: text, goalAttachments: draft.files }) === goalMark(run)) return 'same'
  return goalMark(draft.from) === goalMark(run) ? null : 'stale'
}

/** The save: the same message the desktop sends (`sendMessage` with `goal`). */
export const goalAction = (team: TeamRun, draft: GoalDraft): SteerAction =>
  ({ kind: 'steer', team, goal: true, text: draft.text, payload: { kind: 'message', attachments: draft.files } })
