<script setup lang="ts">
import PluginStatusItems from '~/plugin-host/ui/PluginStatusItems.vue'
import { ChevronDown, ChevronRight, FolderGit2, FolderOpen, Network, PanelLeftClose, Plus, Search, SquarePen, X } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useOrchestrator } from '~/stores/orchestrator'
import { runMatches } from '~/utils/orchestratorView'
import { openOrchestrator, useOrchestratorWords } from '~/composables/orchestratorWords'
import { hasUnreadResult, type Thread } from '~/types/chat'
import { projectLabel } from '~/utils/paths'
import { sidebarActivity, sidebarRun, sidebarSections, sidebarTeam, type SidebarFolds } from '~/utils/sidebar'
import { chatTitle } from '~/utils/chatTexts'
import { useNow } from '~/utils/time'
import type { MenuItem } from '~/types/ui'
import { holdOverlay } from '~/composables/useOverlay'
import { askRemoveWorktree, useWorktrees } from '~/composables/useWorktrees'
import { cancelSidebarChat, sidebarChatAt, sidebarChatDrop } from '~/composables/useTabDrag'

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const orch = useOrchestrator()
const { personaName } = useOrchestratorWords()
const now = useNow()

const width = computed(() => ws.sidebarWidth)

const workspace = computed(() => ws.sidebarMode === 'workspace')
const projectNames = computed(() => {
  const paths = new Map<string, string[]>()
  for (const { name, path } of ws.openProjects) {
    const peers = paths.get(name) ?? []
    peers.push(path)
    paths.set(name, peers)
  }
  return new Map(ws.openProjects.map(({ name, path }) => [path, projectLabel(name, path, paths.get(name)!)]))
})
const newLabel = computed(() => workspace.value && ws.activeProject
  ? t('shell.sidebar.newInProject', { name: projectNames.value.get(ws.activeProject.path) })
  : t('shell.chat.new'))
const filterLabel = computed(() => t(workspace.value ? 'shell.sidebar.filterWorkspace' : 'shell.sidebar.filter'))

type SectionId = 'needs' | 'active' | 'settled' | 'archived'
type Foldable = 'settled' | 'archived'
const isFoldable = (x: unknown): x is Foldable => x === 'settled' || x === 'archived'
/* v2: Settled starts folded. */
const SECTIONS_KEY = 'mango.sidebar.closed.v2'
const closed = ref(new Set<Foldable>(['settled', 'archived']))
try {
  const saved = JSON.parse(localStorage.getItem(SECTIONS_KEY) || 'null')
  if (Array.isArray(saved)) closed.value = new Set(saved.filter(isFoldable))
  else {
    // Archived's fold carries over from v1; Settled's does not (it meant every settled chat then).
    const old = JSON.parse(localStorage.getItem('mango.sidebar.closed.v1') || 'null')
    if (Array.isArray(old) && !old.includes('archived')) closed.value.delete('archived')
  }
} catch { /* default: Settled and Archived folded */ }
/* Folding or unfolding a section is instant: the rows' arrive / leave / move animation is for chats that
   really come or go, not for a section opening (it read as rows sliding in from nowhere). */
const folding = ref(false)
let foldTimer: ReturnType<typeof setTimeout> | undefined
function toggleSection(id: SectionId, path: string, open: boolean) {
  if (!isFoldable(id)) return
  folding.value = true
  clearTimeout(foldTimer)
  foldTimer = setTimeout(() => { folding.value = false }, 400)
  if (workspace.value) {
    setFold(path, id, !open)
    return
  }
  const next = new Set(closed.value)
  next.has(id) ? next.delete(id) : next.add(id)
  closed.value = next
  try { localStorage.setItem(SECTIONS_KEY, JSON.stringify([...next])) } catch { /* not remembered */ }
}

/* ---------- filter: the shown chats by title, as typed ---------- */
const filter = ref('')
const filterField = ref<HTMLInputElement | null>(null)
const query = computed(() => filter.value.trim().toLocaleLowerCase())
const matches = (c: Thread) => !query.value || chatTitle(c.title).toLocaleLowerCase().includes(query.value)
/** Escape empties the field first, then leaves it. */
function onFilterEscape(e: KeyboardEvent) {
  e.preventDefault()
  e.stopPropagation()
  if (filter.value) filter.value = ''
  else filterField.value?.blur()
}
function clearFilter() {
  filter.value = ''
  filterField.value?.focus()
}

