<script setup lang="ts">
import {
  ChevronDown, Cloud, Copy, Ellipsis, FileText, GitBranch, GitBranchPlus, GitCommitHorizontal, Locate, RefreshCw,
} from 'lucide-vue-next'
import type { GitBranchList, GitGraphCommit } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import { CURRENT_BRANCH, useGitLogView } from '~/composables/useGitLogView'
import { holdOverlay } from '~/composables/useOverlay'
import { useGitLog } from '~/stores/gitLog'
import { useGit } from '~/stores/git'
import { useWorkspace } from '~/stores/workspace'
import { sortGitRefs } from '~/utils/gitLog'
import { fullDateTime, longAgo, useNow } from '~/utils/time'

/**
 * The Git log, a tab of the bottom panel: the history of the folder in view as a commit graph, a line a
 * commit, with the selected commit's details beside it. `useGitLogView` holds its state; the list draws
 * only the rows in view.
 */
const props = defineProps<{ path: string | null; visible: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()
const log = useGitLog()
const git = useGit()
const now = useNow()

const root = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
const searchInput = ref<{ focus: () => void; select: () => void } | null>(null)
const commitPane = ref<{ focusFiles: () => void } | null>(null)
const view = useGitLogView({ path: () => props.path, visible: () => props.visible, root, scroller })

const LANE = 12
const AUTHORS_MAX = 40
const SKELETON = [42, 34, 51, 38, 46, 29, 40, 48]

const graphWidth = computed(() => 8 + LANE * (view.flat ? 1 : Math.min(view.narrow ? 8 : 16, view.lanes)))
const columns = computed(() => (view.narrow
  ? `${graphWidth.value}px minmax(0, 1fr)`
  : `${graphWidth.value}px minmax(0, 1fr) 56px${view.showAuthor ? ' 112px' : ''} 88px`))
const listHeight = computed(() => (view.commits.length + Number(view.more)) * view.rowHeight)

/** Git can be on no branch (a detached HEAD); Lore always is on one, which reads as "current" until it is known. */
const canDetach = computed(() => (git.status(props.path)?.vcs ?? 'git') === 'git')
/** The branch filter as the toolbar says it. */
const filterName = computed(() => {
  if (view.refFilter !== CURRENT_BRANCH) return view.refFilter ?? t('git.log.allBranches')
  return view.branch ?? (canDetach.value ? t('git.refs.head') : t('git.branches.current'))
})
const filterTitle = computed(() => {
  if (view.refFilter === CURRENT_BRANCH) return view.branch ? t('git.log.showingCurrentNamed', { branch: view.branch }) : t('git.log.showingCurrent')
  return view.refFilter ? t('git.log.showing', { ref: view.refFilter }) : t('git.log.showingAll')
})

const searchSummary = computed(() => {
  if (view.phase !== 'ready' || !view.flat) return ''
  const count = view.commits.length
  const { text, author } = view.applied
  const n = `${count}${view.more ? '+' : ''}`
  // "1+" is more than one.
  const plural = view.more ? Math.max(2, count) : count
  if (text && author) return t('git.log.foundBoth', { n, text, author }, plural)
  return text ? t('git.log.foundText', { n, text }, plural) : t('git.log.foundAuthor', { n, author }, plural)
})

const empty = computed<{ title: string; hint?: string; action?: { label: string; run: () => void } } | null>(() => {
  switch (view.phase) {
    case 'none': return { title: t('git.log.noProject'), hint: t('git.log.noProjectHint') }
    case 'notRepo': return { title: t('git.log.notRepo'), hint: t('git.log.notRepoHint') }
    case 'unity': return { title: t('git.log.unity'), hint: t('git.log.unityHint') }
    case 'error': return { title: t('git.log.couldNotRead'), hint: view.error, action: { label: t('common.actions.retry'), run: view.refreshNow } }
    case 'loading': return null
  }
  if (view.commits.length) return null
  if (view.flat) {
    return {
      title: t('git.log.noMatch'),
      hint: t('git.log.noMatchHint'),
      action: { label: t('git.log.clearFilters'), run: () => void view.clearSearch() },
    }
  }
  if (view.refFilter && view.refFilter !== CURRENT_BRANCH) {
    return { title: t('git.log.nothingOn', { ref: filterName.value }), action: { label: t('git.log.showAll'), run: () => void view.setRefFilter(null) } }
  }
  return { title: t('git.noCommits'), hint: t('git.log.noCommitsHint') }
})

/* ---------- details ---------- */

const onlyDetail = computed(() => !view.sideBySide && view.detailOpen && !!view.shownHash && !!props.path)
const showSplit = computed(() => view.sideBySide && view.phase === 'ready' && !!view.shownHash && !!props.path)
const shownRefs = computed(() => view.commits[view.index.get(view.shownHash ?? '') ?? -1]?.refs)

function openDetail(hash: string) {
  view.shownHash = hash
  if (view.sideBySide) void nextTick(() => commitPane.value?.focusFiles())
  else view.detailOpen = true
}
function closeDetail() {
  view.detailOpen = false
  view.focusList()
}

/* ---------- the split ---------- */

const DETAIL_MIN = 280
const DETAIL_DEFAULT = 380
const clampDetail = (w: number) => Math.round(Math.min(Math.max(DETAIL_MIN, w), view.rootWidth * 0.6))
const dragWidth = ref<number | null>(null)
const detailWidth = computed(() => clampDetail(dragWidth.value ?? ws.gitLogWidth))
let release = () => {}

function saveWidth(width: number) {
  ws.gitLogWidth = width
  ws.persist()
}
function onSplitDown(e: PointerEvent) {
  if (e.button !== 0) return
  e.preventDefault()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  dragWidth.value = detailWidth.value
  // A browser's page would swallow the pointer once it crosses it: the browsers hide during the drag.
  release = holdOverlay()
}
function onSplitMove(e: PointerEvent) {
  if (dragWidth.value === null || !root.value) return
  dragWidth.value = clampDetail(root.value.getBoundingClientRect().right - e.clientX)
}
function onSplitUp() {
  if (dragWidth.value === null) return
  // A plain click (the first of a double click) changes nothing.
  if (dragWidth.value !== clampDetail(ws.gitLogWidth)) saveWidth(dragWidth.value)
  dragWidth.value = null
  release()
}
function onSplitKey(e: KeyboardEvent) {
  const step = e.shiftKey ? 48 : 16
  if (e.key === 'ArrowLeft') saveWidth(clampDetail(detailWidth.value + step))
  else if (e.key === 'ArrowRight') saveWidth(clampDetail(detailWidth.value - step))
  else return
  e.preventDefault()
}
onBeforeUnmount(() => release())

/* ---------- menus ---------- */

const branchList = shallowRef<GitBranchList | null>(null)

async function toggleBranches(toggle: () => void, open: boolean) {
  const path = props.path
  if (open || !path) return toggle()
  branchList.value = git.branchLists[path] ?? null
  const read = git.loadBranchList(path).then((list) => {
    if (path === props.path) branchList.value = list
  }).catch(() => { /* the menu still offers the current branch and all of them */ })
  // The menu picks its side by the rows it has: wait for the first read.
  if (!branchList.value) await read
  if (path === props.path) toggle()
}

const branchItems = computed<MenuItem[]>(() => {
  const current = branchList.value?.current ?? view.branch
  const goTo = (name: string) => ({ label: t('git.log.goTo', { name }), icon: Locate, onSelect: () => void view.goToRef(name) })
  const items: MenuItem[] = [
    { label: t('git.log.allBranches'), check: 'radio', checked: view.refFilter === null, onSelect: () => void view.setRefFilter(null) },
    {
      label: t('git.branches.current'),
      aside: current ?? (canDetach.value ? t('git.log.detached') : undefined),
      asideMono: !!current,
      check: 'radio',
      checked: view.refFilter === CURRENT_BRANCH,
      action: goTo(current ?? CURRENT_BRANCH),
      onSelect: () => void view.setRefFilter(CURRENT_BRANCH),
    },
  ]
  const groups = [
    { group: t('git.log.localBranches'), list: branchList.value?.local.filter(b => b.name !== current) ?? [] },
    { group: t('git.log.remoteBranches'), list: branchList.value?.remote ?? [] },
  ]
  for (const { group, list } of groups) {
    list.forEach(({ name }, i) => items.push({
      ...(i === 0 ? { group, divider: true } : {}),
      label: name,
      labelMono: true,
      check: 'radio',
      checked: view.refFilter === name,
      action: goTo(name),
      onSelect: () => void view.setRefFilter(name),
    }))
  }
  return items
})

/** The author filter, unless the history names nobody (a Lore repository without a server). */
const offerAuthors = computed(() => !!view.author || !view.commits.length || view.commits.some(c => c.author))

const authorItems = computed<MenuItem[]>(() => {
  const counts = new Map<string, number>()
  // Lore names no author in a repository without a server.
  for (const c of view.commits) if (c.author) counts.set(c.author, (counts.get(c.author) ?? 0) + 1)
  const people = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, AUTHORS_MAX).map(([name]) => name)
  if (view.author && !people.includes(view.author)) people.unshift(view.author)
  return [
    { label: t('git.log.anyAuthor'), check: 'radio', checked: !view.author, onSelect: () => void view.setAuthor('') },
    ...people.map((name, i): MenuItem => ({
      ...(i === 0 ? { group: view.flat ? t('git.log.authors') : t('git.log.authorsLoaded'), divider: true } : {}),
      label: name,
      check: 'radio',
      checked: view.author === name,
      onSelect: () => void view.setAuthor(name),
    })),
  ]
})

