import type { RemoteBackend } from '@/remote/types'
import { checkoutBranch, checkoutCommit, checkoutRemote, createBranch } from '@/remote/gitBatch/branches'
import { readCommit, readGraph } from '@/remote/gitBatch/graph'
import type { GitCommitDetail } from '~/types/ipc'
import { t } from '@/i18n'
import { folderBusy } from '@/state/folderBusy'
import type { BranchTarget, MarkedCommit, Place } from './menu'

/** What History does to a folder: the actions of the desktop's `stores/gitLog.ts`. */

type Git = Pick<RemoteBackend, 'gitBatch'>

const listeners = new Set<(path: string) => void>()

/** Called with a folder after an action here may have moved its branches or HEAD: the list and a commit's page read their marks again. */
export function onHistoryChanged(listener: (path: string) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Nothing changes a folder while a chat works in it. What git refuses rejects in its own words. */
async function changing<T>(path: string, run: () => Promise<T>): Promise<T> {
  if (folderBusy(path)) throw new Error(t('m.git.folderBusy'))
  try {
    return await run()
  } finally {
    // A failure may have changed something too: the connection can go after git was done.
    for (const tell of [...listeners]) tell(path)
  }
}

/** Resolves with the local branch that is checked out now. */
export const goToBranch = (git: Git, path: string, { name, remote }: BranchTarget): Promise<string> =>
  changing(path, async () => {
    if (remote) return checkoutRemote(git, path, name)
    await checkoutBranch(git, path, name)
    return name
  })

export const goToCommit = (git: Git, path: string, commit: Pick<MarkedCommit, 'hash'>): Promise<void> =>
  changing(path, () => checkoutCommit(git, path, commit.hash))

export const branchAt = (git: Git, path: string, name: string, commit: Pick<MarkedCommit, 'hash'>, checkout: boolean): Promise<void> =>
  changing(path, () => createBranch(git, path, name, commit.hash, checkout))

/** A commit's page: the commit, and where the folder is, which decides what its menu offers. */
export async function readCommitPage(git: Git, path: string, hash: string): Promise<{ detail: GitCommitDetail; at: Place }> {
  const [detail, graph] = await Promise.allSettled([readCommit(git, path, hash), readGraph(git, path, { refs: [hash], limit: 1 })])
  // The commit's own error says more.
  if (detail.status === 'rejected') throw detail.reason
  if (graph.status === 'rejected') throw graph.reason
  return { detail: detail.value, at: { head: graph.value.head, branch: graph.value.branch } }
}
