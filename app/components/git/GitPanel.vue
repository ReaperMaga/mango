<script setup lang="ts">
import {
  ArrowDown, ArrowDownToLine, ArrowUp, Bot, Check, ChevronDown, ChevronRight, CircleAlert, CloudDownload, CloudUpload, Copy, EyeOff, FileText,
  FolderGit2, FolderMinus, FolderOpen, FolderSearch, FolderTree, GitCompareArrows, GitMerge, GitPullRequestArrow, Globe, Lock, LockOpen, Minus,
  MoreHorizontal, Plus, RefreshCw, SquareTerminal, Trash2, Undo2, X,
} from 'lucide-vue-next'
import type { GitFile, VcsLock } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { useWorkspace } from '~/stores/workspace'
import { gitFileKey, useGit, type GitAction } from '~/stores/git'
import { useThreads } from '~/stores/threads'
import { useFiles } from '~/stores/files'
import { useBrowser } from '~/stores/browser'
import { call } from '~/composables/useBackend'
import { useForge } from '~/stores/forge'
import { formatLocale } from '~/i18n'
import { diffTabId, isDiffTab } from '~/utils/diffTabs'
import { isMod, modLabel } from '~/composables/useShortcuts'
import { lockHolder, lockSummary, resultLines, vcsTerms } from '~/utils/vcs'
import { rowWindow, scrollToRow, type RowRange } from '~/utils/rowWindow'
import { filterChanges } from '~/utils/changeFilter'
import { keepPicked, pickPlan, pickRange } from '~/utils/gitSelection'
import { isEnvPath, parseEnvPath } from '~/utils/envPath'
import { isBrowserFile } from '~/utils/fileIcons'
import { worktreeName } from '~/utils/worktrees'
import { sameFolder, toggleWorktreesPopup, useWorktrees } from '~/composables/useWorktrees'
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
/** Which version control the folder is under (and where its root is, when that is another folder): heads the ⋯ menu. */
const vcsTitle = computed(() => (repository.value
  ? `${terms.value.name} · ${repository.value}`
  : status.value?.root && !sameFolder(status.value.root, path.value) ? `${terms.value.name} · ${status.value.root}` : terms.value.name))
const isUnity = computed(() => status.value?.vcs === 'plastic')
const staged = computed(() => git.stagedFiles(path.value))
const changes = computed(() => git.changedFiles(path.value))
const query = ref('')
const visible = computed(() => filterChanges(staged.value, changes.value, query.value))
/** One row per file, ticked when all of it goes into the next commit. */
interface Row { path: string; file: GitFile; staged: boolean; partial: boolean }
const isNew = (f: GitFile) => !f.conflicted && (f.worktree === '?' || f.index === 'A')
const byPath = (a: Row, b: Row) => Number(b.file.conflicted) - Number(a.file.conflicted) || (a.path < b.path ? -1 : 1)
/** Edits to files under version control (conflicts first), then the new files. Ticking a file never moves its row. */
const lists = computed(() => {
  const changed: Row[] = []
  const added: Row[] = []
  const seen = new Set<string>()
  for (const file of [...visible.value.changes, ...visible.value.staged]) {
    if (seen.has(file.path)) continue
    seen.add(file.path)
    const staged = !!file.index && !file.worktree && !file.conflicted
    ;(isNew(file) ? added : changed).push({ path: file.path, file, staged, partial: !!file.index && !!file.worktree && !file.conflicted })
  }
  return { changed: changed.sort(byPath), new: added.sort(byPath) }
})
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

/** The file (its path) that is asking before it is discarded. */
const confirming = ref<string | null>(null)
/** The rows picked for a menu of actions (paths): Ctrl/⌘-click adds one, Shift-click takes a run. */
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

watch(path, () => {
  query.value = ''
  confirming.value = null
  picked.value = new Set()
  anchor.value = null
  void refresh()
}, { immediate: true })

/* ---------- a linked worktree against its base (the same actions and words as the Worktrees popup) ---------- */

const threads = useThreads()
const wts = useWorktrees()
/** The linked git worktree in view, as the project's worktree list has it (Unity VCS has no strip). */
const stripTree = computed(() => (linkedWorktree.value && isRepo.value && status.value?.vcs === 'git'
  ? wts.list.value.find(w => sameFolder(w.path, path.value)) ?? null
  : null))
const showStrip = computed(() => !!stripTree.value)
const wtBranch = computed(() => status.value?.branch ?? null)
/** The branch it was made from (or the main folder's): what it is compared with and merges into. */
const base = computed(() => (stripTree.value ? wts.baseOf(stripTree.value) : null))
/** Commits here that the base lacks, and the base's that are not here; null when they can't be read. */
const aheadOfBase = computed(() => repo.value?.vsBase?.ahead ?? null)
const behindBase = computed(() => repo.value?.vsBase?.behind ?? null)
const vsTitle = computed(() => {
  if (aheadOfBase.value === null || !base.value) return null
  const names = { name: wtBranch.value ?? t('git.panel.thisWorktree'), base: base.value }
  return aheadOfBase.value === 0 ? t('git.panel.upToDateTitle', names) : t('git.panel.aheadOfTitle', names, aheadOfBase.value)
})