const rowMenu = ref<{ showAt: (x: number, y: number) => void } | null>(null)
const menuCommit = shallowRef<GitGraphCommit | null>(null)

const rowItems = computed<MenuItem[]>(() => {
  const c = menuCommit.value
  const path = props.path
  if (!c || !path) return []
  const copy = (text: string, what: 'hash' | 'subject') => {
    void log.copy(text, what)
    view.focusList()
  }
  const items: MenuItem[] = [
    { label: t('git.log.showDetails'), icon: FileText, onSelect: () => openDetail(c.hash) },
    { label: t('git.commit.copyHash'), icon: Copy, divider: true, aside: c.shortHash, asideMono: true, onSelect: () => copy(c.hash, 'hash') },
    { label: t('git.log.copySubject'), icon: Copy, onSelect: () => copy(c.subject, 'subject') },
    { label: t('git.log.newBranchHere'), icon: GitBranchPlus, divider: true, onSelect: () => void log.newBranchAt(path, c) },
  ]
  // Not offered for the commit HEAD already sits on without a branch.
  if (c.hash !== view.head || view.branch) {
    items.push({ label: t('git.log.checkoutRevision'), icon: GitCommitHorizontal, aside: c.shortHash, asideMono: true, onSelect: () => log.checkoutCommit(path, c) })
  }
  const locals = new Set(c.refs.filter(r => r.kind === 'branch').map(r => r.name))
  for (const r of sortGitRefs(c.refs)) {
    const tracking = r.name.slice(r.name.indexOf('/') + 1)
    const local = r.kind === 'branch' && !r.current
    const remote = r.kind === 'remote' && tracking !== view.branch && !locals.has(tracking)
    if (!local && !remote) continue
    items.push({ label: t('git.log.checkout'), icon: remote ? Cloud : GitBranch, aside: r.name, asideMono: true, onSelect: () => log.checkoutBranch(path, r.name, remote) })
  }
  return items
})

