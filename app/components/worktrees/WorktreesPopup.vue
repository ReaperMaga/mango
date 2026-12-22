<script setup lang="ts">
import {
  Check, CircleCheck, Copy, FolderGit2, FolderMinus, FolderSearch, GitMerge, GitPullRequestArrow, ArrowDownToLine,
  MessageSquare, MessageSquarePlus, MoreHorizontal, Plus, RefreshCw, SquareTerminal, Trash2, X,
} from 'lucide-vue-next'
import type { GitWorktree } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { displayStatus } from '~/types/chat'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useGit } from '~/stores/git'
import { reportWorktreeRemovalError, sameFolder, useWorktrees, worktreesPopup } from '~/composables/useWorktrees'
import { useOverlay } from '~/composables/useOverlay'
import { fileManager } from '~/composables/useFileActions'
import { worktreeName } from '~/utils/worktrees'
import { resultLines } from '~/utils/vcs'

/**
 * The Worktrees popup (Workspaces for Unity VCS), hanging from its widget in the titlebar beside the
 * branch. It is built like the branch popup: teleported to <body>, fixed under its trigger (the default
 * slot), closed by Escape, a click outside or going somewhere. Inside: the project folder first, then every
 * linked worktree, one dense row each. A row says what the worktree is on, what it was made from and how
 * far apart they are, what is not committed there, one plain state where one applies, and which chats
 * work in it; everything that can be done to a worktree is in its menu (the "…" at the row's end, a
 * right-click, or Shift+F10). How each one stands is read when the popup opens, on Refresh and after
 * git actions (`git_worktree_states`, one call), never on a timer.
 */

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const git = useGit()
const wts = useWorktrees()

const WIDTH = 376

const title = computed(() => (wts.compares.value ? t('worktrees.title') : t('worktrees.titleUnity')))
const project = computed(() => ws.activeProjectPath)
const states = computed(() => git.repo(project.value)?.worktreeStates ?? null)
/** The working copy in view: its row carries the tick. */
const here = (w: GitWorktree) => sameFolder(threads.workdir, w.path)

/* ---------- open / close / position ---------- */

const open = computed(() => worktreesPopup.open && wts.supported.value)
useOverlay(() => open.value)
const root = ref<HTMLElement | null>(null)
const pop = ref<HTMLElement | null>(null)
const pos = ref({ left: 0, top: 0, maxHeight: 560 })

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
function close(refocus = false) {
  worktreesPopup.open = false
  if (refocus) root.value?.querySelector<HTMLElement>('button')?.focus()
}
function toggle() {
  worktreesPopup.open = !worktreesPopup.open
}
watch(open, async (now) => {
  if (!now) { menuFor.value = null; return }
  place()
  cleaning.value = false
  notice.value = null
  query.value = ''
  void refresh()
  await nextTick()
  place()
  // As the branch popup does: the keys start in the search field (↓ goes to the rows).
  search.value?.focus()
})
// Another project in view: this one's list no longer applies.
watch(project, () => { if (worktreesPopup.open) close() })

function onDocDown(e: MouseEvent) {
  if (!open.value) return
  const on = e.target as Element
  // The row menus are teleported layers of their own.
  if (root.value?.contains(on) || pop.value?.contains(on) || on.closest?.('.menu__pop')) return
  close()
}
function onResize() { if (open.value) place() }
onMounted(() => {
  document.addEventListener('mousedown', onDocDown, true)
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  // The widget went (another project, no version control): nothing is left open to come back later.
  worktreesPopup.open = false
  document.removeEventListener('mousedown', onDocDown, true)
  window.removeEventListener('resize', onResize)
  clearTimeout(settleTimer)
  clearTimeout(noticeTimer)
  clearTimeout(outputTimer)
})
/** Escape clears the search first (back in the field), then closes. */
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented) return
  e.preventDefault()
  e.stopPropagation()
  if (query.value) {
    query.value = ''
    search.value?.focus()
  } else close(true)
}

/* ---------- searching: rows by branch and folder, and the chats in them by title ---------- */

