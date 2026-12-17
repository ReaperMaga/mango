<script setup lang="ts">
import { CircleDashed, Files, FolderTree, GitBranch, GitPullRequest, Github, Gitlab, Laptop, Server, SquareTerminal, X } from 'lucide-vue-next'
import type { Component } from 'vue'
import { useWorkspace, type ToolView } from '~/stores/workspace'
import { useForgeTools, type ForgeMark } from '~/composables/useForgeTools'
import { useGit, refreshGit } from '~/stores/git'
import { useThreads } from '~/stores/threads'
import { useWindows } from '~/stores/windows'
import { guarded, read, reg, shown } from '~/plugin-host/registry'
import { allPanelTabs, panelTabBadge, panelTabOffered } from '~/composables/panelTabs'
import { iconComponent } from '~/plugin-host/icons'
import { useWorktrees } from '~/composables/useWorktrees'
import { useWorktreeEnd } from '~/composables/useWorktreeEnd'
import { parsePanelEditorTab, pluginRef } from '~/plugin-host/ids'

/**
 * The tool window stripe on the right edge of the workspace, the way an IDE
 * docks its tool windows: one button per tool, a click opens it beside the
 * chats and a second click puts it away. Below them, set apart, are plugins' places that open as a tab
 * (`ui.navItems`). At the foot sit the bottom panel's tabs, the terminal's toggle and a button that
 * says where the project runs (this computer or an environment), marking an environment that is
 * stopped or can't be reached.
 */

const { t } = useI18n()
const ws = useWorkspace()
const git = useGit()
const threads = useThreads()
const win = useWindows()

/** Number of changed files in the working copy in view (the active chat's worktree, or the project), shown on the Changes button. */
const workdir = computed(() => threads.workdir ?? ws.activeProjectPath)
const changeCount = computed(() => git.status(workdir.value)?.files.length ?? 0)
// Keep that number honest without the Changes view being open.
watch(workdir, (path) => { if (path) refreshGit(path).catch(() => {}) }, { immediate: true })
function onWindowFocus() { if (workdir.value) refreshGit(workdir.value).catch(() => {}) }
onMounted(() => window.addEventListener('focus', onWindowFocus))
onBeforeUnmount(() => window.removeEventListener('focus', onWindowFocus))

/* Where the active project runs. Checked when a remote project comes to the front (at most once a minute), never polled. */
const place = computed(() => remotePlace(ws.activeProjectPath))
const placeState = computed(() => (place.value ? envState(place.value.hostId, place.value.instance) : null))
const placeMark = computed(() => (placeState.value && ['off', 'moving', 'bad'].includes(placeState.value.tone) ? placeState.value : null))
const placeTitle = computed(() => {
  const p = place.value
  const where = p ? t('shell.tools.runsOn', { name: p.label, host: p.shared ? t('shell.tools.shared') : p.host }) : t('shell.tools.runsHere')
  return placeMark.value ? `${where} · ${placeMark.value.label}` : where
})
watch(() => place.value?.hostId, (id) => { if (id) void refreshEnv(id) }, { immediate: true })

/*
 * The forge window (Pull requests, Releases, Actions: AppForgePanel) is one button. The watches keep its
 * releases and runs current for the corner mark (while one builds or runs, or after one failed).
 */
useReleaseWatch()
useActionsWatch()
const forgeTools = useForgeTools()
/** Worktrees (Workspaces for Unity VCS): only where the project's version control has them. */
const wts = useWorktrees()
// Offers to remove a merged, clean worktree once its last chat is done.
useWorktreeEnd()
// Its count (and the Changes strip, and the branch popup's marks) need the project's list: read it once per project.
watch(() => [ws.activeProjectPath, wts.supported.value] as const, ([path, on]) => {
  if (path && on && !git.repo(path)?.worktrees) void git.loadWorktrees(path)
}, { immediate: true })

