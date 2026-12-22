<script setup lang="ts">
import { Check, ChevronDown, ChevronRight, FolderGit2, Trash2 } from 'lucide-vue-next'
import type { GitBranchList, GitLocalBranch, GitRemoteBranch, GitWorktree, MergePreview } from '~/types/ipc'
import { call } from '~/composables/useBackend'
import { useWorkspace } from '~/stores/workspace'
import { useGit } from '~/stores/git'
import { useFiles } from '~/stores/files'
import { releaseAgents } from '~/agents'
import { useThreads } from '~/stores/threads'
import { shortAgo } from '~/utils/time'
import { useOverlay } from '~/composables/useOverlay'
import { resultLines, vcsTerms } from '~/utils/vcs'
import { toggleWorktreesPopup, useWorktrees } from '~/composables/useWorktrees'

/**
 * The branch menu under the titlebar's branch: a search field, what can be done with the current branch,
 * then the local and remote branches by name. Each branch opens a flyout with its own actions
 * (checkout, new branch from, merge, rebase, rename, delete). Wraps its trigger (default slot).
 *
 * Unity VCS workspaces use it too: branches are paths (`/main/task`), a new
 * branch is a child of the one it starts from, merge asks first with what it
 * brings (the result is pending changes to check in), and the git-only
 * actions (fetch, push, rebase, remote branches) are left out.
 *
 * A branch checked out in another of the project's worktrees (Unity VCS: workspaces) carries a quiet
 * mark: git won't check it out twice, so its flyout goes there instead. The worktrees themselves are
 * in the Worktrees popup, which one row here opens (its button in the titlebar shows once there are some).
 */
const props = defineProps<{ path: string | null }>()

const { t } = useI18n()
const ws = useWorkspace()
const git = useGit()
const fileStore = useFiles()
const threads = useThreads()

const WIDTH = 320
const SUB_WIDTH = 264

const open = ref(false)
useOverlay(() => open.value)
const root = ref<HTMLElement | null>(null)
const pop = ref<HTMLElement | null>(null)
const subEl = ref<HTMLElement | null>(null)
const search = ref<{ el: HTMLInputElement | null; focus: () => void } | null>(null)
const pos = ref({ left: 0, top: 0, maxHeight: 520 })

/* The last list read for this folder, shown at once; a fresh one replaces it when it arrives. */
const list = computed<GitBranchList | null>(() => (props.path ? git.branchLists[props.path] ?? null : null))
const loading = computed(() => git.readingBranchList(props.path))
const query = ref('')
const busy = ref<string | null>(null)
const message = ref<{ error: boolean; text: string } | null>(null)
const messageLines = computed(() => resultLines(message.value?.text ?? ''))

type Row = { key: string; kind: 'local'; b: GitLocalBranch } | { key: string; kind: 'remote'; b: GitRemoteBranch }

/** The list, or a small form in its place. `target` is the branch the form acts on. */
const view = ref<'list' | 'new' | 'rename' | 'delete' | 'clear' | 'merge'>('list')
const target = ref<Row | null>(null)
const nameInput = ref('')
const nameField = ref<{ focus: () => void; select: () => void } | null>(null)
/** Delete was refused because the branch has unmerged commits: offer to force it. */
const unmerged = ref(false)

const status = computed(() => git.status(props.path))
const terms = computed(() => vcsTerms(status.value?.vcs ?? ws.openProjects.find(p => p.path === props.path)?.vcs))
const current = computed(() => list.value?.current ?? null)
const currentBranch = computed(() => list.value?.local.find(b => b.isCurrent) ?? null)
const q = computed(() => query.value.trim().toLowerCase())

/* ---------- worktrees ---------- */

const wts = useWorktrees()
/** Folders compared as folders: which separator, or a trailing one, doesn't matter. */
const folderKey = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')
/** The working tree in view, when it is one of the active project's (else no worktree is shown). */
const hereTree = computed(() => {
  const at = props.path
  return at ? wts.list.value.find(w => folderKey(w.path) === folderKey(at)) ?? null : null
})
/** The project's working trees, once there is more than one. */
const treeList = computed(() => (wts.list.value.length > 1 ? wts.list.value : []))
/** The other working trees, by the branch they have checked out (a folder that is gone is left out). */
const treeOfBranch = computed(() => {
  const map = new Map<string, GitWorktree>()
  for (const w of treeList.value) if (w.branch && w !== hereTree.value && !w.prunable) map.set(w.branch, w)
  return map
})
const treeOf = (row: Row) => (row.kind === 'local' ? treeOfBranch.value.get(row.b.name) ?? null : null)
/** Git checks a branch out in one working tree only: one checked out elsewhere is gone to instead. */
const goesToTree = (row: Row) => !!treeOf(row) && terms.value.remotes
/** The project folder, or "worktree" / "workspace". */
const treeName = (w: GitWorktree) => wts.label(w)
const treeTitle = (row: Row) => {
  const w = treeOf(row)
  return [row.b.subject, w && t('git.branches.checkedOutIn', { name: w.path })].filter(Boolean).join('\n') || undefined
}

/** Show the latest chat working in `w` (or start one there); `fresh` always starts a new one. */
async function goToTree(w: GitWorktree, fresh = false) {
  const project = ws.activeProjectPath
  if (!project || w.prunable || busy.value) return
  message.value = null
  try {
    if (!fresh) await wts.goTo(w)
    else if (w.isCurrent) threads.create(project)
    else await threads.createInWorktree(project, { existing: w.path })
    close()
  } catch (e) {
    closeSub()
    message.value = { error: true, text: reason(e) }
  }
}
const matches = (text: string) => !q.value || text.toLowerCase().includes(q.value)

/* ---------- actions for the current branch ---------- */

