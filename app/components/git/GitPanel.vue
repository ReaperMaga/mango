<script setup lang="ts">
import {
  Archive, ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, CircleAlert, CloudDownload, CloudUpload,
  Bot, Copy, EyeOff, FileText, FolderGit2, FolderMinus, FolderOpen, FolderSearch, GitBranch, GitCompareArrows, GitMerge, GitPullRequestArrow, Globe, Lock, LockOpen, Minus,
  MoreHorizontal, Plus, RefreshCw, SquareTerminal, Trash2, Undo2, X,
} from 'lucide-vue-next'
import type { GitFile, VcsLock } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { releaseAgents } from '~/agents'
import { useWorkspace } from '~/stores/workspace'
import { gitFileKey, useGit, type GitAction } from '~/stores/git'
import { useThreads } from '~/stores/threads'
import { useFiles } from '~/stores/files'
import { useBrowser } from '~/stores/browser'
import { useLinks } from '~/stores/links'
import { call } from '~/composables/useBackend'
import { linkFromItem } from '~/utils/githubLinks'
import { useForge } from '~/stores/forge'
import { siteName } from '~/utils/forge'
import { formatLocale } from '~/i18n'
import { diffTabId, isDiffTab } from '~/utils/diffTabs'
import { isMod, modLabel } from '~/composables/useShortcuts'
import { lockHolder, lockSummary, resultLines, vcsTerms } from '~/utils/vcs'
import { rowWindow, scrollToRow, type RowRange } from '~/utils/rowWindow'
import { keepPicked, pickPlan, pickRange } from '~/utils/gitSelection'
import { isEnvPath, parseEnvPath } from '~/utils/envPath'
import { isBrowserFile } from '~/utils/fileIcons'
import { worktreeName } from '~/utils/worktrees'
import { baseName, sepOf, withTrailingSep } from '~/utils/paths'
import { copyText } from '~/utils/clipboard'
import { fileManager, useFileActions, type DeleteTarget } from '~/composables/useFileActions'
import { useLore } from '~/stores/lore'
import { mergeTabFor, openMergeEditor } from '~/composables/mergeEditor'
import { chatForConflicts, solveConflicts } from '~/composables/solveConflicts'

/** How often the poll timer looks; each system says how often it is worth reading (`pollMs`). */
const TICK_MS = 4000
/** A remote project's every read is a few SSH connections: look less often. */
const REMOTE_POLL_MS = 15000
/** A focus within this long of the last read reads nothing more. */
const FOCUS_GAP_MS = 3000

const { t } = useI18n()
const ws = useWorkspace()
const git = useGit()

/** The working copy in view: the active chat's worktree, or the project. */
const path = computed(() => useThreads().workdir ?? ws.activeProjectPath)
/** Set when that is a linked worktree (a chat's own, or a project opened from one): named in the header. */
const linkedWorktree = computed(() => (path.value && (path.value !== ws.activeProjectPath || repo.value?.status?.mainRoot) ? path.value : null))
const repo = computed(() => git.repo(path.value))
const status = computed(() => repo.value?.status ?? null)
const isRepo = computed(() => !!status.value?.isRepo)
/** Words and actions for git or Unity VCS. */
const terms = computed(() => vcsTerms(status.value?.vcs))
/** Which version control the folder is under, and where its root is: quiet metadata in the header. */
const vcsTitle = computed(() => (status.value?.root
  ? t('git.panel.vcsAt', { name: terms.value.name, root: status.value.root })
  : t('git.panel.vcs', { name: terms.value.name })))
const isUnity = computed(() => status.value?.vcs === 'plastic')
const staged = computed(() => git.stagedFiles(path.value))
const changes = computed(() => git.changedFiles(path.value))
/** The Changes list splits in two: edits to tracked files (conflicts first), then the new, untracked ones. */
const isNew = (f: GitFile) => f.worktree === '?' && !f.conflicted
const tracked = computed(() => changes.value.filter(f => !isNew(f)))
const untracked = computed(() => changes.value.filter(isNew))
/** Every file with a change, once (a partly staged file is in both lists): the header's count. */
const changedCount = computed(() => status.value?.files.length ?? 0)
const conflicts = computed(() => changes.value.filter(f => f.conflicted).length)
const discardable = computed(() => changes.value.filter(f => !f.conflicted))
const newFiles = computed(() => discardable.value.filter(f => f.worktree === '?').length)
const clean = computed(() => isRepo.value && !staged.value.length && !changes.value.length)
/** A merge, rebase, cherry-pick or revert waiting half way (the banner over the lists). */
const operation = computed(() => status.value?.operation ?? null)

const running = (action: GitAction) => git.isBusy(path.value, action)
/** Staging takes milliseconds; only the slow actions are worth greying controls out for. */
const waiting = computed(() => !!git.busy && !['stage', 'unstage', 'discard'].includes(git.busy))

const reason = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message : String(e)).trim()

/* ---------- keeping it fresh ---------- */

function refresh() {
  if (path.value) return git.refresh(path.value)
}
let poll: ReturnType<typeof setInterval> | undefined
let lastPoll = 0
/**
 * Coming back to the window reads the status again, unless a read is under way or one was just made:
 * switching windows back and forth would otherwise scan a large working tree each time.
 */
function onReturn() {
  if (!path.value || Date.now() - lastPoll < FOCUS_GAP_MS) return
  lastPoll = Date.now()
  git.poll(path.value)
}
function onVisible() {
  if (document.visibilityState === 'visible') onReturn()
}
onMounted(() => {
  window.addEventListener('focus', onReturn)
  document.addEventListener('visibilitychange', onVisible)
  poll = setInterval(() => {
    const every = isEnvPath(path.value) ? Math.max(terms.value.pollMs, REMOTE_POLL_MS) : terms.value.pollMs
    if (!path.value || document.visibilityState !== 'visible' || Date.now() - lastPoll < every - 100) return
    lastPoll = Date.now()
    git.poll(path.value)
  }, TICK_MS)
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', onReturn)
  document.removeEventListener('visibilitychange', onVisible)
  clearInterval(poll)
  clearTimeout(noticeTimer)
})

/** The row (by key) or 'all' that is asking before it discards. */
const confirming = ref<string | null>(null)
/** The rows picked for a menu of actions (`gitFileKey`s): Ctrl/⌘-click adds one, Shift-click takes a run. */
const picked = ref(new Set<string>())
/** The row a Shift-click or Shift-arrow reaches back to. */
const anchor = ref<string | null>(null)

const spun = ref(false)
async function manualRefresh() {
  spun.value = true
  if (path.value) git.staleLocks(path.value)
  await Promise.all([refresh(), new Promise(r => setTimeout(r, 450))])
  spun.value = false
}

/* ---------- result strip ---------- */

const noticeOf = (error: boolean, text: string, dismiss: boolean) => ({ error, dismiss, ...resultLines(text) })
const notice = computed(() => {
  if (git.noticePath === path.value) {
    if (git.lastError) return noticeOf(true, git.lastError, true)
    if (git.lastOutput) return noticeOf(false, git.lastOutput, true)
  }
  // A failed background refresh while older data is still on screen.
  if (repo.value?.error && status.value) return noticeOf(true, `${t('git.panel.couldNotRefresh')}\n${repo.value.error}`, false)
  return null
})
/* Confirmations ("Committed a1b2c3d", "Pulled 3 commits into main.") clear themselves; failures stay until dismissed. */
let noticeTimer: ReturnType<typeof setTimeout> | undefined
watch(() => git.lastOutput, (out) => {
  clearTimeout(noticeTimer)
  if (out) noticeTimer = setTimeout(() => { if (git.lastOutput === out) git.lastOutput = null }, out.includes('\n') ? 8000 : 5000)
})

/* ---------- branch ---------- */

const branchLabel = computed(() => status.value?.branch ?? (status.value?.head ? t('git.panel.detached', { head: status.value.head }) : t('git.panel.noBranch')))
const branchItems = computed<MenuItem[]>(() => {
  const current = status.value?.branch ?? null
  const local = repo.value?.branches?.local ?? (current ? [current] : [])
  const items: MenuItem[] = local.map(name => ({
    label: name,
    icon: GitBranch,
    checked: name === current,
    onSelect: () => { if (name !== current && path.value) void git.checkout(path.value, name) },
  }))
  items.push({ label: t('git.newBranch'), icon: Plus, divider: items.length > 0, onSelect: startCreate })
  return items
})
function openBranches(toggle: () => void, open: boolean) {
  if (!open && path.value) void git.loadBranches(path.value)
  toggle()
}

const creating = ref(false)
const newBranch = ref('')
const newBranchInput = ref<HTMLInputElement | null>(null)
async function startCreate() {
  newBranch.value = ''
  creating.value = true
  await nextTick()
  newBranchInput.value?.focus()
}
function onBranchInput(e: Event) {
  // Branch names can't hold spaces; type them as dashes.
  newBranch.value = (e.target as HTMLInputElement).value.replace(/\s+/g, '-')
}
async function createBranch() {
  const name = newBranch.value.trim()
  if (!name || !path.value) return
  if (await git.checkout(path.value, name, true)) creating.value = false
}
function onBranchBlur(e: FocusEvent) {
  const next = e.relatedTarget as Node | null
  if (!newBranch.value.trim() && !(e.currentTarget as HTMLElement).contains(next)) creating.value = false
}

watch(path, () => {
  confirming.value = null
  creating.value = false
  picked.value = new Set()
  anchor.value = null
  void refresh()
}, { immediate: true })

/* ---------- worktree strip: a linked worktree against the project's main folder ---------- */

const threads = useThreads()
/** Shown for a linked git worktree only (Unity VCS has none). */
const showStrip = computed(() => !!linkedWorktree.value && isRepo.value && status.value?.vcs === 'git')
/** The main working tree's folder, in the form the backend takes (an `env://` path for a remote project). */
const mainFolder = computed(() => git.worktrees(path.value).find(w => w.isMain)?.path
  ?? (path.value !== ws.activeProjectPath ? ws.activeProjectPath : null))