const mergeBlocked = computed(() => (stripTree.value ? wts.mergeBlocked(stripTree.value) : null))
const mergeTitle = computed(() => (stripTree.value ? wts.mergeTitle(stripTree.value) : ''))
function mergeIntoBase() {
  if (stripTree.value) void wts.merge(stripTree.value)
}

/** GitHub's pull request or GitLab's merge request, by the remotes of the folder in view. */
const forge = useForge()
watch(path, p => forge.ensure(p), { immediate: true })
const prLabel = computed(() => wts.prLabel.value)
const prBlocked = computed(() => (stripTree.value ? wts.prBlocked(stripTree.value) : null))
const prTitle = computed(() => (stripTree.value ? wts.prTitle(stripTree.value) : ''))
function openPullRequest() {
  if (stripTree.value) void wts.openPullRequest(stripTree.value)
}

const stripMenu = computed<MenuItem[]>(() => {
  const w = stripTree.value
  if (!w) return []
  const blocked = wts.updateBlocked(w)
  // The foot holds Merge and Pull request once everything is committed; until then they are here.
  const next: MenuItem[] = showCommit.value ? [
    { label: t('git.panel.mergeInto', { base: base.value ?? t('git.panel.base') }), icon: GitMerge, disabled: waiting.value || !!mergeBlocked.value, hint: mergeBlocked.value ?? undefined, onSelect: mergeIntoBase },
    { label: prLabel.value, icon: GitPullRequestArrow, disabled: waiting.value || !!prBlocked.value, hint: prBlocked.value ?? undefined, onSelect: openPullRequest },
  ] : []
  return [
    ...next,
    { label: t('worktrees.menu.update', { base: base.value ?? t('git.panel.base') }), icon: ArrowDownToLine, disabled: !!git.busy || !!blocked, hint: blocked ?? undefined, onSelect: () => void wts.update(w) },
    { label: t('git.panel.showWorktrees'), icon: FolderTree, divider: true, onSelect: () => toggleWorktreesPopup(true) },
    { label: t('git.panel.revealInFiles'), icon: FolderOpen, onSelect: () => ws.openTool('files') },
    { label: t('git.panel.openTerminal'), icon: SquareTerminal, onSelect: () => wts.openTerminal(w) },
    { label: t('worktrees.menu.remove', { term: wts.term.value }), icon: FolderMinus, danger: !wts.working(w), divider: true, disabled: !!git.busy || wts.working(w), onSelect: () => wts.askRemove(w) },
  ]
})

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
const messageBox = ref<{ focus: () => void } | null>(null)

/** Nothing staged: the button stages everything first, like "Commit all" elsewhere. */
const commitsAll = computed(() => staged.value.length === 0 && changes.value.length > 0)
/** Everything but a message: the button is on, and without a message it leads to the field. */
const ready = computed(() => !visible.value.hiddenCommitFiles && !git.busy && conflicts.value === 0 && (staged.value.length > 0 || changes.value.length > 0 || operation.value?.kind === 'merge'))
const canCommit = computed(() => ready.value && !!message.value.trim())
/** Unity VCS: files the next checkin takes that someone else has locked. It will likely be refused; warn, don't block. */
const lockedOut = computed(() => (terms.value.locks
  ? (staged.value.length ? staged.value : changes.value).map(f => lockOf(f.path)).filter((l): l is VcsLock => !!l && !l.mine)
  : []))