const search = ref<{ focus: () => void } | null>(null)
const query = ref('')
const needle = computed(() => query.value.trim().toLowerCase())
const hit = (text: string | null | undefined) => !!text && text.toLowerCase().includes(needle.value)
/** ↓ from the field lands on the first row shown (the first match while searching). */
function onSearchKey(e: KeyboardEvent) {
  if (e.key !== 'ArrowDown') return
  e.preventDefault()
  list.value?.querySelector<HTMLElement>('.wt__main, .wt__chat')?.focus()
}

/* ---------- keeping it fresh: on opening, on Refresh, after git actions (the store) and when a chat's turn ends ---------- */

const spun = ref(false)
async function refresh(manual = false) {
  if (manual) spun.value = true
  await Promise.all([wts.refresh(), manual ? new Promise(r => setTimeout(r, 450)) : null])
  spun.value = false
}
/** Agents change files: read again once a chat in one of these folders stops working while the popup is up. */
const busyKey = computed(() => threads.threads.filter(x => x.projectPath === project.value && threads.isBusyChat(x.id)).map(x => x.id).join())
let settleTimer: ReturnType<typeof setTimeout> | undefined
watch(busyKey, (now, before) => {
  if (!open.value || before === undefined || now.length >= before.length) return
  clearTimeout(settleTimer)
  settleTimer = setTimeout(() => { if (open.value) void refresh() }, 600)
})

/* ---------- rows ---------- */

interface Row {
  w: GitWorktree
  key: string
  branch: string
  /** The folder's name, when it says something the branch doesn't. */
  folder: string | null
  base: string | null
  ahead: number | null
  behind: number | null
  changed: number | null
  mark: ReturnType<typeof wts.mark>
  here: boolean
  chats: ReturnType<typeof wts.chatsIn>
}
const MAX_CHATS = 3
/** Rows whose chats are all shown ("+N more" pressed). */
const allChats = ref(new Set<string>())
/** While searching every chat that matches is shown (no "+N more"). */
const shownChats = (r: Row) => (allChats.value.has(r.key) || needle.value ? r.chats : r.chats.slice(0, MAX_CHATS))
async function showAllChats(r: Row, e: Event) {
  const at = r.chats.length > MAX_CHATS ? MAX_CHATS : 0
  allChats.value = new Set([...allChats.value, r.key])
  // Focus moves to the first chat that was hidden, where the button was.
  const li = (e.currentTarget as HTMLElement).closest('.wt__row')
  await nextTick()
  li?.querySelectorAll<HTMLElement>('.wt__chat')[at]?.focus()
}
const allRows = computed<Row[]>(() => wts.list.value.map((w) => {
  const st = wts.stateOf(w)
  const leaf = worktreeName(w.path)
  return {
    w,
    key: w.path,
    branch: wts.branchLabel(w),
    folder: w.isCurrent || leaf === (w.branch ?? '').replace(/[\\/]/g, '-') ? null : leaf,
    base: w.isMain ? null : wts.baseOf(w),
    ahead: st?.ahead ?? null,
    behind: st?.behind ?? null,
    changed: wts.changedIn(w),
    mark: wts.mark(w),
    here: here(w),
    chats: [...wts.chatsIn(w)].sort((a, b) => b.updatedAt - a.updatedAt),
  }
}))
/**
 * The rows the search leaves: a worktree whose branch or folder matches keeps all its chats; one that
 * matches only through chats keeps just those.
 */
const rows = computed<Row[]>(() => {
  if (!needle.value) return allRows.value
  return allRows.value.flatMap((r) => {
    if (hit(r.branch) || hit(worktreeName(r.w.path)) || (r.w.isCurrent && hit(t('worktrees.projectFolder')))) return [r]
    const chats = r.chats.filter(c => hit(c.title))
    return chats.length ? [{ ...r, chats }] : []
  })
})