async function openRowMenu(i: number, x: number, y: number) {
  const commit = view.commits[i]
  if (!commit) return
  // Selected without scrolling: a scroll closes menus.
  view.selected = commit.hash
  view.shownHash = commit.hash
  menuCommit.value = commit
  await nextTick()
  rowMenu.value?.showAt(x, y)
}
function onMore(e: MouseEvent, i: number) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  void openRowMenu(i, box.left, box.bottom + 4)
}

/* ---------- keyboard ---------- */

function onRowClick(i: number) {
  view.select(i)
  scroller.value?.focus({ preventScroll: true })
}

function onListKey(e: KeyboardEvent) {
  const last = view.commits.length - 1
  const at = view.index.get(view.selected ?? '') ?? -1
  const page = Math.max(1, Math.floor(view.viewHeight / view.rowHeight) - 1)
  const moves: Record<string, number> = {
    ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + page, PageUp: at - page, Home: 0, End: last,
  }
  const to = moves[e.key]
  if (to !== undefined) {
    e.preventDefault()
    view.select(Math.max(0, Math.min(last, to)))
  } else if (e.key === 'Enter' && view.selected) {
    e.preventDefault()
    openDetail(view.selected)
  } else if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && at >= 0) {
    e.preventDefault()
    const row = scroller.value?.querySelector(`[data-index="${at}"]`)?.getBoundingClientRect()
    void openRowMenu(at, (row?.left ?? 0) + 24, row?.bottom ?? 0)
  } else if (e.key === 'Escape' && view.flat) {
    e.preventDefault()
    void view.clearSearch()
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && view.selected && !String(window.getSelection() ?? '')) {
    e.preventDefault()
    void log.copy(view.selected, 'hash')
  }
}

