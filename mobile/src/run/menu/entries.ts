import { canMessage } from '~/utils/orchestration'
import { phaseOpen, planWaits } from '~/utils/runNotes'
import { drivenThere } from '@/remote/teams'
import type { RunData } from '../data'

/** What a run's menu offers, in the desktop's order (the menu of `OrchestratorRun.vue`). Pure: the words are the menu's. */

export type EntryId = 'goal' | 'readGoal' | 'team' | 'settings' | 'name' | 'issue' | 'unfold' | 'fold' | 'new' | 'earlier' | 'stop' | 'archive'
export interface Entry {
  id: EntryId
  /** Why it cannot be pressed now, or what pressing it also does. */
  hint?: 'pauseToChange' | 'pauseFirst' | 'shelves'
  disabled?: true
}

/** Its settings and its members may be changed: it rests short of its end, and this phone may write it. */
export const mayEdit = ({ run, mine }: Pick<RunData, 'run' | 'mine'>) => mine && (run.status === 'paused' || run.status === 'failed')

/** A run that is only looked at keeps what reads. `others`: the project has more runs than this one. */
export function menuEntries(data: Pick<RunData, 'run' | 'steps' | 'mine' | 'team'>, folds: Record<string, boolean>, others: boolean): Entry[][] {
  const { run, mine, steps, team } = data
  const running = run.status === 'running'
  const planning = planWaits(run)
  const phases = steps.phases.filter(p => p.layers.length)
  const open = phases.filter(p => phaseOpen(p, folds, planning)).length
  const groups: (Entry | false)[][] = [
    [
      { id: mine && canMessage(run) ? 'goal' : 'readGoal' },
      { id: 'team' },
      mayEdit(data) ? { id: 'settings' } : mine && running && { id: 'settings', hint: 'pauseToChange', disabled: true },
      mine && (running ? { id: 'name', hint: 'pauseFirst', disabled: true } : { id: 'name' }),
      !!run.tracker?.issue && { id: 'issue' },
    ],
    [open < phases.length && { id: 'unfold' }, open > 0 && { id: 'fold' }],
    [
      // The project shows one run: this one goes to the earlier ones first. One this phone may not write only when it is over.
      mine ? !running && { id: 'new', hint: 'shelves' } : (!!run.archived || run.status === 'done') && { id: 'new' },
      others && { id: 'earlier' },
    ],
    [mine && (drivenThere(team) ? { id: 'stop' } : !running && { id: 'archive' })],
  ]
  return groups.map(g => g.filter((e): e is Entry => !!e)).filter(g => g.length)
}
