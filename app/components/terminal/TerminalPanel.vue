<script setup lang="ts">
import { ArrowUpToLine, ChevronDown, Maximize2, Minimize2, Play, Plus, RefreshCw, RotateCw, Server, Settings, Square, SquareTerminal, X } from 'lucide-vue-next'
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
import { allPanelTabs, findPanelTab, panelTabBadge, type PanelTab } from '~/composables/panelTabs'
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
    : place ?t('terminal.shellInDir', { place: place.where, dir: place.dir }) : [tab.shell, tab.cwd ?? tab.title].filter(Boolean).join(' — ')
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

/** "+" opens a shell where the project runs. */
const newLabel = computed(() => projectEnv.value
  ? t('terminal.newShellIn', { place: projectEnv.value.instance })
  : ws.defaultTerminalProfile ? t('terminal.newNamed', { name: ws.defaultTerminalProfile.name }) : t('terminal.new'))

/**
 * Where a new terminal can run: the project's environment first (when remote), the shells found on this
 * machine, then every environment (a shell in its agent's home), and the way to settings.
 */
const profileItems = computed<MenuItem[]>(() => {
  const fallback = ws.defaultTerminalProfile
  const items: MenuItem[] = []
  const env = projectEnv.value
  if (env) {
    items.push({
      label: t('terminal.shellIn', { place: env.instance }),
      hint: env.dir,
      icon: Server,
      kbd: t('terminal.default'),
      onSelect: () => ws.newTerminal(),
    })
  }
  const local: MenuItem[] = ws.terminalProfiles.map((p, i) => ({
    ...(i === 0 && env ? { group: t('terminal.thisComputer'), divider: true } : {}),
    label: p.name,
    hint: p.path,
    icon: SquareTerminal,
    kbd: !env && p.id === fallback?.id ? t('terminal.default') : undefined,
    onSelect: () => ws.newTerminal(undefined, p.id),
  }))
  if (!local.length) local.push({ label: ws.terminalProfilesLoading ? t('terminal.looking') : t('terminal.noShells'), disabled: true, divider: !!env })
  items.push(...local)

  // Every environment, grouped by server; the last item of whereItems is "Manage environments…".
  const envItems = whereItems(null, (where) => {
    if (where) ws.newTerminal(envPath({ ...where, dir: '/home/agent' }))
  }, () => useEnvironments().openView())
  items.push(...envItems.slice(1, -1))
  items.push(
    { label: t('terminal.lookAgain'), icon: RefreshCw, divider: true, onSelect: () => ws.loadTerminalProfiles() },
    { label: t('terminal.settings'), icon: Settings, onSelect: () => ws.openSettings('terminal') },
  )
  return items
})
</script>