/** What stands in the way of the commit, or is worth knowing before it; null when there is nothing to say. */
const commitHint = computed<{ text: string; waiting?: boolean; title?: string } | null>(() => {
  if (conflicts.value) return { text: t('git.panel.resolveConflicts', conflicts.value), waiting: true }
  if (visible.value.hiddenCommitFiles) return { text: t('git.panel.clearBeforeCommit'), waiting: true }
  const out = lockedOut.value
  if (out.length) {
    const first = out[0]!
    const name = first.path.slice(first.path.lastIndexOf('/') + 1)
    return {
      text: out.length === 1 ? t('git.panel.lockedBy', { name, who: lockHolder(first) }) : t('git.panel.lockedByOthers', out.length),
      waiting: true,
      title: `${out.map(l => `${l.path}: ${lockSummary(l)}`).join('\n')}\n${t('git.panel.refused')}`,
    }
  }
  if (operation.value?.kind === 'merge') return { text: t('git.merge.commitHint') }
  return null
})
/** The button pushes after committing: chosen in its menu and kept, where the system has remotes to push to. */
const pushesToo = computed(() => terms.value.remotes && ws.commitAndPush)
const commitLabel = computed(() => {
  if (pushesToo.value) return commitsAll.value ? t('git.panel.commitAllPush') : t('git.panel.commitPush')
  if (commitsAll.value) return terms.value.commitAll
  if (!staged.value.length) return terms.value.commit
  return t(isUnity.value ? 'git.panel.checkInFiles' : 'git.panel.commitFiles', staged.value.length)
})
const commitTitle = computed(() => {
  if (ready.value && !message.value.trim()) return t(isUnity.value ? 'git.panel.needComment' : 'git.panel.needMessage')
  if (isUnity.value) return commitsAll.value ? t('git.panel.stageAndCheckIn') : t('git.panel.checkInStaged')
  const action = commitsAll.value ? t('git.panel.stageAndCommit') : t('git.panel.commitStaged')
  return pushesToo.value ? t('git.panel.andPush', { action }) : action
})
/** A rebase, cherry-pick or revert makes its own commits (Continue, in the banner). */
const showCommit = computed(() => isRepo.value && (!operation.value || operation.value.kind === 'merge') && (!clean.value || !!message.value || !!operation.value))

function commit() {
  const at = path.value
  if (ready.value && !message.value.trim()) return messageBox.value?.focus()
  if (!canCommit.value || !at) return
  const push = pushesToo.value
  void git.commit(at).then(ok => (ok && push ? git.push(at) : ok))
}
/** The button beside Commit: this once, commit and then push (as the menu's choice does for every commit). */
function commitAndPush() {
  const at = path.value
  if (ready.value && !message.value.trim()) return messageBox.value?.focus()
  if (!canCommit.value || !at || !terms.value.remotes) return
  void git.commit(at).then(ok => (ok ? git.push(at) : ok))
}
function onMessageKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && isMod(e)) {
    e.preventDefault()
    commit()
  }
}
/** Unity VCS: the Shelves section, whose form the commit menu opens with the comment typed so far. */
const shelvesView = ref<{ start: (comment?: string) => void } | null>(null)
const canShelve = computed(() => !visible.value.hiddenCommitFiles && !git.busy && (staged.value.length > 0 || changes.value.length > 0))
const commitMenu = computed<MenuItem[]>(() => [{
  label: t('git.panel.alwaysPush'),
  check: 'checkbox',
  checked: ws.commitAndPush,
  onSelect: () => { ws.commitAndPush = !ws.commitAndPush; ws.persist() },
}, {
  label: t('git.panel.amend'),
  divider: true,
  hint: message.value.trim() ? t('git.panel.amendReplace') : t('git.panel.amendKeep'),
  disabled: visible.value.hiddenCommitFiles || !status.value?.head || !!git.busy || conflicts.value > 0,
  onSelect: () => { if (path.value) void git.commit(path.value, { amend: true }) },
}])

/* ---------- files ---------- */

const open = reactive({ changed: true, new: true, locks: true })