function onFind(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return
  e.preventDefault()
  e.stopPropagation()
  searchInput.value?.focus()
  searchInput.value?.select()
}

/** An emptied field shows the whole log at once; typing waits for a pause. */
function onSearch(value: string) {
  view.query = value
  if (value) view.searchSoon()
  else void view.applySearch()
}
function onSearchKey(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    e.preventDefault()
    void view.applySearch(true)
  } else if (e.key === 'Escape') {
    // With text in it the field empties itself first (UiSearch).
    if (view.query) return
    e.preventDefault()
    e.stopPropagation()
    view.focusList()
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (!view.selected) view.select(0)
    view.focusList()
  }
}
</script>

<template>
  <!-- data-own-find: Ctrl/Cmd+F is the log's search here, not the chat's find (useShortcuts). -->
  <div ref="root" class="gl" data-own-find @keydown="onFind">
    <div class="m-tool__r gl__bar">
      <UiSearch
        ref="searchInput"
        class="gl__search"
        row
        :model-value="view.query"
        :label="t('git.log.searchLabel')"
        spellcheck="false"
        autocomplete="off"
        :title="t('git.log.searchTitle')"
        @update:model-value="onSearch"
        @keydown="onSearchKey"
      />

      <UiMenu class="gl__pick" :items="branchItems" :width="240" :max-width="360" :label="t('git.branches.title')">
        <template #default="{ toggle, open }">
          <button type="button" class="btn btn--ghost btn--sm gl__filter" :title="filterTitle" aria-haspopup="menu" :aria-expanded="open" @click="toggleBranches(toggle, open)">
            <span class="m-cut">{{ filterName }}</span><ChevronDown class="btn__chev" aria-hidden="true" />
          </button>
        </template>
      </UiMenu>

      <UiMenu v-if="offerAuthors" class="gl__pick" :items="authorItems" :width="224" :max-width="360" :label="t('git.log.authors')">
        <template #default="{ toggle, open }">
          <button type="button" class="btn btn--ghost btn--sm gl__filter" :title="view.author ? t('git.log.byAuthor', { author: view.author }) : t('git.log.oneAuthor')" aria-haspopup="menu" :aria-expanded="open" @click="toggle">
            <span class="m-cut">{{ view.author || t('git.log.anyAuthor') }}</span><ChevronDown class="btn__chev" aria-hidden="true" />
          </button>
        </template>
      </UiMenu>

      <p v-if="view.notice" class="gl__note m-cut m-quiet" role="status" :title="view.notice">{{ view.notice }}</p>
      <template v-else-if="searchSummary">
        <p class="gl__note m-cut m-quiet" role="status" :title="searchSummary">{{ searchSummary }}</p>
        <UiButton size="sm" variant="ghost" @click="view.clearSearch()">{{ t('git.log.clear') }}</UiButton>
      </template>
      <UiIconButton class="gl__refresh" :label="t('common.actions.refresh')" :aria-busy="view.refreshing || undefined" @click="view.refreshNow()"><RefreshCw :class="{ 'gl__busy': view.refreshing }" /></UiIconButton>
    </div>

    <div v-if="onlyDetail" class="gl__body">
      <div class="gl__detail is-full">
        <GitLogCommit :path="path!" :hash="view.shownHash!" :refs="shownRefs" back @back="closeDetail" @jump="hash => view.jumpTo(hash, true)" />
      </div>
    </div>
    <div v-else class="gl__body">
      <div class="gl__main">
        <div
          ref="scroller"
          class="gl__list"
          role="listbox"
          tabindex="0"
          :aria-label="t('git.log.commits')"
          :aria-activedescendant="view.index.has(view.selected ?? '') ? `gitlog-${view.selected}` : undefined"
          @scroll.passive="view.onScroll()"
          @keydown="onListKey"
        >
          <div v-if="empty" class="gl__empty" role="status">
            <p>{{ empty.title }}</p>
            <p v-if="empty.hint" class="m-second">{{ empty.hint }}</p>
            <UiButton v-if="empty.action" size="sm" @click="empty.action.run">{{ empty.action.label }}</UiButton>
          </div>
          <div v-else-if="view.phase === 'loading'" aria-hidden="true">
            <div v-for="(w, i) in SKELETON" :key="i" class="gl__skeleton" :style="{ height: `${view.rowHeight}px` }">
              <span class="gl__skeleton-dot" /><span class="gl__skeleton-bar" :style="{ width: `${w}%` }" />
            </div>
          </div>
          <div v-else class="gl__rows" :style="{ height: `${listHeight}px` }">
            <div
              v-for="{ commit: c, index: i, row } in view.inView"
              :id="`gitlog-${c.hash}`"
              :key="c.hash"
              class="gl__row"
              :class="{ 'is-merge': c.parents.length > 1, 'is-two': view.narrow }"
              :style="{ transform: `translateY(${i * view.rowHeight}px)`, height: `${view.rowHeight}px`, gridTemplateColumns: columns }"
              :data-index="i"
              role="option"
              :aria-selected="c.hash === view.selected"
              :aria-label="`${c.subject}, ${c.author}, ${longAgo(c.time, now)}, ${c.shortHash}${c.parents.length > 1 ? `, ${t('git.log.mergeCommit')}` : ''}`"
              @click="onRowClick(i)"
              @dblclick="openDetail(c.hash)"
              @contextmenu.prevent="openRowMenu(i, $event.clientX, $event.clientY)"
            >
              <GitLogGraph :row="row" :width="graphWidth" :height="view.rowHeight" :merge="c.parents.length > 1" :head="c.hash === view.head" />
              <span v-if="view.narrow" class="m-row__m">
                <span class="gl__line">
                  <span class="m-cut gl__subject" :title="c.subject">{{ c.subject }}</span>
                  <GitLogRefs v-if="c.refs.length" :refs="c.refs" :max="2" />
                </span>
                <span class="m-row__s tabular" :title="fullDateTime(c.time)">{{ [c.author, longAgo(c.time, now), c.shortHash].filter(Boolean).join(' · ') }}</span>
              </span>
              <template v-else>
                <span class="gl__line">
                  <span class="m-cut gl__subject" :title="view.showAuthor ? c.subject : `${c.subject}\n${c.author}`">{{ c.subject }}</span>
                  <GitLogRefs v-if="c.refs.length" :refs="c.refs" :max="4" />
                </span>
                <span class="m-cut gl__cell gl__hash">{{ c.shortHash }}</span>
                <span v-if="view.showAuthor" class="m-cut gl__cell" :title="c.authorEmail ? `${c.author} <${c.authorEmail}>` : c.author">{{ c.author }}</span>
                <span class="m-cut gl__cell gl__when tabular" :title="fullDateTime(c.time)">{{ longAgo(c.time, now) }}</span>
              </template>
              <UiIconButton class="gl__more" tabindex="-1" :label="t('git.log.moreActionsFor', { commit: c.shortHash })" @click.stop="onMore($event, i)" @dblclick.stop><Ellipsis /></UiIconButton>
            </div>
            <div v-if="view.more" class="gl__loading" :style="{ transform: `translateY(${view.commits.length * view.rowHeight}px)`, height: `${view.rowHeight}px` }">
              {{ view.loadingMore ? t('git.log.readingMore') : '' }}
            </div>
          </div>
        </div>
      </div>

      <template v-if="showSplit">
        <div
          class="gl__split"
          role="separator"
          tabindex="0"
          aria-orientation="vertical"
          :aria-label="t('git.log.resize')"
          :aria-valuenow="detailWidth"
          @pointerdown="onSplitDown"
          @pointermove="onSplitMove"
          @pointerup="onSplitUp"
          @pointercancel="onSplitUp"
          @lostpointercapture="onSplitUp"
          @keydown="onSplitKey"
          @dblclick="saveWidth(DETAIL_DEFAULT)"
        />
        <div class="gl__detail" :style="{ width: `${detailWidth}px` }">
          <GitLogCommit ref="commitPane" :path="path!" :hash="view.shownHash!" :refs="shownRefs" @jump="hash => view.jumpTo(hash, true)" />
        </div>
      </template>
    </div>

    <UiMenu ref="rowMenu" class="gl__context" :items="rowItems" :width="240" :max-width="360" :label="menuCommit ? t('git.log.commitNamed', { commit: menuCommit.shortHash }) : t('git.log.commit')" />
  </div>
