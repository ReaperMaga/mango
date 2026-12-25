import { parseEnvPath } from '~/utils/envPath'
import type { Translate } from '@/i18n'
import type { RemoteBackend } from '@/remote/types'
import { deleteBranch, UnmergedError, type LocalBranch } from '@/remote/gitBatch'
import { folderBusy } from '@/state/folderBusy'
import { useThreads } from '@/state/threads'
import type { Cleared } from './rows'

type Git = Pick<RemoteBackend, 'gitBatch' | 'gitWorktreeRemove'>

/** A folder as the environment has it. */
export const dirOf = (path: string) => parseEnvPath(path)?.dir ?? path

/** Refuse while a chat works in `path`: nothing changes files under an agent. */
export function needFree(path: string, tr: Translate): void {
  if (folderBusy(path)) throw new Error(tr('m.git.folderBusy'))
}

/** The same for a worktree that is about to go. */
export function needFreeTree(folder: string, tr: Translate): void {
  if (folderBusy(folder)) throw new Error(tr('git.branches.chatWorking', { folder: dirOf(folder) }))
}

/** A worktree is gone: the chats that worked there go back to the project folder, as on the desktop. */
export function forgetWorktree(folder: string): void {
  const threads = useThreads.getState()
  const users = Object.values(threads.threads).filter(t => t.worktree === folder)
  for (const t of users) threads.edit(t.id, (d) => { d.worktree = null; delete d.worktreeEnv })
  if (users.length) threads.persist(users.map(t => t.id))
}

/** Delete a local branch, with the worktree it is checked out in. Resolves to whether one went. */
export async function removeBranch(git: Git, path: string, branch: Pick<LocalBranch, 'name' | 'worktree'>, force: boolean, tr: Translate): Promise<boolean> {
  needFree(path, tr)
  const { name, worktree } = branch
  if (worktree) needFreeTree(worktree.path, tr)
  // Only a worktree the question named goes along: git refuses the branch when it is out anywhere else.
  const gone = await deleteBranch(git, path, name, force, !!worktree)
  if (gone) forgetWorktree(gone)
  return !!gone
}

/** Delete several, one after another. One that can't go never stops the others. */
export async function clearBranches(git: Git, path: string, branches: readonly LocalBranch[], force: boolean, tr: Translate, reason: (e: unknown) => string): Promise<Cleared> {
  const out: Cleared = { deleted: [], unmerged: [], failed: [], trees: 0 }
  for (const b of branches) {
    try {
      if (await removeBranch(git, path, b, force, tr)) out.trees++
      out.deleted.push(b.name)
    } catch (e) {
      if (!force && e instanceof UnmergedError) out.unmerged.push(b.name)
      else out.failed.push({ name: b.name, why: reason(e) })
    }
  }
  return out
}
