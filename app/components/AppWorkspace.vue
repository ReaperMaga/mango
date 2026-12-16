<script setup lang="ts">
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

const focus = computed(() => ws.focusMode)
/** A chat window shows its chat alone: no list of the project's chats. */
const chatWindow = computed(() => win.spec.kind === 'chat')
</script>

<template>
  <div class="workspace" :class="{ 'is-focus': focus }">
    <AppFocusRail v-if="focus && !chatWindow" />
    <Transition name="rail">
      <AppSidebar v-if="ws.sidebarOpen && !chatWindow && !focus" />
    </Transition>
    <div ref="column" class="workspace__column">
      <div class="workspace__row">
        <ChatArea class="workspace__chat" />
        <Transition name="tool">
          <AppToolPanel v-if="ws.toolPanel && !focus" />
        </Transition>
      </div>
      <Transition name="dock">
        <TerminalPanel v-show="ws.terminalOpen && !focus" :container="column" />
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
    <AppToolStrip />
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