</template>

<style scoped>
.gl { position: relative; flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; }

.gl__bar { margin: 0; padding: 8px; }
.gl__bar > .gl__search { flex: 0 1 280px; min-width: 120px; }
.gl__pick { flex: 0 1 auto; min-width: 0; }
.gl__filter { max-width: 184px; }
.gl__note { margin: 0 0 0 8px; font-size: var(--text-xs); line-height: var(--lh-xs); }
.gl__refresh { margin-left: auto; }
.gl__busy { animation: gl-spin 900ms linear infinite; }
@keyframes gl-spin { to { transform: rotate(360deg); } }

.gl__body { flex: 1; display: flex; min-height: 0; border-top: 1px solid var(--line-soft); }
.gl__main { flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; }
.gl__split { position: relative; flex: none; width: 1px; background: var(--line-soft); cursor: col-resize; touch-action: none; }
/* A 7px grip over the 1px rule. */
.gl__split::before { content: ''; position: absolute; inset: 0 -3px; z-index: 5; }
.gl__split:hover, .gl__split:active { background: var(--line-strong); }
.gl__split:focus-visible { background: var(--focus-ring); outline: none; }
.gl__detail { flex: none; display: flex; flex-direction: column; min-width: 0; }
.gl__detail.is-full { flex: 1; }