const wtBranch = computed(() => status.value?.branch ?? null)
/** The branch checked out in the main folder: what this worktree merges into. */
const base = computed(() => repo.value?.vsMain?.base ?? git.worktrees(path.value).find(w => w.isMain)?.branch ?? null)
/** Commits here that the base lacks; null when it can't be read. */
const aheadOfBase = computed(() => repo.value?.vsMain?.ahead ?? null)
const vsTitle = computed(() => {
  if (aheadOfBase.value === null || !base.value) return null
  const names = { name: wtBranch.value ?? t('git.panel.thisWorktree'), base: base.value }
  return aheadOfBase.value === 0 ? t('git.panel.upToDateTitle', names) : t('git.panel.aheadOfTitle', names, aheadOfBase.value)
})

const mergeBlocked = computed(() => {
  if (!wtBranch.value) return t('git.panel.detachedMerge')
  if (!base.value || !mainFolder.value) return t('git.panel.mainNoBranch')
  if (wtBranch.value === base.value) return t('git.panel.onBase', { base: base.value })
  if (!clean.value) return t('git.panel.dirty')
  if (aheadOfBase.value === 0) return t('git.panel.nothingToMerge', { base: base.value })
  return null
})
const mergeTitle = computed(() => mergeBlocked.value ?? t('git.panel.mergeTitle', { branch: wtBranch.value, base: base.value }))
function mergeIntoBase() {
  if (mergeBlocked.value || !path.value || !mainFolder.value || !wtBranch.value) return
  void git.mergeWorktree(path.value, mainFolder.value, wtBranch.value)
}

/** GitHub's pull request or GitLab's merge request, by the remotes of the folder in view. */
const forge = useForge()
watch(path, p => forge.ensure(p), { immediate: true })
const forgeLink = computed(() => (path.value ? forge.links[path.value] ?? null : null))
const onGitlab = computed(() => forgeLink.value?.provider === 'gitlab')
const prLabel = computed(() => (onGitlab.value ? t('git.panel.mergeRequest') : t('git.panel.pullRequest')))
const prBlocked = computed(() => {
  if (!terms.value.remotes) return onGitlab.value ? t('git.panel.mrNeedRemote') : t('git.panel.prNeedRemote')
  if (!wtBranch.value) return t('git.panel.detachedPr')
  if (!base.value) return t('git.panel.mainNoBranch')
  if (wtBranch.value === base.value) return t('git.panel.onBase', { base: base.value })
  if (aheadOfBase.value === 0) return t('git.panel.noProposal', { base: base.value })
  return null
})
const prTitle = computed(() => prBlocked.value ?? t(onGitlab.value ? 'git.panel.mrTitle' : 'git.panel.prTitle', {
  branch: wtBranch.value, base: base.value, site: siteName(forgeLink.value?.provider, forgeLink.value?.host),
}))
/** Open the pull request (merge request) and link it to the chats that work in this worktree. */
async function openPullRequest() {
  const folder = path.value
  if (prBlocked.value || !folder || !base.value) return
  const item = await git.openPullRequest(folder, base.value)
  if (!item) return
  const users = threads.threads.filter(x => x.worktree === folder && !x.parentId)
  if (!users.length) return
  const links = useLinks()
  const link = linkFromItem(item, 'user')
  links.details[link.key] = { item, loading: false, quiet: false, error: null, fetchedAt: Date.now(), bodyAt: Date.now() }
  for (const x of users) threads.link(x.id, link)
  links.show(link.key)
}

const stripMenu = computed<MenuItem[]>(() => [
  { label: t('git.panel.revealInFiles'), icon: FolderOpen, onSelect: () => ws.openTool('files') },
  { label: t('git.panel.openTerminal'), icon: SquareTerminal, onSelect: () => { if (path.value) ws.newTerminal(path.value) } },
  { label: t('git.panel.removeWorktreeItem'), icon: FolderMinus, danger: true, divider: true, disabled: !!git.busy, onSelect: askRemove },
])

/* Remove: asks first, then once more when the worktree has uncommitted work (as the sidebar does). */
/** The worktree folder being asked about. */
const removing = ref<string | null>(null)
const removeBusy = ref(false)
const removeError = ref('')
/** The worktree has changes git would throw away: the next press removes it anyway. */
const removeForce = ref(false)
/** The chats that work in the folder; they go back to the project folder. */
const removeUsers = computed(() => threads.threads.filter(x => x.worktree === removing.value && !x.parentId))
watch(path, () => { if (!removeBusy.value) removing.value = null })
function askRemove() {
  removing.value = linkedWorktree.value
  removeError.value = ''
  removeForce.value = false
}
async function removeWorktree() {
  const folder = removing.value
  if (!folder || removeBusy.value) return
  removeBusy.value = true
  removeError.value = ''
  try {
    const user = removeUsers.value[0]
    if (user) {
      await threads.removeWorktree(user.id, removeForce.value)
    } else {
      const main = mainFolder.value
      if (!main) throw new Error(t('git.panel.noMainFolder'))
      const force = removeForce.value
      // A process in the folder would keep Windows from removing it.
      await releaseAgents(p => p.folder === folder)
      await useFiles().aroundChange([folder], () => call('git_worktree_remove', { path: main, worktree: folder, force }))
      delete git.repos[folder]
      await git.loadWorktrees(main)
    }
    removing.value = null
  } catch (err) {
    const why = reason(err).replace(/\.$/, '')
    removeError.value = `${why}.`
    // Uncommitted work: offer the destructive version, as a second, explicit step.
    if (/uncommitted|untracked|modified|changes/i.test(why)) removeForce.value = true
  } finally {
    removeBusy.value = false
  }
}

/* ---------- sync ---------- */

const upstream = computed(() => status.value?.upstream ?? null)
const ahead = computed(() => status.value?.ahead ?? 0)
const behind = computed(() => status.value?.behind ?? 0)
const pullTitle = computed(() => (behind.value ? t('git.panel.pullN', { upstream: upstream.value }, behind.value) : t('git.panel.pull', { upstream: upstream.value })))
/** Unity VCS: bring the workspace to the newest changeset on its branch. */
const updateTitle = computed(() => (behind.value
  ? t('git.panel.updateN', { branch: status.value?.branch ?? t('git.panel.theBranch') }, behind.value)
  : t('git.panel.update')))
/** Unity VCS: the repository the workspace is bound to, without the server part. */
const repository = computed(() => status.value?.repository ?? null)
const repositoryName = computed(() => repository.value?.split('@')[0] ?? null)
const pushTitle = computed(() => (ahead.value ? t('git.panel.pushN', { upstream: upstream.value }, ahead.value) : t('git.panel.pushNothing', { upstream: upstream.value })))
const canPublish = computed(() => !!status.value?.branch && !!status.value?.head)
const publishTitle = computed(() => {
  if (!status.value?.branch) return t('git.panel.publishNoBranch')
  if (!status.value.head) return t('git.panel.publishNoCommit')
  return t('git.panel.publishTitle', { branch: status.value.branch })
})

/* ---------- commit ---------- */

const mod = ref('Ctrl')
onMounted(() => (mod.value = modLabel()))

