<script setup lang="ts">
import { ArrowLeft, ChevronDown, ChevronRight, FolderGit2, FolderOpen, Layers, PanelLeftClose, Plus, Search, SquarePen } from 'lucide-vue-next'
import { SIDEBAR_WIDTH, useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useEnvironments } from '~/stores/environments'
import { useOrchestrator } from '~/stores/orchestrator'
import type { Thread } from '~/types/chat'
import type { MenuItem } from '~/types/ui'
import { projectLabel } from '~/utils/paths'
import { sidebarTeam, type SidebarFolds } from '~/utils/sidebar'
import { useNow } from '~/utils/time'
import { activityWord, projectActivity } from '~/composables/projectActivity'
import { holdOverlay } from '~/composables/useOverlay'
import { openFolderFlow } from '~/composables/useShortcuts'
import { askRemoveWorktree, useWorktrees } from '~/composables/useWorktrees'
import { cancelSidebarChat, sidebarChatAt, sidebarChatDrop } from '~/composables/useTabDrag'
import { SIDEBAR_ROWS } from '~/composables/sidebarRows'

/**
 * The sidebar: every open project with its run and chats under it, then plugins that open something, then the account.
 * "Show only" narrows it to one project, with all of its chats under headings (`ws.sidebarOnly`).
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const orch = useOrchestrator()
const envs = useEnvironments()
const now = useNow()

const projectNames = computed(() => {
  const paths = new Map<string, string[]>()
  for (const { name, path } of ws.openProjects) {
    const peers = paths.get(name) ?? []
    peers.push(path)
    paths.set(name, peers)
  }
  return new Map(ws.openProjects.map(({ name, path }) => [path, projectLabel(name, path, paths.get(name)!)]))
})

/** The one project shown, when the sidebar is narrowed to it. */
const only = computed(() => ws.openProjects.find(p => p.path === ws.sidebarOnly) ?? null)
/** What goes on in the projects out of sight. */
const others = computed(() => (only.value ? activityWord(projectActivity(ws.openProjects.filter(p => p !== only.value).map(p => p.path))) : null))

// Opening a project must leave the ones opened before in place. Seed the first choice once.
watch(() => ws.activeProjectPath, (path) => {
  if (path && ws.sidebarFolds[path]?.open === undefined) {
    ws.revealProject(path)
    ws.persist()
  }
}, { immediate: true })
function setFold(path: string, key: keyof SidebarFolds, value: boolean) {
  ws.sidebarFolds[path] = { ...ws.sidebarFolds[path], [key]: value }
  ws.persist()
}

function foldSubs(id: string, open: boolean) {
  // Choices for chats that are gone go with them, once every chat is loaded.
  const kept = Object.entries(ws.sidebarSubs).filter(([chat]) => threads.loading || hasChildren.value.has(chat))
  ws.sidebarSubs = { ...Object.fromEntries(kept), [id]: open }
  ws.persist()
}

const visibleIds = computed(() => new Set(threads.panes.map(p => p.threadId)))

function newChat(path?: string) {
  const target = path ?? ws.activeProjectPath
  if (!target) return
  ws.setActiveProject(target)
  threads.create(target)
}
const newTitle = computed(() => (ws.activeProject ? t('shell.sidebar.newInProject', { name: projectNames.value.get(ws.activeProject.path) }) : undefined))
const wts = useWorktrees()

/* ---------- settled and archived chats of the one project shown: rows at the bottom, their chats in the list ---------- */
const past = computed(() => {
  const path = only.value?.path
  if (!path) return []
  const run = orch.current(path)
  const settledRun = run ? sidebarTeam(orch.chatsOf(run.id), run.status).groupSettled : false
  const folds = ws.sidebarFolds[path]
  return [
    { id: 'settled' as const, title: t('shell.status.done'), count: threads.forProject(path).filter(c => c.status === 'done').length + (settledRun ? 1 : 0), open: !!folds?.settled },
    { id: 'archived' as const, title: t('shell.status.archived'), count: threads.archivedFor(path).length, open: !!folds?.archived },
  ].filter(x => x.count)
})
const list = ref<HTMLElement | null>(null)
async function togglePast(id: 'settled' | 'archived', open: boolean) {
  setFold(only.value!.path, id, !open)
  if (open) return
  await nextTick()
  // The head of what just opened, at the top of the list.
  const heads = [...list.value?.querySelectorAll<HTMLElement>('.m-head') ?? []]
  heads[id === 'archived' ? heads.length - 1 : heads.length - (past.value.find(x => x.id === 'archived')?.open ? 2 : 1)]?.scrollIntoView({ block: 'start' })
}

