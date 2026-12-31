import { create } from 'zustand'
import type { SliceRun } from '~/types/slices'
import { createHeld } from '~/utils/sliceHeld'
import { backend } from '@/remote'
import { SLICE_REFUSED, type AllRuns, type SliceAction, type SliceTeam } from '@/remote/slices'
import type { EnvRemote } from '@/remote/types'
import { useSliceRuns } from '@/state/sliceRuns'
import { useTeamRuns } from '@/state/teamRuns'

/**
 * Reading runs and doing something to one. What the person does to a run its coordinator has shows at once and stays until
 * the coordinator's copy has it, or does not (`~/utils/sliceHeld`, as on the desktop).
 */

const held = createHeld()
/** Rises with everything this phone does: a look that began before it does not know of it. */
let writes = 0

/** What was asked of a run and its copy does not show yet. `since`: the stretch of work it was asked in. */
export type Asked = { what: 'starting' | 'pausing' | 'stopping'; since: number }
export const useAsked = create<Record<string, Asked | undefined>>(() => ({}))
const ask = (id: string, asked: Asked | undefined) => useAsked.setState({ [id]: asked })

/** Said until the copy shows it: a pause lets the agents finish what they are writing. */
export const busyOf = (run: SliceRun, asked: Asked | undefined): Asked['what'] | undefined =>
  asked && (asked.what === 'starting' || ((run.status === 'running' || run.status === 'waiting') && asked.since === (run.runningSince ?? 0))) ? asked.what : undefined

/** What is shown for a copy that was read: with what is still on its way to its coordinator. */
function shown(team: SliceTeam, now: number): SliceTeam {
  if (!team.held) {
    held.release(team.run.id)
    return team
  }
  return { ...team, run: held.take(team.run, now) }
}

/** The runs of a project or of a whole environment, both kinds, kept for every screen that shows them. */
export async function readRuns(where: string | EnvRemote): Promise<AllRuns> {
  const began = writes
  const all = await backend.allRuns(where)
  useTeamRuns.getState().save(all.teams)
  if (writes === began) {
    const known = useSliceRuns.getState().runs
    const now = Date.now()
    // An older copy is dropped before it can take off what stands on top of the newer one.
    const list = all.slices.map(t => ((known[t.run.id]?.rev ?? 0) > t.rev ? known[t.run.id]! : shown(t, now)))
    useSliceRuns.getState().take(typeof where === 'string' ? where : `env://${where.hostId}/${where.instance}/`, list)
  }
  return all
}

/** Something the person does to a run. Rejects with a sentence for them; nothing was done then. */
export async function doSlices(path: string, asked: SliceAction): Promise<void> {
  // A run its coordinator has is not resumed: that one waits there for the word to try again.
  const action: SliceAction = asked.kind === 'resume' && asked.team.held ? { kind: 'act', team: asked.team, action: { kind: 'now' } } : asked
  const { put } = useSliceRuns.getState()
  const { run } = action.kind === 'start' ? action : action.team
  const { id } = run
  const now = Date.now()
  writes++
  let top: number | null = null
  const show = (copy: SliceRun | undefined) => {
    const team = useSliceRuns.getState().runs[id]
    if (copy && team) put({ ...team, run: copy })
  }
  if (action.kind === 'act' && action.team.held) {
    if (!held.copy(id)) held.take(run, now)
    const on = held.add(id, action.action, now)
    if (!on) throw new Error(SLICE_REFUSED.moved)
    top = on.key
    show(on.shown)
  }
  if (action.kind === 'start' || action.kind === 'resume') ask(id, { what: 'starting', since: 0 })
  if (action.kind === 'pause' || action.kind === 'stop') ask(id, { what: action.kind === 'pause' ? 'pausing' : 'stopping', since: run.runningSince ?? 0 })
  try {
    const team = await backend.sliceAction(path, action)
    if (team) {
      // Nobody had it any more, so it is in the record itself.
      if (top !== null) held.drop(id, top)
      put(shown(team, Date.now()))
    } else if (top !== null) show(held.sent(id, top, Date.now()))
    if (action.kind === 'start' || action.kind === 'resume') ask(id, undefined)
  } catch (e) {
    if (top !== null) show(held.drop(id, top))
    if (action.kind !== 'act') ask(id, undefined)
    throw e
  } finally {
    writes++
  }
}

/** How often a coordinator that was told to end is looked for, a second apart. */
const LEAVES = 15

/**
 * The run goes to the earlier ones. One that waits for the person is still its coordinator's, which ends first: nobody else
 * may write the record until then.
 */
export async function putAway(path: string, id: string): Promise<void> {
  const now = () => useSliceRuns.getState().runs[id]
  const team = now()
  if (!team) return
  if (team.held && team.run.status === 'waiting') await doSlices(path, { kind: 'stop', team })
  for (let i = 0; i < LEAVES && now()?.held; i++) {
    if (i) await new Promise(done => setTimeout(done, 1000))
    await readRuns(path).catch(() => {})
  }
  const last = now()
  // Another device was faster.
  if (!last || last.run.archived) return
  if (last.held) throw new Error(SLICE_REFUSED.stays)
  await doSlices(path, { kind: 'archive', team: last, away: true })
}

/** The finished runs of a project make room for a new one, when they can be written now. */
export function putFinishedAway(path: string, except = ''): void {
  for (const team of Object.values(useSliceRuns.getState().runs)) {
    const { run } = team
    if (run.projectPath === path && run.id !== except && run.status === 'done' && !run.archived && !team.held) void doSlices(path, { kind: 'archive', team, away: true }).catch(() => {})
  }
}