/** Show the file's diff as a tab in the main pane; a conflicted one opens in the merge editor. */
function toggle(file: GitFile, isStaged = !file.worktree && !file.conflicted) {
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
/** A row's checkbox: ticked at once (the store shows it done) while git catches up. */
function stage(file: GitFile) {
  if (path.value) void git.stage(path.value, [file.path])
}
function unstage(file: GitFile) {
  if (path.value) void git.unstage(path.value, [file.path])
}
function stageAll() {
  if (!path.value) return
  // Staging a conflicted file marks it resolved, so "all" leaves those for a deliberate click.
  if (conflicts.value) {
    if (discardable.value.length) void git.stage(path.value, discardable.value.map(f => f.path))
  } else {
    void git.stage(path.value)
  }
}
/** A group's box: ticks every file in it (conflicts stay for a deliberate click), or clears it when all are ticked. */
function toggleGroup(rows: Row[]) {
  const at = path.value
  if (!at) return
  if (rows.every(r => r.staged)) {
    void git.unstage(at, !query.value.trim() && rows.length === staged.value.length ? [] : rows.map(r => r.path))
    return
  }
  const paths = rows.filter(r => !r.staged && !r.file.conflicted).map(r => r.path)
  if (paths.length) void git.stage(at, paths)
}
function discard(file: GitFile) {
  confirming.value = null
  if (path.value) void git.discard(path.value, [file.path])
}
/** Everything not staged goes: one question for all of it. */
function askDiscardAll() {
  const at = path.value
  if (!at || !discardable.value.length) return
  ws.confirm = {
    title: t('git.panel.discardAllTitle'),
    body: `${t('git.panel.discardAsk', discardable.value.length)}${newFiles.value ? ` ${t('git.panel.newFilesDeleted', newFiles.value)}` : ''} ${t('git.panel.cantUndo')}`,
    label: t('git.panel.discardAll'),
    danger: true,
    run: () => void git.discard(at),
  }
}
/** What the tool's row has no button for. */
const moreMenu = computed<MenuItem[]>(() => [
  { label: t('common.actions.refresh'), icon: RefreshCw, group: vcsTitle.value, onSelect: () => void manualRefresh() },
  { label: t('git.panel.stageAll'), icon: Plus, divider: true, disabled: waiting.value || !changes.value.length || (conflicts.value > 0 && !discardable.value.length), onSelect: stageAll },
  { label: t('git.panel.discardAllItem'), icon: Undo2, danger: true, disabled: waiting.value || !discardable.value.length, onSelect: askDiscardAll },
])

/* ---------- picked rows ---------- */

/** Every row on screen, in the order the lists draw them: a Shift-click or Shift-arrow takes the run between it and the last row picked. */
const rowsInView = computed<Row[]>(() => [...(open.changed ? lists.value.changed : []), ...(open.new ? lists.value.new : [])])
const pickedRows = computed(() => rowsInView.value.filter(r => picked.value.has(r.path)))
/** What the pick can do, per kind (the four picked logs of a folder: stage, discard, ignore and delete all four). */
const plan = computed(() => pickPlan(pickedRows.value.flatMap(({ path: p, file: f }) => {
  const side = (isStaged: boolean) => ({ key: gitFileKey(p, isStaged), path: p, staged: isStaged, index: f.index, worktree: f.worktree, conflicted: f.conflicted })
  return [...(f.index && !f.conflicted ? [side(true)] : []), ...(f.worktree || f.conflicted ? [side(false)] : [])]
})))
/** The files the pick names. */
const pickedFiles = computed(() => pickedRows.value.map(r => r.path))

/* A discarded or committed file leaves its list: what is left of the pick is what a menu can act on.
   The rows are read only while something is picked: walking a large working tree for nothing costs. */
watch([() => repo.value?.status, () => open.changed, () => open.new], () => {
  if (!picked.value.size) return
  const live = rowsInView.value.map(r => r.path)
  const kept = keepPicked(picked.value, live)
  if (kept.length !== picked.value.size) picked.value = new Set(kept)
  if (anchor.value && !live.includes(anchor.value)) anchor.value = null
}, { flush: 'sync' })

watch(query, () => {
  clearPick()
  confirming.value = null
  if (scroller.value) scroller.value.scrollTop = 0
})

function clearPick() {
  picked.value = new Set()
  anchor.value = null
}
function pickOnly(key: string) {
  picked.value = new Set([key])
  anchor.value = key
}
function pickAll() {
  picked.value = new Set(rowsInView.value.map(r => r.path))
  anchor.value = rowsInView.value[0]?.path ?? null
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
  const run = pickRange(rowsInView.value.map(r => r.path), anchor.value, key)
  picked.value = new Set(run.length ? run : [key])
}

/** A click on a row: its diff, or (with Ctrl/⌘ or Shift) its place in the pick. */
function onRowClick(e: MouseEvent, row: Row) {
  if (isMod(e)) return togglePick(row.path)
  if (e.shiftKey) return pickTo(row.path)
  pickOnly(row.path)
  toggle(row.file)
}
/** A right-click outside the pick takes that row; inside it, the menu keeps the pick. */
function onRowContext(row: Row) {
  if (!picked.value.has(row.path)) return pickOnly(row.path)
  if (!anchor.value) anchor.value = row.path
}
/** Whether this row's menu acts on the whole pick: several rows are picked, and this one is among them. */
const actsOnPick = (row: Row) => picked.value.size > 1 && picked.value.has(row.path)
/** A picked row's menu acts on the whole pick; one row picked keeps its own menu (diff, ignore, lock, …). */
const menuFor = (row: Row): MenuItem[] | null => (actsOnPick(row) ? pickedMenu() : fileMenu(row))
/** The row whose diff (or conflict) is in front. */
const isOpen = (row: Row) => git.isExpanded(path.value!, gitFileKey(row.path, false)) || git.isExpanded(path.value!, gitFileKey(row.path, true)) || (row.file.conflicted && mergeShown(row.path))

function stagePicked() {
  const at = path.value
  if (at && plan.value.stage.length) void git.stage(at, plan.value.stage)
}
function unstagePicked() {
  const at = path.value
  if (at && plan.value.unstage.length) void git.unstage(at, plan.value.unstage)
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
      void git.discard(at, paths)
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
function fileMenu({ file, staged: isStaged, partial }: Row): MenuItem[] | null {
  if (file.conflicted && path.value && status.value?.vcs !== 'plastic') return conflictMenu(file)
  const at = path.value
  if (!at) return null
  const code = isStaged ? file.index : file.worktree
  const isDir = file.path.endsWith('/')
  const rel = file.path.replace(/\/+$/, '')
  const there = onDisk(file)
  const untracked = !isStaged && code === '?'
  const items: MenuItem[] = [{ label: t('git.panel.openDiff'), icon: GitCompareArrows, onSelect: () => toggle(file) }]
  if (partial) items.push({ label: t('git.panel.openStagedDiff'), icon: GitCompareArrows, onSelect: () => toggle(file, true) })
  if (there && !isDir) items.push({ label: t('git.diff.openFile'), icon: FileText, onSelect: () => openWorkingFile(rel) })
  if (there && !isDir && !isEnvPath(at) && isBrowserFile(rel)) {
    items.push({ label: t('files.menu.openInBrowser'), icon: Globe, onSelect: () => void useBrowser().openLocalFile(at, rel) })
  }
  items.push(isStaged
    ? { label: t('git.unstage'), icon: Minus, divider: true, disabled: waiting.value, onSelect: () => unstage(file) }
    : { label: t('git.stage'), icon: Plus, divider: true, disabled: waiting.value, onSelect: () => stage(file) })
  if (partial) items.push({ label: t('git.unstage'), icon: Minus, disabled: waiting.value, onSelect: () => unstage(file) })
  if (!isStaged && !untracked && !file.conflicted) {
    items.push({ label: t('git.panel.discardItem'), icon: Undo2, disabled: waiting.value, onSelect: () => { confirming.value = file.path } })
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

/** A list longer than this has only the rows in view (and a few either side) in the DOM. */
const WINDOW_FROM = 200
/** A file row's height. */
const ROW_H = 28
const windowed = (count: number) => count > WINDOW_FROM

type ListName = 'changed' | 'new'
const scroller = ref<HTMLElement | null>(null)
/** Where the scroller is, and where each list starts inside it; read from the DOM, written only when changed. */
const view = reactive({ scrollTop: 0, height: 0, changed: 0, new: 0 })
const listEl = (list: ListName) => scroller.value?.querySelector<HTMLElement>(`[data-list="${list}"]`) ?? null
function measure() {
  const el = scroller.value
  if (!el) return
  const set = (key: keyof typeof view, value: number) => { if (view[key] !== value) view[key] = value }
  set('scrollTop', el.scrollTop)
  set('height', el.clientHeight)
  const top = el.getBoundingClientRect().top - el.scrollTop
  for (const list of ['changed', 'new'] as const) {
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
  return rowWindow({ scrollTop: view.scrollTop, viewport: view.height, listTop: view[list], count, stride: ROW_H, overscan: 12 })
}
/** The groups, as the template draws them. */
const groups = computed(() => ([['changed', t('git.panel.changed')], ['new', t('git.panel.new')]] as const).map(([id, label]) => {
  const all = lists.value[id]
  const range = rangeOf(id, all.length, open[id])
  return { id, label, all, range, rows: all.slice(range.start, range.end), full: all.every(r => r.staged), some: all.some(r => r.staged || r.partial) }
}).filter(g => g.all.length))
/** The rows not drawn keep their room as padding, so the scrollbar is the whole list's. */
const padding = (r: RowRange, count: number) => (windowed(count)
  ? { paddingTop: `${r.start * ROW_H}px`, paddingBottom: `${Math.max(0, count - r.end) * ROW_H}px` }
  : undefined)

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
  const walk = groups.value.filter(g => open[g.id]).map(g => [g.id, g.all.length] as [ListName, number])
  const which = walk.findIndex(([name]) => name === list)
  if (which < 0) return
  const down = e.key === 'ArrowDown'
  let index = Number(n) + (down ? 1 : -1)
  let target = walk[which]!
  if (index < 0 || index >= target[1]) {
    const other = walk[which + (down ? 1 : -1)]
    if (!other) return
    target = other
    index = down ? 0 : other[1] - 1
  }
  const there = lists.value[target[0]][index]
  if (!there) return
  e.preventDefault()
  if (e.shiftKey) {
    const here = lists.value[list][Number(n)]
    if (!anchor.value || !here || !picked.value.has(here.path)) anchor.value = here?.path ?? there.path
    pickTo(there.path)
  } else {
    pickOnly(there.path)
  }
  void focusRow(target[0], index)
}
async function focusRow(list: ListName, index: number) {
  const el = scroller.value
  const ul = listEl(list)
  if (!el || !ul) return
  const listTop = ul.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
  const to = scrollToRow({ scrollTop: el.scrollTop, viewport: el.clientHeight, listTop, stride: ROW_H, index, rowHeight: ROW_H })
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
  <section class="m-tool gp" :aria-label="t('git.changes')">
    <div v-if="isRepo" class="m-tool__r">
      <UiSearch v-model="query" :label="t('git.panel.filterFiles')" />
      <template v-if="terms.remotes">
        <UiIconButton class="gp__wide" :label="t('git.panel.fetch')" :disabled="waiting" @click="path && git.fetch(path)">
          <span v-if="running('fetch')" class="btn__spin" aria-hidden="true" /><CloudDownload v-else />
        </UiIconButton>
        <template v-if="upstream">
          <UiIconButton :label="pullTitle" :count="behind" :disabled="waiting" @click="path && git.pull(path)">
            <span v-if="running('pull')" class="btn__spin" aria-hidden="true" /><ArrowDown v-else />
          </UiIconButton>
          <UiIconButton :label="pushTitle" :count="ahead" :disabled="waiting" @click="path && git.push(path)">
            <span v-if="running('push')" class="btn__spin" aria-hidden="true" /><ArrowUp v-else />
          </UiIconButton>
        </template>
        <UiIconButton v-else :label="publishTitle" :disabled="waiting || !canPublish" @click="path && git.push(path)">
          <span v-if="running('push')" class="btn__spin" aria-hidden="true" /><CloudUpload v-else />
        </UiIconButton>
      </template>
      <UiIconButton v-else :label="updateTitle" :count="behind" :disabled="waiting" @click="path && git.pull(path)">
        <span v-if="running('pull')" class="btn__spin" aria-hidden="true" /><ArrowDown v-else />
      </UiIconButton>
      <UiMenu :items="moreMenu" placement="bottom-end" :width="232" :max-width="360" :label="t('git.panel.more')">
        <template #default="{ toggle: toggleMore, open: moreOpen }">
          <UiIconButton :label="t('git.panel.more')" :active="moreOpen" @click="toggleMore"><span v-if="spun" class="btn__spin" aria-hidden="true" /><MoreHorizontal v-else /></UiIconButton>
        </template>
      </UiMenu>
    </div>

    <GitMergeBanner v-if="isRepo && path && status && operation" :path="path" :status="status" :operation="operation" />

    <div ref="scroller" class="m-tool__b" :class="{ 'is-under': isRepo }" @keydown="onListKey" @scroll.passive="onScroll">
      <template v-if="isRepo">
        <!-- A linked worktree: which one, and how it stands against the branch it came from. -->
        <div v-if="linkedWorktree" class="m-row gp__wt" :title="t('git.panel.worktreePath', { path: linkedWorktree })">
          <FolderGit2 aria-hidden="true" />
          <span class="m-row__t">
            <span class="m-cut gp__wt-name">{{ worktreeName(linkedWorktree) }}</span>
            <span v-if="vsTitle" class="m-small m-quiet m-cut" :title="vsTitle">
              {{ t(aheadOfBase ? 'git.panel.aheadOf' : 'git.panel.upToDate', { base }, aheadOfBase ?? 0) }}<template v-if="behindBase"> {{ t('git.panel.behindBy', behindBase) }}</template>
            </span>
          </span>
          <span v-if="showStrip" class="m-row__e">
            <UiMenu :items="stripMenu" placement="bottom-end" :width="232" :max-width="360" :label="t('git.panel.moreWorktree')">
              <template #default="{ toggle: toggleMenu, open: menuOpen }">
                <UiIconButton class="gp__wt-more" :label="t('git.panel.moreWorktree')" :active="menuOpen" @click="toggleMenu"><MoreHorizontal /></UiIconButton>
              </template>
            </UiMenu>
          </span>
        </div>

        <p v-if="!clean && query && !groups.length" class="m-note" role="status">{{ t('shell.menu.noMatches') }}</p>
        <!-- A group: a box that takes it whole, its name and count (which fold it), its files. -->
        <section v-for="grp in groups" :key="grp.id" class="gp__sec">
          <div class="m-row can">
            <UiCheckbox
              :model-value="grp.full"
              :indeterminate="!grp.full && grp.some"
              :aria-label="t(grp.full ? 'git.panel.unstageGroup' : 'git.panel.stageGroup', { group: grp.label })"
              :title="t(grp.full ? 'git.panel.unstageGroup' : 'git.panel.stageGroup', { group: grp.label })"
              :disabled="waiting || grp.all.every(r => r.file.conflicted)"
              @update:model-value="toggleGroup(grp.all)"
            />
            <button type="button" class="gp__fold" :aria-expanded="open[grp.id]" @click="open[grp.id] = !open[grp.id]">
              <b>{{ grp.label }}</b><span class="tabular">{{ grp.all.length }}</span>
              <component :is="open[grp.id] ? ChevronDown : ChevronRight" class="gp__chev" :class="{ 'is-shut': !open[grp.id] }" aria-hidden="true" />
            </button>
          </div>
          <ul v-if="open[grp.id]" class="gp__list" role="list" :data-list="grp.id" :style="padding(grp.range, grp.all.length)">
            <GitFileRow
              v-for="(r, i) in grp.rows"
              :key="r.path"
              :data-row="`${grp.id}:${grp.range.start + i}`"
              :file="r.file"
              :staged="r.staged"
              :partial="r.partial"
              :expanded="isOpen(r)"
              :confirming="confirming === r.path"
              :disabled="waiting"
              :picked="picked.has(r.path)"
              :lock="lockOf(r.path)"
              :menu="menuFor(r)"
              :wide="actsOnPick(r)"
              @open="onRowClick($event, r)"
              @context="onRowContext(r)"
              @stage="stage(r.file)"
              @unstage="unstage(r.file)"
              @ask="confirming = r.path"
              @cancel="confirming === r.path && (confirming = null)"
              @discard="discard(r.file)"
            />
          </ul>
        </section>

        <p v-if="clean" class="m-note">{{ t('git.panel.noChanges') }}</p>

        <section v-if="locks.length" class="gp__sec">
          <button
            type="button"
            class="m-head"
            :aria-expanded="open.locks"
            :title="t('git.panel.locksTitle', { repo: repositoryName ?? t('git.panel.theRepository'), mine: locks.length - othersLocks }, othersLocks)"
            @click="open.locks = !open.locks"
          >
            <b>{{ t('git.panel.locks') }}</b><span class="tabular">{{ locks.length }}</span>
            <component :is="open.locks ? ChevronDown : ChevronRight" aria-hidden="true" />
          </button>
          <ul v-if="open.locks" class="gp__list" role="list">
            <li
              v-for="l in locks"
              :key="l.path"
              class="m-row can"
              :title="`${l.path}\n${lockSummary(l)}${l.time ? ` · ${new Date(l.time).toLocaleString(formatLocale())}` : ''}`"
            >
              <Lock :class="{ 'is-wait': !l.mine }" aria-hidden="true" />
              <span class="m-row__t"><span class="m-cut">{{ fileName(l.path) }}</span><span v-if="fileDir(l.path)" class="gp__dir m-small m-quiet"><bdi>{{ fileDir(l.path) }}</bdi></span></span>
              <span class="m-row__e">
                <span :class="{ 'm-row__rest': l.mine }">{{ lockHolder(l) }}<template v-if="l.status === 'retained'"> · {{ t('git.panel.kept') }}</template></span>
                <span v-if="l.mine" class="m-row__hover">
                  <UiIconButton :label="t('git.panel.releaseLockOn', { name: fileName(l.path) })" :disabled="!!git.busy" @click="unlockFile(l.path)"><LockOpen /></UiIconButton>
                </span>
              </span>
              <span class="sr-only">{{ lockSummary(l) }}</span>
            </li>
          </ul>
        </section>
        <GitShelves v-if="terms.shelves && path" ref="shelvesView" class="gp__sec" :path="path" />
      </template>

      <template v-else-if="status">
        <p class="m-note">{{ t('git.panel.notRepo', { name: ws.activeProject?.name ?? t('git.panel.thisFolder') }) }}</p>
        <div class="gp__do">
          <UiMenu :items="initMenu" :width="248" :label="t('git.panel.init')">
            <template #default="{ toggle: toggleInit, open: initOpen }">
              <UiButton :loading="running('init')" :aria-expanded="initOpen" aria-haspopup="menu" @click="toggleInit">{{ t('git.panel.init') }}<ChevronDown class="btn__chev" aria-hidden="true" /></UiButton>
            </template>
          </UiMenu>
        </div>
      </template>

      <template v-else-if="repo?.error">
        <p class="m-note">{{ t('git.panel.couldNotRead') }}</p>
        <div class="gp__do">
          <pre class="m-code m-code--in gp__error selectable">{{ repo.error }}</pre>
          <UiButton @click="manualRefresh">{{ t('common.actions.retry') }}</UiButton>
        </div>
      </template>

      <p v-else-if="path" class="m-note" role="status">{{ t('git.panel.readingRepo') }}</p>
    </div>

    <!-- What the last action said. Over the foot, so the list keeps its place. -->
    <div v-if="notice" class="gp__notice" :role="notice.error ? 'alert' : 'status'">
      <div class="m-row is-two">
        <CircleAlert v-if="notice.error" class="is-fail" aria-hidden="true" />
        <Check v-else class="is-done" aria-hidden="true" />
        <span class="gp__said selectable">
          <span>{{ notice.title }}</span>
          <span v-if="notice.detail" class="gp__detail" :class="{ 'm-mono': notice.error }">{{ notice.detail }}</span>
        </span>
        <span v-if="notice.dismiss" class="m-row__e"><UiIconButton :label="t('git.panel.dismiss')" @click="git.dismiss()"><X /></UiIconButton></span>
      </div>
    </div>

    <form v-if="showCommit" class="m-tool__f" @submit.prevent="commit">
      <p v-if="commitHint" class="gp__hint" :class="{ 'is-wait': commitHint.waiting }" :title="commitHint.title">{{ commitHint.text }}</p>
      <UiTextarea ref="messageBox" v-model="message" :rows="3" :grow="9" :placeholder="terms.message" :aria-label="terms.message" spellcheck="true" @keydown="onMessageKey" />
      <div class="m-acts">
        <UiButton
          variant="primary"
          type="submit"
          class="gp__go"
          :loading="running('commit') || (pushesToo && running('push'))"
          :disabled="!ready"
          :title="`${commitTitle} (${mod}+Enter)`"
        >
          <span class="m-cut">{{ commitLabel }}</span>
        </UiButton>
        <UiButton
          v-if="terms.remotes && !pushesToo"
          class="gp__wide"
          :loading="running('push')"
          :disabled="!ready"
          :title="t('git.panel.andPush', { action: commitTitle })"
          @click="commitAndPush"
        >
          {{ t('git.panel.commitPush') }}
        </UiButton>
        <UiButton v-if="terms.shelves" :disabled="!canShelve" :title="t('git.panel.shelveHint')" @click="shelvesView?.start(message)">{{ t('git.panel.shelve') }}</UiButton>
        <UiMenu v-if="terms.amend" :items="commitMenu" placement="top-end" :width="264" :label="t('git.panel.moreCommit')">
          <template #default="{ toggle: toggleMenu, open: menuOpen }">
            <UiButton class="gp__more" :aria-label="t('git.panel.moreCommit')" :title="t('git.panel.moreCommit')" aria-haspopup="menu" :aria-expanded="menuOpen" @click="toggleMenu"><MoreHorizontal /></UiButton>
          </template>
        </UiMenu>
      </div>
    </form>
    <!-- All of a worktree's work is committed: it can go where it came from. -->
    <div v-else-if="showStrip && clean" class="m-tool__f">
      <div class="m-acts">
        <UiButton variant="primary" class="gp__go" :loading="running('merge')" :disabled="waiting || !!mergeBlocked" :title="mergeTitle" @click="mergeIntoBase">
          <span class="m-cut">{{ t('git.panel.mergeInto', { base: base ?? t('git.panel.base') }) }}</span>
        </UiButton>
        <UiButton :loading="running('pr')" :disabled="waiting || !!prBlocked" :title="prTitle" @click="openPullRequest">{{ prLabel }}</UiButton>
      </div>
    </div>
  </section>
</template>

<style scoped>
.gp { container-type: inline-size; }
/* The row above has kept the padding already. */
.is-under { padding-top: 0; }
.gp__sec + .gp__sec, .gp__wt + .gp__sec, .m-note + .gp__sec { margin-top: 12px; }
.gp__fold { display: flex; align-items: center; gap: 8px; height: var(--h-row); font-size: var(--text-xs); color: var(--fg-subtle); text-align: left; }
.gp__fold b { font-weight: var(--strong); color: var(--fg-muted); }
.gp__fold:focus-visible { border-radius: var(--radius-xs); outline-offset: -2px; }
.gp__chev { width: 14px; height: 14px; stroke-width: 1.75; }
.gp__sec > .m-row:not(:hover) .gp__chev:not(.is-shut) { visibility: hidden; }
.gp__list { margin: 0; padding: 0; list-style: none; }
/* Cut from the left: the nearest folder stays readable. */
.gp__dir { flex: 1 1 0; min-width: 0; direction: rtl; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gp__wt { color: var(--fg); }
.gp__wt-name { flex: 0 1 auto; }
.gp__wt-more { margin-right: -6px; }
.gp__list .m-row > .is-wait { color: var(--ripe-waiting-fg); }
.gp__do { display: grid; justify-items: start; gap: 8px; padding: 4px 8px; }
.gp__error { width: 100%; margin: 0; }
.gp__notice { flex: none; padding: 8px; border-top: 1px solid var(--line-soft); }
.gp__notice .m-row { min-height: 0; padding-block: 4px; }
.gp__notice .m-row > svg { color: currentColor; }
.gp__notice .m-row > .is-fail { color: var(--ripe-error-fg); }
.gp__notice .m-row > .is-done { color: var(--ripe-done-fg); }
.gp__said { display: block; max-height: 132px; overflow: auto; color: var(--fg); overflow-wrap: anywhere; }
.gp__detail { display: block; color: var(--fg-muted); font-size: var(--text-xs); line-height: var(--lh-xs); white-space: pre-wrap; }
.gp__hint { margin: 0; padding: 0 8px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-muted); }
.gp__hint.is-wait { color: var(--ripe-waiting-fg); }
.gp__go { flex: 1 1 0; min-width: 0; }
.gp__more { width: var(--h-ctl); padding: 0; }
@container (max-width: 319px) { .gp__wide { display: none; } }
</style>