/* The rows start at 8 and end where the scrollbar's gutter begins, as in every tool window. */
.gl__list { position: relative; flex: 1; min-height: 0; margin-top: 8px; padding: 0 0 0 8px; overflow: hidden auto; scrollbar-gutter: stable; overscroll-behavior: contain; }
.gl__list:focus-visible { outline: none; }
.gl__rows { position: relative; }
.gl__row { position: absolute; inset: 0 0 auto; display: grid; align-items: center; column-gap: 8px; padding-right: 8px; border-radius: var(--radius-sm); color: var(--fg-muted); font-size: var(--text-sm); line-height: var(--lh-sm); contain: layout style; }
.gl__row:hover { background: var(--bg-hover); }
.gl__row[aria-selected='true'] { background: var(--bg-active); }
.gl__list:focus-visible .gl__row[aria-selected='true'] { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.gl__line { display: flex; align-items: center; gap: 12px; min-width: 0; }
.gl__subject { flex: 0 1 auto; min-width: 2.5em; color: var(--fg); }
.gl__row.is-merge .gl__subject { color: var(--fg-muted); }
.gl__cell { color: var(--fg-subtle); font-size: var(--text-xs); }
.gl__row[aria-selected='true'] :is(.gl__cell, .m-row__s) { color: var(--fg-muted); }
.gl__hash { font-family: var(--font-mono); }
.gl__when { text-align: right; }
/* Over the time, as on every row. */
.gl__more { position: absolute; right: 2px; top: calc(50% - 14px); opacity: 0; }
.gl__row:hover .gl__more { opacity: 1; }
.gl__row:not(.is-two):hover .gl__when { visibility: hidden; }
.gl__row.is-two:hover { padding-right: 32px; }
.gl__loading { position: absolute; inset: 0 0 auto; display: grid; place-items: center; color: var(--fg-subtle); font-size: var(--text-xs); }
.gl__context { position: absolute; }

.gl__empty { display: grid; justify-items: start; gap: 4px; max-width: 480px; padding: 12px 8px; font-size: var(--text-sm); line-height: var(--lh-sm); overflow-wrap: anywhere; }
.gl__empty p { margin: 0; }
.gl__empty .btn { margin-top: 8px; }
.gl__skeleton { display: flex; align-items: center; gap: 12px; }
.gl__skeleton-dot { flex: none; width: 7px; height: 7px; margin-left: 6px; border-radius: var(--radius-pill); background: var(--line-strong); }
.gl__skeleton-bar { height: 8px; border-radius: var(--radius-xs); background: var(--bg-hover); }

@media (prefers-reduced-motion: reduce) { .gl__busy { animation: none; } }
</style>