// Opening a project must leave previously expanded projects in place. Seed the first
// choice once, including when Workspace is first selected with several projects open.
watch([workspace, () => ws.activeProjectPath], ([multi, path]) => {
  if (multi && path && ws.sidebarFolds[path]?.open === undefined) {
    ws.revealProject(path)
    ws.persist()
  }
}, { immediate: true })

// Folds during a search belong to those results only.
const searchFolds = ref<Record<string, SidebarFolds>>({})
watch(query, () => { searchFolds.value = {} })
function setFold(path: string, key: keyof SidebarFolds, value: boolean) {
  const target = query.value ? searchFolds.value : ws.sidebarFolds
  target[path] = { ...target[path], [key]: value }
  if (!query.value) ws.persist()
}

const groups = computed(() => {
  const projects = workspace.value ? ws.openProjects : ws.activeProject ? [ws.activeProject] : []
  return projects.map(project => {
    const { path } = project
    const name = projectNames.value.get(path) ?? project.name
    const folds = ws.sidebarFolds[path]
    const temporary = searchFolds.value[path]
    const byName = workspace.value && !!query.value && name.toLocaleLowerCase().includes(query.value)
    const searching = !!query.value && !byName
    const expanded = !workspace.value || (temporary?.open ?? (!!query.value || !!folds?.open))
    const live = threads.forProject(path)
    const run = sidebarRun(orch.current(path), threads.tabs)
    const chats = run ? orch.chatsOf(run.id) : []
    const team = sidebarTeam(chats, run?.status)
    // A match in a settled or archived chat must not bring the active block back.
    const match = (chat: Thread) => {
      if (!searching || matches(chat)) return true
      if (!run || !chat.team) return false
      const persona = run.personas.find(p => p.id === chat.team?.persona || run.chats[p.id] === chat.id)
      return !!persona && [persona.name, personaName(persona)].some(name => name.toLocaleLowerCase().includes(query.value))
    }
    const showAll = !!run && (!searching || runMatches(run, [], query.value, chats.length ? [] : undefined))
    const members = showAll ? team.members : team.members.filter(match)
    const orchestrated = showAll || members.length > 0
    const settledRun = orchestrated && team.groupSettled
    const rows = sidebarSections([...live, ...team.settled], [...threads.archivedFor(path), ...team.archived], match)
    const sections = [
      { id: 'needs' as const, title: t('shell.status.waiting'), threads: rows.needs },
      { id: 'active' as const, title: t('shell.status.working'), threads: rows.active },
      { id: 'settled' as const, title: t('shell.status.done'), threads: rows.settled, run: settledRun },
      { id: 'archived' as const, title: t('shell.status.archived'), threads: rows.archived },
    ].filter(sec => sec.run || sec.threads.length || (sec.id === 'active' && !searching && !(workspace.value && rows.needs.length)))
      .map(sec => ({
        ...sec,
        foldable: isFoldable(sec.id),
        open: !isFoldable(sec.id) || (workspace.value
          ? temporary?.[sec.id] ?? (searching || !!folds?.[sec.id])
          : searching || !closed.value.has(sec.id)),
        count: sec.threads.length + (sec.run ? 1 : 0),
        unseen: sec.threads.filter(hasUnreadResult).length + (sec.run ? members.filter(hasUnreadResult).length : 0),
      }))
    return {
      project, expanded, sections,
      name,
      activity: sidebarActivity([...live, ...team.members]),
      orchestrated: orchestrated && !settledRun,
      orchestrator: { projectPath: path, searching, members, settled: team.groupSettled },
      empty: !live.length && !rows.archived.length && !run,
    }
  }).filter(group => group.sections.length || group.orchestrated)
})

const visibleIds = computed(() => new Set(threads.panes.map(p => p.threadId)))

function newChat(path?: string) {
  const target = path ?? ws.activeProjectPath
  if (!target) return
  if (workspace.value) filter.value = ''
  ws.setActiveProject(target)
  threads.create(target)
}

