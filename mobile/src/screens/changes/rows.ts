import type { ChangeKind, ChangeRowFile } from '@/chat/ChangeRow'
import type { GitFile } from '@/remote/git'
import type { Changes } from '@/remote/gitBatch/changes'
import { filterChanges } from '~/utils/changeFilter'

/** One side of a changed file: a file staged and changed again since is a row in both sections. */
export interface Row extends ChangeRowFile {
  side: 'staged' | 'changes'
}

const KIND: Record<string, ChangeKind> = { '?': 'untracked', A: 'added', D: 'deleted', R: 'renamed', C: 'copied' }

function row(f: GitFile, side: Row['side'], c: Changes): Row {
  const code = side === 'staged' ? f.index : f.worktree
  const kind = f.conflicted ? 'conflicted' : KIND[code ?? ''] ?? 'modified'
  const size = f.conflicted || kind === 'untracked' ? undefined : (side === 'staged' ? c.staged : c.unstaged).get(f.path)
  return {
    path: f.path, from: f.origPath && (kind === 'renamed' || kind === 'copied') ? f.origPath : undefined, kind, side,
    partly: !!f.index && !!f.worktree && !f.conflicted,
    additions: size?.additions ?? null, deletions: size?.deletions ?? null,
  }
}

/**
 * The sections, and whether `query` hides a file the next commit takes (the desktop's `filterChanges`). Files in conflict
 * have one of their own on top, as they lead the desktop's list: a merge can stage hundreds of others. New files come last.
 */
export function sections(c: Changes, query = ''): { conflicts: Row[]; staged: Row[]; changes: Row[]; hiddenCommitFiles: boolean; all: { staged: GitFile[]; changes: GitFile[] } } {
  const staged = c.files.filter(f => f.index && !f.conflicted)
  const changes = c.files.filter(f => f.worktree || f.conflicted).sort((a, b) => Number(a.worktree === '?') - Number(b.worktree === '?'))
  const shown = filterChanges(staged, changes, query)
  return {
    staged: shown.staged.map(f => row(f, 'staged', c)),
    conflicts: shown.changes.filter(f => f.conflicted).map(f => row(f, 'changes', c)),
    changes: shown.changes.filter(f => !f.conflicted).map(f => row(f, 'changes', c)),
    hiddenCommitFiles: shown.hiddenCommitFiles,
    all: { staged, changes },
  }
}

/** A folder with a repository of its own: git reports it as one path, and Mango never deletes it. */
export const isNested = (path: string) => path.endsWith('/')
/** What "Discard all" throws away: everything not staged, but no conflict and no nested repository. */
export const discardable = (files: readonly GitFile[]) => files.filter(f => f.worktree && !f.conflicted && !isNested(f.path))