interface Action { id: string; label: string; aside?: string; disabled: boolean; title?: string; more?: boolean; run: () => unknown }
/*
 * Where the current branch tracks, and how far apart they are. Git status knows this for the branch
 * checked out, and is kept fresh while the list is still being read; the list is the fallback.
 * Unknown (neither read yet) leaves the actions on: git says why when one can't run.
 */
const tracking = computed(() => {
  const st = status.value
  if (st?.isRepo) return { known: true, upstream: st.upstream, ahead: st.ahead, behind: st.behind }
  const cb = currentBranch.value
  if (cb) return { known: true, upstream: cb.upstream, ahead: cb.ahead, behind: cb.behind }
  return { known: false, upstream: null, ahead: 0, behind: 0 }
})
const actions = computed<Action[]>(() => {
  const tr = tracking.value
  // No remote at all: only known once the list is read (a branch with an upstream implies one).
  const noRemote = !!list.value && !list.value.remotes.length && !tr.upstream
  const { remotes: hasRemotes } = terms.value
  const branch = current.value ?? t('git.thisBranch')
  const files = status.value?.files.length ?? 0
  const n = (count: number | null | undefined) => (count ? t(hasRemotes ? 'git.branches.commits' : 'git.branches.changesets', count) : undefined)
  const all: Action[] = [
    hasRemotes
      ? {
          id: 'pull', label: tr.upstream ? t('git.branches.updateFrom', { upstream: tr.upstream }) : t('git.branches.update'), aside: n(tr.behind), disabled: !!busy.value || (tr.known && !tr.upstream),
          title: tr.upstream ? t('git.branches.pullInto', { upstream: tr.upstream, branch }) : tr.known ? t('git.branches.noTracking') : t('git.branches.pullRemote'),
          run: () => update(),
        }
      : {
          id: 'pull', label: t('git.branches.updateHere'), aside: n(status.value?.behind), disabled: !!busy.value,
          title: status.value?.behind
            ? t('git.branches.updateN', { branch: current.value ?? t('git.panel.theBranch') }, status.value.behind)
            : t('git.branches.updateWorkspace'),
          run: () => update(),
        },
    { id: 'fetch', label: t('git.branches.fetch'), disabled: !!busy.value || noRemote, title: t('git.panel.fetch'), run: () => fetchAll() },
    { id: 'commit', label: hasRemotes ? t('git.branches.commit') : t('git.branches.checkIn'), aside: files ? t('git.branches.filesN', files) : undefined, disabled: !!busy.value, title: hasRemotes ? t('git.branches.commitTitle') : t('git.branches.checkInTitle'), run: commitView },
    {
      id: 'push', label: tr.upstream ? t('git.branches.push') : t('git.branches.publish'), aside: n(tr.ahead), disabled: !!busy.value || noRemote,
      title: tr.upstream ? t('git.branches.pushTitle', { branch, upstream: tr.upstream }) : t('git.branches.publishTitle', { branch }), run: () => push(),
    },
    { id: 'new', label: t('git.newBranch'), disabled: !!busy.value, title: current.value ? t('git.branches.newFrom', { branch: current.value }) : undefined, run: () => startName('new', null) },
    ...(wts.supported.value
      ? [{ id: 'trees', label: wts.compares.value ? t('worktrees.title') : t('worktrees.titleUnity'), aside: treeList.value.length ? String(treeList.value.length - 1) : undefined, more: true, disabled: false, run: () => { close(); toggleWorktreesPopup(true) } }]
      : []),
  ]
  // Unity VCS checkins go straight to the server: nothing to push or fetch.
  return all.filter(a => (hasRemotes || (a.id !== 'push' && a.id !== 'fetch')) && matches(a.label))
})
/** The upstream beside a branch only when it is named otherwise: `origin/<same name>` says nothing the flyout doesn't. */
const otherUpstream = (b: GitLocalBranch) => (b.upstream && b.upstream.slice(b.upstream.indexOf('/') + 1) !== b.name ? b.upstream : null)

/* ---------- the branches ---------- */

type ListNode =
  | { kind: 'section'; key: string; name: string; open: boolean; count: number }
  | { kind: 'branch'; key: string; row: Row }

/** Folded sections. Searching unfolds both; the remote ones start folded. */
const folded = ref(new Set<string>(['remote']))
function toggleFold(key: string) {
  const next = new Set(folded.value)
  next.has(key) ? next.delete(key) : next.add(key)
  folded.value = next
}
const isOpen = (key: string) => !!q.value || !folded.value.has(key)

const locals = computed<Row[]>(() => (list.value?.local ?? []).filter(b => matches(b.name)).map(b => ({ key: `l:${b.name}`, kind: 'local' as const, b })))
const remotes = computed<Row[]>(() => (list.value?.remote ?? []).filter(b => matches(b.name)).map(b => ({ key: `r:${b.name}`, kind: 'remote' as const, b })))
const rowsByKey = computed(() => new Map([...locals.value, ...remotes.value].map(r => [r.key, r])))

const nodes = computed<ListNode[]>(() => {
  const out: ListNode[] = []
  const localName = terms.value.remotes ? t('git.branches.local') : t('git.branches.title')
  for (const [key, name, rows] of [['local', localName, locals.value], ['remote', t('git.branches.remote'), remotes.value]] as const) {
    if (!rows.length) continue
    const open = isOpen(key)
    out.push({ kind: 'section', key, name, open, count: rows.length })
    if (open) out.push(...rows.map((row): ListNode => ({ kind: 'branch', key: row.key, row })))
  }
  return out
})

/* ---------- keyboard focus: one list across actions and branches ---------- */