/* ---------- right-click beside the rows: the app's own menu instead of the webview's ---------- */
const listMenu = ref<{ showAt: (x: number, y: number) => void } | null>(null)
const listMenuItems = computed<MenuItem[]>(() => {
  const path = ws.activeProjectPath
  const items: MenuItem[] = []
  if (path) {
    items.push({ label: t('shell.chat.new'), icon: SquarePen, kbd: ws.keyLabel('new-chat'), onSelect: () => newChat() })
    if (wts.supported.value) items.push({ label: t('shell.chat.newInTerm', { term: wts.term.value }), icon: FolderGit2, kbd: ws.keyLabel('new-chat-worktree'), onSelect: () => threads.createAwaitingWorktree(path) })
  }
  items.push(
    { label: t('shell.project.openFolder'), icon: FolderOpen, kbd: ws.keyLabel('open-folder'), divider: items.length > 0, onSelect: openFolderFlow },
    ...(envs.hosts.length ? [{ label: t('shell.project.openInEnv'), icon: Layers, onSelect: () => ws.askProject('open-env') }] : []),
    { label: t('shell.sidebar.hide'), icon: PanelLeftClose, kbd: ws.keyLabel('sidebar'), divider: true, onSelect: () => ws.toggleSidebar() },
  )
  return items
})
function onSidebarContext(e: MouseEvent) {
  // A row opened its own menu; a text field keeps the webview's, for cut, copy and paste.
  if (e.defaultPrevented || (e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return
  e.preventDefault()
  listMenu.value?.showAt(e.clientX, e.clientY)
}

function open(t: Thread) {
  if (justDragged) return // the click that ends a drag is not a click
  if (t.projectPath !== ws.activeProjectPath) ws.setActiveProject(t.projectPath)
  threads.show(t.id)
}

/* ---------- reorder by dragging ----------
 * Pointer events rather than HTML5 drag and drop: the desktop webview takes
 * over native drag and drop (for dropped files), which breaks it on Windows.
 * Past the sidebar the drag becomes a tab drag (useTabDrag): onto the tab strip, a pane, or out of
 * the window into a window of its own.
 */
const drag = reactive({ id: null as string | null, overId: null as string | null, where: 'before' as 'before' | 'after' })
let dragStart: { id: string; group: string; x: number; y: number; el: HTMLElement; pointerId: number } | null = null
let justDragged = false
const rail = ref<HTMLElement | null>(null)

// Palette jumps and keyboard shortcuts can land in a project far outside the viewport. A row picked here is on
// screen already: scrolling to it would only force a layout in the middle of the click.
let pickedHere = false
function onPick(e: Event) {
  if (!(e.target as HTMLElement).closest('.m-row')) return
  pickedHere = true
  setTimeout(() => { pickedHere = false })
}
watch([() => ws.activeProjectPath, () => threads.activePane.threadId], () => {
  if (pickedHere) return
  const group = rail.value?.querySelector('.is-here')?.closest('.sb__group')
  const target = group?.querySelector('.is-on') ?? group?.firstElementChild
  target?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })

/** A press on a row (not while it is being renamed: the row does not report those) may start a drag. */
function onRowPointerDown(t: Thread, e: PointerEvent, el: HTMLElement) {
  if (e.button !== 0 || t.archived) return
  if ((e.target as HTMLElement).closest('.sb__actions, input')) return
  const group = el.dataset.group ?? ''
  dragStart = { id: t.id, group, x: e.clientX, y: e.clientY, el, pointerId: e.pointerId }
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragEnd)
  window.addEventListener('pointercancel', onDragEnd)
  window.addEventListener('keydown', onDragKey, true)
}

/** Escape drops nothing: the row stays where it was. */
function onDragKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !drag.id) return
  e.preventDefault()
  e.stopPropagation()
  onDragEnd()
}

