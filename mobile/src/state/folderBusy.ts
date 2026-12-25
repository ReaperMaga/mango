import { isBusy, useThreads } from '@/state/threads'

/**
 * Whether a chat is at work in a project's or worktree's folder, here or on another computer. Nothing that
 * changes the folder (a checkout, a merge, a discard, removing the worktree) starts then.
 */
export function folderBusy(path: string): boolean {
  const { threads, elsewhere } = useThreads.getState()
  return Object.values(threads).some(t => (t.worktree ?? t.projectPath) === path && (!!elsewhere[t.id] || isBusy(t)))
}