const active = ref<string | null>(null)
const nav = computed(() => actions.value.map(a => `a:${a.id}`).concat(nodes.value.map(n => n.key)))
watch(nav, (keys) => { if (!active.value || !keys.includes(active.value)) active.value = keys[0] ?? null })
watch(q, () => { active.value = nav.value[0] ?? null; closeSub() })
watch(active, async (key) => {
  if (!key) return
  await nextTick()
  pop.value?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' })
})

/* ---------- open / close / position ---------- */

function place() {
  const el = root.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const width = Math.min(WIDTH, window.innerWidth - 16)
  pos.value = {
    left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
    top: r.bottom + 6,
    maxHeight: Math.max(240, window.innerHeight - r.bottom - 24),
  }
}

/** Read the list again; one started `since` or later is reused. A failure shows in the popup. */
async function load(since?: number) {
  if (!props.path) return
  try {
    await git.loadBranchList(props.path, since)
  } catch (e) {
    if (open.value) message.value = { error: true, text: reason(e) }
  }
}

/* Hovering or focusing the trigger reads the list ahead, so it is (nearly) there when the popup opens. */
const PREFETCH_DELAY_MS = 120
/** A list read this recently is fresh enough for a prefetch (or for opening right after one). */
const FRESH_MS = 4000
let prefetchTimer: ReturnType<typeof setTimeout> | undefined
function prefetch() {
  const path = props.path
  if (!path || open.value) return
  git.loadBranchList(path, Date.now() - FRESH_MS).catch(() => {})
}
function onTriggerEnter() {
  clearTimeout(prefetchTimer)
  prefetchTimer = setTimeout(prefetch, PREFETCH_DELAY_MS)
}
function onTriggerLeave() { clearTimeout(prefetchTimer) }

async function show() {
  if (!props.path) return
  place()
  open.value = true
  query.value = ''
  message.value = null
  view.value = 'list'
  sub.value = null
  active.value = null
  // The kept list shows at once; a read the hover started moments ago is fresh enough.
  void load(Date.now() - FRESH_MS)
  // Worktrees may come and go outside Mango: read them again as the popup opens.
  if (wts.supported.value && ws.activeProjectPath) void git.loadWorktrees(ws.activeProjectPath)
  await nextTick()
  place()
  search.value?.focus()
}
function close() {
  open.value = false
  sub.value = null
}
function toggle() {
  open.value ? close() : show()
}

function onDocDown(e: MouseEvent) {
  if (!open.value) return
  const on = e.target as Node
  if (root.value?.contains(on) || pop.value?.contains(on) || subEl.value?.contains(on)) return
  close()
}
function onResize() { if (open.value) { place(); closeSub() } }
onMounted(() => {
  document.addEventListener('mousedown', onDocDown, true)
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  clearTimeout(prefetchTimer)
  document.removeEventListener('mousedown', onDocDown, true)
  window.removeEventListener('resize', onResize)
})

/* ---------- a branch's flyout ---------- */

const sub = ref<{ key: string; left: number; top: number } | null>(null)
const subRow = computed(() => (sub.value ? rowsByKey.value.get(sub.value.key) ?? null : null))

async function openSub(key: string, focusFirst = false) {
  const rowEl = pop.value?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
  const box = pop.value?.getBoundingClientRect()
  if (!rowEl || !box) return
  const r = rowEl.getBoundingClientRect()
  const right = box.right + 4
  const left = right + SUB_WIDTH <= window.innerWidth - 8 ? right : Math.max(8, box.left - SUB_WIDTH - 4)
  active.value = key
  sub.value = { key, left, top: r.top - 5 }
  await nextTick()
  // Keep the whole flyout on screen.
  const h = subEl.value?.offsetHeight ?? 0
  if (sub.value && sub.value.top + h > window.innerHeight - 8) sub.value.top = Math.max(8, window.innerHeight - h - 8)
  if (focusFirst) subEl.value?.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
}
function closeSub(refocus = false) {
  sub.value = null
  if (refocus) search.value?.focus()
}
function onRowClick(key: string) {
  sub.value?.key === key ? closeSub() : void openSub(key)
}

/* ---------- running things ---------- */

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e)).trim()

/** Actions that change the working copy's files, and ones that only read them. */
const CHANGES_FILES = ['checkout', 'pull', 'merge', 'rebase', 'create']
const READS_FILES = ['fetch', 'push']

/**
 * Run a git action, show what it said, and bring every view of the repository up to date. The
 * action is given the folder it was asked for: saving open files first takes a moment.
 */
async function run<T>(id: string, action: (path: string) => Promise<T>, done?: (result: T) => string | void): Promise<boolean> {
  const at = props.path
  if (busy.value || !at) return false
  busy.value = id
  message.value = null
  try {
    const work = () => action(at)
    const result = await (CHANGES_FILES.includes(id)
      ? fileStore.aroundChange([at], work)
      : READS_FILES.includes(id) ? fileStore.aroundRead([at], work) : work())
    const text = done?.(result)
    if (text) message.value = { error: false, text }
    return true
  } catch (e) {
    message.value = { error: true, text: reason(e) }
    return false
  } finally {
    busy.value = null
    // Status first: its read then reuses this list read instead of starting another.
    const refreshed = git.refresh(at).catch(() => {})
    await Promise.all([load(), refreshed])
  }
}

const p = () => props.path!

async function checkout(row: Row) {
  if (row.kind === 'local' && row.b.isCurrent) return
  closeSub()
  const ok = row.kind === 'local'
    ? await run('checkout', path => call('git_checkout', { path, branch: row.b.name, create: false }))
    : await run('checkout', path => call('git_checkout_remote', { path, branch: row.b.name }))
  if (ok) close()
}
/** Enter or a double click: check the branch out, or go to the worktree that has it. */
function primary(row: Row) {
  const w = goesToTree(row) ? treeOf(row) : null
  return w ? goToTree(w) : checkout(row)
}
const subTree = computed(() => (subRow.value ? treeOf(subRow.value) : null))
const update = () => run('pull', path => call('git_pull', { path }), out => out || t('git.result.upToDate'))
const fetchAll = () => run('fetch', path => call('git_fetch', { path }), out => out || t('git.branches.fetched'))
const push = () => run('push', path => call('git_push', { path }), out => out || t('git.result.pushed'))
/** Unity VCS: what the merge in the confirm would do; null while it is read. */
const mergePlan = ref<MergePreview | null>(null)

