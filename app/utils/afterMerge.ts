/**
 * What Mango does to the local checkout after a pull request or merge request merges on its forge:
 * switch to the base branch and pull it, and delete the local head branch when asked or when the
 * repository's own "delete head branches" setting says so. Plain functions, testable in Node.
 */

/** Whether the local head branch is deleted after a merge: follow the repository, always or never. */
export type DeleteMergedBranch = 'follow' | 'always' | 'never'

/** A stored value as one of the choices; anything unknown follows the repository. */
export function deleteMergedBranchOf(v: unknown): DeleteMergedBranch {
  return v === 'always' || v === 'never' ? v : 'follow'
}

/** Whether the local head branch should be deleted after a merge. */
export function deletesMergedBranch(pref: DeleteMergedBranch, repositoryDeletes: boolean): boolean {
  return pref === 'always' || (pref === 'follow' && repositoryDeletes)
}

/** Whether a linked worktree whose work is merged is removed: ask first, always, or never. */
export type RemoveMergedWorktree = 'ask' | 'always' | 'never'

/** A stored value as one of the choices; anything unknown asks first (what older builds did). */
export function removeMergedWorktreeOf(v: unknown): RemoveMergedWorktree {
  return v === 'always' || v === 'never' ? v : 'ask'
}

/**
 * How Mango learned a worktree's work is merged: its pull request (merge request) merged through Mango,
 * "Merge into <base>" run in Mango, or its state read later saying so (merged on the site, then pulled).
 */
export type MergeSeen = 'pull-request' | 'merged-here' | 'noticed'

/** What is true of the worktree right now, as far as removing it goes. */
export interface MergedWorktreeFacts {
  /** A linked worktree of the project (not the main folder, not the project folder itself). */
  linked: boolean
  /** Its folder is there. */
  present: boolean
  locked: boolean
  /** Files with uncommitted changes; null when unknown (which counts as not clean). */
  changed: number | null
  conflicts: number
  /** A chat runs there, waits on an approval, or waits for its worktree. */
  busy: boolean
  /**
   * Its work is in the base: for a pull request, its branch still at the commit that was merged (a squash
   * or rebase merge never makes it an ancestor of the base); otherwise its state reads merged.
   */
  merged: boolean
}

/** Why a merged worktree stays, when it does. */
export type KeptBecause = 'not-linked' | 'gone' | 'locked' | 'dirty' | 'conflicts' | 'busy' | 'not-merged'

export type MergedWorktreeStep =
  | { action: 'remove' }
  | { action: 'offer' }
  | { action: 'keep'; because: KeptBecause }
  | { action: 'nothing' }

/** The first reason a worktree must stay, or null when removing it is safe. */
export function keptBecause(f: MergedWorktreeFacts): KeptBecause | null {
  if (!f.linked) return 'not-linked'
  if (!f.present) return 'gone'
  if (f.locked) return 'locked'
  if (f.conflicts > 0) return 'conflicts'
  if (f.changed !== 0) return 'dirty'
  if (f.busy) return 'busy'
  if (!f.merged) return 'not-merged'
  return null
}

/**
 * What to do with a worktree whose work was just seen merged. `never` does nothing. A worktree that is not
 * safe to remove stays; for a merge Mango just did (`pull-request`, `merged-here`) that is said, for one
 * noticed later it is not. `always` removes it; `ask` offers it at the moment of a merge Mango did, while one
 * noticed later is offered elsewhere (once its last chat is done), so nothing more happens here.
 */
export function mergedWorktreeStep(pref: RemoveMergedWorktree, seen: MergeSeen, facts: MergedWorktreeFacts): MergedWorktreeStep {
  if (pref === 'never') return { action: 'nothing' }
  const because = keptBecause(facts)
  if (because) return seen === 'noticed' ? { action: 'nothing' } : { action: 'keep', because }
  if (pref === 'always') return { action: 'remove' }
  return seen === 'noticed' ? { action: 'nothing' } : { action: 'offer' }
}

/** A worktree's short head (`git worktree list`) is the commit a pull request merged (`headSha`, full). */
export function atMergedCommit(head: string | null | undefined, headSha: string | null | undefined): boolean {
  const h = (head ?? '').trim().toLowerCase()
  const full = (headSha ?? '').trim().toLowerCase()
  return h.length >= 7 && full.length >= h.length && full.startsWith(h)
}
