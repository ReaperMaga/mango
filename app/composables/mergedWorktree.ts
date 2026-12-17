import type { GitWorktree } from '~/types/ipc'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { call } from '~/composables/useBackend'
import { sameFolder } from '~/composables/useWorktrees'
import { toast } from '~/plugin-host/uiState'
import { atMergedCommit, mergedWorktreeStep, type MergeSeen } from '~/utils/afterMerge'
import { worktreeName } from '~/utils/worktrees'
import { vcsTerms } from '~/utils/vcs'
import { t } from '~/i18n'

/**
 * Settings > Version control > After merging > "Remove the merged worktree": the one place that decides and
 * acts when Mango learns a linked worktree's work is merged. Called from a pull request (merge request) merged
 * through Mango (`LinksVerdict`), from "Merge into <base>" (`useWorktrees().merge`), and from worktree states
 * read later (`useWorktreeEnd`). The decision itself is `mergedWorktreeStep` (utils/afterMerge.ts, tested);
 * this reads what it needs from git, then removes, offers or says why the worktree stays. Removal never
 * forces (`git_worktree_remove` refuses a dirty folder again), never deletes the branch, and moves the chats
 * that worked there back to the project folder (`threads.removeWorktreeAt`). Git only.
 */

export type MergedWorktreeOutcome = 'removed' | 'offered' | 'kept' | 'nothing' | 'failed'

/** The linked worktree of `project` that has `branch` checked out, read now (null when none). */
export async function worktreeOn(project: string, branch: string | null | undefined): Promise<GitWorktree | null> {
  if (!branch) return null
  const list = await call('git_worktrees', { path: project }).catch(() => [] as GitWorktree[])
  return list.find(w => !w.isMain && !w.isCurrent && w.branch === branch) ?? null
}

/**
 * The worktree at `folder` of `project` was seen merged (`seen`). `headSha`: for a pull request, the commit
 * that was merged (its branch must still be there). `then` runs once the worktree is gone, whether now
 * (`always`) or when the offer is taken (`ask`): the pull request's follow-up that deletes the branch.
 */
export function afterWorktreeMerged(
  project: string,
  folder: string,
  seen: MergeSeen,
  opts: { base?: string | null; headSha?: string | null; then?: () => unknown } = {},
): Promise<MergedWorktreeOutcome> {
  // A merge done here also reads states merged right after (case 3): one decision per worktree at a time.
  const key = folder.replace(/\\/g, '/').replace(/\/+$/, '')
  const running = inFlight.get(key)
  if (running) return running.then(() => 'nothing')
  const work = decide(project, folder, seen, opts).finally(() => inFlight.delete(key))
  inFlight.set(key, work)
  return work
}
const inFlight = new Map<string, Promise<MergedWorktreeOutcome>>()

async function decide(
  project: string,
  folder: string,
  seen: MergeSeen,
  opts: { base?: string | null; headSha?: string | null; then?: () => unknown },
): Promise<MergedWorktreeOutcome> {
  const ws = useWorkspace()
  const threads = useThreads()
  const pref = ws.removeMergedWorktree
  if (pref === 'never') return 'nothing'
  // Git only: Unity VCS workspaces and Lore are left alone.
  const p = ws.openProjects.find(x => x.path === project)
  if (!p?.isGit || !vcsTerms(p.vcs).remotes) return 'nothing'

  const list = await call('git_worktrees', { path: project }).catch(() => [] as GitWorktree[])
  const w = list.find(x => sameFolder(x.path, folder)) ?? null
  // Already gone (removed meanwhile, here or elsewhere): nothing to decide or say.
  if (!w) return 'nothing'
  const base = ws.worktreeBases[folder] ?? opts.base ?? null
  const state = w
    ? (await call('git_worktree_states', { path: project, worktrees: [{ path: w.path, branch: w.branch, base }] }).catch(() => []))[0] ?? null
    : null
  const step = mergedWorktreeStep(pref, seen, {
    linked: !!w && !w.isMain && !w.isCurrent && !sameFolder(w.path, project),
    present: !!w && !w.prunable && !state?.gone,
    locked: !!w?.locked,
    changed: state?.changed ?? null,
    conflicts: state?.conflicts ?? 0,
    busy: threads.threads.some(x => sameFolder(x.worktree, folder) && threads.isBusyChat(x.id)),
    merged: seen === 'pull-request' ? atMergedCommit(w?.head, opts.headSha) : !!state?.merged,
  })
  const name = w?.branch ?? worktreeName(folder)
  const into = state?.base ?? base ?? ''

  const remove = async (): Promise<boolean> => {
    try {
      await threads.removeWorktreeAt(project, w!.path, false)
    } catch (e) {
      toast({ title: t('worktrees.end.failed', { name }), body: e instanceof Error ? e.message : String(e), kind: 'error', timeout: 0 })
      return false
    }
    toast({ title: t('worktrees.merged.removed', { name }), body: t('worktrees.merged.removedBody', { base: into }), kind: 'success', timeout: 8000 })
    await opts.then?.()
    return true
  }

  switch (step.action) {
    case 'remove':
      return (await remove()) ? 'removed' : 'failed'
    case 'offer':
      toast({
        title: t('worktrees.merged.offer', { name, base: into }),
        body: t('worktrees.merged.offerBody'),
        kind: 'info',
        timeout: 20000,
        action: { label: t('worktrees.end.action'), run: () => { void remove() } },
      })
      return 'offered'
    case 'keep':
      toast({
        title: t('worktrees.merged.kept', { name }),
        body: t('worktrees.merged.keptBody', { base: into, why: t(`worktrees.merged.because.${step.because}`) }),
        kind: 'warning',
        timeout: 10000,
      })
      return 'kept'
    default:
      return 'nothing'
  }
}