async function merge(row: Row) {
  if (!terms.value.mergePreview) {
    closeSub(true)
    return run('merge', path => call('git_merge', { path, branch: row.b.name }), out => out || t('git.result.merged', { branch: row.b.name }))
  }
  // Unity VCS: confirm first, with what the merge brings and anything that stops it.
  closeSub()
  target.value = row
  view.value = 'merge'
  mergePlan.value = null
  message.value = null
  const branch = row.b.name
  try {
    const plan = await call('git_merge_preview', { path: p(), branch })
    if (view.value !== 'merge' || target.value?.b.name !== branch) return
    mergePlan.value = plan
  } catch (e) {
    if (view.value === 'merge') message.value = { error: true, text: reason(e) }
  }
  await nextTick()
  pop.value?.querySelector<HTMLElement>('[data-merge-go]:not(:disabled), [data-cancel]')?.focus()
}
const mergeReady = computed(() => !!mergePlan.value && !mergePlan.value.blocker && !mergePlan.value.conflicts.length && mergePlan.value.files.length > 0)
async function confirmMerge() {
  const row = target.value
  if (!row || !mergeReady.value) return
  const ok = await run('merge', path => call('git_merge', { path, branch: row.b.name }), out => out || t('git.result.merged', { branch: row.b.name }))
  if (ok) await backToList()
}
function rebase(row: Row) {
  closeSub(true)
  return run('rebase', path => call('git_rebase', { path, onto: row.b.name }), out => out || t('git.branches.rebased', { branch: row.b.name }))
}

function commitView() {
  ws.openTool('changes')
  close()
}

/** Unity VCS renames a branch in place, so only its last segment is edited. */
const leafOf = (name: string) => name.slice(name.lastIndexOf('/') + 1)
const parentOf = (name: string) => name.slice(0, Math.max(0, name.lastIndexOf('/')))
const renameFrom = computed(() => (target.value ? (terms.value.pathBranches ? leafOf(target.value.b.name) : target.value.b.name) : ''))
/** Unity VCS: the full name a new branch gets, a child of where it starts unless typed from the root. */
const newFullName = computed(() => {
  const name = nameInput.value.trim()
  if (!terms.value.pathBranches || !name) return null
  if (name.startsWith('/')) return name
  const base = target.value?.b.name ?? current.value
  return base ? `${base.replace(/\/+$/, '')}/${name}` : `/${name}`
})

async function startName(kind: 'new' | 'rename', row: Row | null) {
  closeSub()
  target.value = row
  view.value = kind
  nameInput.value = kind === 'rename' && row ? (terms.value.pathBranches ? leafOf(row.b.name) : row.b.name) : ''
  message.value = null
  await nextTick()
  nameField.value?.focus()
  nameField.value?.select()
}
function startDelete(row: Row) {
  closeSub()
  target.value = row
  view.value = 'delete'
  unmerged.value = false
  message.value = null
  void readTrees()
}
async function backToList() {
  view.value = 'list'
  unmerged.value = false
  await nextTick()
  search.value?.focus()
}
/** Branch names can't hold spaces; type them as dashes. */
const typedName = computed({ get: () => nameInput.value, set: (v: string) => { nameInput.value = v.replace(/\s+/g, '-') } })
async function submitName() {
  const name = nameInput.value.trim()
  const row = target.value
  if (!name) return
  if (view.value === 'new') {
    const from = row ? row.b.name : null
    const ok = await run('create', path => call('git_branch_create', { path, name, from, checkout: true }))
    if (ok) close()
  } else if (view.value === 'rename' && row) {
    const full = terms.value.pathBranches && !name.includes('/') ? `${parentOf(row.b.name)}/${name}` : name
    const ok = await run('rename', path => call('git_branch_rename', { path, from: row.b.name, to: name }), () => t('git.branches.renamedTo', { name: full }))
    if (ok) { await backToList(); active.value = `l:${full}` }
  }
}
/**
 * Linked git worktrees by the branch they have checked out (the main one and the one this
 * folder is in left out): deleting such a branch removes its worktree too. `main` is the
 * repository's main folder, whose worktree list the Changes view shows.
 */
const trees = ref<{ main: string | null; byBranch: Record<string, string> }>({ main: null, byBranch: {} })
let treesRead: Promise<void> | null = null
function readTrees() {
  trees.value = { main: null, byBranch: {} }
  if (!terms.value.remotes || !props.path) return (treesRead = Promise.resolve())
  const at = p()
  return (treesRead = call('git_worktrees', { path: at }).then((list) => {
    if (at !== props.path) return
    const byBranch: Record<string, string> = {}
    for (const w of list) if (!w.isMain && !w.isCurrent && w.branch) byBranch[w.branch] = w.path
    trees.value = { main: list.find(w => w.isMain)?.path ?? null, byBranch }
  }, () => {}))
}
/** Delete a local branch and the worktree it is checked out in, if any. Resolves to whether a worktree went. */
async function deleteBranch(name: string, force: boolean): Promise<boolean> {
  const at = p()
  await treesRead
  const folder = trees.value.byBranch[name]
  if (folder && threads.threads.some(x => x.worktree === folder && threads.isBusyChat(x.id))) {
    throw new Error(t('git.branches.chatWorking', { folder }))
  }
  const main = trees.value.main ?? at
  // A process in the folder would keep Windows from removing it.
  if (folder) await releaseAgents(k => k.folder === folder)
  const remove = () => call('git_branch_delete', { path: at, branch: name, force, withWorktree: true })
  const removed = await (folder ? fileStore.aroundChange([folder], remove) : remove())
  if (removed) threads.forgetWorktree(main, removed)
  return !!removed
}

