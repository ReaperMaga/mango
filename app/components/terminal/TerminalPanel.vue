<script setup lang="ts">
import { ArrowUpToLine, ChevronDown, Ellipsis, Maximize2, Minimize2, Play, Plus, RefreshCw, RotateCw, Server, Settings, Square, SquareTerminal, X } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { useWorkspace, type TerminalTab } from '~/stores/workspace'
import { envPath, isEnvPath, parseEnvPath } from '~/utils/envPath'
import { whereItems } from '~/composables/usePlace'
import { refreshEnvs } from '~/composables/envProjects'
import { useEnvironments } from '~/stores/environments'
import { holdOverlay } from '~/composables/useOverlay'
import { useThreads } from '~/stores/threads'
import { useRunConfigs } from '~/stores/run'
import { terminalSlot } from '~/composables/useTerminalDrag'
import { dragJustEnded, draggedPanelItem, pressPanelTab, pressTerminalTab } from '~/composables/useTabDrag'
import { parseTerminalTab } from '~/utils/terminalTabs'
import { allPanelTabs, findPanelTab, panelTabBadge, panelTabOffered, type PanelTab } from '~/composables/panelTabs'
import type { PanelTabContext } from '~/plugin-host/types'
import { usePluginRuntime } from '~/plugin-host/runtime'
import PluginIcon from '~/plugin-host/ui/PluginIcon.vue'
import GitLogPanel from '~/components/git/GitLogPanel.vue'
import { GIT_LOG_TAB } from '~/utils/builtIns'
import PluginViewHost from '~/components/plugins/PluginViewHost.vue'

/**
 * Docked panel at the bottom of the main column: the terminals, and among them the panel tabs (the Git log,
 * and plugins' `ui.panelTabs`), which move, dock and close like terminals. Height is a fraction of `container` (the column), stored in the workspace.
 */
const props = defineProps<{ container: HTMLElement | null }>()

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()

const runs = useRunConfigs()

/** Hover text: the shell and folder, or for a shell in a remote environment, where it runs; for a run, its command too. */
function tabTitle(tab: TerminalTab) {
  const place = remotePlace(tab.cwd)
  const where = tab.run
    ? `${tab.run.command} — ${place ? `${place.where} ${place.dir}` : tab.cwd ?? ''}`
    : place ? t('terminal.shellInDir', { place: place.where, dir: place.dir }) : [tab.shell, tab.cwd ?? tab.title].filter(Boolean).join(' — ')
  return tab.exited ? t('terminal.exitedTitle', { where }) : where
}

const DEFAULT_H = 0.34
const TALL_H = 0.7
const MAX_H = 0.8

/* ---------- container tracking ---------- */
const containerHeight = ref(0)
watch(() => props.container, (el, _old, onCleanup) => {
  if (!el) return
  containerHeight.value = el.clientHeight
  const ro = new ResizeObserver(() => { containerHeight.value = el.clientHeight })
  ro.observe(el)
  onCleanup(() => ro.disconnect())
}, { immediate: true })

const panelStyle = computed(() => {
  const height = containerHeight.value
    ? `${Math.round(ws.terminalHeight * containerHeight.value)}px`
    : `${ws.terminalHeight * 100}%`
  // --dock-h: how far the dock slides when it opens or closes (AppWorkspace's dock transition).
  return { height, '--dock-h': containerHeight.value ? height : '0px' }
})

/* ---------- height changes ---------- */
// Animate only deliberate jumps (double-click, maximize), never drags or window resizes.
// While the height moves the terminals hold their grid (see TerminalView) and refit once it has settled.
const animating = ref(false)
provide('terminal-settling', readonly(animating))
let animTimer: ReturnType<typeof setTimeout> | undefined
function settle() {
  clearTimeout(animTimer)
  animating.value = false
}
function jumpTo(fraction: number) {
  animating.value = true
  clearTimeout(animTimer)
  // Fallback for a jump to the height it already has: no transition runs, so no transitionend comes.
  animTimer = setTimeout(settle, 500)
  ws.setTerminalHeight(fraction)
  ws.persist()
}
function onPanelTransitionEnd(e: TransitionEvent) {
  if (e.target === e.currentTarget && e.propertyName === 'height') settle()
}

const isMaximized = computed(() => ws.terminalHeight >= MAX_H - 0.01)
const toggleMaximize = () => jumpTo(isMaximized.value ? DEFAULT_H : MAX_H)
const toggleTall = () => jumpTo(ws.terminalHeight > (DEFAULT_H + TALL_H) / 2 ? DEFAULT_H : TALL_H)