/* ---------- the "+" split button: a plain chat, or the menu of where else a new chat can start ---------- */
const wts = useWorktrees()
/** A chat in its own git worktree, or its own Unity VCS workspace: for projects under version control. */
const canWorktree = wts.supported
const newChatItems = computed<MenuItem[]>(() => {
  const path = ws.activeProjectPath
  if (!path) return []
  const items: MenuItem[] = [{ label: t('shell.chat.new'), icon: Plus, kbd: ws.keyLabel('new-chat'), onSelect: () => newChat() }]
  // The worktrees themselves are in the titlebar's popup, beside the branch.
  if (canWorktree.value) items.push({ label: t('shell.chat.newInTerm', { term: wts.term.value }), icon: FolderGit2, kbd: ws.keyLabel('new-chat-worktree'), onSelect: () => threads.createAwaitingWorktree(path) })
  items.push({ label: t('orchestrator.name'), hint: t('orchestrator.newHint'), icon: Network, kbd: ws.keyLabel('orchestrator'), divider: true, onSelect: () => openOrchestrator(path, { enable: true }) })
  return items
})

/* ---------- right-click on the sidebar outside a chat's row: the app's own menu instead of the webview's ---------- */
const listMenu = ref<{ showAt: (x: number, y: number) => void } | null>(null)
const listMenuItems = computed<MenuItem[]>(() => {
  const path = ws.activeProjectPath
  const items: MenuItem[] = []
  if (path) {
    items.push({ label: t('shell.chat.new'), icon: Plus, kbd: ws.keyLabel('new-chat'), onSelect: () => newChat() })
    if (canWorktree.value) items.push({ label: t('shell.chat.newInTerm', { term: wts.term.value }), icon: FolderGit2, kbd: ws.keyLabel('new-chat-worktree'), onSelect: () => threads.createAwaitingWorktree(path) })
  }
  // The sections that fold, while they have chats to show.
  if (!workspace.value && path) groups.value[0]?.sections.filter(sec => sec.foldable).forEach((sec, i) => items.push({
    label: t(sec.id === 'settled' ? 'shell.sidebar.showSettled' : 'shell.sidebar.showArchived'),
    check: 'checkbox',
    checked: !closed.value.has(sec.id as Foldable),
    divider: i === 0 && items.length > 0,
    onSelect: () => toggleSection(sec.id, path, sec.open),
  }))
  items.push({ label: t('shell.sidebar.hide'), icon: PanelLeftClose, kbd: ws.keyLabel('sidebar'), divider: items.length > 0, onSelect: () => ws.toggleSidebar() })
  return items
})
function onSidebarContext(e: MouseEvent) {
  // A chat's row (or a sub-agent's) opened its own menu; a text field keeps the webview's, for cut, copy and paste.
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

// Palette jumps and keyboard shortcuts can land in a group far outside the viewport.
watch([() => ws.activeProjectPath, () => threads.activePane.threadId], () => {
  if (!workspace.value || query.value) return
  const project = rail.value?.querySelector('.sb__project [aria-current="true"]')?.closest('.sb__project')
  const target = project?.querySelector('.sb__thread.is-current') ?? project?.firstElementChild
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
  if (workspace.value) {
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.sb__group')
    if (!target || target !== dragStart.el.closest('.sb__group')) { drag.overId = null; return }
  }
  // Which row of the same section is the pointer over, and on which half?
  const rows = [...document.querySelectorAll<HTMLElement>(`.sb__thread[data-group="${CSS.escape(dragStart.group)}"]`)]
  let over: HTMLElement | null = null
  for (const row of rows) {
    const r = row.getBoundingClientRect()
    if (e.clientY >= r.top && e.clientY < r.bottom) { over = row; break }
  }
  if (!over && rows.length) {
    // Above the first or below the last: snap to that end.
    const first = rows[0]!
    const last = rows[rows.length - 1]!
    over = e.clientY < first.getBoundingClientRect().top ? first : e.clientY >= last.getBoundingClientRect().bottom ? last : null
  }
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

/* ---------- sub-agent chats, folded under the chat that started them ---------- */
function descendants(id: string): Thread[] {
  const out: Thread[] = []
  for (const c of threads.childrenOf(id)) out.push(c, ...descendants(c.id))
  return out
}
/** The user's own choice per chat; otherwise open while a sub-agent works or one of them is on screen. */
const subsChoice = reactive(new Map<string, boolean>())
function subsOpen(t: Thread) {
  const chosen = subsChoice.get(t.id)
  if (chosen !== undefined) return chosen
  return descendants(t.id).some(c => c.status === 'running' || c.status === 'queued' || visibleIds.value.has(c.id))
}
function subsLabel(chat: Thread) {
  const all = descendants(chat.id)
  const working = all.filter(c => c.status === 'running' || c.status === 'queued').length
  const forks = all.filter(c => c.forkOf).length
  const called = all.filter(c => c.callOf).length
  const agents = all.length - forks - called
  const count = [
    forks ? t('shell.sidebar.forks', forks) : '',
    called ? t('shell.sidebar.calls', called) : '',
    agents ? t('shell.sidebar.subAgents', agents) : '',
  ].filter(Boolean).join(' · ')
  return { count, working }
}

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
  <aside ref="rail" class="sb" :style="{ width: `${width}px`, '--rail-w': `${width}px` }" :aria-label="t('shell.sidebar.label')" @contextmenu="onSidebarContext">
    <div class="sb__island island">
      <div class="sb__top">
        <button type="button" class="sb__new" @click="newChat()">
          <SquarePen />
          <span :title="ws.withKey(newLabel, 'new-chat')">{{ newLabel }}</span>
          <template v-if="!workspace || width >= 288">
            <kbd v-for="k in ws.keyParts('new-chat')" :key="k">{{ k }}</kbd>
          </template>
        </button>
        <UiIconButton class="sb__hide" :label="t('shell.sidebar.hide')" :shortcut="ws.keyLabel('sidebar')" @click="ws.toggleSidebar()"><PanelLeftClose /></UiIconButton>
      </div>

      <div class="sb__filter">
        <Search class="sb__filter-icon" aria-hidden="true" />
        <input
          ref="filterField"
          v-model="filter"
          type="text"
          class="sb__filter-input"
          :placeholder="filterLabel"
          :aria-label="filterLabel"
          spellcheck="false"
          autocomplete="off"
          @keydown.esc="onFilterEscape"
        >
        <button v-if="filter" type="button" class="sb__filter-clear" :aria-label="t('shell.sidebar.clearFilter')" :title="t('shell.sidebar.clearFilter')" @click="clearFilter"><X /></button>
      </div>

      <nav class="sb__scroll">
        <p v-if="query && !groups.length" class="sb__nomatch" role="status">{{ t(workspace ? 'shell.sidebar.noProjects' : 'shell.sidebar.noMatch') }}</p>
        <div v-for="group in groups" :key="group.project.path" :class="workspace ? 'sb__project' : 'sb__single'">
          <AppSidebarProject
            v-if="workspace"
            :project="group.project"
            :identity="group.name"
            :expanded="group.expanded"
            :activity="group.activity"
            @toggle="setFold(group.project.path, 'open', !group.expanded)"
            @create="newChat(group.project.path)"
          />
          <template v-if="group.expanded">
            <AppSidebarOrchestrator v-if="group.orchestrated" v-bind="group.orchestrator" />
            <section v-for="sec in group.sections" :key="sec.id" class="sb__group" :class="`sb__group--${sec.id}`">
              <div v-if="!workspace || sec.foldable" class="sb__group-head">
                <component
                  :is="sec.foldable ? 'button' : 'div'"
                  :type="sec.foldable ? 'button' : undefined"
                  class="sb__group-toggle"
                  :class="{ 'is-static': !sec.foldable }"
                  :aria-expanded="sec.foldable ? sec.open : undefined"
                  @click="toggleSection(sec.id, group.project.path, sec.open)"
                >
                  <ChevronRight v-if="sec.foldable" class="sb__caret" :class="{ 'is-open': sec.open }" />
                  <span class="sb__group-name">{{ sec.title }}</span>
                  <span v-if="sec.count" class="sb__count tabular">{{ sec.count }}</span>
                  <span v-if="!sec.open && sec.unseen" class="sb__unseen" :title="t('shell.sidebar.newResults', sec.unseen)" />
                </component>
                <div v-if="sec.id === 'active'" class="sb__group-actions">
                  <UiMenu :items="newChatItems" placement="bottom-end" :width="280" :max-width="440" :label="t('shell.chat.new')">
                    <template #default="{ open: menuOpen, toggle }">
                      <div class="sb__split" :class="{ 'is-open': menuOpen }">
                        <button type="button" class="sb__split-main" :aria-label="ws.withKey(t('shell.chat.new'), 'new-chat')" :title="ws.withKey(t('shell.chat.new'), 'new-chat')" @click="newChat()"><Plus /></button>
                        <button
                          type="button"
                          class="sb__split-more"
                          :aria-label="t('shell.sidebar.moreWays')"
                          aria-haspopup="menu"
                          :aria-expanded="menuOpen"
                          :title="menuOpen ? undefined : t('shell.sidebar.moreWays')"
                          @click="toggle"
                        >
                          <ChevronDown />
                        </button>
                      </div>
                    </template>
                  </UiMenu>
                </div>
              </div>

              <AppSidebarOrchestrator v-if="sec.open && sec.run" v-bind="group.orchestrator" />
              <TransitionGroup
                v-if="sec.open"
                tag="ul"
                :name="drag.id || folding ? 'sb-still' : 'sb-row'"
                class="sb__list"
                role="list"
              >
                <li v-for="chat in sec.threads" :key="chat.id">
                  <AppSidebarThread
                    :chat="chat"
                    :group="group.project.path + '|' + sec.id"
                    :current="chat.id === threads.activePane.threadId"
                    :visible="visibleIds.has(chat.id)"
                    :dragging="drag.id === chat.id"
                    :drop="drag.overId === chat.id ? drag.where : null"
                    :now="now"
                    @press="(e, el) => onRowPointerDown(chat, e, el)"
                    @open="open(chat)"
                    @remove-worktree="chat.worktree && askRemoveWorktree(chat.projectPath, chat.worktree, chat.branch ?? null)"
                  />
                  <template v-if="hasChildren.has(chat.id)">
                    <button type="button" class="sb__subs" :aria-expanded="subsOpen(chat)" @click="subsChoice.set(chat.id, !subsOpen(chat))">
                      <ChevronRight class="sb__caret" :class="{ 'is-open': subsOpen(chat) }" aria-hidden="true" />
                      <span>{{ subsLabel(chat).count }}</span>
                      <span v-if="subsLabel(chat).working" class="sb__subs-live">{{ t('shell.sidebar.subsWorking', { n: subsLabel(chat).working }) }}</span>
                    </button>
                    <AppSidebarSubagents v-if="subsOpen(chat)" :parent-id="chat.id" />
                  </template>
                </li>
                <li v-if="sec.id === 'active' && !sec.threads.length" key="sb-empty">
                  <button type="button" class="sb__empty" @click="newChat(group.project.path)">
                    <Plus /> {{ group.empty ? t('shell.sidebar.startFirst') : t('shell.sidebar.startNew') }}
                  </button>
                </li>
              </TransitionGroup>
            </section>
          </template>
        </div>
      </nav>
      <AppProjectMenu v-if="workspace" v-slot="{ toggle, open: menuOpen }" class="sb__projects">
        <button type="button" class="sb__open" aria-haspopup="menu" :aria-expanded="menuOpen" @click="toggle()">
          <FolderOpen /> {{ t('shell.sidebar.openProject') }}
        </button>
      </AppProjectMenu>

      <UiMenu ref="listMenu" class="sb__ctx" :items="listMenuItems" :width="260" :max-width="440" :label="t('shell.sidebar.label')" />

      <PluginStatusItems location="sidebar" />
    </div>
    <AppSidebarFoot />



    <div
      class="sb__resize" :class="{ reversed: ws.placement.sidebar === 'right' }"
      role="separator"
      aria-orientation="vertical"
      :aria-label="t('shell.sidebar.resize')"
      @pointerdown="startResize"
      @pointermove="onResize"
      @pointerup="endResize"
      @pointercancel="endResize"
      @dblclick="ws.setSidebarWidth(264); ws.persist()"
    />
  </aside>
</template>

<style scoped>
/* Two islands on the window's ground: the chats (growing) over the account. The sidebar itself paints nothing. */
.sb {
  position: relative;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: var(--island-gap);
  min-height: 0;
}
.sb__island { flex: 1; display: flex; flex-direction: column; }
/* Classic: the old sidebar ground, edge to edge (the islands' gap becomes the hairline over the account). */
:root[data-layout='classic'] .sb__island { background: var(--paint-app); }

.sb__top { flex: none; display: flex; align-items: center; gap: var(--space-1); padding: var(--space-2) var(--space-2) var(--space-1); }
.sb__hide { width: 32px; height: 32px; }
.sb__new {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 6px 0 10px;
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--fg);
  background: var(--bg-panel);
  transition: background var(--dur-fast) var(--ease-out);
}
.sb__new:hover { background: var(--bg-hover); }
.sb__new:active { background: var(--bg-active); }
.sb__new svg { width: 15px; height: 15px; color: var(--accent-ink); stroke-width: 1.85; }
.sb__new span { flex: 1; min-width: 0; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sb__new kbd { flex: none; white-space: nowrap; }
.sb__new kbd + kbd { margin-left: -4px; }

/* Filter chats: a quiet field, outlined by a hairline; the accent hairline while it has the keyboard. */
.sb__filter {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 28px;
  margin: var(--space-1) var(--space-2) 6px;
  padding: 0 var(--space-1) 0 var(--space-2);
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  color: var(--fg-faint);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.sb__filter:hover { box-shadow: inset 0 0 0 1px var(--line); }
.sb__filter:focus-within { box-shadow: inset 0 0 0 1px var(--accent-line); }
.sb__filter-icon { flex: none; width: 14px; height: 14px; stroke-width: 1.85; }
.sb__filter-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: none;
  font: inherit;
  font-size: var(--text-sm);
  color: var(--fg);
}
.sb__filter-input::placeholder { color: var(--fg-faint); }
.sb__filter-clear {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: var(--radius-xs);
  color: var(--fg-subtle);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.sb__filter-clear:hover { background: var(--bg-hover); color: var(--fg); }
.sb__filter-clear:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.sb__filter-clear svg { width: 13px; height: 13px; stroke-width: 1.9; }
.sb__nomatch { margin: 0; padding: var(--space-3) var(--space-2); font-size: var(--text-xs); color: var(--fg-faint); }

/* Rows sit inset from the island's edges. The list scrolls only up and down: never a sideways bar. */
.sb__scroll { flex: 1; min-height: 0; overflow-x: hidden; overflow-y: auto; display: flex; flex-direction: column; padding: 0 6px var(--space-2); }
.sb__single { display: contents; }
.sb__project { flex: none; padding-bottom: var(--space-3); }
.sb__project .sb__group { padding-left: var(--space-4); }
/* The Orchestrator's block (AppSidebarOrchestrator) sits in line with the sections under the project. */
.sb__project .sbo { padding-left: var(--space-4); }
.sb__project .sb__group-head { padding-top: 0; height: 28px; }
.sb__projects { flex: none; }
.sb__open {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: var(--space-1) var(--space-2);
  padding: 0 var(--space-2);
  height: var(--space-8);
  border-radius: var(--radius-sm);
  color: var(--fg-muted);
  font-size: var(--text-sm);
  font-weight: 500;
}
.sb__open:hover, .sb__open[aria-expanded=true] { background: var(--bg-hover); color: var(--fg); }
.sb__open svg { width: 15px; height: 15px; }
.sb__group { flex: none; }
/* Settled and Archived sit at the bottom of the list, away from what is in play; whichever comes first takes the space. */
.sb__group--settled, .sb__group--archived { margin-top: auto; }
.sb__group--settled ~ .sb__group--archived { margin-top: 0; }
.sb__group-head { display: flex; align-items: center; height: 30px; padding-top: 6px; border-radius: var(--radius-sm); }
.sb__group-toggle {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 100%;
  padding: 0 4px;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--fg-subtle);
  border-radius: var(--radius-sm);
}
.sb__group-toggle.is-static { cursor: default; padding-left: var(--space-2); }
.sb__group-toggle.is-static:hover { color: var(--fg-subtle); }
.sb__unseen { width: 6px; height: 6px; margin-left: 4px; border-radius: 50%; background: var(--ripe-done); flex: none; }
.sb__group-toggle:hover { color: var(--fg); }
.sb__caret { width: 13px; height: 13px; flex: none; transition: transform var(--dur-fast) var(--ease-out); }
.sb__caret.is-open { transform: rotate(90deg); }
.sb__group-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sb__count { font-weight: 500; color: var(--fg-faint); margin-left: 2px; }
.sb__group-actions { display: flex; opacity: 0; transition: opacity var(--dur-fast) var(--ease-out); }
.sb__group-head:hover .sb__group-actions, .sb__group-head:focus-within .sb__group-actions { opacity: 1; }
/* An open menu keeps its trigger on screen after the pointer leaves the header. */
.sb__group-actions:has(.is-open) { opacity: 1; }
/* New chat with a caret beside it: one small icon button's footprint, split in two. Hovering either
   half washes the whole control and brightens the half under the pointer; pressing it deepens that half. */
.sb__split {
  display: inline-flex;
  align-items: stretch;
  height: 22px;
  border-radius: var(--radius-xs);
  color: var(--fg-subtle);
  transition: background var(--dur-fast) var(--ease-out);
}
.sb__split:hover, .sb__split.is-open { background: var(--bg-hover); }
.sb__split-main, .sb__split-more {
  display: inline-grid;
  place-items: center;
  color: inherit;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.sb__split-main { width: 22px; border-radius: var(--radius-xs) 0 0 var(--radius-xs); }
.sb__split-more { width: 14px; border-radius: 0 var(--radius-xs) var(--radius-xs) 0; }
.sb__split-main svg { width: 14px; height: 14px; stroke-width: 1.75; }
.sb__split-more svg { width: 11px; height: 11px; stroke-width: 2; }
.sb__split-main:hover, .sb__split-more:hover, .sb__split.is-open .sb__split-more { color: var(--fg); }
.sb__split-main:active, .sb__split-more:active, .sb__split.is-open .sb__split-more { background: var(--bg-active); }
/* The seam between the halves shows only while the control is lit. */
.sb__split-more { border-left: 1px solid transparent; }
.sb__split:hover .sb__split-more, .sb__split.is-open .sb__split-more { border-left-color: var(--line-soft); }

/* Block flow, not grid: a leaving row is taken out of flow (absolute) and must stay where it was. */
.sb__list { position: relative; list-style: none; margin: 2px 0 0; padding: 0; }
.sb__list > li + li { margin-top: 1px; }
/* Chats arriving, leaving (archived, deleted, settled) and the rest closing up behind them. */
.sb-row-move { transition: transform var(--dur-med) var(--ease-out); }
.sb-row-enter-active { transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out); }
.sb-row-leave-active { position: absolute; left: 0; right: 0; pointer-events: none; transition: opacity var(--dur-fast) var(--ease-out); }
.sb-row-enter-from { opacity: 0; transform: translateY(-4px); }
.sb-row-leave-to { opacity: 0; }
/* The fold line over a chat's sub-agents, lined up with the chat's title. */
.sb__subs {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  height: 24px;
  padding: 0 8px 0 26px;
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  color: var(--fg-faint);
  text-align: left;
}
.sb__subs:hover { color: var(--fg-muted); background: var(--bg-hover); }
.sb__subs:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.sb__subs .sb__caret { width: 12px; height: 12px; }
.sb__subs-live { color: var(--ripe-running-fg); }
.sb__empty {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 30px;
  padding: 0 8px;
  font-size: var(--text-xs);
  color: var(--fg-faint);
  border-radius: var(--radius-sm);
}
.sb__empty:hover { color: var(--fg-muted); background: var(--bg-hover); }
.sb__empty svg { width: 13px; height: 13px; }


/* In the gap to the right of the islands, centred on it. */
.sb__resize {
  position: absolute;
  top: 0;
  right: calc(var(--island-gap) / -2 - 3px);
  bottom: 0;
  width: 6px;
  cursor: col-resize;
  z-index: 5;
}
.sb__resize.reversed { right: auto; left: calc(var(--island-gap) / -2 - 3px); }
.sb__resize::after {
  content: '';
  position: absolute;
  inset: 0 2px;
  background: transparent;
  transition: background var(--dur-fast) var(--ease-out);
}
.sb__resize:hover::after, .sb__resize:active::after { background: var(--accent-line); }
</style>