const markWord = (r: Row) => {
  switch (r.mark) {
    case 'gone': return t('worktrees.state.gone')
    case 'conflicts': return t('worktrees.state.conflicts', wts.stateOf(r.w)?.conflicts ?? 1)
    case 'merged': return t('worktrees.state.merged')
    case 'locked': return t('worktrees.state.locked')
    default: return ''
  }
}
const markTitle = (r: Row) => (r.mark ? t(`worktrees.stateTitle.${r.mark}`, { base: r.base ?? '' }) : undefined)
/** "from main, 2 ahead, 1 behind · 3 changed": what it came from, how far apart they are, what is not committed. */
const metaOf = (r: Row) => [
  r.w.isCurrent ? t('worktrees.projectFolder') : r.folder,
  r.base ? [t('worktrees.from', { base: r.base }), r.ahead ? t('worktrees.ahead', { n: r.ahead }) : '', r.behind ? t('worktrees.behind', { n: r.behind }) : ''].filter(Boolean).join(', ') : null,
  r.changed ? t('worktrees.changed', r.changed) : r.changed === 0 && !r.w.isCurrent && r.mark !== 'gone' ? t('worktrees.clean') : null,
].filter(Boolean).join(' · ')
const MARK_TONE = { gone: 'is-wait', conflicts: 'is-fail', merged: 'is-done', locked: '' }
const rowTitle = (r: Row) => [
  r.w.path,
  r.here ? t('worktrees.inView') : null,
  r.ahead ? t('worktrees.aheadTitle', { base: r.base }, r.ahead) : null,
  r.behind ? t('worktrees.behindTitle', { base: r.base }, r.behind) : null,
  r.changed ? t('worktrees.changedTitle', r.changed) : null,
].filter(Boolean).join('\n')

/* ---------- going somewhere closes the popup ---------- */

/** A worktree's row: its latest chat, or a new one there. */
async function goTo(w: GitWorktree) {
  if (w.prunable || wts.stateOf(w)?.gone) return
  close()
  await wts.goTo(w)
}
function showChat(id: string) {
  close()
  threads.show(id)
}

/* ---------- the row's menu: the same items from "…", a right-click and the keyboard ---------- */

function itemsFor(w: GitWorktree): MenuItem[] {
  const busy = !!git.busy
  const gone = w.prunable || wts.stateOf(w)?.gone
  // Removing asks in a dialog of its own: the popup steps aside for it.
  const askRemove = () => { close(); wts.askRemove(w) }
  if (gone) {
    return [
      { label: t('worktrees.menu.copyPath'), icon: Copy, onSelect: () => void wts.copyPath(w) },
      { label: t('worktrees.menu.forget'), icon: Trash2, danger: true, divider: true, disabled: busy, onSelect: askRemove },
    ]
  }
  const items: MenuItem[] = []
  const latest = wts.chatsIn(w)[0]
  if (latest) items.push({ label: t('worktrees.menu.goTo'), icon: MessageSquare, onSelect: () => void goTo(w) })
  items.push({ label: t('worktrees.menu.newChat'), icon: MessageSquarePlus, onSelect: () => { close(); void wts.newChatIn(w) } })
  if (wts.compares.value && !w.isMain) {
    const base = wts.baseOf(w) ?? t('git.panel.base')
    items.push(
      { label: t('worktrees.menu.update', { base }), icon: ArrowDownToLine, divider: true, disabled: busy || !!wts.updateBlocked(w), hint: wts.updateBlocked(w) ?? undefined, onSelect: () => void wts.update(w) },
      { label: t('worktrees.menu.merge', { base }), icon: GitMerge, disabled: busy || !!wts.mergeBlocked(w), hint: wts.mergeBlocked(w) ?? undefined, onSelect: () => void wts.merge(w) },
      { label: t('worktrees.menu.pr', { what: wts.prLabel.value.toLowerCase() }), icon: GitPullRequestArrow, disabled: busy || !!wts.prBlocked(w), hint: wts.prBlocked(w) ?? undefined, onSelect: () => void wts.openPullRequest(w) },
    )
  }
  items.push({ label: t('worktrees.menu.terminal'), icon: SquareTerminal, divider: true, onSelect: () => { close(); wts.openTerminal(w) } })
  if (wts.canReveal(w)) items.push({ label: t(`files.showIn.${fileManager()}`), icon: FolderSearch, onSelect: () => void wts.reveal(w) })
  items.push({ label: t('worktrees.menu.copyPath'), icon: Copy, onSelect: () => void wts.copyPath(w) })
  if (wts.canRemove(w)) {
    const working = wts.working(w)
    items.push({
      label: t('worktrees.menu.remove', { term: wts.term.value }),
      icon: FolderMinus,
      danger: !working,
      divider: true,
      disabled: busy || working,
      hint: working ? t('chat.errors.worktreeBusy', { term: wts.term.value }) : undefined,
      onSelect: askRemove,
    })
  }
  return items
}
const menuFor = ref<GitWorktree | null>(null)
const menuItems = computed(() => (menuFor.value ? itemsFor(menuFor.value) : []))
const ctxMenu = ref<{ showAt: (x: number, y: number) => void } | null>(null)
async function openMenu(w: GitWorktree, at: { x: number; y: number }) {
  menuFor.value = w
  await nextTick()
  ctxMenu.value?.showAt(at.x, at.y)
}
function openMenuFrom(w: GitWorktree, e: MouseEvent) {
  e.preventDefault()
  void openMenu(w, { x: e.clientX, y: e.clientY })
}
function openMenuBelow(w: GitWorktree, el: HTMLElement) {
  const r = el.getBoundingClientRect()
  void openMenu(w, { x: r.right - 248, y: r.bottom + 4 })
}

