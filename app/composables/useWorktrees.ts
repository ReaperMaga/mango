import type { GitWorktree, GitWorktreeState } from '~/types/ipc'
import type { Thread } from '~/types/chat'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useGit } from '~/stores/git'
import { useLinks } from '~/stores/links'
import { useForge } from '~/stores/forge'
import { useSlices } from '~/stores/slices'
import { call } from '~/composables/useBackend'
import { linkFromItem } from '~/utils/githubLinks'
import { siteName } from '~/utils/forge'
import { worktreeName } from '~/utils/worktrees'
import { isFinished, markOf, worktreeRemovalError } from '~/utils/worktreeState'
import { toast } from '~/plugin-host/uiState'
import { vcsTerms } from '~/utils/vcs'
import { copyText } from '~/utils/clipboard'
import { isEnvPath } from '~/utils/envPath'
import { t } from '~/i18n'
import { afterWorktreeMerged } from '~/composables/mergedWorktree'

/**
 * The active project's working trees, and everything that can be done with one: one implementation for
 * the Worktrees popup, the Changes view's worktree strip, the sidebar and the command palette, so
 * they act and speak the same way. A working tree is the project folder or a linked git worktree (for
 * Unity VCS: a chat workspace beside the project); the git-only parts (ahead/behind, merge, update, pull
 * request) simply are not offered for Unity VCS.
 */

/** Whether the active project can have worktrees (git) or chat workspaces (Unity VCS). */
export function worktreesOffered(): boolean {
  const p = useWorkspace().activeProject
  return !!p?.isGit && vcsTerms(p.vcs).worktrees
}

/** Folders compared as folders: which separator, or a trailing one, doesn't matter. */
export const sameFolder = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.replace(/\\/g, '/').replace(/\/+$/, '') === b.replace(/\\/g, '/').replace(/\/+$/, '')

/**
 * The titlebar's Worktrees popup (WorktreesPopup, beside the branch): opened from its widget,
 * `Mod+Shift+W`, the command palette and the sidebar's new-chat menu.
 */
export const worktreesPopup = reactive({ open: false })
export function toggleWorktreesPopup(force?: boolean) {
  worktreesPopup.open = force ?? !worktreesPopup.open
}

/* ---------- removing one: a single dialog (WorktreeRemoveDialog, in app.vue) for every place that offers it ---------- */

export const removal = reactive({
  /** The project whose worktree is asked about, and the worktree's folder; null while nothing is asked. */
  project: null as string | null,
  folder: null as string | null,
  branch: null as string | null,
  busy: false,
  error: '',
  /** It has uncommitted changes: the next press removes it anyway. */
  force: false,
  /** Retry only a verified partial removal, even if the same path has since been reused. */
  cleanup: false,
})

/** Ask before removing the worktree folder `folder` of `project` (its branch stays). */
export function askRemoveWorktree(project: string, folder: string, branch: string | null) {
  Object.assign(removal, { project, folder, branch, busy: false, error: '', force: false, cleanup: false })
}

/** Keep a way back to the folder even if Git no longer lists it. Clicking the
 * notification only opens the question. Force delete still needs confirmation. */
export function reportWorktreeRemovalError(project: string, w: GitWorktree, e: unknown, source: 'notification' | 'batch' = 'notification') {
  const { cleanup, error } = worktreeRemovalError(e)
  // The batch already lists failures inline. Only cleanup needs an extra action.
  if (source === 'batch' && !cleanup) return error
  const { path, branch } = w
  const body = cleanup ? t('worktrees.remove.cleanupNotice') : error
  const review = () => {
    // Toast actions dismiss the toast. Keep this one available if another dialog owns the slot.
    if (removal.folder) {
      if (removal.folder !== path) reportWorktreeRemovalError(project, w, e)
      return
    }
    askRemoveWorktree(project, path, branch)
    removal.cleanup = true
    removal.error = t('worktrees.remove.cleanupNotice')
  }
  toast({
    title: t('worktrees.end.failed', { name: branch ?? worktreeName(path) }),
    body, kind: 'error', timeout: 0,
    action: cleanup ? { label: t('worktrees.remove.reviewCleanup'), run: review } : undefined,
  })
  return body
}

/** The answer: remove it (and once more, anyway, after git said it holds uncommitted work). */
export async function confirmRemoveWorktree() {
  const { project, folder } = removal
  if (!project || !folder || removal.busy) return
  removal.busy = true
  removal.error = ''
  try {
    await useThreads().removeWorktreeAt(project, folder, removal.cleanup ? 'cleanup' : removal.force)
    removal.project = removal.folder = null
  } catch (e) {
    const { cleanup, error, force } = worktreeRemovalError(e)
    removal.error = cleanup && !removal.cleanup && !removal.force
      ? t('worktrees.remove.cleanupNotice')
      : `${error.replace(/\.$/, '')}.`
    removal.cleanup ||= cleanup
    removal.force = !removal.cleanup && force
  } finally {
    removal.busy = false
  }
}

export function closeRemoveWorktree() {
  if (!removal.busy) removal.project = removal.folder = null
}

/* ---------- the composable ---------- */