/** The bottom panel's tabs (the Git log, then plugins'): a button each at the foot, above the terminal's (bottom-docked tools sit low, as in an IDE). */
const panelTabs = computed(() => allPanelTabs().filter(panelTabOffered).map(tab => ({
  ref: tab.fullId,
  label: tab.title,
  title: tab.pluginId === null ? ws.withKey(tab.title, tab.shortcut) : tab.title,
  icon: iconComponent(tab.icon)!,
  count: panelTabBadge(tab),
})))
/** In view: showing in the open panel, or the tab of the active pane when it sits in the main area. */
function panelShowing(ref: string) {
  if (ws.panelTabPlaces[ref]?.at === 'editor') return parsePanelEditorTab(threads.activePane.threadId)?.ref === ref
  return ws.terminalOpen && ws.activePanelTab?.fullId === ref
}
/** In the panel and showing: hide the panel. Otherwise bring it into view (in the main area when it is there; a closed one opens in the panel). */
function togglePanelTab(ref: string) {
  if (panelShowing(ref) && ws.panelTabPlaces[ref]?.at !== 'editor') ws.toggleTerminal(false)
  else ws.openPanelTab(ref)
}
const terminalShowing = computed(() => ws.terminalOpen && !ws.activePanelTab)

interface StripTool {
  key: string
  label: string
  icon: Component
  title: string
  aria: string
  count: number
  mark: ForgeMark | null
  active: boolean
  toggle: () => void
}
/** A tool window of one view: its label with the shortcut, its count in words. */
function single(id: ToolView, label: string, icon: Component, keys: string, count = 0, counts = 'items'): StripTool {
  return {
    key: id,
    label,
    icon,
    title: `${label}${keys ? ` (${keys})` : ''}`,
    aria: count ? t(`shell.tools.${counts}`, { label }, count) : label,
    count,
    mark: null,
    active: ws.toolPanel === id,
    toggle: () => ws.toggleTool(id),
  }
}
/** The forge window: its forge's mark, the linked items' count, a running or failed mark, every tab's shortcut in the tooltip. */
const forgeTool = computed<StripTool | null>(() => {
  const tabs = forgeTools.tabs.value
  if (!tabs.length) return null
  const label = forgeTools.title.value
  const mark = forgeTools.mark.value
  const markWords = tabs.filter(x => x.mark).map(x => x.markWords).join(', ')
  const count = forgeTools.linkCount.value && tabs.some(x => x.id === 'links') ? forgeTools.linkCount.value : 0
  const keys = tabs.map(x => `${x.label}${x.keys ? ` (${x.keys})` : ''}`).join(', ')
  return {
    key: 'forge',
    label,
    icon: !forgeTools.connected.value ? GitPullRequest : forgeTools.provider.value === 'gitlab' ? Gitlab : Github,
    title: `${label}: ${keys}${markWords ? ` · ${markWords}` : ''}`,
    aria: [count ? t('shell.tools.linkedItems', { label }, count) : label, markWords].filter(Boolean).join(', '),
    count,
    mark,
    active: forgeTools.active.value,
    toggle: forgeTools.toggle,
  }
})

const tools = computed<StripTool[]>(() => [
  single('files', t('shell.tools.files'), Files, ws.keyLabel('files')),
  single('changes', t('shell.tools.changes'), GitBranch, ws.keyLabel('changes'), changeCount.value, 'changedFiles'),
  ...(wts.supported.value ? [single('worktrees', wts.compares.value ? t('shell.tools.worktrees') : t('shell.tools.workspaces'), FolderTree, ws.keyLabel('worktrees'), wts.linked.value.length, 'worktreeCount')] : []),
  ...(forgeTool.value ? [forgeTool.value] : []),
  // Plugins' tool windows, after Mango's own.
  ...reg.toolWindows.filter(w => shown(w)).map((w) => {
    const badge = read(w.badge, w.pluginId, null, 'badge')
    return single(w.fullId as ToolView, w.title, iconComponent(w.icon)!, '', typeof badge === 'number' && badge > 0 ? Math.floor(badge) : 0)
  }),
])

