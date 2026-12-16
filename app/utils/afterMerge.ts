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