/* ---------- drag handle ---------- */
const dragging = ref(false)
/* A browser's page would swallow the pointer once it crosses it: the browsers hide during the drag. */
let release = () => {}
let dragStartY = 0
let dragStartFrac = 0

function onHandleDown(e: PointerEvent) {
  if (e.button !== 0 || !containerHeight.value) return
  e.preventDefault()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  dragStartY = e.clientY
  dragStartFrac = ws.terminalHeight
  dragging.value = true
  release = holdOverlay()
  document.body.style.cursor = 'row-resize'
}

function onHandleMove(e: PointerEvent) {
  if (!dragging.value || !containerHeight.value) return
  ws.setTerminalHeight(dragStartFrac + (ws.placement.dock === 'top' ? e.clientY - dragStartY : dragStartY - e.clientY) / containerHeight.value)
}

function endDrag(e: PointerEvent) {
  if (!dragging.value) return
  dragging.value = false
  release()
  document.body.style.cursor = ''
  const el = e.currentTarget as HTMLElement
  if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
  ws.persist()
}

/* ---------- panel tabs ---------- */
const runtime = usePluginRuntime()
/** The panel tab showing instead of a terminal, or null. */
const showingTab = computed(() => ws.activePanelTab)

/** The strip, in its order: terminals and panel tabs side by side. */
type StripItem = { kind: 'terminal'; key: string; term: TerminalTab } | { kind: 'tab'; key: string; tab: PanelTab }
const stripItems = computed<StripItem[]>(() => ws.panelStrip.flatMap((key): StripItem[] => {
  const term = ws.panelTerminals.find(x => x.id === key)
  if (term) return [{ kind: 'terminal', key, term }]
  const tab = findPanelTab(key)
  return tab ? [{ kind: 'tab', key, tab }] : []
}))
const hasPanelTabs = computed(() => stripItems.value.some(i => i.kind === 'tab'))

// The main area holds a tab for each panel tab placed there that is Mango's own or whose plugin runs (after a reload, a plugin coming back...).
watch(
  () => [allPanelTabs().map(x => x.fullId).join(' '), JSON.stringify(ws.panelTabPlaces), threads.tabs.length],
  () => ws.syncPanelEditorTabs(),
  { immediate: true },
)

/*
 * A panel tab's view lives here, like the terminals: it mounts the first time it shows (in the panel or in a
 * pane, which it is teleported into) and stays mounted until it is closed or its plugin stops, so moving
 * it or switching tabs keeps its state. `ctx.visible` says when it is in view.
 */
const editorTabOf = (ref: string) => (ws.panelTabPlaces[ref]?.at === 'editor' ? ws.panelEditorTab(ref) : null)
const tabSlot = (ref: string) => (editorTabOf(ref) ? terminalSlot(ref) : null)
const tabInView = (ref: string) => {
  const tabId = editorTabOf(ref)
  return tabId ? threads.panes.some(p => p.threadId === tabId) : ws.terminalOpen && showingTab.value?.fullId === ref
}
const seen = ref<string[]>([])
watchEffect(() => {
  const live = allPanelTabs().filter(x => ws.panelTabPlaces[x.fullId]?.at !== 'closed').map(x => x.fullId)
  const keep = seen.value.filter(r => live.includes(r))
  for (const r of live) if (!keep.includes(r) && (tabSlot(r) || showingTab.value?.fullId === r)) keep.push(r)
  if (keep.join(' ') !== seen.value.join(' ')) seen.value = keep
})
const mountedTabs = computed(() => allPanelTabs().filter(x => seen.value.includes(x.fullId)))
const ctxs = computed<Record<string, PanelTabContext>>(() => {
  const projectPath = threads.workdir ?? ws.activeProjectPath
  const out: Record<string, PanelTabContext> = {}
  for (const tab of mountedTabs.value) {
    const ref = tab.fullId
    out[ref] = {
      projectPath,
      visible: tabInView(ref),
      // In the main area: close its tab. In the panel: hide the panel.
      close: () => (editorTabOf(ref) ? ws.closePanelTab(ref) : ws.toggleTerminal(false)),
    }
  }
  return out
})

/* ---------- tabs ---------- */
/*
 * Open with no shell and no panel tab showing (restored as open on launch, a plugin tab that went
 * away): start a shell. A saved plugin tab waits for the plugins to load before giving up on it.
 */