function onDragMove(e: PointerEvent) {
  if (!dragStart) return
  if (!drag.id) {
    // A few pixels of slack, so an ordinary click never starts a drag.
    if (Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) < 6) return
    drag.id = dragStart.id
    document.body.classList.add('is-reordering')
    // Moves (and the release) outside the window keep coming here.
    try { dragStart.el.setPointerCapture(dragStart.pointerId) } catch { /* the row is gone */ }
  }
  const box = rail.value?.getBoundingClientRect()
  const away = !box || e.clientX < box.left || e.clientX >= box.right || e.clientY < box.top || e.clientY >= box.bottom
  sidebarChatAt(e, drag.id, away)
  if (away) { drag.overId = null; return }
  // A different project's rows must never snap a drag to this project's nearest end.
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.sb__group')
  if (!target || target !== dragStart.el.closest('.sb__group')) { drag.overId = null; return }
  // Which row of the same section is the pointer over, and on which half? What hangs under a chat counts as its lower
  // half; above the first or below the last snaps to that end.
  const rows = [...document.querySelectorAll<HTMLElement>(`.sb__thread[data-group="${CSS.escape(dragStart.group)}"]`)]
  const over = rows.findLast(row => e.clientY >= row.getBoundingClientRect().top) ?? rows[0]
  if (!over) { drag.overId = null; return }
  const r = over.getBoundingClientRect()
  drag.overId = over.dataset.threadId ?? null
  drag.where = e.clientY < r.top + r.height / 2 ? 'before' : 'after'
  if (drag.overId === drag.id) drag.overId = null
}

function onDragEnd(e?: PointerEvent) {
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragEnd)
  window.removeEventListener('pointercancel', onDragEnd)
  window.removeEventListener('keydown', onDragKey, true)
  if (dragStart?.el.hasPointerCapture(dragStart.pointerId)) dragStart.el.releasePointerCapture(dragStart.pointerId)
  if (drag.id) {
    // Let go past the sidebar: the tab drag places it. Escape or a cancelled pointer drops nothing.
    if (e?.type === 'pointerup') {
      if (!sidebarChatDrop(e) && drag.overId) threads.reorder(drag.id, drag.overId, drag.where)
    } else {
      cancelSidebarChat()
    }
    justDragged = true
    setTimeout(() => (justDragged = false), 0)
  }
  drag.id = null
  drag.overId = null
  dragStart = null
  document.body.classList.remove('is-reordering')
}
onBeforeUnmount(() => onDragEnd())

/** Chats with sub-agent chats, forks or called agents under them, found in one pass rather than once per row. */
const hasChildren = computed(() => {
  const out = new Set<string>()
  for (const c of threads.threads) {
    if (c.parentId) out.add(c.parentId)
    if (c.forkOf) out.add(c.forkOf)
    if (c.callOf) out.add(c.callOf)
  }
  return out
})

provide(SIDEBAR_ROWS, {
  drag,
  now,
  visible: visibleIds,
  hasChildren,
  foldSubs,
  more: reactive(new Set<string>()),
  fold: setFold,
  press: onRowPointerDown,
  open,
  removeWorktree: chat => { if (chat.worktree) askRemoveWorktree(chat.projectPath, chat.worktree, chat.branch ?? null) },
})

/* resize */
let dragging = false
/* A browser's page would swallow the pointer once it crosses it: the browsers hide during the drag. */
let release = () => {}
function startResize(e: PointerEvent) {
  dragging = true
  release = holdOverlay()
  ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
}
function onResize(e: PointerEvent) {
  // From the sidebar's own left edge: the window's margin is not part of its width.
  if (!dragging || !rail.value) return
  const box = rail.value.getBoundingClientRect()
  ws.setSidebarWidth(ws.placement.sidebar === 'left' ? e.clientX - box.left : box.right - e.clientX)
}
function endResize() {
  if (!dragging) return
  dragging = false
  release()
  ws.persist()
}
</script>