/** Plugins' places in the main area (`ui.navItems`): they open a tab, so they stand apart from the tool windows. A chat window shows its chat alone. */
const places = computed(() => (win.spec.kind === 'chat' ? [] : reg.navItems.filter(i => shown(i))).map((i) => {
  const badge = read(i.badge, i.pluginId, null, 'nav badge')
  return {
    key: i.fullId,
    label: i.title,
    title: i.shortcut ? ws.withKey(i.title, pluginRef(i.pluginId, i.shortcut)) : i.title,
    icon: iconComponent(i.icon)!,
    count: typeof badge === 'number' && badge > 0 ? Math.floor(badge) : 0,
    active: read(i.active, i.pluginId, false, 'nav active') === true,
    run: () => { void guarded(i.pluginId, `nav item ${i.id}`, () => i.run()) },
  }
}))

/*
 * The highlight behind the open tool is one shape that glides from button to button, so switching
 * tools reads as a move rather than one light going off and another coming on. It fades in where it
 * is when a tool opens from nothing, and out when the tool window closes or the environment opens.
 */
const btns: HTMLElement[] = []
const glide = ref<{ y: number; on: boolean; still: boolean }>({ y: 0, on: false, still: true })
watch(() => [ws.toolPanel, tools.value.length], async () => {
  await nextTick()
  const i = tools.value.findIndex(x => x.active)
  const el = btns[i]
  if (!el) { glide.value = { ...glide.value, on: false }; return }
  // Opening from nothing: appear in place; only a switch between tools travels.
  glide.value = { y: el.offsetTop, on: true, still: !glide.value.on }
}, { immediate: true })
</script>

<template>
  <nav class="ts" :aria-label="t('shell.tools.label')">
    <div class="ts__tools">
    <span
      class="ts__glide"
      :class="{ 'is-on': glide.on, 'is-still': glide.still }"
      :style="{ transform: `translateY(${glide.y}px)` }"
      aria-hidden="true"
    />
    <button
      v-for="(tool, i) in tools"
      :key="tool.key"
      :ref="el => { if (el) btns[i] = el as HTMLElement }"
      type="button"
      class="ts__btn"
      :class="{ 'is-active': tool.active }"
      :aria-pressed="tool.active"
      :aria-label="tool.aria"
      :title="tool.title"
      @click="tool.toggle()"
    >
      <component :is="tool.icon" />
      <span v-if="tool.count" class="ts__count tabular" aria-hidden="true">{{ tool.count > 99 ? '99+' : tool.count }}</span>
      <span v-if="tool.mark" class="ts__mark ts__run" :class="`is-${tool.mark}`" aria-hidden="true">
        <CircleDashed v-if="tool.mark === 'running'" />
        <X v-else />
      </span>
    </button>
    </div>
    <div v-if="places.length" class="ts__places" role="group" :aria-label="t('plugins.view.navigation')">
    <button
      v-for="p in places"
      :key="p.key"
      type="button"
      class="ts__btn ts__btn--solo"
      :class="{ 'is-active': p.active }"
      :aria-current="p.active ? 'page' : undefined"
      :aria-label="p.count ? t('shell.tools.items', { label: p.label }, p.count) : p.label"
      :title="p.title"
      @click="p.run()"
    >
      <component :is="p.icon" />
      <span v-if="p.count" class="ts__count tabular" aria-hidden="true">{{ p.count > 99 ? '99+' : p.count }}</span>
    </button>
    </div>
    <div class="ts__foot">
    <button
      v-for="p in panelTabs"
      :key="p.ref"
      type="button"
      class="ts__btn ts__btn--solo"
      :class="{ 'is-active': panelShowing(p.ref) }"
      :aria-pressed="panelShowing(p.ref)"
      :aria-label="p.count ? t('shell.tools.items', { label: p.label }, p.count) : p.label"
      :title="p.title"
      @click="togglePanelTab(p.ref)"
    >
      <component :is="p.icon" />
      <span v-if="p.count" class="ts__count tabular" aria-hidden="true">{{ p.count > 99 ? '99+' : p.count }}</span>
    </button>
    <button
      type="button"
      class="ts__btn ts__btn--solo"
      :class="{ 'is-active': terminalShowing }"
      :aria-pressed="terminalShowing"
      :aria-label="t('shell.tools.terminal')"
      :title="ws.withKey(t('shell.tools.toggleTerminal'), 'terminal')"
      @click="ws.toggleTerminal()"
    >
      <SquareTerminal />
    </button>
    <button
      type="button"
      class="ts__btn ts__btn--solo ts__btn--env"
      :class="{ 'is-active': ws.toolPanel === 'env' }"
      :aria-pressed="ws.toolPanel === 'env'"
      :aria-label="t('shell.tools.place', { place: placeTitle })"
      :title="ws.withKey(placeTitle, 'env')"
      @click="ws.toggleEnv()"
    >
      <component :is="place ? Server : Laptop" />
      <EnvsEnvStatus v-if="placeMark" class="ts__mark" :status="placeMark.status" />
    </button>
    </div>
  </nav>
