import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { useGit } from '~/stores/git'
import { call } from '~/composables/useBackend'
import { toast } from '~/plugin-host/uiState'
import { openChatsByWorktree, worktreesJustDone } from '~/utils/worktreeState'
import { worktreeName } from '~/utils/worktrees'
import { vcsTerms } from '~/utils/vcs'
import { t } from '~/i18n'
import { afterWorktreeMerged } from '~/composables/mergedWorktree'
import { reportWorktreeRemovalError } from '~/composables/useWorktrees'

/**
 * The end of a worktree: when the last open chat working in one is settled, archived or deleted, and the
 * worktree is merged into its base with nothing uncommitted, offer (once) to remove it, right there. Nothing
 * is removed unless the user says so, and unmerged ones are left alone (the Worktrees popup shows them).
 * Settings > Version control > After merging > "Remove the merged worktree" governs it: Never offers nothing,
 * Always removes a merged, clean, idle worktree as soon as its state is read merged (the popup opening, a
 * refresh, after git actions), saying so. Mount it once, where the workspace is (the tool stripe).
 */
export function useWorktreeEnd() {
  const threads = useThreads()
  const ws = useWorkspace()
  const git = useGit()
  /** Asked about already while the app runs: never twice. */
  const offered = new Set<string>()

  const open = computed(() => openChatsByWorktree(threads.threads))
  watch(open, (now, before) => {
    if (!before) return
    for (const { folder, project } of worktreesJustDone(before, now)) void offer(project, folder)
  })

  /* Always: whenever states are read and one reads merged, remove it (once it is clean and idle; tried again on a later read otherwise). */
  const removing = new Set<string>()
  /** A removal that failed is not tried again by itself (its error was shown once). */
  const failed = new Set<string>()
  const mergedNow = computed(() => ws.removeMergedWorktree !== 'always'
    ? []
    : ws.openProjects.flatMap(p => (git.repo(p.path)?.worktreeStates ?? [])
      .filter(s => s.merged && !s.gone && s.changed === 0 && !s.conflicts)
      .map(s => ({ project: p.path, folder: s.path }))))
  watch(mergedNow, async (list) => {
    for (const { project, folder } of list) {
      if (removing.has(folder) || failed.has(folder) || threads.threads.some(x => x.worktree === folder && threads.isBusyChat(x.id))) continue
      removing.add(folder)
      try {
        if (await afterWorktreeMerged(project, folder, 'noticed') === 'failed') failed.add(folder)
      } finally {
        removing.delete(folder)
      }
    }
  }, { immediate: true })

  async function offer(project: string, folder: string) {
    if (offered.has(folder)) return
    // Never: nothing is offered. Always: removed rather than offered.
    if (ws.removeMergedWorktree === 'never') return
    if (threads.loading) {
      // Another chat may work there that is not read yet.
      await threads.whenLoaded()
      if ((openChatsByWorktree(threads.threads).get(folder)?.open ?? 0) > 0) return
    }
    if (ws.removeMergedWorktree === 'always') {
      if (!removing.has(folder) && !failed.has(folder) && await afterWorktreeMerged(project, folder, 'noticed') === 'failed') failed.add(folder)
      return
    }
    // Only git knows whether a worktree is merged; a project not open here is not asked about.
    const p = ws.openProjects.find(x => x.path === project)
    if (!p?.isGit || !vcsTerms(p.vcs).remotes) return
    const w = git.worktrees(project).find(x => x.path === folder)
    if (!w || w.prunable || w.locked) return
    let state
    try {
      [state] = await call('git_worktree_states', { path: project, worktrees: [{ path: folder, branch: w.branch, base: ws.worktreeBases[folder] ?? null }] })
    } catch {
      return
    }
    if (!state || state.gone || !state.merged || state.changed !== 0 || state.conflicts) return
    // A chat may have opened there again meanwhile.
    if ((openChatsByWorktree(threads.threads).get(folder)?.open ?? 0) > 0 || threads.threads.some(x => x.worktree === folder && threads.isBusyChat(x.id))) return
    offered.add(folder)
    const name = w.branch ?? worktreeName(folder)
    toast({
      title: t('worktrees.end.title', { name }),
      body: t('worktrees.end.body', { base: state.base ?? '' }),
      kind: 'info',
      timeout: 15000,
      action: {
        label: t('worktrees.end.action'),
        run: async () => {
          try {
            await threads.removeWorktreeAt(project, folder, false)
            toast({ title: t('worktrees.end.removed', { name }), kind: 'success', timeout: 3000 })
          } catch (e) {
            reportWorktreeRemovalError(project, w, e)
          }
        },
      },
    })
  }
}
