<script setup lang="ts">
import type { Placement, Workbench } from '~/utils/workbench'
import { useWorkspace } from '~/stores/workspace'
import { ArrowDownToLine } from 'lucide-vue-next'
import { useFilesSync } from '~/composables/useFilesSync'
import { draggedPanelItem } from '~/composables/useTabDrag'
import { useWindows } from '~/stores/windows'

/**
 * The workspace's frame. Each part is an island on the window's ground (tokens.css, Settings >
 * Appearance > Layout): the chats on the left, the chat area, the tool window beside it and the
 * bottom panel under both, then the tool stripe on the ground at the right edge. In the classic
 * layout the same parts sit edge to edge with a hairline between them.
 *
 * Focus mode puts the sidebar, the tool window and the panel away and shows a rail of the chats'
 * ripeness dots instead (AppFocusRail).
 */

const { t } = useI18n()
const ws = useWorkspace()
const win = useWindows()
const column = ref<HTMLElement | null>(null)
useFilesSync()

const editing = computed(() => !!ws.layoutDraft)
const focus = computed(() => ws.focusMode && !editing.value)
const place = computed(() => ws.placement)
/** A chat window shows its chat alone: no list of the project's chats. */
const chatWindow = computed(() => win.spec.kind === 'chat')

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
    :class="{ editing, dragging: !!drag, 'is-focus': focus, 'strip-left': place.strip === 'left' }"
  >
    <div v-if="editing && !ws.sidebarOpen && !chatWindow" data-layout-block="sidebar" class="placeholder island" :style="{ width: ws.sidebarWidth + 'px', order: place.sidebar === 'right' ? 1 : 0 }">{{ t('appearance.builder.sidebar') }}</div>
    <AppFocusRail v-if="focus && !chatWindow" />
    <Transition name="rail">
      <AppSidebar :inert="editing" data-layout-block="sidebar" :style="{ order: place.sidebar === 'right' ? 1 : 0 }" v-if="ws.sidebarOpen && !chatWindow && !focus" />
    </Transition>
    <div ref="column" class="workspace__column">
      <div class="workspace__row">
        <ChatArea :inert="editing" class="workspace__chat" />
        <Transition name="tool">
          <AppToolPanel :inert="editing" data-layout-block="tools" :style="{ order: place.tools === 'left' ? -1 : 0 }" v-if="ws.toolPanel && !focus" />
        </Transition>
        <div v-if="editing && !ws.toolPanel" data-layout-block="tools" class="placeholder island" :style="{ width: ws.toolWidth + 'px', order: place.tools === 'left' ? -1 : 0 }">{{ t('appearance.builder.tools') }}</div>
      </div>
      <div v-if="editing && !ws.terminalOpen" data-layout-block="dock" class="placeholder island" :style="{ height: ws.terminalHeight * 100 + '%', order: place.dock === 'top' ? -1 : 0 }">{{ t('appearance.builder.dock') }}</div>
      <Transition name="dock">
        <TerminalPanel :inert="editing" data-layout-block="dock" :style="{ order: place.dock === 'top' ? -1 : 0 }" v-show="ws.terminalOpen && !focus" :container="column" />
      </Transition>
      <!-- A terminal or panel tab dragged out of the main area while the panel is hidden: drop it here to dock it. -->
      <div
        v-if="draggedPanelItem()?.from === 'editor' && !ws.terminalOpen"
        class="workspace__dock-drop island"
        data-tab-drop="panel"
      >
        <ArrowDownToLine aria-hidden="true" />{{ draggedPanelItem()?.kind === 'panelTab' ? t('shell.workspace.toPanel') : t('shell.workspace.toTerminal') }}
      </div>
    </div>
    <AppToolStrip :inert="editing" data-layout-block="strip" :style="{ order: place.strip === 'left' ? -2 : 2 }" />
    <TabDragLayer />
  </div>
</template>

<style scoped>
.workspace {
  flex: 1;
  display: flex;
  gap: var(--island-gap);
  min-width: 0;
  min-height: 0;
  /* The ground shows between the islands (a hairline in the classic layout); the stripe on the right paints its own. */
  padding: 0 0 var(--island-pad) var(--island-pad);
  background: var(--island-seam);
}
/* Islands: the window's own ground (.app) shows between them, gradient included. */
:root:not([data-layout='classic']) .workspace { background: transparent; }
.workspace.strip-left { padding-inline: 0 var(--island-pad); }
.placeholder {
  display: grid;
  place-items: center;
  background: var(--bg-panel);
  color: var(--fg-subtle);
  border: 1px dashed var(--line);
  font-size: var(--text-sm);
}
.workspace__row > .placeholder { max-width: 32vw; }
.workspace > .placeholder, .workspace.editing :deep(.sb) { max-width: 32vw; }
.editing { touch-action: none; user-select: none; }
.editing[data-moving] { cursor: grab; }
.editing.dragging { cursor: grabbing; }
[data-moving="sidebar"] :deep([data-layout-block="sidebar"]),
[data-moving="tools"] :deep([data-layout-block="tools"]),
[data-moving="strip"] :deep([data-layout-block="strip"]),
[data-moving="dock"] :deep([data-layout-block="dock"]) {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}
/* Bottom panel under the chat area and the tool window together. */
.workspace__column {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: var(--island-gap);
}
.workspace__row {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: var(--island-gap);
}
.workspace__chat { flex: 1; min-width: 0; min-height: 0; }
.workspace__dock-drop {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  height: 40px;
  color: var(--fg-subtle);
  font-size: var(--text-sm);
}
.workspace__dock-drop svg { width: 14px; height: 14px; stroke-width: 1.75; }

/* Panels slide by their own size plus the gap they leave behind, so nothing jumps at the end. */
.rail-enter-active, .rail-leave-active { transition: margin-left var(--dur-med) var(--ease-out), opacity var(--dur-med) var(--ease-out); }
.rail-enter-from, .rail-leave-to { margin-left: calc((var(--rail-w, 264px) + var(--island-gap)) * -1); opacity: 0; }
.tool-enter-active, .tool-leave-active { transition: margin-right var(--dur-med) var(--ease-out), opacity var(--dur-med) var(--ease-out); }
.tool-enter-from, .tool-leave-to { margin-right: calc((var(--tool-w, 340px) + var(--island-gap)) * -1); opacity: 0; }
/* The bottom panel slides up out of the column's bottom edge; its height (--dock-h) stays put, so xterm never refits mid-slide. */
.dock-enter-active, .dock-leave-active { transition: margin-bottom var(--dur-med) var(--ease-out), opacity var(--dur-med) var(--ease-out); }
.dock-enter-from, .dock-leave-to { margin-bottom: calc((var(--dock-h, 0px) + var(--island-gap)) * -1); opacity: 0; }
</style>
