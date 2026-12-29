import type { Changes } from '@/remote/gitBatch/changes'

/**
 * The branch to check out before the pull request of a run can be made: Changes is about the one that is checked out.
 * Null: that is the run's, or `known` does not say (no repository, not read), and Changes says why.
 */
export function branchToSwitchTo(known: Pick<Changes, 'branch'> | null | undefined, target: string | undefined): string | null {
  return known && target && known.branch !== target ? target : null
}