export function useWorktrees() {
  const ws = useWorkspace()
  const threads = useThreads()
  const git = useGit()
  const forge = useForge()

  const project = computed(() => ws.activeProjectPath)
  /** None for a folder without version control. */
  const supported = computed(() => !!ws.activeProject?.isGit && vcsTerms(ws.activeProject.vcs).worktrees)
  const terms = computed(() => vcsTerms(ws.activeProject?.vcs))
  /** "worktree", or "workspace" for Unity VCS. */
  const term = computed(() => terms.value.worktree)
  /** Ahead/behind, merge, update and pull requests: git only. */
  const compares = computed(() => terms.value.remotes)
  /** The copies a run of the Orchestrator works in come and go with their slices, by Mango's hand. Only one that is in view is listed. */
  const copies = computed(() => useSlices().runs.filter(r => r.projectPath === project.value)
    .flatMap(r => Object.values(r.folders).map(f => f.path)).filter(path => !threads.workdir || !sameFolder(path, threads.workdir)))
  const list = computed(() => (supported.value ? git.worktrees(project.value).filter(w => !copies.value.some(path => sameFolder(path, w.path))) : []))
  /** The other working trees: every one but the project folder's own (`isCurrent`, asked about the project). */
  const linked = computed(() => list.value.filter(w => !w.isCurrent))
  const isProject = (w: GitWorktree) => w.isCurrent

  /** Top-level chats of the project working in `w` (the project folder: those with no worktree), archived ones left out. */
  function chatsIn(w: GitWorktree): Thread[] {
    const path = project.value
    return path ? threads.forProject(path).filter(c => (isProject(w) ? !c.worktree && !c.awaitingWorktree : c.worktree === w.path)) : []
  }
  /** A chat is running (or waiting to) in `w`: it can't be removed then. */
  const working = (w: GitWorktree) => threads.threads.some(x => x.worktree === w.path && threads.isBusyChat(x.id))

  /** What git said about `w`, once read: the Worktrees popup's states, or the Changes view's own for the folder in view. */
  function stateOf(w: GitWorktree): GitWorktreeState | null {
    return git.repo(w.path)?.vsBase ?? git.repo(project.value)?.worktreeStates?.find(s => s.path === w.path) ?? null
  }
  /** Files with uncommitted changes: the status read for that folder when there is one (fresher), else the state. */
  function changedIn(w: GitWorktree): number | null {
    const st = git.status(w.path)
    return st?.isRepo ? st.files.length : stateOf(w)?.changed ?? null
  }
  /** The branch `w` was made from (Mango's record), else the one checked out in the main folder. */
  function baseOf(w: GitWorktree): string | null {
    if (w.isMain) return null
    return stateOf(w)?.base ?? ws.worktreeBases[w.path] ?? list.value.find(x => x.isMain)?.branch ?? null
  }
  /** The folder that has `branch` checked out, where a merge into it runs. */
  const folderOn = (branch: string | null) => (branch ? list.value.find(x => x.branch === branch && !x.prunable) ?? null : null)
  const mark = (w: GitWorktree) => markOf(w, stateOf(w))
  const finished = computed(() => linked.value.filter(w => isFinished(w, stateOf(w), working(w))))
  const gone = computed(() => linked.value.filter(w => w.prunable || stateOf(w)?.gone))

  function label(w: GitWorktree) {
    return isProject(w) ? t('chat.worktrees.project') : w.isMain ? t('chat.worktrees.main', { name: worktreeName(w.path) }) : worktreeName(w.path)
  }
  /** Its branch, or where its HEAD is when it has none. */
  function branchLabel(w: GitWorktree) {
    return w.branch ?? (w.head ? t('chat.worktrees.detachedAt', { head: w.head }) : t('chat.worktrees.detached'))
  }
  function hint(w: GitWorktree) {
    const n = chatsIn(w).length
    const branch = branchLabel(w)
    return w.prunable ? t('chat.worktrees.gone', { branch }) : n ? t('chat.worktrees.chats', { branch }, n) : branch
  }

  /** Read the list and how each one stands again (the popup's refresh). */
  async function refresh() {
    const path = project.value
    if (!path || !supported.value) return
    await git.loadWorktrees(path)
    await git.loadWorktreeStates(path)
  }

  /* ---------- going there ---------- */

  /** Show the latest chat that works in `w`; start one there when there is none. */
  async function goTo(w: GitWorktree) {
    const path = project.value
    if (!path || w.prunable) return
    const latest = [...chatsIn(w)].sort((a, b) => b.updatedAt - a.updatedAt)[0]
    if (latest) threads.show(latest.id)
    else await newChatIn(w)
  }
  /** A new chat in `w`, even when chats already work there. */
  async function newChatIn(w: GitWorktree) {
    const path = project.value
    if (!path || w.prunable) return
    if (isProject(w)) threads.create(path)
    else await threads.createInWorktree(path, { existing: w.path })
  }
  function openTerminal(w: GitWorktree) {
    ws.newTerminal(w.path)
  }
  /** Not for a remote project: its folders are inside the environment. */
  const canReveal = (w: GitWorktree) => !isEnvPath(w.path) && !w.prunable
  async function reveal(w: GitWorktree) {
    await call('fs_reveal', { root: w.path, path: '' }).catch(() => {})
  }
  const copyPath = (w: GitWorktree) => copyText(w.path)

  /* ---------- merge, update, pull request: why each can't run now, or null ---------- */

  function mergeBlocked(w: GitWorktree): string | null {
    const base = baseOf(w)
    if (!w.branch) return t('git.panel.detachedMerge')
    if (!base) return t('git.panel.mainNoBranch')
    if (w.branch === base) return t('git.panel.onBase', { base })
    if (changedIn(w)) return t('git.panel.dirty')
    if (stateOf(w)?.ahead === 0) return t('git.panel.nothingToMerge', { base })
    if (!folderOn(base)) return t('worktrees.baseNotOut', { base })
    return null
  }
  function mergeTitle(w: GitWorktree) {
    const into = folderOn(baseOf(w))
    return mergeBlocked(w) ?? t(into?.isMain ? 'git.panel.mergeTitle' : 'worktrees.mergeTitleIn', { branch: w.branch, base: baseOf(w), folder: into ? label(into) : '' })
  }
  /** Merge it into its base; once that worked, Settings > After merging decides whether the worktree goes. */
  async function merge(w: GitWorktree) {
    const into = folderOn(baseOf(w))
    const path = project.value
    if (mergeBlocked(w) || !into || !w.branch || !path) return false
    const base = baseOf(w)
    const ok = await git.mergeWorktree(w.path, into.path, w.branch)
    if (ok) void afterWorktreeMerged(path, w.path, 'merged-here', { base })
    return ok
  }

  function updateBlocked(w: GitWorktree): string | null {
    const base = baseOf(w)
    if (!base) return t('git.panel.mainNoBranch')
    if (w.branch === base) return t('git.panel.onBase', { base })
    if (stateOf(w)?.behind === 0) return t('worktrees.upToDate', { base })
    return null
  }
  function updateTitle(w: GitWorktree) {
    const behind = stateOf(w)?.behind
    return updateBlocked(w) ?? (behind ? t('worktrees.updateTitleN', { base: baseOf(w), branch: branchLabel(w) }, behind) : t('worktrees.updateTitle', { base: baseOf(w), branch: branchLabel(w) }))
  }
  function update(w: GitWorktree) {
    const base = baseOf(w)
    if (updateBlocked(w) || !base) return Promise.resolve(false)
    return git.updateWorktree(w.path, base)
  }

  const onGitlab = computed(() => forge.providerOf(project.value) === 'gitlab')
  /** "Pull request", or "Merge request" for a GitLab project. */
  const prLabel = computed(() => (onGitlab.value ? t('git.panel.mergeRequest') : t('git.panel.pullRequest')))
  function prBlocked(w: GitWorktree): string | null {
    const base = baseOf(w)
    if (!compares.value) return onGitlab.value ? t('git.panel.mrNeedRemote') : t('git.panel.prNeedRemote')
    if (!w.branch) return t('git.panel.detachedPr')
    if (!base) return t('git.panel.mainNoBranch')
    if (w.branch === base) return t('git.panel.onBase', { base })
    if (stateOf(w)?.ahead === 0) return t('git.panel.noProposal', { base })
    return null
  }
  function prTitle(w: GitWorktree) {
    const link = project.value ? forge.links[project.value] ?? null : null
    return prBlocked(w) ?? t(onGitlab.value ? 'git.panel.mrTitle' : 'git.panel.prTitle', { branch: w.branch, base: baseOf(w), site: siteName(link?.provider, link?.host) })
  }
  /** Push and open the pull request (merge request), then link it to the chats that work in `w`. */
  async function openPullRequest(w: GitWorktree) {
    const base = baseOf(w)
    if (prBlocked(w) || !base) return
    const item = await git.openPullRequest(w.path, base)
    if (!item) return
    const users = threads.threads.filter(x => x.worktree === w.path && !x.parentId)
    if (!users.length) return
    const links = useLinks()
    const link = linkFromItem(item, 'user')
    links.details[link.key] = { item, loading: false, quiet: false, error: null, fetchedAt: Date.now(), bodyAt: Date.now() }
    for (const x of users) threads.link(x.id, link)
    links.show(link.key)
  }

  /* ---------- removing ---------- */

  /** The project folder and the one it was cloned into are never removed here. */
  const canRemove = (w: GitWorktree) => !w.isMain && !w.isCurrent
  function askRemove(w: GitWorktree) {
    const path = project.value
    if (path && canRemove(w)) askRemoveWorktree(path, w.path, w.branch)
  }

  return {
    supported, term, terms, compares, project, list, linked, isProject,
    chatsIn, working, stateOf, changedIn, baseOf, mark, finished, gone, label, branchLabel, hint, refresh,
    goTo, newChatIn, openTerminal, canReveal, reveal, copyPath,
    mergeBlocked, mergeTitle, merge, updateBlocked, updateTitle, update, prLabel, prBlocked, prTitle, openPullRequest,
    canRemove, askRemove,
  }
}
