<script setup lang="ts">
import type { Placement, Workbench } from '~/utils/workbench'
import { useWorkspace } from '~/stores/workspace'
import { ArrowDownToLine } from 'lucide-vue-next'
import { useFilesSync } from '~/composables/useFilesSync'
import { draggedPanelItem } from '~/composables/useTabDrag'
import { useToolWatches } from '~/composables/useToolWindows'
import { useWindows } from '~/stores/windows'

/**
 * The workspace's frame: the sidebar on the window's ground, and beside it one sheet. On the sheet the chats, the
 * tool window beside them and the bottom panel under both sit edge to edge with a hairline between them.
 *
 * Focus mode puts the sidebar, the tool window and the panel away and shows a rail of the chats'
 * ripeness dots instead (AppFocusRail).
 */

const { t } = useI18n()
const ws = useWorkspace()
const win = useWindows()
const column = ref<HTMLElement | null>(null)
useFilesSync()
useToolWatches()

const editing = computed(() => !!ws.layoutDraft)
const focus = computed(() => ws.focusMode && !editing.value)
const place = computed(() => ws.placement)
/** A chat window shows its chat alone: no list of the project's chats. */
const chatWindow = computed(() => win.spec.kind === 'chat')
/** The side the sidebar (or focus mode's rail) stands on: the sheet has no margin of its own there. */
const sideAt = computed(() => (chatWindow.value ? null : focus.value ? 'left' : ws.sidebarOpen || editing.value ? place.value.sidebar : null))

type Block = keyof Placement
const hovered = ref<Block>()
const drag = ref<{ id: number; part: Block; before: Workbench; x: number; y: number }>()
const frame = ref<HTMLElement>()

// Inert panels keep their content mounted. Hit-test their actual bounds, including closed placeholders.
function blockAt(e: PointerEvent) {
  for (const el of frame.value!.querySelectorAll<HTMLElement>('[data-layout-block]')) {
    const b = el.getBoundingClientRect()
    if (e.clientX >= b.left && e.clientX < b.right && e.clientY >= b.top && e.clientY < b.bottom)
      return el.dataset.layoutBlock as Block
  }
}

function startMove(e: PointerEvent) {
  if (!ws.layoutDraft || e.button !== 0 || drag.value) return
  const part = blockAt(e)
  if (!part) return
  frame.value!.setPointerCapture(e.pointerId)
  hovered.value = part
  drag.value = { id: e.pointerId, part, before: { ...ws.layoutDraft }, x: e.clientX, y: e.clientY }
}

function move(e: PointerEvent) {
  if (!ws.layoutDraft) return
  const active = drag.value
  if (!active) {
    hovered.value = blockAt(e)
    return
  }
  if (active.id !== e.pointerId || Math.hypot(active.x - e.clientX, active.y - e.clientY) < 5) return
  const box = frame.value!.getBoundingClientRect()
  if (active.part === 'dock') ws.layoutDraft.dock = e.clientY < box.top + box.height / 2 ? 'top' : 'bottom'
  else ws.layoutDraft[active.part] = e.clientX < box.left + box.width / 2 ? 'left' : 'right'
}

function endMove(e: PointerEvent) {
  if (drag.value?.id !== e.pointerId) return
  if (e.type === 'pointercancel' && ws.layoutDraft) Object.assign(ws.layoutDraft, drag.value.before)
  drag.value = undefined
  hovered.value = undefined
}

watch(editing, () => {
  drag.value = undefined
  hovered.value = undefined
})
</script>

