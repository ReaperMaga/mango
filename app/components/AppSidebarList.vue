<script setup lang="ts">
import { Plus } from 'lucide-vue-next'
import type { Thread } from '~/types/chat'

/**
 * One section's chats in the sidebar. Its own component so that it renders again only when its chats come, go or
 * move (its props): a TransitionGroup measures every row each time it renders, which made each click lag with many
 * chats. What changes on a click the rows read for themselves (`composables/sidebarRows.ts`).
 */
defineProps<{
  chats: Thread[]
  /** The section the rows are in: a drag reorders within it. */
  group: string
  /** Folding a section or dragging a row: no arrive, leave or move animation. */
  still: boolean
  /** The way to start a chat when the section is empty ("Start a new chat"), or none. */
  empty: string | null
}>()
const emit = defineEmits<{ create: [] }>()
</script>

<template>
  <TransitionGroup tag="ul" :name="still ? 'sb-still' : 'sb-row'" class="sb__list" role="list">
    <li v-for="chat in chats" :key="chat.id">
      <AppSidebarThread :chat="chat" :group="group" />
      <AppSidebarChildren :chat="chat" />
    </li>
    <li v-if="empty && !chats.length" key="sb-empty">
      <button type="button" class="sb__empty" @click="emit('create')">
        <Plus /> {{ empty }}
      </button>
    </li>
  </TransitionGroup>
</template>

<style scoped>
/* Block flow, not grid: a leaving row is taken out of flow (absolute) and must stay where it was. */
.sb__list { position: relative; list-style: none; margin: 2px 0 0; padding: 0; }
.sb__list > li + li { margin-top: 1px; }
/* Chats arriving, leaving (archived, deleted, settled) and the rest closing up behind them. */
.sb-row-move { transition: transform var(--dur-med) var(--ease-out); }
.sb-row-enter-active { transition: opacity var(--dur-med) var(--ease-out), transform var(--dur-med) var(--ease-out); }
.sb-row-leave-active { position: absolute; left: 0; right: 0; pointer-events: none; transition: opacity var(--dur-fast) var(--ease-out); }
.sb-row-enter-from { opacity: 0; transform: translateY(-4px); }
.sb-row-leave-to { opacity: 0; }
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
</style>