</template>

<style scoped>
.ts {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  width: var(--tool-strip-w);
  background: var(--bg-ground);
}
/* Islands: the stripe sits straight on the window's ground, which .app paints. */
:root:not([data-layout='classic']) .ts { background: transparent; }
/* The panel tabs, the terminal and the environment sit apart at the foot of the stripe. */
.ts__foot {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  margin-top: auto;
  padding: var(--space-2) 0 0;
}
.ts__tools {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 2px 0 var(--space-2);
}
/* What opens as a tab, not as a tool window: under a short line. */
.ts__places {
  position: relative;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: var(--space-2) 0;
}
.ts__places::before {
  content: '';
  position: absolute;
  top: 0;
  width: 16px;
  height: 1px;
  background: var(--line);
}
.ts__btn {
  position: relative;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: var(--radius-md);
  color: var(--fg-subtle);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.ts__btn svg { width: 16px; height: 16px; stroke-width: 1.75; }
.ts__btn:hover { background: var(--bg-hover); color: var(--fg); }
/* The open tool sits on a chip of island, as if the window it opened reached out to its button. */
.ts__btn.is-active { color: var(--fg); }
/* The foot's buttons (terminal, environment) and the places have no glide: they keep their own chip. */
.ts__btn--solo.is-active { background: var(--paint-island); box-shadow: var(--island-edge); }
.ts__glide {
  position: absolute;
  top: 0;
  left: 50%;
  width: 30px;
  height: 30px;
  margin-left: -15px;
  border-radius: var(--radius-md);
  background: var(--paint-island);
  box-shadow: var(--island-edge);
  opacity: 0;
  pointer-events: none;
  transition: transform var(--dur-med) var(--ease-out), opacity var(--dur-fast) var(--ease-out);
}
/* Classic: the tool window is no island to echo; the chip is the old quiet fill. */
:root[data-layout='classic'] .ts__glide, :root[data-layout='classic'] .ts__btn--solo.is-active { background: var(--bg-active); box-shadow: none; }
.ts__glide.is-on { opacity: 1; }
.ts__glide.is-still { transition: opacity var(--dur-fast) var(--ease-out); }
/* Buttons sit above the glide; a hovered one still shows its own hover fill. */
.ts__tools .ts__btn { z-index: 1; }
.ts__tools .ts__btn.is-active:hover { background: transparent; }
/* The environment's state, tucked into the corner of its icon on the stripe's own ground. */
.ts__mark {
  position: absolute;
  right: 2px;
  bottom: 2px;
  padding: 1.5px;
  border-radius: var(--radius-pill);
  background: var(--bg-ground);
}
.ts__btn.is-active .ts__mark { background: var(--paint-island); }
/* A count: small and quiet, the ground cut around it so it reads as a tag on the icon, not a light. */
.ts__count {
  position: absolute;
  top: -2px;
  right: -3px;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: var(--radius-pill);
  background: var(--bg-active);
  color: var(--fg-muted);
  box-shadow: 0 0 0 1.5px var(--bg-ground);
  font-size: var(--text-2xs);
  font-weight: 600;
  line-height: 14px;
  text-align: center;
}
.ts__btn.is-active .ts__count { color: var(--fg); }
/* A release building (a turning ring) or failed (a cross), tucked into the corner like the environment's mark. */
.ts__run { display: grid; }
.ts__btn .ts__run svg { width: 9px; height: 9px; stroke-width: 2.6; }
.ts__run.is-running { color: var(--ripe-running); }
.ts__run.is-running svg { animation: ts-turn 2.4s linear infinite; }
.ts__run.is-failed { color: var(--ripe-error); }
@keyframes ts-turn { to { transform: rotate(360deg); } }
</style>