const message = computed({
  get: () => repo.value?.message ?? '',
  set: (v: string) => { if (path.value) git.ensure(path.value).message = v },
})
const messageBox = ref<HTMLTextAreaElement | null>(null)
watch([message, messageBox], async () => {
  await nextTick()
  const el = messageBox.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight + 2, 184)}px`
}, { immediate: true })

/** Nothing staged: the button stages everything first, like "Commit all" elsewhere. */
const commitsAll = computed(() => staged.value.length === 0 && changes.value.length > 0)
const canCommit = computed(() => !git.busy && !!message.value.trim() && conflicts.value === 0 && (staged.value.length > 0 || changes.value.length > 0 || operation.value?.kind === 'merge'))
/** Unity VCS: files the next checkin takes that someone else has locked. It will likely be refused; warn, don't block. */
const lockedOut = computed(() => (terms.value.locks
  ? (staged.value.length ? staged.value : changes.value).map(f => lockOf(f.path)).filter((l): l is VcsLock => !!l && !l.mine)
  : []))
const commitHint = computed<{ text: string; warn: boolean; lock?: boolean; waiting?: boolean; title?: string }>(() => {
  // Conflicts wait for you (the banner's grade), they are no failure.
  if (conflicts.value) return { text: t('git.panel.resolveConflicts', conflicts.value), warn: false, waiting: true }
  const out = lockedOut.value
  if (out.length) {
    const first = out[0]!
    const name = first.path.slice(first.path.lastIndexOf('/') + 1)
    return {
      text: out.length === 1 ? t('git.panel.lockedBy', { name, who: lockHolder(first) }) : t('git.panel.lockedByOthers', out.length),
      warn: false,
      lock: true,
      title: `${out.map(l => `${l.path}: ${lockSummary(l)}`).join('\n')}\n${t('git.panel.refused')}`,
    }
  }
  if (operation.value?.kind === 'merge') return { text: t('git.merge.commitHint'), warn: false }
  if (staged.value.length) return { text: t('git.panel.stagedFiles', staged.value.length), warn: false }
  if (changes.value.length) return { text: terms.value.amend ? t('git.panel.stagesAll', changes.value.length) : t('git.panel.checksInAll', changes.value.length), warn: false }
  return { text: isUnity.value ? t('git.panel.nothingToCheckIn') : t('git.panel.nothingToCommit'), warn: false }
})
/** The button pushes after committing: chosen in its menu and kept, where the system has remotes to push to. */
const pushesToo = computed(() => terms.value.remotes && ws.commitAndPush)
const commitLabel = computed(() => {
  if (pushesToo.value) return commitsAll.value ? t('git.panel.commitAllPush') : t('git.panel.commitPush')
  return commitsAll.value ? terms.value.commitAll : terms.value.commit
})
const commitTitle = computed(() => {
  if (isUnity.value) return commitsAll.value ? t('git.panel.stageAndCheckIn') : t('git.panel.checkInStaged')
  const action = commitsAll.value ? t('git.panel.stageAndCommit') : t('git.panel.commitStaged')
  return pushesToo.value ? t('git.panel.andPush', { action }) : action
})
/** A rebase, cherry-pick or revert makes its own commits (Continue, in the banner). */
const showCommit = computed(() => isRepo.value && (!operation.value || operation.value.kind === 'merge') && (!clean.value || !!message.value || !!operation.value))

function commit() {
  const at = path.value
  if (!canCommit.value || !at) return
  const push = pushesToo.value
  animated(git.commit(at).then(ok => (ok && push ? git.push(at) : ok)))
}
/** The button beside Commit: this once, commit and then push (as the menu's choice does for every commit). */
function commitAndPush() {
  const at = path.value
  if (!canCommit.value || !at || !terms.value.remotes) return
  animated(git.commit(at).then(ok => (ok ? git.push(at) : ok)))
}
function onMessageKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && isMod(e)) {
    e.preventDefault()
    commit()
  }
}
/** Unity VCS: the Shelves section, whose form the commit menu opens with the comment typed so far. */
const shelvesView = ref<{ start: (comment?: string) => void } | null>(null)
const shelveMenu = computed<MenuItem[]>(() => [{
  label: t('git.shelves.shelveItem'),
  icon: Archive,
  hint: t('git.panel.shelveHint'),
  disabled: !!git.busy || (!staged.value.length && !changes.value.length),
  onSelect: () => shelvesView.value?.start(message.value),
}])
const commitMenu = computed<MenuItem[]>(() => [{
  label: terms.value.commit,
  hint: t('git.panel.commitOnlyHint'),
  check: 'radio',
  checked: !ws.commitAndPush,
  onSelect: () => { ws.commitAndPush = false; ws.persist() },
}, {
  label: t('git.panel.commitPush'),
  hint: t('git.panel.commitPushHint'),
  check: 'radio',
  checked: ws.commitAndPush,
  onSelect: () => { ws.commitAndPush = true; ws.persist() },
}, {
  label: t('git.panel.amend'),
  divider: true,
  hint: message.value.trim() ? t('git.panel.amendReplace') : t('git.panel.amendKeep'),
  disabled: !status.value?.head || !!git.busy || conflicts.value > 0,
  onSelect: () => { if (path.value) animated(git.commit(path.value, { amend: true })) },
}])

/* ---------- files ---------- */

const open = reactive({ staged: true, changes: true, untracked: true, locks: true })

/**
 * File rows animate (fade out, the rest sliding up) only while an action started here is running and
 * its refresh lands: polling, focus refreshes and switching chats change the lists without motion.
 */
const acting = ref(new Set<Promise<unknown>>())
const listMotion = computed(() => (acting.value.size ? 'gp-row' : 'gp-still'))
function animated(work: Promise<unknown>) {
  acting.value.add(work)
  void work.finally(async () => {
    await nextTick() // the refreshed lists are on screen, their transitions under way
    acting.value.delete(work)
  })
}
/* Another chat's folder: its lists replace these without motion. */
watch(path, () => acting.value.clear(), { flush: 'sync' })

/** Show the file's diff as a tab in the main pane; a conflicted one opens in the merge editor. */
function toggle(file: GitFile, isStaged: boolean) {
  if (!path.value) return
  if (file.conflicted && !isStaged) {
    git.selected = gitFileKey(file.path, false)
    openMergeEditor(path.value, file.path)
    return
  }
  const key = gitFileKey(file.path, isStaged)
  git.openDiff(path.value, key)
  const threads = useThreads()
  const id = diffTabId(path.value, key)
  const current = threads.activePane.threadId
  // Looking at a diff already: swap it for this one instead of opening yet another tab.
  if (isDiffTab(current) && current !== id) threads.replaceTab(current, id)
  else threads.show(id)
}
/** A row's checkbox: the row moves to the other list at once (the store shows it done) while git catches up. */
function stage(file: GitFile) {
  if (path.value) animated(git.stage(path.value, [file.path]))
}
function unstage(file: GitFile) {
  if (path.value) animated(git.unstage(path.value, [file.path]))
}
function stageAll() {
  if (!path.value) return
  // Staging a conflicted file marks it resolved, so "all" leaves those for a deliberate click.
  if (conflicts.value) {
    if (discardable.value.length) animated(git.stage(path.value, discardable.value.map(f => f.path)))
  } else {
    animated(git.stage(path.value))
  }
}
function unstageAll() {
  if (path.value) animated(git.unstage(path.value))
}
/** A group's checkbox: stage every file in it (conflicts stay for a deliberate click, as in Stage all). */
function stageGroup(files: GitFile[]) {
  const paths = files.filter(f => !f.conflicted).map(f => f.path)
  if (path.value && paths.length) animated(git.stage(path.value, paths))
}
/** Discard all sits on the Changes group, or on Untracked when that is all there is. */
const discardOn = computed<'changes' | 'untracked'>(() => (tracked.value.length ? 'changes' : 'untracked'))
function discard(file: GitFile) {
  confirming.value = null
  if (path.value) animated(git.discard(path.value, [file.path]))
}
function discardAll() {
  confirming.value = null
  if (path.value) animated(git.discard(path.value))
}

/* ---------- picked rows ---------- */

/**
 * Every row on screen, in the order the lists draw them: a Shift-click or Shift-arrow takes the run
 * between it and the last row picked, across the groups.
 */
const rowsInView = computed<Array<{ key: string; file: GitFile; staged: boolean }>>(() => {
  const out: Array<{ key: string; file: GitFile; staged: boolean }> = []
  const push = (files: GitFile[], staged: boolean) => {
    for (const file of files) out.push({ key: gitFileKey(file.path, staged), file, staged })
  }
  if (open.staged) push(staged.value, true)
  if (open.changes) push(tracked.value, false)
  if (open.untracked) push(untracked.value, false)
  return out
})
const pickedRows = computed(() => rowsInView.value.filter(r => picked.value.has(r.key)))
/** What the pick can do, per kind (the four picked logs of a folder: stage, discard, ignore and delete all four). */
const plan = computed(() => pickPlan(pickedRows.value.map(r => ({
  key: r.key,
  path: r.file.path,
  staged: r.staged,
  index: r.file.index,
  worktree: r.file.worktree,
  conflicted: r.file.conflicted,
}))))
/** The files the pick names, once each (a file can be picked on both its sides). */
const pickedFiles = computed(() => [...new Set(pickedRows.value.map(r => r.file.path))])

/* A staged, discarded or committed file leaves its list: what is left of the pick is what a menu can act on.
   The rows are read only while something is picked: walking a large working tree for nothing costs. */
watch([() => repo.value?.status, () => open.staged, () => open.changes, () => open.untracked], () => {
  if (!picked.value.size) return
  const live = rowsInView.value.map(r => r.key)
  const kept = keepPicked(picked.value, live)
  if (kept.length !== picked.value.size) picked.value = new Set(kept)
  if (anchor.value && !live.includes(anchor.value)) anchor.value = null
}, { flush: 'sync' })

function clearPick() {
  picked.value = new Set()
  anchor.value = null
}
function pickOnly(key: string) {
  picked.value = new Set([key])
  anchor.value = key
}
function pickAll() {
  picked.value = new Set(rowsInView.value.map(r => r.key))
  anchor.value = rowsInView.value[0]?.key ?? null
}
function togglePick(key: string) {
  const next = new Set(picked.value)
  if (next.delete(key)) {
    if (anchor.value === key) anchor.value = null
  } else {
    next.add(key)
    anchor.value = key
  }
  picked.value = next
}
/** Shift-click: the run of rows from the anchor (or this row, the first time) to here. */
function pickTo(key: string) {
  if (!anchor.value) return pickOnly(key)
  const run = pickRange(rowsInView.value.map(r => r.key), anchor.value, key)
  picked.value = new Set(run.length ? run : [key])
}

/** A click on a row: its diff, or (with Ctrl/⌘ or Shift) its place in the pick. */
function onRowClick(e: MouseEvent, file: GitFile, isStaged: boolean) {
  const key = gitFileKey(file.path, isStaged)
  if (isMod(e)) return togglePick(key)
  if (e.shiftKey) return pickTo(key)
  pickOnly(key)
  toggle(file, isStaged)
}
/** A right-click outside the pick takes that row; inside it, the menu keeps the pick. */
function onRowContext(file: GitFile, isStaged: boolean) {
  const key = gitFileKey(file.path, isStaged)
  if (!picked.value.has(key)) return pickOnly(key)
  if (!anchor.value) anchor.value = key
}
/** Whether this row's menu acts on the whole pick: several rows are picked, and this one is among them. */
function actsOnPick(file: GitFile, isStaged: boolean): boolean {
  return picked.value.size > 1 && picked.value.has(gitFileKey(file.path, isStaged))
}
/** A picked row's menu acts on the whole pick; one row picked keeps its own menu (diff, ignore, lock, …). */
function menuFor(file: GitFile, isStaged: boolean): MenuItem[] | null {
  return actsOnPick(file, isStaged) ? pickedMenu() : fileMenu(file, isStaged)
}

function stagePicked() {
  const at = path.value
  if (at && plan.value.stage.length) animated(git.stage(at, plan.value.stage))
}
function unstagePicked() {
  const at = path.value
  if (at && plan.value.unstage.length) animated(git.unstage(at, plan.value.unstage))
}
/** Discarding destroys work: one question for the whole pick, like the row's own second step. */
function askDiscardPicked() {
  const at = path.value
  const paths = plan.value.discard
  const newFiles = plan.value.untracked.length
  if (!at || !paths.length) return
  const n = paths.length
  ws.confirm = {
    title: t('git.panel.discardPickedTitle', n),
    body: `${t('git.panel.discardPickedAsk', n)}${newFiles ? ` ${t('git.panel.newFilesDeleted', newFiles)}` : ''} ${t('git.panel.cantUndo')}`,
    label: t('git.panel.discardPickedLabel', n),
    danger: true,
    run: () => {
      clearPick()
      animated(git.discard(at, paths))
    },
  }
}
/** Copy the pick's paths, one per line: as the project shows them, or relative to it. */
function copyPicked(full: boolean) {
  const at = path.value
  if (!at) return
  const paths = pickedFiles.value.map(p => p.replace(/\/+$/, ''))
  void copyPath(paths.map(p => (full ? fullPath(at, p) : p)).join('\n'))
}
/** Delete the pick's files from the disk: one question, through the trash where there is one. */
function deletePicked() {
  const at = path.value
  if (!at) return
  const targets = new Map<string, DeleteTarget>()
  for (const rel of plan.value.onDisk) targets.set(rel, { path: rel.replace(/\/+$/, ''), isDir: rel.endsWith('/') })
  if (!targets.size) return
  void fileActions.askDeleteMany([...targets.values()], () => void git.refresh(at), () => {})
}
/** Unity VCS: lock the pick's files (checking them out), or release the locks on them. */
function lockPicked(release: boolean) {
  const at = path.value
  if (!at) return
  const files = plan.value.lockable.filter(p => (release ? lockOf(p)?.mine : !lockOf(p)))
  if (!files.length) return
  void (release ? git.unlock(at, files) : git.lock(at, files))
}

/** The menu of a pick of several rows: one action over all of them. */
function pickedMenu(): MenuItem[] {
  const at = path.value
  if (!at) return []
  const { stage, unstage, discard, untracked, sharedExt, onDisk } = plan.value
  const items: MenuItem[] = []
  let sep = false
  const add = (item: MenuItem) => {
    items.push(sep && items.length ? { ...item, divider: true } : item)
    sep = false
  }
  const fileCount = pickedFiles.value.length
  if (stage.length) add({ label: t('git.panel.stagePicked', stage.length), icon: Plus, disabled: waiting.value, onSelect: stagePicked })
  if (unstage.length) add({ label: t('git.panel.unstagePicked', unstage.length), icon: Minus, disabled: waiting.value, onSelect: unstagePicked })
  if (discard.length) {
    sep = true
    add({ label: t('git.panel.discardPicked', discard.length), icon: Undo2, disabled: waiting.value, onSelect: askDiscardPicked })
  }
  if (untracked.length && status.value?.vcs === 'git') {
    sep = true
    add({ label: t('git.panel.ignorePicked', untracked.length), icon: EyeOff, disabled: !!git.busy, onSelect: () => void ignore(...untracked) })
    if (sharedExt) add({ label: t('git.panel.ignoreExt', { ext: `.${sharedExt}` }), icon: EyeOff, disabled: !!git.busy, onSelect: () => void ignore(`*.${sharedExt}`) })
  }
  sep = true
  add({ label: t('git.panel.copyPaths', fileCount), icon: Copy, onSelect: () => copyPicked(true) })
  add({ label: t('git.panel.copyRelativePaths', fileCount), icon: Copy, onSelect: () => copyPicked(false) })
  if (terms.value.locks) {
    sep = true
    const free = plan.value.lockable.filter(p => !lockOf(p)).length
    const mine = plan.value.lockable.filter(p => lockOf(p)?.mine).length
    if (free) add({ label: t('git.panel.lockPicked', free), icon: Lock, disabled: !!git.busy, onSelect: () => lockPicked(false) })
    if (mine) add({ label: t('git.panel.unlockPicked', mine), icon: LockOpen, disabled: !!git.busy, onSelect: () => lockPicked(true) })
  }
  if (onDisk.length) {
    sep = true
    add({ label: t('git.panel.deletePicked', onDisk.length), icon: Trash2, danger: true, disabled: !!git.busy, onSelect: deletePicked })
  }
  // The heading names what every row acts on.
  if (items.length) items[0] = { ...items[0]!, group: t('git.panel.picked', fileCount) }
  return items
}

/* ---------- locks (Unity VCS) ---------- */

/** The repository's locks: other people's first (they are what stops you), then yours. */
const locks = computed(() => (terms.value.locks
  ? [...git.locks(path.value)].sort((a, b) => Number(a.mine) - Number(b.mine) || a.path.localeCompare(b.path))
  : []))
const othersLocks = computed(() => locks.value.filter(l => !l.mine).length)
function lockOf(file: string): VcsLock | null {
  return terms.value.locks ? git.lockOf(path.value, file) : null
}
const fileName = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const fileDir = (p: string) => (p.lastIndexOf('/') > 0 ? p.slice(0, p.lastIndexOf('/')) : '')
function lockFile(file: string) {
  if (path.value) void git.lock(path.value, [file])
}
function unlockFile(file: string) {
  if (path.value) void git.unlock(path.value, [file])
}

/** Whether the merge editor in front shows this conflicted file. */
function mergeShown(file: string) {
  return !!path.value && useThreads().activePane.threadId === mergeTabFor(path.value, file)
}

/** A conflicted row's menu: the merge editor, the agent, one side whole, resolved. */
function conflictMenu(file: GitFile): MenuItem[] {
  const at = path.value!
  const rebase = operation.value?.kind === 'rebase'
  const chat = chatForConflicts(at)
  return [
    { label: t('git.merge.openEditor'), icon: GitMerge, onSelect: () => openMergeEditor(at, file.path) },
    {
      label: t('git.merge.solveFile'),
      icon: Bot,
      hint: chat ? t('git.merge.solveIn', { chat: chat.title }) : t('git.merge.solveNew'),
      disabled: !!git.busy,
      onSelect: () => void solveConflicts(at, [file.path]),
    },
    { label: rebase ? t('git.merge.use.onto') : t('git.merge.use.ours'), divider: true, disabled: !!git.busy, onSelect: () => void git.takeSide(at, file.path, 'ours') },
    { label: rebase ? t('git.merge.use.applied') : t('git.merge.use.theirs'), disabled: !!git.busy, onSelect: () => void git.takeSide(at, file.path, 'theirs') },
    { label: t('git.merge.markResolved'), icon: Plus, divider: true, hint: t('git.merge.markResolvedHint'), disabled: waiting.value, onSelect: () => stage(file) },
  ]
}

/* ---------- a file row's other actions ---------- */

const fileActions = useFileActions(path, () => {})

/** The file is there to open, show or delete: deleted on neither side. */
const onDisk = (f: GitFile) => f.index !== 'D' && f.worktree !== 'D'
/** An extension `.gitignore` can take as `*.<ext>` (what the backend accepts). */
function extOf(rel: string) {
  const name = fileName(rel)
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1) : ''
  return /^[\p{L}\p{N}_-]+$/u.test(ext) ? ext : null
}

function openWorkingFile(rel: string) {
  if (path.value) void useFiles().openFile(path.value, rel, true)
}

async function copyPath(text: string) {
  if (!(await copyText(text))) ws.notice(t('files.menu.copyFailed'), text)
}
/** The full path, inside its environment for a remote project. */
function fullPath(at: string, rel: string) {
  const env = parseEnvPath(at)
  if (env) return withTrailingSep(env.dir) + rel
  return withTrailingSep(at) + (sepOf(at) === '\\' ? rel.replace(/\//g, '\\') : rel)
}

async function ignore(...names: string[]) {
  const at = path.value
  if (!at) return
  try {
    for (const name of names) await call('env_gitignore_add', { root: at, name })
  } catch (e) {
    ws.notice(t('git.panel.ignoreFailed'), reason(e))
  }
  await git.refresh(at)
}

/** Delete from the disk, through the trash where there is one (asks first, like the Files view). */
function deleteFile(file: GitFile) {
  const at = path.value
  if (!at) return
  const isDir = file.path.endsWith('/')
  const rel = file.path.replace(/\/+$/, '')
  void fileActions.askDelete({ name: fileName(rel), path: rel, isDir, ignored: false }, () => void git.refresh(at), () => {})
}

/** A file row's context menu: open, stage, discard, ignore, copy its path, delete, and (Unity VCS) lock or release it. */
function fileMenu(file: GitFile, isStaged: boolean): MenuItem[] | null {
  if (file.conflicted && !isStaged && path.value && status.value?.vcs !== 'plastic') return conflictMenu(file)
  const at = path.value
  if (!at) return null
  const code = isStaged ? file.index : file.worktree
  const isDir = file.path.endsWith('/')
  const rel = file.path.replace(/\/+$/, '')
  const there = onDisk(file)
  const untracked = !isStaged && code === '?'
  const items: MenuItem[] = [{ label: t('git.panel.openDiff'), icon: GitCompareArrows, onSelect: () => toggle(file, isStaged) }]
  if (there && !isDir) items.push({ label: t('git.diff.openFile'), icon: FileText, onSelect: () => openWorkingFile(rel) })
  if (there && !isDir && !isEnvPath(at) && isBrowserFile(rel)) {
    items.push({ label: t('files.menu.openInBrowser'), icon: Globe, onSelect: () => void useBrowser().openLocalFile(at, rel) })
  }
  items.push(isStaged
    ? { label: t('git.unstage'), icon: Minus, divider: true, disabled: waiting.value, onSelect: () => unstage(file) }
    : { label: t('git.stage'), icon: Plus, divider: true, disabled: waiting.value, onSelect: () => stage(file) })
  if (!isStaged && !untracked && !file.conflicted) {
    items.push({ label: t('git.panel.discardItem'), icon: Undo2, disabled: waiting.value, onSelect: () => { confirming.value = gitFileKey(file.path, false) } })
  }
  if (untracked && status.value?.vcs === 'git') {
    items.push({ label: t('git.panel.ignore'), icon: EyeOff, hint: `/${file.path}`, hintMono: true, divider: true, disabled: !!git.busy, onSelect: () => void ignore(file.path) })
    const ext = isDir ? null : extOf(rel)
    if (ext) items.push({ label: t('git.panel.ignoreExt', { ext: `.${ext}` }), icon: EyeOff, disabled: !!git.busy, onSelect: () => void ignore(`*.${ext}`) })
  }
  const elsewhere: MenuItem[] = []
  if (there && !isEnvPath(at)) {
    elsewhere.push({ label: t(`files.showIn.${fileManager()}`), icon: FolderSearch, onSelect: () => void fileActions.showInFileManager(rel) })
  }
  elsewhere.push(
    { label: t('files.menu.copyPath'), icon: Copy, onSelect: () => void copyPath(fullPath(at, rel)) },
    { label: t('files.menu.copyRelative'), icon: Copy, onSelect: () => void copyPath(rel) },
  )
  elsewhere[0] = { ...elsewhere[0]!, divider: true }
  items.push(...elsewhere)
  if (terms.value.locks) items.push(...lockItems(file, code))
  if (there) items.push({ label: t('common.actions.delete'), icon: Trash2, danger: true, divider: true, disabled: !!git.busy, onSelect: () => deleteFile(file) })
  return items
}

/** Unity VCS: lock the file, or release it. */
function lockItems(file: GitFile, code: string | null | undefined): MenuItem[] {
  const items: MenuItem[] = []
  const lock = lockOf(file.path)
  if (lock?.mine) {
    items.push({ label: t('git.panel.releaseLock'), icon: LockOpen, hint: t('git.panel.releaseLockHint'), divider: true, disabled: !!git.busy, onSelect: () => unlockFile(file.path) })
  } else if (lock) {
    items.push({ label: t('git.panel.lock'), icon: Lock, hint: t('git.panel.heldBy', { owner: lock.owner }), divider: true, disabled: true })
  } else {
    const cannot = code === '?' || code === 'A' ? t('git.panel.lockNew')
      : code === 'D' ? t('git.panel.lockDeleted')
        : null
    items.push({
      label: t('git.panel.lock'),
      icon: Lock,
      hint: cannot ?? t('git.panel.lockHint'),
      divider: true,
      disabled: !!cannot || !!git.busy,
      onSelect: () => lockFile(file.path),
    })
  }
  return items
}

/* ---------- long lists: drawn a window at a time ---------- */

/** A list longer than this has only the rows in view (and a few either side) in the DOM, without row motion. */
const WINDOW_FROM = 200
/** A file row's height (`--gf-row-h` in GitFileRow) and the gap between rows. */
const ROW_H = 28
const STRIDE = ROW_H + 1
/**
 * A long list changes without motion, its rows coming and going as it scrolls, and with no transition
 * classes at all: each row entering would otherwise cost a style recalculation of its own.
 */
const windowed = (count: number) => count > WINDOW_FROM

type ListName = 'staged' | 'changes' | 'untracked'
const scroller = ref<HTMLElement | null>(null)
/** Where the scroller is, and where each list starts inside it; read from the DOM, written only when changed. */
const view = reactive({ scrollTop: 0, height: 0, staged: 0, changes: 0, untracked: 0 })
const listEl = (list: ListName) => scroller.value?.querySelector<HTMLElement>(`[data-list="${list}"]`) ?? null
function measure() {
  const el = scroller.value
  if (!el) return
  const set = (key: keyof typeof view, value: number) => { if (view[key] !== value) view[key] = value }
  set('scrollTop', el.scrollTop)
  set('height', el.clientHeight)
  const top = el.getBoundingClientRect().top - el.scrollTop
  for (const list of ['staged', 'changes', 'untracked'] as const) {
    const ul = listEl(list)
    if (ul) set(list, Math.round(ul.getBoundingClientRect().top - top))
  }
}
let frame = 0
function onScroll() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure() })
}
let resized: ResizeObserver | undefined
onMounted(() => {
  measure()
  if (scroller.value) (resized = new ResizeObserver(() => measure())).observe(scroller.value)
})
// Whatever sits above a list (the other list, a question) may have moved it.
onUpdated(measure)
onBeforeUnmount(() => {
  resized?.disconnect()
  cancelAnimationFrame(frame)
})

function rangeOf(list: ListName, count: number, shown: boolean): RowRange {
  if (!shown) return { start: 0, end: 0 }
  if (!windowed(count)) return { start: 0, end: count }
  return rowWindow({ scrollTop: view.scrollTop, viewport: view.height, listTop: view[list], count, stride: STRIDE, overscan: 12 })
}
const stagedRange = computed(() => rangeOf('staged', staged.value.length, open.staged))
const changesRange = computed(() => rangeOf('changes', tracked.value.length, open.changes))
const untrackedRange = computed(() => rangeOf('untracked', untracked.value.length, open.untracked))
const stagedRows = computed(() => staged.value.slice(stagedRange.value.start, stagedRange.value.end))
const changesRows = computed(() => tracked.value.slice(changesRange.value.start, changesRange.value.end))
const untrackedRows = computed(() => untracked.value.slice(untrackedRange.value.start, untrackedRange.value.end))
/** The working tree's two groups under Staged, as the template draws them. */
const changeGroups = computed(() => [
  { id: 'changes' as const, label: t('git.changes'), files: tracked.value, rows: changesRows.value, range: changesRange.value },
  { id: 'untracked' as const, label: t('git.panel.untracked'), files: untracked.value, rows: untrackedRows.value, range: untrackedRange.value },
])
/** The rows not drawn keep their room as padding, so the scrollbar is the whole list's. */
const padding = (r: RowRange, count: number) => (windowed(count)
  ? { paddingTop: `${r.start * STRIDE}px`, paddingBottom: `${Math.max(0, count - r.end) * STRIDE}px` }
  : undefined)

/** The row a `data-row` index names, in the list's order. */
function rowAt(list: ListName, index: number): { key: string; file: GitFile; staged: boolean } | null {
  const file = (list === 'staged' ? staged.value : list === 'changes' ? tracked.value : untracked.value)[index]
  if (!file) return null
  return { key: gitFileKey(file.path, list === 'staged'), file, staged: list === 'staged' }
}

/**
 * Up and Down walk the file rows, across both lists, scrolling the next one into the DOM when it isn't;
 * Shift takes the run from the row picked last with them, Ctrl/⌘ A picks every row in view and Escape
 * lets the pick go.
 */
function onListKey(e: KeyboardEvent) {
  if (isMod(e) && (e.key === 'a' || e.key === 'A')) {
    e.preventDefault()
    pickAll()
    return
  }
  if (e.key === 'Escape') {
    if (!picked.value.size) return
    e.preventDefault()
    clearPick()
    return
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const from = e.target as HTMLElement
  const at = from.classList?.contains('gf__main') ? from.closest<HTMLElement>('[data-row]')?.dataset.row : undefined
  if (!at || !scroller.value) return
  const [list, n] = at.split(':') as [ListName, string]
  const lists: Array<[ListName, number]> = []
  if (open.staged && staged.value.length) lists.push(['staged', staged.value.length])
  if (open.changes && tracked.value.length) lists.push(['changes', tracked.value.length])
  if (open.untracked && untracked.value.length) lists.push(['untracked', untracked.value.length])
  const which = lists.findIndex(([name]) => name === list)
  if (which < 0) return
  const down = e.key === 'ArrowDown'
  let index = Number(n) + (down ? 1 : -1)
  let target = lists[which]!
  if (index < 0 || index >= target[1]) {
    const other = lists[which + (down ? 1 : -1)]
    if (!other) return
    target = other
    index = down ? 0 : other[1] - 1
  }
  const there = rowAt(target[0], index)
  if (!there) return
  e.preventDefault()
  if (e.shiftKey) {
    const here = rowAt(list, Number(n))
    if (!anchor.value || !here || !picked.value.has(here.key)) anchor.value = here?.key ?? there.key
    pickTo(there.key)
  } else {
    pickOnly(there.key)
  }
  void focusRow(target[0], index)
}
async function focusRow(list: ListName, index: number) {
  const el = scroller.value
  const ul = listEl(list)
  if (!el || !ul) return
  const listTop = ul.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
  const to = scrollToRow({ scrollTop: el.scrollTop, viewport: el.clientHeight, listTop, stride: STRIDE, index, rowHeight: ROW_H })
  if (to !== null) {
    el.scrollTop = to
    measure()
    await nextTick()
  }
  el.querySelector<HTMLElement>(`[data-row="${list}:${index}"] .gf__main`)?.focus()
}

/** A folder without version control can become a Lore repository instead (local folders only). */
function createLore() {
  const at = path.value
  if (!at || isEnvPath(at)) return
  useLore().initFor = { path: at, name: at === ws.activeProjectPath ? (ws.activeProject?.name ?? baseName(at)) : baseName(at) }
}

/** "Initialize repository": which version control to start here. Lore only for folders on this computer. */
const initMenu = computed<MenuItem[]>(() => {
  const at = path.value
  const items: MenuItem[] = [{ label: t('git.panel.initGit'), hint: t('git.panel.initGitHint'), onSelect: () => { if (at) void git.init(at) } }]
  if (at && !isEnvPath(at)) items.push({ label: t('git.panel.initLore'), hint: t('git.panel.initLoreHint'), onSelect: createLore })
  return items
})
</script>

<template>
  <!-- Shown in the tool window on the right (see AppToolPanel), which owns width and resizing. -->
  <section class="gp" :aria-label="t('git.changes')">
    <header class="gp__head">
      <h2 class="gp__title">
        {{ t('git.changes') }}<span v-if="isRepo && changedCount" class="gp__total tabular">{{ changedCount }}</span><span v-if="isRepo" class="gp__vcs" :title="vcsTitle">{{ terms.name }}</span><span v-if="linkedWorktree" class="gp__wt" :title="t('git.panel.worktreePath', { path: linkedWorktree })"><FolderGit2 aria-hidden="true" /><span class="gp__wt-name">{{ worktreeName(linkedWorktree) }}</span></span>
      </h2>
      <div class="gp__tools">
        <template v-if="isRepo && !terms.remotes">
          <button type="button" class="gp__sync" :aria-label="updateTitle" :title="updateTitle" :disabled="waiting" @click="path && git.pull(path)">
            <span v-if="running('pull')" class="gp__spin" aria-hidden="true" />
            <ArrowDown v-else />
            <span v-if="behind" class="gp__sync-n tabular">{{ behind }}</span>
          </button>
        </template>
        <template v-else-if="isRepo">
          <UiIconButton :label="t('git.panel.fetch')" :disabled="waiting" @click="path && git.fetch(path)">
            <span v-if="running('fetch')" class="gp__spin" aria-hidden="true" />
            <CloudDownload v-else />
          </UiIconButton>
          <template v-if="upstream">
            <button type="button" class="gp__sync" :aria-label="pullTitle" :title="pullTitle" :disabled="waiting" @click="path && git.pull(path)">
              <span v-if="running('pull')" class="gp__spin" aria-hidden="true" />
              <ArrowDown v-else />
              <span v-if="behind" class="gp__sync-n tabular">{{ behind }}</span>
            </button>
            <button type="button" class="gp__sync" :aria-label="pushTitle" :title="pushTitle" :disabled="waiting" @click="path && git.push(path)">
              <span v-if="running('push')" class="gp__spin" aria-hidden="true" />
              <ArrowUp v-else />
              <span v-if="ahead" class="gp__sync-n tabular">{{ ahead }}</span>
            </button>
          </template>
        </template>
        <UiIconButton :label="t('common.actions.refresh')" :class="{ 'is-spun': spun }" @click="manualRefresh"><RefreshCw /></UiIconButton>
      </div>
    </header>

    <div v-if="showStrip" class="gp__wtstrip" role="group" :aria-label="t('git.panel.worktree', { name: worktreeName(linkedWorktree!) })">
      <!-- The branch is in the row below; this line only says how it stands against the base. -->
      <p v-if="vsTitle" class="gp__wtline tabular" :title="vsTitle">
        <GitCompareArrows aria-hidden="true" />
        <i18n-t :keypath="aheadOfBase ? 'git.panel.aheadOf' : 'git.panel.upToDate'" :plural="aheadOfBase ?? 0" scope="global">
          <template #base><code class="gp__wtbase">{{ base }}</code></template>
        </i18n-t>
      </p>
      <div class="gp__wtbtns">
        <UiButton
          size="sm"
          :variant="showCommit ? 'secondary' : 'primary'"
          class="gp__wtmerge"
          :loading="running('merge')"
          :disabled="waiting || !!mergeBlocked"
          :title="mergeTitle"
          @click="mergeIntoBase"
        >
          <GitMerge v-if="!running('merge')" /><i18n-t keypath="git.panel.mergeInto" tag="span" class="gp__wtmerge-label" scope="global"><template #base><span class="gp__wtmerge-base">{{ base ?? t('git.panel.base') }}</span></template></i18n-t>
        </UiButton>
        <UiButton
          size="sm"
          class="gp__wtpr"
          :loading="running('pr')"
          :disabled="waiting || !!prBlocked"
          :title="prTitle"
          :aria-label="prLabel"
          @click="openPullRequest"
        >
          <GitPullRequestArrow v-if="!running('pr')" /><span class="gp__wtpr-label">{{ prLabel }}</span>
        </UiButton>
        <span class="gp__wtgap" />
        <UiMenu :items="stripMenu" placement="bottom-end" :width="220" :label="t('git.panel.moreWorktree')">
          <template #default="{ toggle: toggleMenu, open: menuOpen }">
            <UiIconButton size="sm" :label="t('git.panel.moreWorktree')" :active="menuOpen" @click="toggleMenu"><MoreHorizontal /></UiIconButton>
          </template>
        </UiMenu>
      </div>
    </div>

    <div v-if="isRepo" class="gp__branch">
      <template v-if="true">
        <GitBranchPopup :path="path">
          <template #default="{ toggle, open: menuOpen }">
            <button
              type="button"
              class="gp__branch-btn"
              :class="{ 'is-open': menuOpen }"
              aria-haspopup="dialog"
              :aria-expanded="menuOpen"
              :title="menuOpen ? undefined : t('git.panel.branch', { name: branchLabel })"
              @click="toggle"
            >
              <span v-if="running('checkout')" class="gp__spin" aria-hidden="true" />
              <GitBranch v-else aria-hidden="true" />
              <span class="gp__branch-name">{{ branchLabel }}</span>
              <ChevronDown class="gp__chev" aria-hidden="true" />
            </button>
          </template>
        </GitBranchPopup>
        <span v-if="upstream" class="gp__upstream" :title="t('git.panel.tracks', { name: upstream })">{{ upstream }}</span>
        <span v-else-if="repository" class="gp__upstream" :title="t('git.panel.repository', { name: repository })">{{ repositoryName }}</span>
        <UiButton
          v-else-if="status?.branch && terms.remotes"
          class="gp__publish"
          size="sm"
          variant="ghost"
          :loading="running('push')"
          :disabled="waiting || !canPublish"
          :title="publishTitle"
          @click="path && git.push(path)"
        >
          <CloudUpload />{{ t('git.panel.publish') }}
        </UiButton>
      </template>
    </div>

    <GitMergeBanner v-if="isRepo && path && status && operation" :path="path" :status="status" :operation="operation" />

    <div v-if="notice" class="gp__notice" :class="{ 'is-error': notice.error }" :role="notice.error ? 'alert' : 'status'">
      <CircleAlert v-if="notice.error" class="gp__notice-icon" aria-hidden="true" />
      <Check v-else class="gp__notice-icon" aria-hidden="true" />
      <div class="gp__notice-text selectable">
        <p class="gp__notice-title">{{ notice.title }}</p>
        <p v-if="notice.detail" class="gp__notice-detail">{{ notice.detail }}</p>
      </div>
      <UiIconButton v-if="notice.dismiss" size="sm" :label="t('git.panel.dismiss')" @click="git.dismiss()"><X /></UiIconButton>
    </div>

    <div ref="scroller" class="gp__scroll" @keydown="onListKey" @scroll.passive="onScroll">
      <template v-if="isRepo">
        <!-- Each group: its chevron (folds it), a checkbox that stages or unstages it whole, its name and count. -->
        <section v-if="staged.length" class="gp__sec">
          <div class="gp__sec-head">
            <button type="button" class="gp__sec-toggle" :aria-expanded="open.staged" @click="open.staged = !open.staged">
              <ChevronRight class="gp__caret" :class="{ 'is-open': open.staged }" aria-hidden="true" />
              <span class="gp__sec-room" aria-hidden="true" />
              <span>{{ t('git.panel.staged') }}</span>
              <span class="gp__count tabular">{{ staged.length }}</span>
            </button>
            <button
              type="button"
              role="checkbox"
              class="gp__check is-on"
              aria-checked="true"
              :aria-label="t('git.panel.unstageAll')"
              :title="t('git.panel.unstageAll')"
              :disabled="waiting"
              @click="unstageAll"
            >
              <Check aria-hidden="true" />
            </button>
          </div>
          <TransitionGroup
            v-show="open.staged"
            tag="ul"
            :name="listMotion"
            :css="!windowed(staged.length)"
            class="gp__list gp__files"
            role="list"
            data-list="staged"
            :style="padding(stagedRange, staged.length)"
          >
            <GitFileRow
              v-for="(f, i) in stagedRows"
              :key="f.path"
              :data-row="`staged:${stagedRange.start + i}`"
              :file="f"
              staged
              :root="path"
              :expanded="git.isExpanded(path!, gitFileKey(f.path, true))"
              :diff="repo?.diffs[gitFileKey(f.path, true)] ?? null"
              :confirming="false"
              :disabled="waiting"
              :picked="picked.has(gitFileKey(f.path, true))"
              :lock="lockOf(f.path)"
              :menu="menuFor(f, true)"
              :wide="actsOnPick(f, true)"
              @open="onRowClick($event, f, true)"
              @context="onRowContext(f, true)"
              @unstage="unstage(f)"
            />
          </TransitionGroup>
        </section>

        <template v-for="grp in changeGroups" :key="grp.id">
          <section v-if="grp.files.length" class="gp__sec">
            <div class="gp__sec-head">
              <button type="button" class="gp__sec-toggle" :aria-expanded="open[grp.id]" @click="open[grp.id] = !open[grp.id]">
                <ChevronRight class="gp__caret" :class="{ 'is-open': open[grp.id] }" aria-hidden="true" />
                <span class="gp__sec-room" aria-hidden="true" />
                <span>{{ grp.label }}</span>
                <span class="gp__count tabular">{{ grp.files.length }}</span>
              </button>
              <button
                type="button"
                role="checkbox"
                class="gp__check"
                aria-checked="false"
                :aria-label="t('git.panel.stageGroup', { group: grp.label })"
                :title="t('git.panel.stageGroup', { group: grp.label })"
                :disabled="waiting || grp.files.every(f => f.conflicted)"
                @click="stageGroup(grp.files)"
              />
              <div v-if="discardOn === grp.id" class="gp__sec-actions">
                <UiIconButton
                  v-if="discardable.length"
                  size="sm"
                  :label="t('git.panel.discardAllItem')"
                  :active="confirming === 'all'"
                  :disabled="waiting"
                  @click="confirming = confirming === 'all' ? null : 'all'"
                >
                  <Undo2 />
                </UiIconButton>
                <UiIconButton size="sm" :label="t('git.panel.stageAll')" :disabled="waiting || (conflicts > 0 && !discardable.length)" @click="stageAll"><Plus /></UiIconButton>
              </div>
            </div>

            <div v-if="confirming === 'all' && discardOn === grp.id" class="gp__ask" role="alertdialog" :aria-label="t('git.panel.discardAllTitle')" @keydown.esc.stop.prevent="confirming = null">
              <p>
                {{ t('git.panel.discardAsk', discardable.length) }}
                <template v-if="newFiles">{{ t('git.panel.newFilesDeleted', newFiles) }}</template>
                {{ t('git.panel.cantUndo') }}
              </p>
              <div class="gp__ask-btns">
                <UiButton size="sm" variant="ghost" @click="confirming = null">{{ t('git.panel.keep') }}</UiButton>
                <UiButton size="sm" variant="danger" :disabled="!!git.busy" @click="discardAll">{{ t('git.panel.discardAll') }}</UiButton>
              </div>
            </div>

            <TransitionGroup
              v-show="open[grp.id]"
              tag="ul"
              :name="listMotion"
              :css="!windowed(grp.files.length)"
              class="gp__list gp__files"
              role="list"
              :data-list="grp.id"
              :style="padding(grp.range, grp.files.length)"
            >
              <GitFileRow
                v-for="(f, i) in grp.rows"
                :key="f.path"
                :data-row="`${grp.id}:${grp.range.start + i}`"
                :file="f"
                :staged="false"
                :root="path"
                :expanded="git.isExpanded(path!, gitFileKey(f.path, false)) || (f.conflicted && mergeShown(f.path))"
                :diff="repo?.diffs[gitFileKey(f.path, false)] ?? null"
                :confirming="confirming === gitFileKey(f.path, false)"
                :disabled="waiting"
                :picked="picked.has(gitFileKey(f.path, false))"
                :lock="lockOf(f.path)"
                :menu="menuFor(f, false)"
                :wide="actsOnPick(f, false)"
                @open="onRowClick($event, f, false)"
                @context="onRowContext(f, false)"
                @stage="stage(f)"
                @ask="confirming = gitFileKey(f.path, false)"
                @cancel="confirming === gitFileKey(f.path, false) && (confirming = null)"
                @discard="discard(f)"
              />
            </TransitionGroup>
          </section>
        </template>

        <p v-if="clean" class="gp__quiet">{{ t('git.panel.noChanges') }}</p>

        <section v-if="locks.length" class="gp__sec">
          <div class="gp__sec-head">
            <button
              type="button"
              class="gp__sec-toggle"
              :aria-expanded="open.locks"
              :title="t('git.panel.locksTitle', { repo: repositoryName ?? t('git.panel.theRepository'), mine: locks.length - othersLocks }, othersLocks)"
              @click="open.locks = !open.locks"
            >
              <ChevronRight class="gp__caret" :class="{ 'is-open': open.locks }" aria-hidden="true" />
              <span>{{ t('git.panel.locks') }}</span>
              <span class="gp__count tabular">{{ locks.length }}</span>
            </button>
          </div>
          <ul v-show="open.locks" class="gp__list" role="list">
            <li
              v-for="l in locks"
              :key="l.path"
              class="gp__lock"
              :class="{ 'is-mine': l.mine }"
              :title="`${l.path}\n${lockSummary(l)}${l.time ? ` · ${new Date(l.time).toLocaleString(formatLocale())}` : ''}`"
            >
              <Lock class="gp__lock-icon" aria-hidden="true" />
              <span class="gp__lock-name">{{ fileName(l.path) }}</span>
              <span v-if="fileDir(l.path)" class="gp__lock-dir"><bdi>{{ fileDir(l.path) }}</bdi></span>
              <span class="gp__lock-who">{{ lockHolder(l) }}<template v-if="l.status === 'retained'"> · {{ t('git.panel.kept') }}</template></span>
              <span class="sr-only">{{ lockSummary(l) }}</span>
              <UiIconButton
                v-if="l.mine"
                size="sm"
                class="gp__lock-release"
                :label="t('git.panel.releaseLockOn', { name: fileName(l.path) })"
                :disabled="!!git.busy"
                @click="unlockFile(l.path)"
              >
                <LockOpen />
              </UiIconButton>
            </li>
          </ul>
        </section>
        <GitShelves v-if="terms.shelves && path" ref="shelvesView" :path="path" />

      </template>

      <div v-else-if="status" class="gp__empty">
        <i18n-t keypath="git.panel.notRepo" tag="p" scope="global"><template #name><strong>{{ ws.activeProject?.name ?? t('git.panel.thisFolder') }}</strong></template></i18n-t>
        <div class="gp__empty-actions">
          <UiMenu :items="initMenu" :width="248" :label="t('git.panel.init')">
            <template #default="{ toggle: toggleInit, open: initOpen }">
              <UiButton size="sm" :loading="running('init')" :aria-expanded="initOpen" aria-haspopup="menu" @click="toggleInit">
                {{ t('git.panel.init') }}<ChevronDown class="gp__init-chev" aria-hidden="true" />
              </UiButton>
            </template>
          </UiMenu>
        </div>
      </div>

      <div v-else-if="repo?.error" class="gp__empty">
        <p>{{ t('git.panel.couldNotRead') }}</p>
        <pre class="gp__error selectable">{{ repo.error }}</pre>
        <UiButton size="sm" @click="manualRefresh">{{ t('common.actions.retry') }}</UiButton>
      </div>

      <p v-else-if="path" class="gp__quiet">{{ t('git.panel.readingRepo') }}</p>
    </div>

    <!-- The commit box closes the island: message, then Commit (and Commit and push) with the other choices behind More. -->
    <form v-if="showCommit" class="gp__commit" @submit.prevent="commit">
      <textarea
        ref="messageBox"
        v-model="message"
        class="gp__message"
        rows="3"
        :placeholder="terms.message"
        :aria-label="terms.message"
        spellcheck="true"
        @keydown="onMessageKey"
      />
      <span class="gp__commit-hint" :class="{ 'is-warn': commitHint.warn, 'is-lock': commitHint.lock, 'is-waiting': commitHint.waiting }" :title="commitHint.title">
        <Lock v-if="commitHint.lock" class="gp__hint-icon" aria-hidden="true" />{{ commitHint.text }}
      </span>
      <div class="gp__commit-row">
        <UiButton
          variant="primary"
          type="submit"
          class="gp__commit-go"
          :loading="running('commit') || (pushesToo && running('push'))"
          :disabled="!canCommit"
          :title="`${commitTitle} (${mod}+Enter)`"
        >
          {{ commitLabel }}
        </UiButton>
        <UiButton
          v-if="terms.remotes && !pushesToo"
          class="gp__commit-push"
          :loading="running('push')"
          :disabled="!canCommit"
          :title="t('git.panel.andPush', { action: commitTitle })"
          :aria-label="commitsAll ? t('git.panel.commitAllPush') : t('git.panel.commitPush')"
          @click="commitAndPush"
        >
          <ArrowUp aria-hidden="true" />{{ t('git.branches.push') }}
        </UiButton>
        <UiMenu v-if="terms.amend || terms.shelves" :items="terms.amend ? commitMenu : shelveMenu" placement="top-end" :width="264" :label="t('git.panel.moreCommit')">
          <template #default="{ toggle, open: menuOpen }">
            <UiIconButton :label="t('git.panel.moreCommit')" :active="menuOpen" class="gp__commit-more" @click="toggle"><MoreHorizontal /></UiIconButton>
          </template>
        </UiMenu>
      </div>
    </form>

    <UiDialog :open="!!removing" :title="t('git.panel.removeTitle')" :width="440" :dismissible="!removeBusy" @close="removing = null">
      <template v-if="removing">
        <p class="gp__dlg">
          <i18n-t keypath="git.panel.removeAsk" scope="global"><template #folder><code class="gp__code selectable">{{ removing }}</code></template></i18n-t>
          {{ ' ' }}
          <i18n-t v-if="wtBranch" keypath="git.panel.branchStays" scope="global"><template #branch><code class="gp__code">{{ wtBranch }}</code></template></i18n-t>
          <template v-else>{{ t('git.panel.branchStaysUnnamed') }}</template>
          <template v-if="removeUsers.length">{{ ' ' }}{{ t('git.panel.chatsMove', removeUsers.length) }}</template>
        </p>
        <p v-if="removeError" class="gp__dlg gp__dlg--error selectable" role="alert">
          {{ removeError }}<template v-if="removeForce">{{ ' ' }}{{ t('git.panel.removeLoses') }}</template>
        </p>
      </template>
      <template #footer>
        <UiButton variant="ghost" data-autofocus :disabled="removeBusy" @click="removing = null">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton variant="danger" :loading="removeBusy" @click="removeWorktree">{{ removeForce ? t('git.panel.removeAnyway') : t('git.panel.removeTitle') }}</UiButton>
      </template>
    </UiDialog>
  </section>
</template>

<style scoped>
.gp {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

/* ---------- header ---------- */
.gp__head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  padding: 0 var(--space-2) 0 14px;
}
.gp__title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gp__title { display: flex; align-items: center; gap: var(--space-2); }
.gp__wt {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: var(--text-2xs);
  font-weight: 400;
  color: var(--fg-subtle);
}
.gp__wt svg { width: 12px; height: 12px; flex: none; stroke-width: 1.85; color: var(--accent-ink); }
.gp__wt-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gp__total { flex: none; margin-left: -2px; font-size: var(--text-xs); font-weight: 400; color: var(--fg-faint); }
.gp__vcs { flex: none; font-size: var(--text-2xs); font-weight: 400; color: var(--fg-faint); }
.gp__tools { flex: none; display: flex; align-items: center; gap: 2px; }

.gp__sync {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  color: var(--fg-subtle);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.gp__sync svg { width: 16px; height: 16px; stroke-width: 1.75; flex: none; }
.gp__sync:hover:not(:disabled) { background: var(--bg-hover); color: var(--fg); }
.gp__sync:active:not(:disabled) { background: var(--bg-active); }
.gp__sync:disabled { opacity: 0.4; }
.gp__sync-n { font-size: var(--text-xs); font-weight: 560; color: var(--fg); line-height: 1; }

.gp__spin {
  width: 12px;
  height: 12px;
  flex: none;
  border-radius: 50%;
  border: 1.75px solid var(--ripe-running);
  border-right-color: transparent;
  animation: gp-spin 0.75s linear infinite;
}
@keyframes gp-spin { to { transform: rotate(360deg); } }
.is-spun :deep(svg) { animation: gp-spin 0.45s var(--ease-out); }

/* ---------- worktree strip ---------- */
.gp__wtstrip {
  flex: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  margin: 0 var(--space-2) var(--space-2) var(--space-3);
  container-type: inline-size;
  padding: 6px var(--space-2) var(--space-2);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-md);
  background: var(--bg-panel);
}
.gp__wtline {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin: 0;
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  white-space: nowrap;
}
.gp__wtline > svg { width: 13px; height: 13px; flex: none; stroke-width: 1.75; color: var(--fg-subtle); }
.gp__wtbase { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg-muted); }
.gp__wtbtns { display: flex; align-items: center; gap: var(--space-1); min-width: 0; }
.gp__wtbtns :deep(svg) { flex: none; }
/* At narrow widths the base name truncates; the buttons keep their row. */
.gp__wtmerge { flex: 0 1 auto; min-width: 0; }
.gp__wtmerge-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gp__wtmerge-base { font-family: var(--font-mono); font-size: var(--text-xs); }
.gp__wtpr { flex: none; }
.gp__wtgap { flex: 1 1 0; min-width: 0; }
/* A narrow tool window: Pull request gives up its words first, then Merge's base name truncates. */
@container (max-width: 270px) {
  .gp__wtpr-label { display: none; }
}

.gp__dlg { margin: 0; font-size: var(--text-sm); line-height: var(--leading-normal); color: var(--fg-muted); }
.gp__dlg + .gp__dlg { margin-top: var(--space-3); }
.gp__dlg--error { color: var(--ripe-error-fg); }
.gp__code { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg); word-break: break-all; }

/* ---------- branch row ---------- */
.gp__branch {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 28px;
  padding: 0 var(--space-2) var(--space-1);
}
.gp__branch-menu { min-width: 0; flex: 0 1 auto; }
.gp__branch-menu :deep(.menu__pop) { max-height: min(60vh, 420px); overflow-y: auto; }
.gp__branch-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  height: 26px;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  color: var(--fg-muted);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.gp__branch-btn:hover:not(:disabled), .gp__branch-btn.is-open { background: var(--bg-hover); color: var(--fg); }
.gp__branch-btn:disabled { opacity: 0.55; }
.gp__branch-btn svg { width: 13px; height: 13px; flex: none; stroke-width: 1.75; color: var(--fg-subtle); }
.gp__branch-btn .gp__chev { width: 12px; height: 12px; color: var(--fg-faint); }
.gp__branch-name {
  min-width: 0;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gp__upstream {
  flex: 1 1 0;
  min-width: 0;
  padding-right: var(--space-1);
  text-align: right;
  font-family: var(--font-mono);
  font-size: var(--text-2xs);
  color: var(--fg-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gp__publish { flex: none; margin-left: auto; }

.gp__new-branch { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--space-1); padding-left: 6px; }
.gp__new-branch > svg { width: 13px; height: 13px; flex: none; stroke-width: 1.75; color: var(--fg-subtle); }
.gp__new-input {
  flex: 1;
  min-width: 0;
  height: 26px;
  margin: 0 2px 0 var(--space-1);
  padding: 0 var(--space-2);
  background: var(--bg-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.gp__new-input::placeholder { color: var(--fg-faint); font-family: var(--font-ui); }

/* ---------- result strip ---------- */
.gp__notice {
  flex: none;
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: 0 var(--space-2) var(--space-2) var(--space-3);
  padding: 6px 4px 6px var(--space-2);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
}
.gp__notice.is-error {
  border-color: color-mix(in oklch, var(--ripe-error) 35%, transparent);
  background: color-mix(in oklch, var(--ripe-error) 10%, transparent);
}
.gp__notice-icon { width: 14px; height: 14px; flex: none; margin-top: 2px; stroke-width: 1.85; color: var(--ripe-queued-fg); }
.gp__notice.is-error .gp__notice-icon { color: var(--ripe-error-fg); }
.gp__notice-text {
  flex: 1;
  min-width: 0;
  max-height: 132px;
  overflow: auto;
  font-size: var(--text-xs);
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.gp__notice-title { margin: 0; font-weight: 560; color: var(--fg); }
.gp__notice-detail { margin: 1px 0 0; color: var(--fg-subtle); white-space: pre-wrap; }
/* Failures keep git's own words (paths, commands), so the detail reads as output. */
.gp__notice.is-error .gp__notice-detail { font-family: var(--font-mono); color: var(--fg-muted); }

/* ---------- commit box: the foot of the island ---------- */
.gp__commit {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border-top: 1px solid var(--line-soft);
}
.gp__message {
  display: block;
  width: 100%;
  min-height: 74px;
  padding: 9px 11px;
  resize: none;
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: var(--text-sm);
  line-height: 1.5;
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.gp__message::placeholder { color: var(--fg-faint); }
.gp__message:focus-visible, .gp__new-input:focus-visible { outline: none; }
.gp__message:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.gp__new-input:focus { border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.gp__commit-row { display: flex; align-items: center; gap: 6px; margin-top: 2px; }
.gp__commit-go { flex: 1; min-width: 0; }
.gp__commit-go :deep(.btn__label), .gp__commit-go { overflow: hidden; text-overflow: ellipsis; }
.gp__commit-push { flex: none; background: transparent; }
.gp__commit-hint {
  min-width: 0;
  padding: 0 2px;
  font-size: var(--text-xs);
  color: var(--fg-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gp__commit-hint.is-warn { color: var(--ripe-error-fg); }
/* Someone else's lock: a word with them, not an error. */
.gp__commit-hint.is-lock, .gp__commit-hint.is-waiting { color: var(--ripe-waiting-fg); }
.gp__hint-icon { width: 12px; height: 12px; margin-right: 4px; vertical-align: -1.5px; stroke-width: 1.85; }
.gp__commit-more { flex: none; }

/* ---------- lists ---------- */
.gp__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 0 var(--space-3);
}
.gp__sec { padding-top: 2px; }
.gp__sec + .gp__sec, .gp__quiet + .gp__sec { margin-top: var(--space-1); }
/* A group's head: chevron, checkbox, name and count. The toggle spans the row; the checkbox sits over the room left for it. */
.gp__sec-head { position: relative; display: flex; align-items: center; height: 30px; margin: 0 6px; padding-right: 6px; }
.gp__sec-toggle {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 100%;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--fg-subtle);
  text-align: left;
}
.gp__sec-toggle:hover { color: var(--fg); }
.gp__sec-room { flex: none; width: 14px; height: 14px; }
.gp__caret { width: 12px; height: 12px; flex: none; margin-right: 2px; color: var(--fg-faint); transition: transform var(--dur-fast) var(--ease-out); }
.gp__caret.is-open { transform: rotate(90deg); }
.gp__count { margin-left: 2px; font-weight: 500; color: var(--fg-faint); }
.gp__check {
  position: absolute;
  top: 8px;
  left: calc(var(--space-2) + 20px);
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  border-radius: var(--radius-xs);
  box-shadow: inset 0 0 0 1.5px var(--line-strong);
  color: var(--accent-fg);
  transition: background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.gp__check:hover:not(:disabled) { box-shadow: inset 0 0 0 1.5px var(--fg-subtle); }
.gp__check.is-on { background: var(--paint-accent); box-shadow: none; }
.gp__check.is-on:hover:not(:disabled) { background: var(--paint-accent-hover); }
.gp__check:disabled { opacity: 0.5; }
.gp__check svg { width: 10px; height: 10px; stroke-width: 3; }
/* The group's own actions: there when the head is pointed at or holds the keyboard. */
.gp__sec-actions { flex: none; display: flex; align-items: center; gap: 1px; opacity: 0; transition: opacity var(--dur-fast) var(--ease-out); }
.gp__sec-head:hover .gp__sec-actions, .gp__sec-head:focus-within .gp__sec-actions, .gp__sec-actions:has([aria-pressed='true']) { opacity: 1; }
.gp__list { list-style: none; margin: 2px 0 0; padding: 0; display: grid; gap: 1px; }
/* Staged, unstaged, discarded or committed from here: the row folds away in place while its new row
   unfolds in the other list, so the lists trade the height and nothing below jumps. */
.gp__files { display: block; }
.gp__files > .gf + .gf { margin-top: 1px; }
.gp-row-enter-active, .gp-row-leave-active {
  overflow: hidden;
  transition: height var(--dur-med) var(--ease-out), margin-top var(--dur-med) var(--ease-out), opacity var(--dur-med) var(--ease-out);
}
.gp-row-leave-active { pointer-events: none; }
.gp__files > .gp-row-enter-from, .gp__files > .gp-row-leave-to { height: 0; margin-top: 0; opacity: 0; }
.gp-row-enter-to, .gp-row-leave-from { height: var(--gf-row-h); }
.gp-row-move { transition: transform var(--dur-med) var(--ease-out); }

/* ---------- locks ---------- */
.gp__lock {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 28px;
  margin: 0 6px;
  padding: 0 3px 0 var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  transition: background var(--dur-fast) var(--ease-out);
}
.gp__lock:hover, .gp__lock:has(:focus-visible) { background: var(--bg-hover); }
.gp__lock-icon { width: 13px; height: 13px; flex: none; margin: 0 1.5px; stroke-width: 1.85; color: var(--ripe-waiting-fg); }
.gp__lock.is-mine .gp__lock-icon { color: var(--accent-ink); }
.gp__lock-name { flex: 0 1 auto; min-width: 0; color: var(--fg-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gp__lock-dir {
  flex: 1 1 0;
  min-width: 0;
  direction: rtl;
  text-align: left;
  font-family: var(--font-mono);
  font-size: var(--text-2xs);
  color: var(--fg-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gp__lock-who {
  flex: none;
  max-width: 40%;
  margin-left: auto;
  padding-right: 3px;
  font-size: var(--text-2xs);
  color: var(--fg-subtle);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* Your own lock: the release button takes the holder's place on hover or focus, so every row keeps one right edge. */
.gp__lock-release { position: absolute; right: 3px; top: 3px; opacity: 0; transition: opacity var(--dur-fast) var(--ease-out); }
.gp__lock:hover .gp__lock-release, .gp__lock:has(:focus-visible) .gp__lock-release { opacity: 1; }
.gp__lock.is-mine:hover .gp__lock-who, .gp__lock.is-mine:has(:focus-visible) .gp__lock-who { visibility: hidden; }

.gp__ask {
  margin: 2px 6px var(--space-2);
  padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
  border: 1px solid color-mix(in oklch, var(--ripe-error) 35%, transparent);
  border-radius: var(--radius-md);
  background: color-mix(in oklch, var(--ripe-error) 8%, transparent);
}
.gp__ask p { margin: 0; font-size: var(--text-xs); line-height: var(--leading-normal); color: var(--fg-muted); }
.gp__ask-btns { display: flex; justify-content: flex-end; gap: var(--space-1); margin-top: var(--space-2); }

.gp__quiet { margin: 0; padding: var(--space-3) var(--space-2) var(--space-2) 14px; font-size: var(--text-sm); color: var(--fg-subtle); }

.gp__empty { padding: var(--space-4) var(--space-3) var(--space-3) 14px; display: grid; justify-items: start; gap: var(--space-3); }
.gp__empty p { margin: 0; font-size: var(--text-sm); line-height: var(--leading-normal); color: var(--fg-subtle); }
.gp__empty strong { font-weight: 600; color: var(--fg-muted); }
.gp__empty-actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.gp__init-chev { width: 14px; height: 14px; margin-inline: var(--space-1) calc(-1 * var(--space-1)); stroke-width: 2; color: var(--fg-muted); }
.gp__error {
  width: 100%;
  max-height: 160px;
  margin: 0;
  padding: var(--space-2) var(--space-3);
  overflow: auto;
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  font-size: var(--text-xs);
  line-height: 1.6;
  color: var(--fg-muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

</style>