<template>
  <section
    class="terminal-panel island"
    :class="{ 'is-dragging': dragging, 'is-animating': animating }"
    :style="panelStyle"
    :aria-label="hasPanelTabs ? t('terminal.bottomPanel') : t('terminal.label')"
    data-tab-drop="panel"
    @transitionend="onPanelTransitionEnd"
  >
    <div
      class="terminal-panel__handle" :class="{ reversed: ws.placement.dock === 'top' }"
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

    <header class="terminal-panel__header">
      <div
        ref="strip"
        class="terminal-panel__tabs"
        role="tablist"
        :aria-label="hasPanelTabs ? t('terminal.panelTabs') : t('terminal.tabs')"
        data-term-strip
        @wheel="onStripWheel"
      >
        <template v-for="(item, i) in stripItems" :key="item.key">
          <!-- A panel tab: moves and closes like a terminal's tab; no shell. -->
          <div
            v-if="item.kind === 'tab'"
            class="term-tab"
            :class="{ 'is-active': showingTab?.fullId === item.key, 'is-dragged': draggedPanelItem()?.id === item.key }"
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
            <PluginIcon :icon="item.tab.icon" class="term-tab__icon" />
            <span class="term-tab__title">{{ item.tab.title }}</span>
            <span v-if="panelTabBadge(item.tab)" class="term-tab__badge tabular" aria-hidden="true">{{ panelTabBadge(item.tab) > 99 ? '99+' : panelTabBadge(item.tab) }}</span>
            <button
              type="button"
              class="term-tab__close"
              tabindex="-1"
              :aria-label="t('terminal.closeNamed', { title: item.tab.title })"
              :title="t('common.actions.close')"
              @click.stop="ws.closePanelTab(item.key)"
            >
              <X aria-hidden="true" />
            </button>
          </div>
          <div
            v-else
            class="term-tab"
            :class="{ 'is-active': !showingTab && item.key === ws.activeTerminalId, 'is-exited': item.term.exited, 'is-dragged': draggedPanelItem()?.id === item.key }"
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
            <component :is="item.term.run ? Play : isEnvPath(item.term.cwd) ? Server : SquareTerminal" class="term-tab__icon" :class="{ 'is-running': item.term.run && !item.term.exited }" aria-hidden="true" />
            <span class="term-tab__title">{{ item.term.title }}</span>
            <span v-if="item.term.shell" class="term-tab__shell">{{ item.term.shell }}</span>
            <button
              type="button"
              class="term-tab__close"
              tabindex="-1"
              :aria-label="t('terminal.closeNamed', { title: item.term.title })"
              :title="t('common.actions.close')"
              @click.stop="ws.closeTerminal(item.key)"
            >
              <X aria-hidden="true" />
            </button>
          </div>
        </template>
        <div class="terminal-panel__new">
          <UiIconButton :label="newLabel" size="sm" @click="ws.newTerminal()">
            <Plus />
          </UiIconButton>
          <UiMenu :items="profileItems" placement="bottom-start" :width="280" :label="t('terminal.newWith')">
            <template #default="{ toggle, open }">
              <button
                type="button"
                class="terminal-panel__pick"
                :class="{ 'is-open': open }"
                :aria-label="t('terminal.choose')"
                :title="open ? undefined : t('terminal.chooseTitle')"
                aria-haspopup="menu"
                :aria-expanded="open"
                @click="() => { if (!open) refreshEnvs({ once: true }); toggle() }"
              >
                <ChevronDown />
              </button>
            </template>
          </UiMenu>
        </div>
      </div>

      <div class="terminal-panel__actions">
        <!-- A run's tab in view: run it again, or stop it (a second Stop ends it at once). -->
        <template v-if="activeRun">
          <UiIconButton :label="t('run.rerun')" size="sm" @click="runs.rerun(activeRun.id)">
            <RotateCw />
          </UiIconButton>
          <UiIconButton
            :label="activeRun.run?.stopping ? t('run.stopNow') : t('run.stop')"
            :shortcut="ws.keyLabel('run-stop')"
            size="sm"
            class="terminal-panel__stop"
            :disabled="activeRun.exited"
            @click="runs.stop(activeRun.id)"
          >
            <Square />
          </UiIconButton>
          <span class="terminal-panel__sep" aria-hidden="true" />
        </template>
        <UiIconButton
          :label="moveLabel"
          size="sm"
          :disabled="!canMoveToEditor || (!showingTab && !ws.activeTerminalId)"
          @click="showingTab ? ws.movePanelTabToEditor(showingTab.fullId) : ws.activeTerminalId && ws.moveTerminalToEditor(ws.activeTerminalId)"
        >
          <ArrowUpToLine />
        </UiIconButton>
        <UiIconButton :label="isMaximized ? t('terminal.restoreSize') : t('terminal.maximize')" size="sm" @click="toggleMaximize">
          <Minimize2 v-if="isMaximized" />
          <Maximize2 v-else />
        </UiIconButton>
        <UiIconButton :label="hasPanelTabs ? t('terminal.hidePanel') : t('terminal.hide')" size="sm" @click="ws.toggleTerminal(false)">
          <ChevronDown />
        </UiIconButton>
      </div>
    </header>

    <div class="terminal-panel__body" data-term-body>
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
          class="terminal-panel__view"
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
.terminal-panel {
  position: relative;
  flex: none;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--bg-island);
  /* An island (base.css) that lets its resize handle reach up into the gap. */
  overflow: visible;
}
.terminal-panel.is-animating {
  transition: height var(--dur-med) var(--ease-out);
}