/*
 * ---------- keys: arrows move through rows, their chats and "more" in order; Enter goes there (a chat: shows it);
 * Shift+F10 or the menu key opens the row's menu; Delete removes ----------
 */

const list = ref<HTMLElement | null>(null)
/** Arrow up or down from any stop in the list: rows, chats and "more" buttons, as they are on screen. */
function moveFocus(e: KeyboardEvent): boolean {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return false
  e.preventDefault()
  const stops = [...(list.value?.querySelectorAll<HTMLElement>('.wt__main, .wt__chat') ?? [])]
  const at = stops.indexOf(e.currentTarget as HTMLElement)
  // ↑ from the first stop goes back to the search field.
  if (at === 0 && e.key === 'ArrowUp') { search.value?.focus(); return true }
  const next = stops[Math.max(0, Math.min(stops.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]
  next?.focus()
  next?.scrollIntoView({ block: 'nearest' })
  return true
}
function onRowKey(e: KeyboardEvent, r: Row) {
  if (moveFocus(e)) return
  if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
    e.preventDefault()
    openMenuBelow(r.w, e.currentTarget as HTMLElement)
  } else if (e.key === 'Delete' && wts.canRemove(r.w) && !wts.working(r.w)) {
    e.preventDefault()
    close()
    wts.askRemove(r.w)
  }
}

/* ---------- the header's actions ---------- */

function newChat() {
  if (!project.value) return
  close()
  threads.createAwaitingWorktree(project.value)
}
const cleaning = ref(false)
const cleanList = ref<GitWorktree[]>([])
const cleanBusy = ref(false)
const pruneBusy = ref(false)
const headMenu = computed<MenuItem[]>(() => {
  const items: MenuItem[] = []
  if (wts.compares.value) {
    const n = wts.finished.value.length
    items.push({ label: t('worktrees.cleanUp'), icon: CircleCheck, aside: n ? String(n) : undefined, disabled: !n || cleanBusy.value, hint: n ? undefined : t('worktrees.cleanUpNone'), onSelect: startClean })
  }
  const g = wts.gone.value.length
  items.push({ label: t('worktrees.prune'), icon: Trash2, aside: g ? String(g) : undefined, disabled: !g || pruneBusy.value, hint: g ? undefined : t('worktrees.pruneNone'), onSelect: () => void prune() })
  return items
})
const moreButton = ref<{ $el?: HTMLElement } | null>(null)
const askEl = ref<HTMLElement | null>(null)
async function startClean() {
  cleanList.value = wts.finished.value
  cleaning.value = cleanList.value.length > 0
  notice.value = null
  // Focus lands on Cancel, so Enter alone never removes anything.
  if (cleaning.value) {
    await nextTick()
    askEl.value?.querySelector<HTMLElement>('[data-cancel]')?.focus()
  }
}
/** Close the question and give focus back to the ⋯ menu it came from. */
async function stopClean() {
  if (cleanBusy.value) return
  cleaning.value = false
  await nextTick()
  const el = moreButton.value?.$el ?? (moreButton.value as unknown as HTMLElement | null)
  el?.focus?.()
}
function onAskKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  e.preventDefault()
  e.stopPropagation()
  void stopClean()
}