watch(
  () => ws.terminalOpen && !showingTab.value && ws.panelTerminals.length === 0 && (runtime.ready || !ws.panelPluginTab),
  (need) => {
    if (!need) return
    // The chosen plugin tab stays chosen: it shows again once its plugin (or its `when()`) is back.
    const keep = ws.panelPluginTab
    ws.newTerminal()
    ws.panelPluginTab = keep
  },
  { immediate: true },
)

const views = ref<Record<string, { focus: () => void } | null>>({})
function activate(id: string) {
  if (dragJustEnded()) return // the click that ends a drag is not a click
  ws.showTerminals(id)
  // Clicking a tab means "I want to type there", also when it was already the active one.
  nextTick(() => views.value[id]?.focus())
}
function activateTab(ref: string) {
  if (dragJustEnded()) return
  if (ws.panelPluginTab !== ref || !ws.terminalOpen) ws.openPanelTab(ref)
}

const strip = ref<HTMLElement | null>(null)
watch(() => showingTab.value?.fullId ?? ws.activeTerminalId, async (id) => {
  await nextTick()
  if (id) strip.value?.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
})

/** Vertical wheel scrolls the tab strip sideways. */
function onStripWheel(e: WheelEvent) {
  const el = strip.value
  if (!el || el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
  el.scrollLeft += e.deltaY
  e.preventDefault()
}

/** Arrow keys rove over the whole strip, terminals and panel tabs alike. */
function onTabKey(e: KeyboardEvent, index: number) {
  const tabs = stripItems.value
  let next = -1
  if (e.key === 'ArrowRight') next = (index + 1) % tabs.length
  else if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = tabs.length - 1
  else return
  e.preventDefault()
  const tab = tabs[next]
  if (!tab) return
  if (tab.kind === 'tab') activateTab(tab.key)
  else activate(tab.key)
  nextTick(() => strip.value?.querySelector<HTMLElement>(`[data-tab-id="${tab.key}"]`)?.focus())
}

onBeforeUnmount(() => {
  clearTimeout(animTimer)
  if (dragging.value) document.body.style.cursor = ''
})

/* ---------- terminals in the main area ---------- */

/*
 * Every terminal's view lives here, also the ones shown as tabs in the main area: those are
 * teleported into their pane (see useTerminalDrag), so moving one keeps its shell and scrollback.
 * A main-area terminal no pane shows waits here, hidden.
 */
const slotOf = (tab: TerminalTab) => (tab.inEditor ? terminalSlot(tab.id) : null)
/** Where a terminal is drawn: the panel, a pane (and how many there are: a split resizes it), or nowhere. */
function placeOf(tab: TerminalTab) {
  if (!tab.inEditor) return 'panel'
  const pane = threads.panes.find(p => parseTerminalTab(p.threadId)?.terminalId === tab.id)
  return slotOf(tab) && pane ? `${pane.id}/${threads.panes.length}` : 'parked'
}
/** The terminal in the active pane, if it is one. */
const paneTerminal = computed(() => parseTerminalTab(threads.activePane.threadId)?.terminalId ?? null)

const canMoveToEditor = computed(() => !!ws.activeProjectPath)
const moveLabel = computed(() => t('terminal.moveToEditor'))

/* Right-click on a tab of the strip: a terminal's, or a panel tab's (no shell actions). */
const tabMenu = ref<{ showAt: (x: number, y: number) => void } | null>(null)
const menuTermId = ref<string | null>(null)
async function onTabContext(e: MouseEvent, id: string) {
  menuTermId.value = id
  await nextTick()
  tabMenu.value?.showAt(e.clientX, e.clientY)
}
const tabMenuItems = computed<MenuItem[]>(() => {
  const id = menuTermId.value
  if (!id) return []
  if (findPanelTab(id)) {
    return [
      { label: moveLabel.value, icon: ArrowUpToLine, disabled: !canMoveToEditor.value, onSelect: () => ws.movePanelTabToEditor(id) },
      { label: t('common.actions.close'), icon: X, divider: true, onSelect: () => ws.closePanelTab(id) },
    ]
  }
  const term = ws.terminalTabs.find(x => x.id === id)
  const runItems: MenuItem[] = term?.run
    ? [
        { label: t('run.rerun'), icon: RotateCw, onSelect: () => runs.rerun(id) },
        { label: t('run.stop'), icon: Square, disabled: term.exited, onSelect: () => runs.stop(id) },
      ]
    : []
  return [
    ...runItems,
    { label: moveLabel.value, icon: ArrowUpToLine, divider: runItems.length > 0, disabled: !canMoveToEditor.value, onSelect: () => ws.moveTerminalToEditor(id) },
    { label: t('common.actions.close'), icon: X, divider: true, onSelect: () => ws.closeTerminal(id) },
  ]
})

/** The run tab the panel shows, if it shows one. */
const activeRun = computed(() => {
  if (showingTab.value) return null
  const tab = ws.panelTerminals.find(x => x.id === ws.activeTerminalId)
  return tab?.run ? tab : null
})

/** The active project's environment, when it is remote: what a plain "new terminal" opens. */
const projectEnv = computed(() => parseEnvPath(ws.activeProjectPath))

/** Mango's and the plugins' tabs that are not in the panel now: "+" brings them back. */
const otherTabs = computed(() => allPanelTabs().filter(x => panelTabOffered(x) && !ws.panelStrip.includes(x.fullId)))

/**
 * What "+" opens: a terminal where the project runs, the panel tabs that are closed (the Git log), the other shells
 * of this computer, every environment (a shell in its agent's home), and the way to settings.
 */
const newItems = computed<MenuItem[]>(() => {
  const env = projectEnv.value
  const fallback = ws.defaultTerminalProfile
  const items: MenuItem[] = [{
    label: t('terminal.new'),
    aside: env?.instance ?? fallback?.name,
    icon: env ? Server : SquareTerminal,
    kbd: ws.keyLabel('new-terminal'),
    onSelect: () => ws.newTerminal(),
  }]
  for (const tab of otherTabs.value) {
    items.push({
      label: tab.title,
      icon: () => h(PluginIcon, { icon: tab.icon }),
      kbd: 'shortcut' in tab ? ws.keyLabel(tab.shortcut) : undefined,
      onSelect: () => ws.openPanelTab(tab.fullId),
    })
  }
  const shells = ws.terminalProfiles.filter(p => env || p.id !== fallback?.id)
  shells.forEach((p, i) => items.push({
    ...(i === 0 ? { group: t('terminal.thisComputer'), divider: true } : {}),
    label: p.name,
    aside: p.path,
    icon: SquareTerminal,
    onSelect: () => ws.newTerminal(undefined, p.id),
  }))
  if (!ws.terminalProfiles.length) items.push({ label: ws.terminalProfilesLoading ? t('terminal.looking') : t('terminal.noShells'), disabled: true, divider: true })

  // Every environment, grouped by server; the last item of whereItems is "Manage environments…".
  const envItems = whereItems(null, (where) => {
    if (where) ws.newTerminal(envPath({ ...where, dir: '/home/agent' }))
  }, () => useEnvironments().openView())
  items.push(...envItems.slice(1, -1))
  items.push(
    { label: t('terminal.lookAgain'), icon: RefreshCw, foot: true, onSelect: () => ws.loadTerminalProfiles() },
    { label: t('terminal.settings'), icon: Settings, foot: true, onSelect: () => ws.openSettings('terminal') },
  )
  return items
})

/** The panel's own "⋯". */
const panelItems = computed<MenuItem[]>(() => [
  {
    label: moveLabel.value,
    icon: ArrowUpToLine,
    disabled: !canMoveToEditor.value || (!showingTab.value && !ws.activeTerminalId),
    onSelect: () => { showingTab.value ? ws.movePanelTabToEditor(showingTab.value.fullId) : ws.activeTerminalId && ws.moveTerminalToEditor(ws.activeTerminalId) },
  },
  { label: isMaximized.value ? t('terminal.restoreSize') : t('terminal.maximize'), icon: isMaximized.value ? Minimize2 : Maximize2, onSelect: toggleMaximize },
])
</script>

<template>
  <section
    class="term"
    :class="{ 'is-dragging': dragging, 'is-animating': animating }"
    :style="panelStyle"
    :aria-label="hasPanelTabs ? t('terminal.bottomPanel') : t('terminal.label')"
    data-tab-drop="panel"
    @transitionend="onPanelTransitionEnd"
  >
    <div
      class="term__handle"
      :class="{ 'is-below': ws.placement.dock === 'top' }"
      role="separator"
      aria-orientation="horizontal"
      :aria-label="t('terminal.resize')"
      :aria-valuenow="Math.round(ws.terminalHeight * 100)"
      aria-valuemin="14"
      aria-valuemax="80"
      @pointerdown="onHandleDown"
      @pointermove="onHandleMove"
      @pointerup="endDrag"
      @pointercancel="endDrag"
      @dblclick="toggleTall"
    />

    <header class="m-bar">
      <div
        ref="strip"
        class="m-tabs term__tabs"
        role="tablist"
        :aria-label="hasPanelTabs ? t('terminal.panelTabs') : t('terminal.tabs')"
        data-term-strip
        @wheel="onStripWheel"
      >
        <template v-for="(item, i) in stripItems" :key="item.key">
          <!-- A panel tab: moves and closes like a terminal's tab; no shell. -->
          <div
            v-if="item.kind === 'tab'"
            class="m-tab term__tab"
            :class="{ 'is-dragged': draggedPanelItem()?.id === item.key }"
            role="tab"
            :data-tab-id="item.key"
            :data-term-id="item.key"
            :aria-selected="showingTab?.fullId === item.key"
            :aria-label="panelTabBadge(item.tab) ? `${item.tab.title}, ${panelTabBadge(item.tab)}` : item.tab.title"
            :tabindex="showingTab?.fullId === item.key ? 0 : -1"
            :title="item.tab.title"
            @click="activateTab(item.key)"
            @pointerdown="pressPanelTab($event, item.key, 'panel')"
            @contextmenu.prevent="onTabContext($event, item.key)"
            @mousedown.middle.prevent
            @auxclick.middle.prevent="ws.closePanelTab(item.key)"
            @keydown.enter.prevent="activateTab(item.key)"
            @keydown.space.prevent="activateTab(item.key)"
            @keydown="onTabKey($event, i)"
          >
            <PluginIcon :icon="item.tab.icon" class="term__icon" />
            <span class="m-cut">{{ item.tab.title }}</span>
            <span v-if="panelTabBadge(item.tab)" class="m-n tabular" aria-hidden="true">{{ panelTabBadge(item.tab) > 99 ? '99+' : panelTabBadge(item.tab) }}</span>
            <button type="button" class="m-tab__x" tabindex="-1" :aria-label="t('terminal.closeNamed', { title: item.tab.title })" :title="t('common.actions.close')" @click.stop="ws.closePanelTab(item.key)"><X /></button>
          </div>
          <div
            v-else
            class="m-tab term__tab"
            :class="{ 'is-dragged': draggedPanelItem()?.id === item.key }"
            role="tab"
            :data-tab-id="item.key"
            :data-term-id="item.key"
            :aria-selected="!showingTab && item.key === ws.activeTerminalId"
            :tabindex="!showingTab && item.key === ws.activeTerminalId ? 0 : -1"
            :title="tabTitle(item.term)"
            @click="activate(item.key)"
            @pointerdown="pressTerminalTab($event, item.key, 'panel')"
            @contextmenu.prevent="onTabContext($event, item.key)"
            @mousedown.middle.prevent
            @auxclick.middle.prevent="ws.closeTerminal(item.key)"
            @keydown.enter.prevent="activate(item.key)"
            @keydown.space.prevent="activate(item.key)"
            @keydown="onTabKey($event, i)"
          >
            <component :is="item.term.run ? Play : isEnvPath(item.term.cwd) ? Server : SquareTerminal" :class="{ 'is-done': item.term.run && !item.term.exited }" aria-hidden="true" />
            <span class="m-cut" :class="{ 'm-quiet': item.term.exited }">{{ item.term.title }}</span>
            <span v-if="item.term.shell" class="m-n">{{ item.term.shell }}</span>
            <button type="button" class="m-tab__x" tabindex="-1" :aria-label="t('terminal.closeNamed', { title: item.term.title })" :title="t('common.actions.close')" @click.stop="ws.closeTerminal(item.key)"><X /></button>
          </div>
        </template>
      </div>
      <UiMenu v-slot="{ toggle, open }" :items="newItems" :width="280" :max-width="420" :label="t('terminal.newWith')">
        <UiIconButton :label="t('terminal.newWith')" @click="() => { if (!open) refreshEnvs({ once: true }); toggle() }"><Plus /></UiIconButton>
      </UiMenu>

      <div class="m-bar__e">
        <!-- A run's tab in view: run it again, or stop it (a second Stop ends it at once). -->
        <template v-if="activeRun">
          <UiIconButton :label="t('run.rerun')" @click="runs.rerun(activeRun.id)"><RotateCw /></UiIconButton>
          <UiIconButton
            :label="activeRun.run?.stopping ? t('run.stopNow') : t('run.stop')"
            :shortcut="ws.keyLabel('run-stop')"
            :disabled="activeRun.exited"
            @click="runs.stop(activeRun.id)"
          >
            <Square />
          </UiIconButton>
          <span class="m-bar__sep" aria-hidden="true" />
        </template>
        <UiMenu v-slot="{ toggle }" :items="panelItems" placement="bottom-end" :width="240" :label="t('terminal.actions')">
          <UiIconButton :label="t('terminal.actions')" @click="toggle"><Ellipsis /></UiIconButton>
        </UiMenu>
        <UiIconButton :label="t('terminal.hidePanel')" :shortcut="ws.keyLabel('terminal')" @click="ws.toggleTerminal(false)"><ChevronDown /></UiIconButton>
      </div>
    </header>

    <div class="term__body" data-term-body>
      <Teleport v-for="tab in ws.terminalTabs" :key="tab.id" :to="slotOf(tab) ?? 'body'" :disabled="!slotOf(tab)">
        <TerminalView
          v-show="slotOf(tab) || (!tab.inEditor && !showingTab && tab.id === ws.activeTerminalId)"
          :ref="(el: any) => { views[tab.id] = el }"
          :tab="tab"
          :active="slotOf(tab) ? paneTerminal === tab.id : !showingTab && tab.id === ws.activeTerminalId"
          :visible="slotOf(tab) ? true : ws.terminalOpen && !tab.inEditor && !showingTab"
          :place="placeOf(tab)"
        />
      </Teleport>
      <!-- The panel tabs' views, teleported into their pane while one shows them in the main area. -->
      <Teleport v-for="pt in mountedTabs" :key="pt.fullId" :to="tabSlot(pt.fullId) ?? 'body'" :disabled="!tabSlot(pt.fullId)">
        <div
          v-show="tabSlot(pt.fullId) || (!editorTabOf(pt.fullId) && showingTab?.fullId === pt.fullId)"
          class="term__view"
          role="tabpanel"
          :aria-label="pt.title"
        >
          <GitLogPanel v-if="pt.fullId === GIT_LOG_TAB" :path="ctxs[pt.fullId]!.projectPath" :visible="ctxs[pt.fullId]!.visible" />
          <PluginViewHost v-else-if="pt.pluginId !== null" :view="pt.view" :ctx="ctxs[pt.fullId]" :plugin-id="pt.pluginId" />
        </div>
      </Teleport>
    </div>

    <UiMenu ref="tabMenu" :items="tabMenuItems" :width="220" :label="t('terminal.actions')" />
  </section>
</template>

<style scoped>
/* The hairline to the content beside it is the sheet's (AppWorkspace). */
.term { position: relative; flex: none; display: flex; flex-direction: column; min-height: 0; }
.term.is-animating { transition: height var(--dur-med) var(--ease-out); }

/* The hairline is dragged by a wider, invisible grip over it. */
.term__handle { position: absolute; z-index: 5; top: -4px; left: 0; right: 0; height: 7px; cursor: row-resize; touch-action: none; }
.term__handle.is-below { top: auto; bottom: -4px; }
.term__handle::after { content: ''; position: absolute; inset: 3px 0; transition: background var(--dur-fast) var(--ease-out); }
.term__handle:hover::after, .term.is-dragging .term__handle::after { background: var(--line-strong); }
.term.is-dragging .term__body { pointer-events: none; }

/* The tabs take the room they need and no more, so "+" follows the last one. */
.term__tabs { flex: 0 1 auto; overflow-x: auto; scrollbar-width: none; }
.term__tabs::-webkit-scrollbar { display: none; }
.term__tab { max-width: 288px; }
.term__tab[aria-selected='true'] { min-width: 96px; }
.term__tab.is-dragged { opacity: 0.45; }
.term__icon { width: 16px; height: 16px; flex: none; }
.term__tab:not([aria-selected='true']) .m-tab__x { position: absolute; right: 6px; opacity: 0; background: var(--bg-raised); }
.term__tab:hover .m-tab__x { opacity: 1 !important; }

.term__body { position: relative; flex: 1; min-height: 0; overflow: hidden; border-radius: 0 0 var(--radius-lg) var(--radius-lg); }
.term__view { position: absolute; inset: 0; display: flex; flex-direction: column; overflow: auto; }
</style>
