<script setup lang="ts">
import { useWorkspace, isForgeTool } from '~/stores/workspace'
import { useForge } from '~/stores/forge'
import { forgeName } from '~/utils/forge'
import { holdOverlay } from '~/composables/useOverlay'
import { pluginToolWindow } from '~/plugin-host/registry'
import { isPluginRef } from '~/plugin-host/ids'
import { vcsTerms } from '~/utils/vcs'
import PluginToolWindow from '~/plugin-host/ui/PluginToolWindow.vue'
import { worktreesOffered } from '~/composables/useWorktrees'

/**
 * The open tool window on the right of the chats: where the project runs, its files,
 * source control, its worktrees, or the forge window (the chat's pull requests and issues, the project's releases and its
 * workflow runs, a tab each: AppForgePanel). Owns the width; the panel inside owns its own header.
 */

const { t } = useI18n()
const ws = useWorkspace()
const labels = computed<Record<string, string>>(() => ({ env: t('shell.tools.env'), files: t('shell.tools.files'), changes: t('shell.tools.changes'), worktrees: vcsTerms(ws.activeProject?.vcs).remotes ? t('shell.tools.worktrees') : t('shell.tools.workspaces'), links: t('shell.tools.links'), releases: t('shell.tools.releases'), actions: t('shell.tools.actions') }))
/** A plugin's tool window, while its plugin runs (see `plugin-host/`). */
const pluginWin = computed(() => pluginToolWindow(ws.toolPanel))
/** The Pull requests window is Merge requests for a project on GitLab. */
const forge = useForge()
const label = computed(() => pluginWin.value?.title
  // The forge window is named after its forge, like its header.
  ?? (isForgeTool(ws.toolPanel) && forge.connected(ws.activeProjectPath) ? forgeName(forge.providerOf(ws.activeProjectPath)) : null)
  ?? (ws.toolPanel === 'links' && forge.providerOf(ws.activeProjectPath) === 'gitlab' ? t('shell.tools.mergeRequests') : null)
  ?? (ws.toolPanel === 'actions' && forge.providerOf(ws.activeProjectPath) === 'gitlab' ? t('shell.tools.pipelines') : null)
  ?? labels.value[ws.toolPanel ?? 'files'] ?? t('shell.tools.fallback'))
const root = ref<HTMLElement | null>(null)

let dragging = false
/* A browser's page would swallow the pointer once it crosses it: the browsers hide during the drag. */
let release = () => {}
function startResize(e: PointerEvent) {
  dragging = true
  release = holdOverlay()
  ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
}
function onResize(e: PointerEvent) {
  if (!dragging || !root.value) return
  const box = root.value.getBoundingClientRect()
  ws.setToolWidth(ws.placement.tools === 'right' ? box.right - e.clientX : e.clientX - box.left)
}
function endResize() {
  if (!dragging) return
  dragging = false
  release()
  ws.persist()
}
</script>

<template>
  <aside ref="root" class="tp island" :style="{ width: `${ws.toolWidth}px`, '--tool-w': `${ws.toolWidth}px`, '--left-w': `${ws.sidebarOpen ? ws.sidebarWidth : 0}px` }" :aria-label="label">
    <!-- Switching tools: the old one goes at once, the new one settles in. Not on open: the window itself slides then. -->
    <Transition name="tp-swap">
      <AppToolEnv v-if="ws.toolPanel === 'env'" />
      <FilesPanel v-else-if="ws.toolPanel === 'files'" />
      <WorktreesPanel v-else-if="ws.toolPanel === 'worktrees' && worktreesOffered()" />
      <AppForgePanel v-else-if="isForgeTool(ws.toolPanel)" />
      <PluginToolWindow v-else-if="isPluginRef(ws.toolPanel)" :key="ws.toolPanel" :win="pluginWin" />
      <GitPanel v-else />
    </Transition>
    <div
      class="tp__resize" :class="{ reversed: ws.placement.tools === 'left' }"
      role="separator"
      aria-orientation="vertical"
      :aria-label="t('shell.tools.resize')"
      @pointerdown="startResize"
      @pointermove="onResize"
      @pointerup="endResize"
      @pointercancel="endResize"
      @dblclick="ws.setToolWidth(340); ws.persist()"
    />
  </aside>
</template>

<style scoped>
.tp {
  position: relative;
  flex: none;
  /* The chats keep room to breathe (about 400px) beside the sidebar and the tool stripe. */
  max-width: max(280px, calc(100vw - var(--left-w, 0px) - 40px - 400px));
  display: flex;
  flex-direction: column;
  min-height: 0;
  /* An island (base.css) without clipping: the resize handle reaches past its left edge, into the gap. */
  overflow: visible;
}
.tp-swap-enter-active { transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out); }
.tp-swap-enter-from { opacity: 0; transform: translateY(4px); }
.tp__resize {
  position: absolute;
  top: 0;
  left: calc(-3px - var(--island-gap) / 2);
  bottom: 0;
  width: 6px;
  cursor: col-resize;
  z-index: 5;
}
.tp__resize.reversed { left: auto; right: calc(-3px - var(--island-gap) / 2); }
.tp__resize::after {
  content: '';
  position: absolute;
  inset: 0 2px;
  background: transparent;
  transition: background var(--dur-fast) var(--ease-out);
}
.tp__resize:hover::after, .tp__resize:active::after { background: var(--accent-line); }
</style>
