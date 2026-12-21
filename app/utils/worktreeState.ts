import type { GitWorktree, GitWorktreeState } from '~/types/ipc'

/** Git may have unregistered the folder already. Only its explicit cleanup marker
 * allows a retry against the backend's saved folder identity. */
export function worktreeRemovalError(e: unknown) {
  const reason = (e instanceof Error ? e.message : String(e)).trim()
  const prefix = 'WORKTREE_CLEANUP: '
  const cleanup = reason.startsWith(prefix)
  const error = cleanup ? reason.slice(prefix.length) : reason
  const force = !cleanup && /has (?:uncommitted|pending) changes|contains modified or untracked files/i.test(reason)
  return { error, cleanup, force }
}

/**
 * The Worktrees popup's judgements about a working tree, from what git says about it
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

/** What `openChatsByWorktree` reads of a chat. */
export interface ChatInTree { projectPath: string; worktree?: string | null; parentId?: string | null; archived?: boolean; status: string }

/**
 * For each worktree folder a top-level chat works in, how many of its chats are still open (not settled
 * and not archived), with the project it belongs to.
 */
export function openChatsByWorktree(chats: readonly ChatInTree[]): Map<string, { project: string; open: number }> {
  const out = new Map<string, { project: string; open: number }>()
  for (const c of chats) {
    if (!c.worktree || c.parentId) continue
    const entry = out.get(c.worktree) ?? { project: c.projectPath, open: 0 }
    if (!c.archived && c.status !== 'done') entry.open++
    out.set(c.worktree, entry)
  }
  return out
}

/**
 * The worktrees whose last open chat was just settled, archived or deleted: open chats before, none now
 * (a folder no chat works in any more counts as none).
 */
export function worktreesJustDone(before: ReadonlyMap<string, { project: string; open: number }>, now: ReadonlyMap<string, { project: string; open: number }>): Array<{ folder: string; project: string }> {
  const out: Array<{ folder: string; project: string }> = []
  for (const [folder, was] of before) {
    if (was.open > 0 && (now.get(folder)?.open ?? 0) === 0) out.push({ folder, project: now.get(folder)?.project ?? was.project })
  }
  return out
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

/**
 * The env files copied into a chat's worktree when Mango made it (`Thread.worktreeEnv`), as saved: names only,
 * anything else dropped; nothing worth saying is undefined.
 */
export function normalizeWorktreeEnv(v: unknown): { copied: string[]; notCopied?: string[]; unread?: true } | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const names = (x: unknown) => (Array.isArray(x) ? x.filter((n): n is string => typeof n === 'string' && !!n) : [])
  const copied = names(o.copied)
  const notCopied = names(o.notCopied)
  const unread = o.unread === true
  if (!copied.length && !notCopied.length && !unread) return undefined
  return { copied, ...(notCopied.length ? { notCopied } : {}), ...(unread ? { unread: true as const } : {}) }
}