async function remove(force: boolean) {
  const row = target.value
  if (!row || row.kind !== 'local') return
  const name = row.b.name
  const ok = await run('delete', () => deleteBranch(name, force), tree => tree ? t('git.branches.deletedWithTree', { name }) : t('git.branches.deletedOne', { name }))
  if (ok) await backToList()
  else if (/not fully merged/i.test(message.value?.text ?? '')) {
    unmerged.value = true
    message.value = { error: true, text: t('git.branches.unmergedOne', { name }) }
  }
}

/* ---------- clearing local branches (git only) ---------- */

/** Long-lived branches that clearing never touches, besides the current one. */
const KEPT = new Set(['main', 'master', 'develop', 'trunk'])
const clearable = computed(() => (list.value?.local ?? []).filter(b => !b.isCurrent && !KEPT.has(b.name)).map(b => b.name))
const clearKept = computed(() => (list.value?.local ?? []).filter(b => b.isCurrent || KEPT.has(b.name)).map(b => b.name))
/** Branches the last clear skipped because they hold unmerged commits: deleting them needs one more confirmation. */
const clearUnmerged = ref<string[]>([])

async function startClear() {
  closeSub()
  view.value = 'clear'
  clearUnmerged.value = []
  message.value = null
  void readTrees()
  // Focus lands on Cancel, so Enter alone never deletes.
  await nextTick()
  pop.value?.querySelector<HTMLElement>('[data-cancel]')?.focus()
}
async function clearLocal(force: boolean) {
  const names = force ? clearUnmerged.value : clearable.value
  if (busy.value || !names.length) return
  const deleted: string[] = []
  const unmergedNames: string[] = []
  const failed: string[] = []
  let treesGone = 0
  await run('clear', async () => {
    for (const name of names) {
      try {
        if (await deleteBranch(name, force)) treesGone++
        deleted.push(name)
      } catch (e) {
        if (!force && /not fully merged/i.test(reason(e))) unmergedNames.push(name)
        else failed.push(`${name}: ${reason(e)}`)
      }
    }
  })
  clearUnmerged.value = unmergedNames
  const branches = t('git.branches.count', deleted.length)
  const result = treesGone
    ? t('git.branches.deletedAndTrees', { branches, trees: t('git.branches.treeCount', treesGone) })
    : t('git.branches.deleted', { branches })
  const done = deleted.length ? `${result} ` : ''
  if (unmergedNames.length) {
    message.value = { error: true, text: `${done}${t('git.branches.unmerged', unmergedNames.length)}\n${unmergedNames.join('\n')}` }
  } else if (failed.length) {
    message.value = { error: true, text: `${done}${t('git.branches.notDeleted', failed.length)}\n${failed.join('\n')}` }
  } else {
    await backToList()
    message.value = { error: false, text: result }
  }
}

/* ---------- keyboard ---------- */

function activate(key: string) {
  if (key.startsWith('a:')) {
    const a = actions.value.find(x => `a:${x.id}` === key)
    if (a && !a.disabled) void a.run()
    return
  }
  const node = nodes.value.find(n => n.key === key)
  if (!node) return
  if (node.kind === 'branch') void primary(node.row)
  else toggleFold(node.key)
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    if (sub.value) closeSub(true)
    else if (view.value === 'list' && query.value) query.value = ''
    else if (view.value !== 'list') void backToList()
    else close()
    return
  }
  if (view.value !== 'list' || e.target !== search.value?.el) return
  const keys = nav.value
  const at = keys.indexOf(active.value ?? '')
  const node = nodes.value.find(n => n.key === active.value)
  if (e.key === 'ArrowDown') { e.preventDefault(); closeSub(); active.value = keys[Math.min(keys.length - 1, at + 1)] ?? active.value }
  else if (e.key === 'ArrowUp') { e.preventDefault(); closeSub(); active.value = keys[Math.max(0, at - 1)] ?? active.value }
  else if (e.key === 'Enter' && active.value) { e.preventDefault(); activate(active.value) }
  else if (e.key === 'ArrowRight' && node && !query.value.length) {
    e.preventDefault()
    if (node.kind === 'branch') void openSub(node.key, true)
    else if (!node.open) toggleFold(node.key)
  } else if (e.key === 'ArrowLeft' && node?.kind === 'section' && node.open && !query.value.length) {
    e.preventDefault()
    toggleFold(node.key)
  }
}

/** Arrow keys inside the flyout move between its items; left or Escape goes back to the list. */
function onSubKey(e: KeyboardEvent) {
  const items = [...(subEl.value?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])]
  const at = items.indexOf(document.activeElement as HTMLElement)
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length]?.focus() }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus() }
  else if (e.key === 'ArrowLeft' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSub(true) }
}

/** What is known about the branch the flyout is for: where it stands, and how old its last commit is. */
const subMeta = computed(() => {
  const row = subRow.value
  if (!row) return ''
  const out: string[] = []
  if (row.kind === 'local') {
    const { b } = row
    if (b.isCurrent) out.push(t('git.branches.current'))
    if (subTree.value) out.push(t('git.branches.checkedOutIn', { name: treeName(subTree.value) }))
    if (b.upstream) out.push(t(b.upstreamGone ? 'git.branches.upstreamGone' : 'git.branches.tracks', { upstream: b.upstream }))
    else if (terms.value.remotes) out.push(t('git.branches.notPublished'))
  } else out.push(t('git.branches.onRemote', { remote: row.b.remote }))
  if (row.b.time) out.push(t('git.branches.ago', { time: shortAgo(row.b.time) }))
  return out.join(' · ')
})

