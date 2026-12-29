import type { Orchestration } from '~/types/orchestration'
import { teamProblems } from '~/utils/orchestration'
import type { ChangeAction, TeamRun } from '@/remote/teams'

/**
 * Changes to a resting run that are not saved yet, in the order they were made: each edits the record it is given by the
 * desktop's rules (`~/utils/runDraft`). They are made again on the copy that is saved, never carried over as a whole record.
 */
export type Edit = (copy: Orchestration) => unknown

/** A changed copy of a run, or null when `change` could do nothing (it said false or null). */
function edited(run: Orchestration, change: Edit): Orchestration | null {
  const copy = JSON.parse(JSON.stringify(run)) as Orchestration
  const done = change(copy)
  return done === false || done === null ? null : copy
}

/** The run as it will be with them. */
export const withEdits = (run: Orchestration, edits: readonly Edit[]): Orchestration => edits.reduce((now, edit) => edited(now, edit) ?? now, run)

const said = (o: Orchestration) => JSON.stringify({ ...o, updatedAt: 0 })
/** They come to something: switching a thing on and off again does not. */
export const changes = (run: Orchestration, edits: readonly Edit[]) => edits.length > 0 && said(withEdits(run, edits)) !== said(run)

/** The save. An edit the run no longer takes refuses all of them. */
export const editAction = (team: TeamRun, edits: readonly Edit[]): ChangeAction => ({
  kind: 'change',
  team,
  change: copy => edits.every((edit) => {
    const done = edit(copy)
    return done !== false && done !== null
  }),
})

/** They would leave the team with a problem it does not have now (a reviewer without a name, two of one name). */
export function breaksTeam(run: Orchestration, next: Orchestration): boolean {
  const had = new Set(teamProblems(run).map(p => p.code + (p.persona ?? '')))
  return teamProblems(next).some(p => !had.has(p.code + (p.persona ?? '')))
}