/** What the last header action said; git's own results show from the store. */
const notice = ref<{ error: boolean; text: string } | null>(null)
/* A confirmation clears itself, as the Changes view's do; a failure stays until dismissed. */
let noticeTimer: ReturnType<typeof setTimeout> | undefined
watch(notice, (n) => {
  clearTimeout(noticeTimer)
  if (n && !n.error) noticeTimer = setTimeout(() => { if (notice.value === n) notice.value = null }, 5000)
})
let outputTimer: ReturnType<typeof setTimeout> | undefined
watch(() => git.lastOutput, (out) => {
  clearTimeout(outputTimer)
  if (out) outputTimer = setTimeout(() => { if (git.lastOutput === out) git.lastOutput = null }, out.includes('\n') ? 8000 : 5000)
})
async function clean() {
  const project = ws.activeProjectPath
  if (!project || cleanBusy.value) return
  cleanBusy.value = true
  const failed: string[] = []
  let removed = 0
  for (const w of cleanList.value) {
    // Something may have changed since the list was shown: only what is still finished goes.
    if (!wts.finished.value.some(x => x.path === w.path)) { failed.push(`${worktreeName(w.path)}: ${t('worktrees.notFinished')}`); continue }
    try {
      await threads.removeWorktreeAt(project, w.path, false)
      removed++
    } catch (e) {
      const message = reportWorktreeRemovalError(project, w, e, 'batch')
      failed.push(`${worktreeName(w.path)}: ${message}`)
    }
  }
  cleanBusy.value = false
  void stopClean()
  notice.value = failed.length
    ? { error: true, text: `${t('worktrees.cleanDone', removed)}\n${failed.join('\n')}` }
    : { error: false, text: t('worktrees.cleanDone', removed) }
  void refresh()
}
async function prune() {
  const project = ws.activeProjectPath
  if (!project || pruneBusy.value) return
  pruneBusy.value = true
  let n = 0
  for (const w of wts.gone.value) {
    // A folder that is gone holds nothing to lose: git only forgets it.
    try { await threads.removeWorktreeAt(project, w.path, false); n++ } catch { /* left for the next try */ }
  }
  pruneBusy.value = false
  notice.value = { error: false, text: t('worktrees.pruneDone', n) }
  void refresh()
}

/** A git action's result for one of these folders (merge, update, pull request), or the header's own. */
const shown = computed(() => {
  const at = git.noticePath
  if (at && wts.list.value.some(w => w.path === at)) {
    if (git.lastError) return { error: true, ...resultLines(git.lastError) }
    if (git.lastOutput) return { error: false, ...resultLines(git.lastOutput) }
  }
  return notice.value ? { error: notice.value.error, ...resultLines(notice.value.text) } : null
})
function dismiss() {
  notice.value = null
  if (git.noticePath && wts.list.value.some(w => w.path === git.noticePath)) git.dismiss()
}

defineExpose({ toggle, close })
</script>

