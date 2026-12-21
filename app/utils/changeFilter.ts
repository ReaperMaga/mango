import type { GitFile } from '../types/ipc.ts'

/** Only the list is filtered. A commit still uses the whole index, or the whole
 * working tree if nothing is staged. Flag any such files the filter hides. */
export function filterChanges(staged: GitFile[], changes: GitFile[], query: string) {
  const part = query.trim().replaceAll('\\', '/').toLowerCase()
  const matching = (files: GitFile[]) => part
    ? files.filter(f => f.path.replaceAll('\\', '/').toLowerCase().includes(part))
    : files
  const index = matching(staged)
  const worktree = matching(changes)
  return {
    staged: index,
    changes: worktree,
    hiddenCommitFiles: staged.length ? index.length < staged.length : worktree.length < changes.length,
  }
}