<template>
  <aside ref="rail" class="sb" :aria-label="t('shell.sidebar.label')" @contextmenu="onSidebarContext" @click.capture="onPick" @keydown.enter.capture="onPick">
    <button type="button" class="m-row" :title="newTitle" @click="newChat()">
      <SquarePen aria-hidden="true" /><span class="m-cut">{{ t('shell.chat.new') }}</span><span class="m-row__e">{{ ws.keyParts('new-chat').join(' ') }}</span>
    </button>
    <button type="button" class="m-row" :title="t('shell.sidebar.searchHint')" @click="ws.paletteOpen = true">
      <Search aria-hidden="true" /><span class="m-cut">{{ t('shell.menu.search') }}</span><span class="m-row__e">{{ ws.keyParts('palette').join(' ') }}</span>
    </button>
    <div class="m-gap" />

    <template v-if="only">
      <button type="button" class="m-row" @click="ws.showOnly(null)">
        <ArrowLeft aria-hidden="true" /><span class="m-cut">{{ t('shell.sidebar.allProjects') }}</span><span class="m-row__e"><span :class="others?.tone">{{ others?.text }}</span></span>
      </button>
      <div class="sb__group">
        <AppSidebarProject :project="only" :identity="projectNames.get(only.path) ?? only.name" expanded alone @create="newChat(only.path)" />
      </div>
      <div class="m-gap" />
    </template>
    <div v-else class="m-head">
      <h2>{{ t('shell.titlebar.projects') }}</h2>
      <span class="m-head__e">
        <AppProjectMenu v-slot="{ toggle, open: on }" kind="add">
          <UiIconButton :label="t('shell.sidebar.addProject')" aria-haspopup="menu" :aria-expanded="on" @click="toggle()"><Plus /></UiIconButton>
        </AppProjectMenu>
      </span>
    </div>

    <nav ref="list" class="m-scroll sb__list" :aria-label="t('shell.titlebar.projects')">
      <div v-if="only" class="sb__group"><AppSidebarChats :path="only.path" flat @create="newChat(only.path)" /></div>
      <template v-else>
        <div v-for="p in ws.openProjects" :key="p.path" class="sb__group">
          <AppSidebarProject :project="p" :identity="projectNames.get(p.path) ?? p.name" :expanded="!!ws.sidebarFolds[p.path]?.open" @create="newChat(p.path)" />
          <AppSidebarChats v-if="ws.sidebarFolds[p.path]?.open" :path="p.path" @create="newChat(p.path)" />
        </div>
      </template>
    </nav>

    <button v-for="x in past" :key="x.id" type="button" class="m-row m-row--flat sb__past" :aria-expanded="x.open" @click="togglePast(x.id, x.open)">
      <span class="m-cut">{{ x.title }} <span class="m-quiet">{{ x.count }}</span></span>
      <span class="m-row__e"><ChevronDown v-if="x.open" aria-hidden="true" /><ChevronRight v-else aria-hidden="true" /></span>
    </button>
    <AppSidebarPlugins />
    <AppSidebarFoot />

    <UiMenu ref="listMenu" class="sb__ctx" :items="listMenuItems" :width="264" :max-width="440" :label="t('shell.sidebar.label')" />
    <div
      class="sb__resize" :class="{ 'is-left': ws.placement.sidebar === 'right' }"
      role="separator"
      aria-orientation="vertical"
      :aria-label="t('shell.sidebar.resize')"
      @pointerdown="startResize"
      @pointermove="onResize"
      @pointerup="endResize"
      @pointercancel="endResize"
      @dblclick="ws.setSidebarWidth(SIDEBAR_WIDTH); ws.persist()"
    />
  </aside>
</template>

<style scoped>
/* On the window's ground beside the sheet; it paints nothing of its own. */
.sb { --rail-w: var(--side); position: relative; flex: none; display: flex; flex-direction: column; width: var(--side); min-height: 0; padding: 0 8px 8px; }
.sb > .m-row { flex: none; }
/* The list's bar stands in the panel's own padding, not over the rows. */
.sb__list { flex: 1; margin: 0 -8px; padding-left: 8px; }
.sb__group :deep(.m-row + .m-row) { margin-top: 1px; }
.sb__group + .sb__group { margin-top: 1px; }
.sb__past { margin-top: 1px; }
.sb__ctx { position: absolute; }
/* Over the gap between the sidebar and the sheet. */
.sb__resize { position: absolute; top: 0; right: -4px; bottom: 0; width: 8px; cursor: col-resize; z-index: 5; }
.sb__resize.is-left { right: auto; left: -4px; }
.sb__resize::after { content: ''; position: absolute; inset: 0 3px; border-radius: 1px; background: transparent; transition: background var(--dur-fast) var(--ease-out); }
.sb__resize:is(:hover, :active)::after { background: var(--line-strong); }
</style>