<template>
  <div ref="root" class="wtp-anchor">
    <slot :open="open" :toggle="toggle" />
    <Teleport to="body">
        <section
          v-if="open"
          ref="pop"
          class="wtp pop"
          role="dialog"
          :aria-label="title"
          :style="{ left: `${pos.left}px`, top: `${pos.top}px`, maxHeight: `${pos.maxHeight}px`, width: `min(${WIDTH}px, calc(100vw - 16px))` }"
          @keydown="onKey"
        >
          <!-- The search, with this popup's own actions beside it. -->
          <div class="m-tool__r">
            <UiSearch ref="search" v-model="query" :label="t('worktrees.search')" @keydown="onSearchKey" />
            <UiIconButton :label="ws.withKey(t('shell.chat.newInTerm', { term: wts.term.value }), 'new-chat-worktree')" @click="newChat"><Plus /></UiIconButton>
            <UiIconButton :label="t('common.actions.refresh')" @click="refresh(true)"><span v-if="spun" class="btn__spin" aria-hidden="true" /><RefreshCw v-else /></UiIconButton>
            <UiMenu v-slot="{ open: moreOpen, toggle: moreToggle }" :items="headMenu" placement="bottom-end" :width="264" :label="t('worktrees.more')">
              <UiIconButton ref="moreButton" :label="t('worktrees.more')" aria-haspopup="menu" :aria-expanded="moreOpen" :active="moreOpen" @click="moreToggle"><MoreHorizontal /></UiIconButton>
            </UiMenu>
          </div>

          <div v-if="cleaning" ref="askEl" class="wt__ask" role="group" :aria-label="t('worktrees.cleanUp')" @keydown="onAskKey">
            <p class="wt__name">{{ t('worktrees.cleanAsk', cleanList.length) }}</p>
            <ul class="wt__ask-names">
              <li v-for="w in cleanList" :key="w.path" :title="w.path">{{ w.branch ?? worktreeName(w.path) }}</li>
            </ul>
            <p class="m-small m-quiet">{{ t('worktrees.cleanHint') }}</p>
            <div class="m-acts">
              <UiButton variant="danger-solid" :loading="cleanBusy" @click="clean">{{ t('worktrees.cleanGo', cleanList.length) }}</UiButton>
              <UiButton data-cancel :disabled="cleanBusy" @click="stopClean">{{ t('common.actions.cancel') }}</UiButton>
            </div>
          </div>

          <div v-if="shown" class="wt__notice" :role="shown.error ? 'alert' : 'status'">
            <div class="m-grow selectable">
              <p :class="shown.error ? 'is-fail' : 'wt__name'">{{ shown.title }}</p>
              <p v-if="shown.detail" class="m-small wt__detail">{{ shown.detail }}</p>
            </div>
            <UiIconButton :label="t('git.panel.dismiss')" @click="dismiss"><X /></UiIconButton>
          </div>

          <div class="wt__scroll m-scroll">
            <ul ref="list" class="wt__list" :aria-label="title">
              <li
                v-for="r in rows"
                :key="r.key"
                class="wt__row"
                @contextmenu="openMenuFrom(r.w, $event)"
              >
                <button
                  type="button"
                  class="wt__main m-row is-two"
                  :aria-current="r.here || undefined"
                  :aria-disabled="r.mark === 'gone' || undefined"
                  :title="rowTitle(r)"
                  @click="r.mark === 'gone' || goTo(r.w)"
                  @keydown="onRowKey($event, r)"
                >
                  <FolderGit2 aria-hidden="true" />
                  <span class="m-row__m">
                    <span class="wt__branch" :class="{ 'is-gone': r.mark === 'gone' }">{{ r.branch }}</span>
                    <span class="wt__meta"><template v-if="r.mark"><span :class="MARK_TONE[r.mark]" :title="markTitle(r)">{{ markWord(r) }}</span><template v-if="metaOf(r)"> · </template></template>{{ metaOf(r) }}</span>
                  </span>
                  <span class="m-row__e wt__e"><Check v-if="r.here" class="wt__check" :aria-label="t('worktrees.inView')" /></span>
                </button>
                <UiIconButton
                  class="wt__more"
                  :label="t('worktrees.actionsFor', { name: r.branch })"
                  aria-haspopup="menu"
                  @click="openMenuBelow(r.w, $event.currentTarget as HTMLElement)"
                ><MoreHorizontal /></UiIconButton>
                <!-- The chats that work there, under their worktree. -->
                <ul v-if="r.chats.length" class="wt__chats" :aria-label="t('worktrees.chatsIn', { name: r.branch })">
                  <li v-for="(c, i) in shownChats(r)" :key="c.id">
                    <button type="button" class="wt__chat m-row m-row--end0 is-kid" :class="{ 'is-new': threads.activePane.threadId === c.id }" :title="c.title" @click="showChat(c.id)" @keydown="moveFocus">
                      <UiTreeLines :first="i === 0" :last="i === r.chats.length - 1" />
                      <UiRipenessDot :status="displayStatus(c)" />
                      <span class="m-row__t"><span class="m-cut">{{ c.title }}</span></span>
                    </button>
                  </li>
                  <li v-if="shownChats(r).length < r.chats.length">
                    <button type="button" class="wt__chat m-row m-row--end0 is-kid tabular" :aria-label="t('worktrees.showMoreChats', r.chats.length - MAX_CHATS)" @click="showAllChats(r, $event)" @keydown="moveFocus">
                      <UiTreeLines last /><span aria-hidden="true" />
                      <span class="m-quiet">{{ t('worktrees.moreChats', r.chats.length - MAX_CHATS) }}</span>
                    </button>
                  </li>
                </ul>
              </li>
            </ul>

            <p v-if="needle && !rows.length" class="m-note">{{ t('worktrees.noMatch', { query: query.trim() }) }}</p>
            <div v-else-if="!needle && !wts.linked.value.length && wts.list.value.length" class="wt__empty">
              <p class="m-note m-small">{{ t(wts.compares.value ? 'worktrees.emptyHint' : 'worktrees.emptyHintUnity') }}</p>
              <UiButton @click="newChat">{{ t('shell.chat.newInTerm', { term: wts.term.value }) }}</UiButton>
            </div>
            <p v-else-if="!needle && !wts.list.value.length" class="m-note">{{ states === null ? t('worktrees.reading') : t('worktrees.none') }}</p>
          </div>
        </section>
    </Teleport>
    <UiMenu ref="ctxMenu" class="wtp__ctx" :items="menuItems" :width="248" :max-width="400" :label="menuFor ? t('worktrees.actionsFor', { name: wts.branchLabel(menuFor) }) : title" />
  </div>
