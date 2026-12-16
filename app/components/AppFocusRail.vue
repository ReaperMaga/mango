<script setup lang="ts">
import { PanelLeftOpen, Plus } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { displayStatus, hasUnreadResult, type Thread } from '~/types/chat'

/**
 * Focus mode's rail (AppWorkspace): on the window's ground at the left, in place of the sidebar. A button
 * that leaves focus mode and shows the sidebar, then one ripeness dot per chat of the active project that
 * is in play (what the sidebar's top section lists, plus the chat on screen), then New chat.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()

const current = computed(() => threads.activePane.threadId)
const chats = computed(() => {
  const path = ws.activeProjectPath
  if (!path) return []
  return threads.forProject(path).filter(c => c.status !== 'done' || c.id === current.value)
})

function label(c: Thread) {
  return t('shell.focusRail.chat', { title: c.title, status: t(`shell.status.${displayStatus(c)}`) })
}

function newChat() {
  if (ws.activeProjectPath) threads.create(ws.activeProjectPath)
}
</script>

<template>
  <nav class="focus-rail" :aria-label="t('shell.focusRail.label')">
    <button
      type="button"
      class="focus-rail__btn"
      :aria-label="t('shell.focusRail.leave')"
      :title="ws.withKey(t('shell.focusRail.leave'), 'sidebar')"
      @click="ws.toggleSidebar()"
    >
      <PanelLeftOpen aria-hidden="true" />
    </button>
    <span class="focus-rail__sep" aria-hidden="true" />
    <div class="focus-rail__chats">
      <button
        v-for="c in chats"
        :key="c.id"
        type="button"
        class="focus-rail__btn focus-rail__chat"
        :class="{ 'is-current': c.id === current }"
        :aria-label="label(c)"
        :aria-current="c.id === current ? 'page' : undefined"
        :title="label(c)"
        @click="threads.show(c.id)"
      >
        <UiRipenessDot :status="c.status" :unseen="hasUnreadResult(c) || (!c.seen && c.status === 'waiting')" />
      </button>
    </div>
    <span class="focus-rail__sep" aria-hidden="true" />
    <button
      type="button"
      class="focus-rail__btn"
      :aria-label="t('shell.chat.new')"
      :title="ws.withKey(t('shell.chat.new'), 'new-chat')"
      @click="newChat"
    >
      <Plus aria-hidden="true" />
    </button>
  </nav>
</template>

<style scoped>
/* On the ground, not an island: in the classic layout the ground is the old app ground (the frame's seam is a hairline). */
.focus-rail {
  flex: none;
  width: 44px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) 0 var(--space-2);
  background: var(--bg-ground);
}
:root:not([data-layout='classic']) .focus-rail { background: transparent; }
.focus-rail__chats {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: none;
}
.focus-rail__btn {
  flex: none;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius-md);
  color: var(--fg-subtle);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.focus-rail__btn svg { width: 16px; height: 16px; stroke-width: 1.75; }
.focus-rail__btn:hover { background: var(--bg-hover); color: var(--fg); }
.focus-rail__btn:active { background: var(--bg-active); }
.focus-rail__chat.is-current { background: var(--paint-island); box-shadow: var(--island-edge); }
/* The button carries the title and the name: the dot's own tooltip (its status alone) stays out of the way. */
.focus-rail__chat :deep(.ripe) { pointer-events: none; }
.focus-rail__sep {
  flex: none;
  width: 18px;
  height: 1px;
  margin: var(--space-1) 0;
  background: var(--line);
}
</style>