defineExpose({ show, close })
</script>

<template>
  <div ref="root" class="bp-anchor" @pointerenter="onTriggerEnter" @pointerleave="onTriggerLeave" @focusin="prefetch">
    <slot :open="open" :toggle="toggle" />
    <Teleport to="body">
              <div
          v-if="open"
          ref="pop"
          class="bp pop"
          role="dialog"
          :aria-label="t('git.branches.title')"
          :style="{ left: `${pos.left}px`, top: `${pos.top}px`, maxHeight: `${pos.maxHeight}px`, width: `min(${WIDTH}px, calc(100vw - 16px))` }"
          @keydown="onKey"
        >
          <template v-if="view === 'list'">
            <UiSearch ref="search" v-model="query" class="pop-search" :label="t('git.branches.search')">
              <template #trail><span v-if="loading" class="btn__spin" aria-hidden="true" /></template>
            </UiSearch>

            <div class="bp__scroll m-scroll" role="listbox" :aria-label="t('git.branches.list')" @scroll="closeSub()">
              <button
                v-for="a in actions"
                :key="a.id"
                type="button"
                class="pop-row"
                :class="{ 'is-active': active === `a:${a.id}` && !a.disabled }"
                role="option"
                :aria-selected="active === `a:${a.id}`"
                :data-key="`a:${a.id}`"
                :disabled="a.disabled"
                :title="a.title"
                @mousemove="active = `a:${a.id}`"
                @click="a.run()"
              >
                <span class="pop-label">{{ a.label }}</span>
                <span v-if="busy === a.id" class="btn__spin" aria-hidden="true" />
                <span v-else-if="a.aside" class="pop-aside tabular">{{ a.aside }}</span>
                <span v-if="a.more" class="pop-ic"><ChevronRight aria-hidden="true" /></span>
              </button>

              <div v-if="actions.length && nodes.length" class="pop-sep" role="separator" />

              <template v-for="n in nodes" :key="n.key">
                <div v-if="n.kind === 'section'" class="bp__sec">
                  <button
                    type="button"
                    class="pop-head pop-head--fold"
                    :class="{ 'is-active': active === n.key }"
                    :aria-expanded="n.open"
                    :data-key="n.key"
                    @mousemove="active = n.key"
                    @click="closeSub(); toggleFold(n.key)"
                  >
                    {{ n.name }}<span class="pop-count tabular">{{ n.count }}</span>
                    <component :is="n.open ? ChevronDown : ChevronRight" class="bp__chev" :class="{ 'is-shut': !n.open }" aria-hidden="true" />
                  </button>
                  <UiIconButton
                    v-if="n.key === 'local' && terms.clearBranches && clearable.length"
                    class="bp__clear"
                    :label="t('git.branches.clearItem')"
                    :disabled="!!busy"
                    @mousemove="active = n.key"
                    @click="startClear"
                  >
                    <Trash2 />
                  </UiIconButton>
                </div>
                <button
                  v-else
                  type="button"
                  class="pop-row bp__branch"
                  :class="{ 'is-active': active === n.key || sub?.key === n.key }"
                  role="option"
                  :aria-selected="active === n.key"
                  aria-haspopup="menu"
                  :aria-expanded="sub?.key === n.key"
                  :data-key="n.key"
                  :title="treeTitle(n.row)"
                  @mousemove="active = n.key"
                  @click="onRowClick(n.key)"
                  @dblclick="primary(n.row)"
                >
                  <span class="pop-label" :class="{ 'is-path': n.row.b.name.startsWith('/') }"><bdi>{{ n.row.b.name }}</bdi></span>
                  <template v-if="n.row.kind === 'local'">
                    <span v-if="otherUpstream(n.row.b)" class="pop-aside">{{ otherUpstream(n.row.b) }}</span>
                    <span v-if="n.row.b.ahead || n.row.b.behind" class="pop-aside tabular bp__track">{{ [n.row.b.ahead ? `↑${n.row.b.ahead}` : '', n.row.b.behind ? `↓${n.row.b.behind}` : ''].filter(Boolean).join(' ') }}</span>
                  </template>
                  <!-- Checked out in another worktree: a quiet mark (its name is in the tooltip and the flyout). -->
                  <span v-if="treeOf(n.row)" class="pop-ic"><FolderGit2 :aria-label="t('git.branches.checkedOutIn', { name: treeName(treeOf(n.row)!) })" /></span>
                  <!-- The branch checked out here: its check at the row's end, like every menu's chosen row. -->
                  <span v-if="n.row.kind === 'local' && n.row.b.isCurrent" class="pop-check"><Check :aria-label="t('git.branches.currentTag')" /></span>
                  <span class="pop-ic bp__more"><ChevronRight aria-hidden="true" /></span>
                </button>
              </template>

              <p v-if="!actions.length && !nodes.length" class="m-note">
                {{ loading ? t('git.branches.reading') : q ? t('git.branches.noMatch', { query: query.trim() }) : t('git.branches.none') }}
              </p>
              <p v-else-if="!nodes.length && loading" class="m-note">{{ t('git.branches.reading') }}</p>
            </div>
          </template>

          <form v-else-if="view === 'new' || view === 'rename'" class="bp__form" @submit.prevent="submitName">
            <UiField for="bp-name" :label="view === 'new' ? t('git.branches.newFrom', { branch: target?.b.name ?? current ?? 'HEAD' }) : t('git.branches.renameTitle', { branch: target?.b.name })" :hint="view === 'new' ? (newFullName ? t('git.branches.createdAs', { name: newFullName }) : t('git.branches.createdHint')) : terms.pathBranches ? t('git.branches.renameHint') : undefined">
              <UiInput id="bp-name" ref="nameField" v-model="typedName" :placeholder="terms.pathBranches ? 'task-name' : 'branch-name'" spellcheck="false" autocomplete="off" />
            </UiField>
            <div class="m-acts">
              <UiButton v-if="view === 'new'" variant="primary" type="submit" :loading="busy === 'create'" :disabled="!nameInput.trim()">{{ t('git.branches.create') }}</UiButton>
              <UiButton v-else variant="primary" type="submit" :loading="busy === 'rename'" :disabled="!nameInput.trim() || nameInput.trim() === renameFrom">{{ t('common.actions.rename') }}</UiButton>
              <UiButton @click="backToList">{{ t('common.actions.cancel') }}</UiButton>
            </div>
          </form>

          <div v-else-if="view === 'delete' && target" class="bp__form">
            <p class="bp__ask"><i18n-t keypath="git.branches.deleteAsk" scope="global"><template #branch><span class="bp__name">{{ target.b.name }}</span></template></i18n-t></p>
            <p class="bp__hint">
              {{ terms.deleteHint }}
              <i18n-t v-if="trees.byBranch[target.b.name]" keypath="git.branches.deleteTreeHint" scope="global">
                <template #folder><span class="bp__name">{{ trees.byBranch[target.b.name] }}</span></template>
              </i18n-t>
            </p>
            <div class="m-acts">
              <UiButton variant="danger-solid" :loading="busy === 'delete'" data-autofocus @click="remove(unmerged)">{{ unmerged ? t('git.branches.deleteAnyway') : t('common.actions.delete') }}</UiButton>
              <UiButton @click="backToList">{{ t('common.actions.cancel') }}</UiButton>
            </div>
          </div>

          <div v-else-if="view === 'merge' && target" class="bp__form" aria-live="polite">
            <p class="bp__ask"><i18n-t keypath="git.branches.mergeAsk" scope="global"><template #from><span class="bp__name">{{ target.b.name }}</span></template><template #into><span class="bp__name">{{ current }}</span></template></i18n-t></p>
            <p v-if="!mergePlan && !message" class="bp__hint bp__reading"><span class="btn__spin" aria-hidden="true" />{{ t('git.branches.mergeReading') }}</p>
            <template v-else-if="mergePlan">
              <p v-if="mergePlan.blocker" class="bp__hint is-wait">{{ mergePlan.blocker }}</p>
              <template v-else-if="mergePlan.conflicts.length">
                <p class="bp__hint"><span class="is-wait">{{ t('git.branches.conflicts', mergePlan.conflicts.length) }}</span> {{ t('git.branches.conflictsHint') }}</p>
                <ul class="bp__names">
                  <li v-for="f in mergePlan.conflicts" :key="f" :title="f">{{ f }}</li>
                </ul>
              </template>
              <p v-else-if="!mergePlan.files.length" class="bp__hint"><i18n-t keypath="git.branches.mergeNothing" scope="global"><template #branch><span class="bp__name">{{ current }}</span></template></i18n-t></p>
              <template v-else>
                <ul class="bp__names">
                  <li v-for="f in mergePlan.files" :key="f" :title="f">{{ f }}</li>
                </ul>
                <p class="bp__hint">
                  <span class="tabular">{{ t('git.branches.filesChange', mergePlan.files.length) }}</span>
                  {{ t('git.branches.mergeHint') }}
                </p>
              </template>
            </template>
            <div class="m-acts">
              <UiButton v-if="mergeReady" variant="primary" data-merge-go :loading="busy === 'merge'" @click="confirmMerge">
                {{ t('git.branches.mergeFiles', mergePlan!.files.length) }}
              </UiButton>
              <UiButton data-cancel :disabled="busy === 'merge'" @click="backToList">{{ mergeReady || !mergePlan ? t('common.actions.cancel') : t('common.actions.back') }}</UiButton>
            </div>
          </div>

          <div v-else-if="view === 'clear'" class="bp__form">
            <template v-if="clearUnmerged.length">
              <p class="bp__ask">{{ t('git.branches.clearAnywayAsk', clearUnmerged.length) }}</p>
              <p class="bp__hint">{{ t('git.branches.clearLost') }}</p>
            </template>
            <template v-else>
              <p class="bp__ask">{{ t('git.branches.clearAsk', clearable.length) }}</p>
              <ul class="bp__names">
                <li v-for="name in clearable" :key="name">
                  {{ name }}<span v-if="trees.byBranch[name]" class="m-quiet">{{ ` ${t('git.branches.plusTree')}` }}</span>
                </li>
              </ul>
              <p class="bp__hint">
                {{ t('git.branches.clearHint') }}
                <template v-if="clearable.some(n => trees.byBranch[n])">{{ t('git.branches.clearTrees') }}{{ ' ' }}</template>
                <i18n-t v-if="clearKept.length" keypath="git.branches.clearKept" scope="global"><template #names><span class="bp__name">{{ clearKept.join(', ') }}</span></template></i18n-t>
              </p>
            </template>
            <div class="m-acts">
              <UiButton
                variant="danger-solid"
                :loading="busy === 'clear'"
                :disabled="!(clearUnmerged.length || clearable.length)"
                @click="clearLocal(clearUnmerged.length > 0)"
              >
                {{ clearUnmerged.length ? t('git.branches.clearAnyway', { n: clearUnmerged.length }) : t('git.branches.clear', { n: clearable.length }) }}
              </UiButton>
              <UiButton data-cancel @click="backToList">{{ clearUnmerged.length ? t('git.branches.keepThem') : t('common.actions.cancel') }}</UiButton>
            </div>
          </div>

          <div v-if="message" class="pop-detail bp__msg selectable" :role="message.error ? 'alert' : 'status'">
            <p :class="message.error ? 'is-fail' : 'bp__name'">{{ messageLines.title }}</p>
            <p v-if="messageLines.detail">{{ messageLines.detail }}</p>
          </div>
        </div>

      <!-- One branch's actions, beside the popup -->
              <div
          v-if="open && sub && subRow"
          ref="subEl"
          class="bp-sub pop"
          role="menu"
          :aria-label="t('git.branches.actionsFor', { branch: subRow.b.name })"
          :style="{ left: `${sub.left}px`, top: `${sub.top}px`, width: `${SUB_WIDTH}px` }"
          @keydown="onSubKey"
        >
          <div class="bp-sub__head">
            <p class="bp__name">{{ subRow.b.name }}</p>
            <p v-if="subMeta">{{ subMeta }}</p>
            <p v-if="subRow.b.subject" class="bp-sub__subject">{{ subRow.b.subject }}</p>
          </div>
          <div class="pop-sep" role="separator" />
          <template v-if="subTree">
            <button type="button" role="menuitem" class="pop-row" :disabled="!!busy" @click="goToTree(subTree)">
              <span class="pop-label">{{ t('git.branches.goToTree', { term: wts.term.value }) }}</span>
            </button>
            <button type="button" role="menuitem" class="pop-row" :disabled="!!busy" @click="goToTree(subTree, true)">
              <span class="pop-label">{{ t('git.branches.newChatThere') }}</span>
            </button>
          </template>
          <button v-if="!(subRow.kind === 'local' && subRow.b.isCurrent) && !goesToTree(subRow)" type="button" role="menuitem" class="pop-row" :disabled="!!busy" @click="checkout(subRow)">
            <span class="pop-label">{{ t('git.branches.checkout') }}</span><span v-if="busy === 'checkout'" class="btn__spin" aria-hidden="true" />
          </button>
          <button type="button" role="menuitem" class="pop-row" :disabled="!!busy" @click="startName('new', subRow)">
            <span class="pop-label">{{ t('git.branches.newFromHere') }}</span>
          </button>
          <template v-if="!(subRow.kind === 'local' && subRow.b.isCurrent) && current">
            <button v-if="terms.merge" type="button" role="menuitem" class="pop-row" :disabled="!!busy" @click="merge(subRow)">
              <i18n-t :keypath="terms.mergePreview ? 'git.branches.mergeIntoAsk' : 'git.branches.mergeInto'" tag="span" class="pop-label" scope="global"><template #branch><span class="bp__name">{{ current }}</span></template></i18n-t>
            </button>
            <button v-if="terms.rebase" type="button" role="menuitem" class="pop-row" :disabled="!!busy" @click="rebase(subRow)">
              <i18n-t keypath="git.branches.rebaseOnto" tag="span" class="pop-label" scope="global"><template #branch><span class="bp__name">{{ current }}</span></template></i18n-t>
            </button>
          </template>
          <template v-if="subRow.kind === 'local'">
            <div class="pop-sep" role="separator" />
            <button v-if="terms.rename" type="button" role="menuitem" class="pop-row" :disabled="!!busy" @click="startName('rename', subRow)">
              <span class="pop-label">{{ t('git.branches.renameItem') }}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              class="pop-row"
              :class="{ 'is-danger': !subRow.b.isCurrent }"
              :disabled="!!busy || subRow.b.isCurrent"
              :title="subRow.b.isCurrent ? t('git.branches.switchFirst') : undefined"
              @click="startDelete(subRow)"
            >
              <span class="pop-label">{{ t('git.branches.deleteItem') }}</span>
            </button>
          </template>
        </div>
    </Teleport>
  </div>
