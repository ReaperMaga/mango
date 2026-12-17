import type { GitWorktree, GitWorktreeState } from '~/types/ipc'

/**
 * The Worktrees tool window's judgements about a working tree, from what git says about it
 * (`git_worktrees`, `git_worktree_states`): plain functions, testable in Node.
 */

/** The one word a worktree's row says about it, when any applies. Being in view is shown apart (a tick). */
export type WorktreeMark = 'gone' | 'conflicts' | 'merged' | 'locked'

/** What most needs saying first: a folder that is gone, then conflicts, then merged, then locked. */
export function markOf(w: GitWorktree, state: GitWorktreeState | null | undefined): WorktreeMark | null {
  if (w.prunable || state?.gone) return 'gone'
  if (state?.conflicts) return 'conflicts'
  if (state?.merged) return 'merged'
  if (w.locked) return 'locked'
  return null
}

/**
 * Finished: a linked worktree whose branch is merged into its base, with nothing uncommitted, not
 * locked (Claude Code locks the ones it works in) and no chat working in it. What "Clean up
 * finished…" offers to remove; removing one loses nothing, its branch stays.
 */
export function isFinished(w: GitWorktree, state: GitWorktreeState | null | undefined, working: boolean): boolean {
  return !w.isMain && !w.isCurrent && !w.prunable && !w.locked && !working
    && !!state && !state.gone && state.merged && state.changed === 0 && state.conflicts === 0
}

/** The branch each worktree folder was made from, as kept in the prefs; anything an older or newer build wrote that isn't one is dropped. */
export function worktreeBasesOf(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Record<string, string> = {}
  for (const [folder, base] of Object.entries(v as Record<string, unknown>)) {
    if (folder && typeof base === 'string' && base.trim() && base.length < 256) out[folder] = base.trim()
  }
  return out
}