<template>
  <div
    ref="frame"
    class="workspace"
    :data-moving="hovered"
    @pointerdown="startMove"
    @pointermove="move"
    @pointerleave="!drag && (hovered = undefined)"
    @lostpointercapture="endMove"
    @pointercancel="endMove"
    :class="{ editing, dragging: !!drag, 'has-side': sideAt === 'left', 'has-end': sideAt === 'right' }"
  >
    <div v-if="editing && !ws.sidebarOpen && !chatWindow" data-layout-block="sidebar" class="placeholder placeholder--side" :style="{ order: place.sidebar === 'right' ? 1 : 0 }">{{ t('appearance.builder.sidebar') }}</div>
    <AppFocusRail v-if="focus && !chatWindow" />
    <Transition name="rail">
      <AppSidebar :inert="editing" data-layout-block="sidebar" :style="{ order: place.sidebar === 'right' ? 1 : 0 }" v-if="ws.sidebarOpen && !chatWindow && !focus" />
    </Transition>
    <div ref="column" class="m-sheet sheet">
      <div class="sheet__row">
        <ChatArea :inert="editing" class="sheet__chat" />
        <AppToolPanel v-if="ws.toolPanel && !focus" :inert="editing" data-layout-block="tools" :style="{ order: place.tools === 'left' ? -1 : 0 }" />
        <div v-if="editing && !ws.toolPanel" data-layout-block="tools" class="placeholder" :style="{ width: ws.toolWidth + 'px', order: place.tools === 'left' ? -1 : 0 }">{{ t('appearance.builder.tools') }}</div>
      </div>
      <div v-if="editing && !ws.terminalOpen" data-layout-block="dock" class="placeholder" :style="{ height: ws.terminalHeight * 100 + '%', order: place.dock === 'top' ? -1 : 0 }">{{ t('appearance.builder.dock') }}</div>
      <TerminalPanel :inert="editing" data-layout-block="dock" class="sheet__dock" :class="{ 'is-top': place.dock === 'top' }" v-show="ws.terminalOpen && !focus" :container="column" />
      <!-- A terminal or panel tab dragged out of the main area while the panel is hidden: drop it here to dock it. -->
      <div v-if="draggedPanelItem()?.from === 'editor' && !ws.terminalOpen" class="sheet__drop" data-tab-drop="panel">
        <ArrowDownToLine aria-hidden="true" />{{ draggedPanelItem()?.kind === 'panelTab' ? t('shell.workspace.toPanel') : t('shell.workspace.toTerminal') }}
      </div>
    </div>
    <TabDragLayer />
  </div>
</template>

<style scoped>
.workspace { flex: 1; display: flex; min-width: 0; min-height: 0; padding: 0 var(--sheet-gap) var(--sheet-gap); }
/* The sidebar brings its own padding, up to the sheet's edge. */
.workspace.has-side { padding-left: 0; }
.workspace.has-end { padding-right: 0; }
.sheet { flex: 1; }
.sheet__row { flex: 1; display: flex; min-height: 0; min-width: 0; }
.sheet__chat { flex: 1; min-width: 0; min-height: 0; }
.sheet__dock { border-top: 1px solid var(--line-soft); }
.sheet__dock.is-top { order: -1; border-top: 0; border-bottom: 1px solid var(--line-soft); }
.sheet__drop { flex: none; display: flex; align-items: center; justify-content: center; gap: 8px; height: var(--h-bar); border-top: 1px solid var(--line-soft); color: var(--fg-muted); }
.sheet__drop svg { width: 16px; height: 16px; stroke-width: 1.75; }

/* The layout builder: a part that is closed shows where it would open. */
.placeholder { display: grid; place-items: center; flex: none; max-width: 32vw; margin: 7px; border: 1px dashed var(--line-strong); border-radius: var(--radius-sm); color: var(--fg-subtle); }
.placeholder--side { width: calc(var(--sidebar-w) - 16px); margin: 0 8px; }
.editing { touch-action: none; user-select: none; }
.editing[data-moving] { cursor: grab; }
.editing.dragging { cursor: grabbing; }
[data-moving="sidebar"] :deep([data-layout-block="sidebar"]),
[data-moving="tools"] :deep([data-layout-block="tools"]),
[data-moving="dock"] :deep([data-layout-block="dock"]) {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}

/* The sidebar slides by its own width, so nothing jumps at the end. */
.rail-enter-active, .rail-leave-active { transition: margin var(--dur-med) var(--ease-out), opacity var(--dur-fast) var(--ease-out); }
.rail-enter-from, .rail-leave-to { margin-inline: calc(var(--rail-w, var(--sidebar-w)) * -1) 0; opacity: 0; }
.has-end > .rail-enter-from, .has-end > .rail-leave-to { margin-inline: 0 calc(var(--rail-w, var(--sidebar-w)) * -1); }
</style>