/* ---------- resize handle ---------- */
/* In the gap above the island (its middle), so the island's edge stays clean. */
.terminal-panel__handle {
  position: absolute;
  z-index: 5;
  top: calc(-3px - var(--island-gap) / 2);
  left: 0;
  right: 0;
  height: 6px;
  cursor: row-resize;
  touch-action: none;
}
.terminal-panel__handle.reversed { top: auto; bottom: calc(-3px - var(--island-gap) / 2); }
.terminal-panel__handle::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 3px;
  height: 1px;
  background: transparent;
  transition: background var(--dur-fast) var(--ease-out);
}
.terminal-panel__handle:hover::after {
  background: var(--accent-line);
  transition-delay: 150ms;
}
.terminal-panel.is-dragging .terminal-panel__handle::after {
  background: var(--accent-line);
  transition-delay: 0ms;
}
.terminal-panel.is-dragging .terminal-panel__body {
  pointer-events: none;
}

/* ---------- header ---------- */
/* Pill tabs like the chat's, tool buttons at the right. */
.terminal-panel__header {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 36px;
  padding: 0 6px;
}

.terminal-panel__tabs {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.terminal-panel__tabs::-webkit-scrollbar {
  display: none;
}
.terminal-panel__new {
  margin-left: var(--space-1);
}

.term-tab {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  max-width: 220px;
  padding: 0 6px 0 10px;
  border-radius: var(--radius-md);
  color: var(--fg-subtle);
  font-size: var(--text-sm);
  /* Room for descenders: the title clips its overflow (for the ellipsis), so a line-height of 1 cut the g and y. */
  line-height: 1.4;
  white-space: nowrap;
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.term-tab:hover {
  color: var(--fg-muted);
  background: var(--bg-hover);
}
.term-tab.is-active {
  color: var(--fg);
  background: var(--bg-panel);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
.term-tab:focus-visible {
  outline-offset: -1px;
}
/* Being dragged out: the tab stays put, faded, until it is dropped. */
.term-tab.is-dragged {
  opacity: 0.45;
}

.term-tab__icon {
  flex: none;
  width: 14px;
  height: 14px;
  stroke-width: 1.75;
  opacity: 0.75;
}
.term-tab.is-active .term-tab__icon {
  opacity: 1;
}
/* A run that is still going: its play mark in the done grade, like a running configuration in an IDE. */
.term-tab__icon.is-running,
.term-tab.is-active .term-tab__icon.is-running {
  color: var(--ripe-done-fg);
  opacity: 1;
}
.terminal-panel__stop:not(:disabled) :deep(svg) { color: var(--ripe-error-fg); }
.terminal-panel__sep {
  width: 1px;
  height: 14px;
  margin: 0 var(--space-1);
  background: var(--line);
}

.term-tab__shell {
  flex: none;
  font-size: var(--text-2xs);
  color: var(--fg-faint);
}
.terminal-panel__new { display: flex; align-items: center; flex: none; }
.terminal-panel__pick {
  display: grid;
  place-items: center;
  width: 16px;
  height: 22px;
  margin-left: -2px;
  border-radius: var(--radius-xs);
  color: var(--fg-subtle);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.terminal-panel__pick svg { width: 12px; height: 12px; stroke-width: 2; }
.terminal-panel__pick:hover, .terminal-panel__pick.is-open { background: var(--bg-hover); color: var(--fg); }
.term-tab__title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.term-tab.is-exited .term-tab__title,
.term-tab.is-exited .term-tab__icon {
  color: var(--fg-faint);
}

.term-tab__close {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: var(--radius-xs);
  color: var(--fg-subtle);
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.term-tab__close :deep(svg) {
  width: 12px;
  height: 12px;
  stroke-width: 2;
}
.term-tab:hover .term-tab__close,
.term-tab.is-active .term-tab__close {
  opacity: 1;
}
.term-tab__close:hover {
  color: var(--fg);
  background: var(--bg-hover);
}

.terminal-panel__actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
}

/* A plugin panel tab's count (e.g. unread), after its title. */
.term-tab__badge {
  flex: none;
  min-width: 14px;
  height: 14px;
  padding: 0 4px;
  border-radius: var(--radius-pill);
  background: var(--bg-active);
  color: var(--fg-muted);
  font-size: var(--text-2xs);
  font-weight: 600;
  line-height: 14px;
  text-align: center;
}

/* ---------- body ---------- */
/* The island lets its handle out, so the body keeps the island's lower corners itself. */
.terminal-panel__body {
  flex: 1;
  min-height: 0;
  position: relative;
  overflow: hidden;
  border-radius: 0 0 var(--island-radius) var(--island-radius);
}
.terminal-panel__view {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: auto;
}
</style>
