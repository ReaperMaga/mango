<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { useThreads } from '~/stores/threads'
import { useSidebarRows } from '~/composables/sidebarRows'
import type { Thread } from '~/types/chat'

/** The fold line over a chat's sub-agent chats, forks and called agents, and the chats under it while open. */
const props = defineProps<{ chat: Thread }>()

const { t } = useI18n()
const threads = useThreads()
const rows = useSidebarRows()

const has = computed(() => rows.hasChildren.value.has(props.chat.id))

function descendants(id: string): Thread[] {
  const out: Thread[] = []
  for (const c of threads.childrenOf(id)) out.push(c, ...descendants(c.id))
  return out
}
const all = computed(() => (has.value ? descendants(props.chat.id) : []))
const working = computed(() => all.value.filter(c => c.status === 'running' || c.status === 'queued').length)

/** The user's own choice; otherwise open while a sub-agent works or one of them is on screen. */
const open = computed(() => {
  const chosen = rows.subsChoice.get(props.chat.id)
  if (chosen !== undefined) return chosen
  return working.value > 0 || all.value.some(c => rows.visible.value.has(c.id))
})

const count = computed(() => {
  const forks = all.value.filter(c => c.forkOf).length
  const called = all.value.filter(c => c.callOf).length
  const agents = all.value.length - forks - called
  return [
    forks ? t('shell.sidebar.forks', forks) : '',
    called ? t('shell.sidebar.calls', called) : '',
    agents ? t('shell.sidebar.subAgents', agents) : '',
  ].filter(Boolean).join(' · ')
})
</script>

<template>
  <template v-if="has">
    <button type="button" class="sb__subs" :aria-expanded="open" @click="rows.subsChoice.set(chat.id, !open)">
      <ChevronRight class="sb__caret" :class="{ 'is-open': open }" aria-hidden="true" />
      <span>{{ count }}</span>
      <span v-if="working" class="sb__subs-live">{{ t('shell.sidebar.subsWorking', { n: working }) }}</span>
    </button>
    <AppSidebarSubagents v-if="open" :parent-id="chat.id" />
  </template>
</template>

<style scoped>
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
.sb__caret { width: 12px; height: 12px; flex: none; transition: transform var(--dur-fast) var(--ease-out); }
.sb__caret.is-open { transform: rotate(90deg); }
.sb__subs-live { color: var(--ripe-running-fg); }
</style>