</template>

<style scoped>
.bp-anchor { display: flex; min-width: 0; }
.bp, .bp-sub { position: fixed; z-index: 80; }
.bp { display: flex; flex-direction: column; overflow: hidden; }
/* The list runs to the menu's right edge, so that its scrollbar stands in the padding. */
.bp-sub { max-height: calc(100vh - 16px); overflow-y: auto; }
.bp__scroll { flex: 1; margin-right: -8px; }
.bp__sec { position: relative; }
.bp__chev { opacity: 0; }
.bp__chev.is-shut, .bp__sec:hover .bp__chev, .pop-head--fold.is-active .bp__chev { opacity: 1; }
.bp__clear { position: absolute; top: 0; right: 2px; opacity: 0; }
.bp__sec:is(:hover, :focus-within) .bp__clear, .pop-head--fold.is-active + .bp__clear { opacity: 1; }
/* A path is cut at its start: its end is what tells it apart. */
.pop-label.is-path { direction: rtl; text-align: left; }
.bp__track { flex: none; }
.bp__more { display: none; }
.bp__branch:is(.is-active, :hover) .bp__more { display: grid; }
.m-note, .bp p { margin: 0; }
.bp__form { display: grid; gap: 12px; padding: 4px 8px 8px; overflow: auto; }
.bp__ask { color: var(--fg); overflow-wrap: anywhere; }
.bp__hint { color: var(--fg-muted); font-size: var(--text-xs); line-height: var(--lh-xs); overflow-wrap: anywhere; }
.bp__name { color: var(--fg); font-weight: var(--strong); overflow-wrap: anywhere; }
.bp__hint .bp__name { font-weight: 400; }
.bp__reading { display: flex; align-items: center; gap: 8px; }
.bp__names { max-height: 168px; margin: 0; padding: 0; overflow: auto; list-style: none; color: var(--fg-muted); }
.bp__names li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bp__msg { max-height: 168px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.bp-sub__head { padding: 4px 8px 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); overflow-wrap: anywhere; }
.bp-sub__head p { margin: 0; }
.bp-sub__head .bp__name { font-size: var(--text-sm); line-height: var(--lh-sm); }
.bp-sub__subject { color: var(--fg-muted); }
</style>