</template>

<style scoped>
.wtp-anchor { display: flex; min-width: 0; }
/* The row menu opens at a point (showAt): its own anchor takes no room. */
.wtp__ctx { position: absolute; width: 0; height: 0; overflow: hidden; }
.wtp { position: fixed; z-index: 80; display: flex; flex-direction: column; overflow: hidden; }
.wtp p { margin: 0; }
/* The list runs to the popup's right edge, so that its scrollbar stands in the padding. */
.wt__scroll { flex: 1; margin-right: -8px; }
.wt__list, .wt__chats, .wt__ask-names { margin: 0; padding: 0; list-style: none; }
.wt__row { position: relative; }
.wt__branch { display: block; color: var(--fg); overflow-wrap: anywhere; }
.wt__branch.is-gone { color: var(--fg-subtle); text-decoration: line-through; }
.wt__meta { display: block; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); overflow-wrap: anywhere; }
.wt__main[aria-current] .wt__meta { color: var(--fg-muted); }
.wt__meta .is-wait { color: var(--ripe-waiting-fg); }
.wt__meta .is-fail { color: var(--ripe-error-fg); }
.wt__meta .is-done { color: var(--ripe-done-fg); }
/* The end holds the check; the pointer or the keys on the row put its menu button there. */
.wt__e { min-width: 16px; }
.wt__check { color: var(--accent-ink); }
.wt__more { position: absolute; top: 2px; right: 2px; opacity: 0; }
.wt__row:is(:hover, :focus-within) .wt__more, .wt__more[aria-expanded='true'] { opacity: 1; }
.wt__row:is(:hover, :focus-within) .wt__check { visibility: hidden; }
@media (hover: none) { .wt__more { opacity: 1; } .wt__check { visibility: hidden; } }
.wt__name { color: var(--fg); font-weight: var(--strong); overflow-wrap: anywhere; }
/* "Clean up finished…": asked in place, naming what goes. */
.wt__ask { flex: none; display: grid; gap: 8px; margin-bottom: 8px; padding: 4px 8px 16px; border-bottom: 1px solid var(--line); }
.wt__ask-names { max-height: 140px; overflow-y: auto; color: var(--fg-muted); overflow-wrap: anywhere; }
.wt__notice { flex: none; display: flex; align-items: flex-start; gap: 8px; margin-bottom: 8px; padding: 0 2px 8px 8px; border-bottom: 1px solid var(--line); }
.wt__notice .m-grow { padding: 4px 0; overflow-wrap: anywhere; }
.wt__detail { color: var(--fg-muted); white-space: pre-wrap; }
.wt__empty { padding: 4px 0 8px; }
.wt__empty > .btn { margin: 4px 8px 0; }
</style>
