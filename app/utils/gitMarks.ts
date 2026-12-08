/**
 * Stage, unstage and discard as the Changes view expects them to come out, shown before git (or Unity VCS,
 * or Lore) has answered: a click moves its row at once, and the next status read puts right whatever
 * this guessed wrong. Plain functions, testable in Node.
 */
import type { GitFile, GitStatus } from '~/types/ipc'

export type MarkKind = 'stage' | 'unstage' | 'discard'

/** One click's worth of work: these files (paths), or every one when the list is empty. */
export interface Mark {
  kind: MarkKind
  files: string[]
}

/**
 * What staged files were before they were staged, by path: what unstaging them gives back. Unity VCS
 * shows a new file staged as `A` whether it was private (`?`) or added, so the letter alone can't say.
 */
export type StagedFrom = Map<string, string>

/** The letter a file's change gets on the staged side. */
const stagedLetter = (f: GitFile) => f.index ?? (f.conflicted ? 'M' : f.worktree === '?' ? 'A' : f.worktree ?? 'M')

/** `status` as it will read once `mark` is done. Never changes `status`; may note staged files in `from`. */
export function expectMark(status: GitStatus, mark: Mark, from?: StagedFrom): GitStatus {
  if (!status.isRepo) return status
  const all = mark.files.length === 0
  const named = new Set(mark.files)
  const hit = (f: GitFile) => all || named.has(f.path)
  const git = status.vcs === 'git'
  const files: GitFile[] = []
  const present = new Set(status.files.map(f => f.path))
  let changed = false

  for (const f of status.files) {
    if (!hit(f)) { files.push(f); continue }
    if (mark.kind === 'stage') {
      if (!f.worktree && !f.conflicted) { files.push(f); continue }
      changed = true
      // Added, then deleted before it was staged: nothing is left to commit.
      if (f.index === 'A' && f.worktree === 'D') continue
      if (!f.index && f.worktree && from) from.set(f.path, f.worktree)
      files.push({ ...f, index: stagedLetter(f), worktree: null, conflicted: false })
    } else if (mark.kind === 'unstage') {
      if (!f.index || f.conflicted) { files.push(f); continue }
      changed = true
      // Kept: a read that began before git unstaged it applies this again (the store forgets it later).
      const was = from?.get(f.path)
      if (git && (f.index === 'R' || f.index === 'C') && f.origPath) {
        // Git splits a rename back into the new path, untracked, and (for a rename) the old one, deleted.
        files.push({ ...f, origPath: null, index: null, worktree: '?' })
        if (f.index === 'R' && !present.has(f.origPath)) {
          present.add(f.origPath)
          files.push({ path: f.origPath, origPath: null, index: null, worktree: 'D', conflicted: false })
        }
        continue
      }
      const worktree = f.worktree ?? was ?? (f.index === 'A' && status.vcs !== 'plastic' ? '?' : f.index)
      files.push({ ...f, index: null, worktree: f.index === 'A' && f.worktree && git ? '?' : worktree })
    } else {
      if (f.conflicted) { files.push(f); continue }
      if (all) {
        // Discard all takes the unstaged side only; what is staged stays.
        if (!f.worktree) { files.push(f); continue }
        changed = true
        if (f.index && f.worktree !== '?') files.push({ ...f, worktree: null })
        continue
      }
      changed = true
      // Git puts back what is staged when the file has unstaged changes; the others throw the file's change away whole.
      if (git && f.index && f.worktree && f.worktree !== '?') files.push({ ...f, worktree: null })
    }
  }
  return changed ? { ...status, files } : status
}

/** `status` with these marks applied in order. */
export function expectMarks(status: GitStatus, marks: readonly Mark[], from?: StagedFrom): GitStatus {
  return marks.reduce((s, m) => expectMark(s, m, from), status)
}
