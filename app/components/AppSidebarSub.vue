<script setup lang="ts">
import { Columns2, Trash2 } from 'lucide-vue-next'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { AGENTS, type Thread } from '~/types/chat'
import type { MenuItem } from '~/types/ui'
import type { TreeLine } from '~/utils/treeLines'
import { chatTitle } from '~/utils/chatTexts'
import { shortAgo } from '~/utils/time'
import { useSidebarRows } from '~/composables/sidebarRows'

/** A sub-agent's chat, a fork or a called agent, under the chat it belongs to: its mark, its title and how it went. */
const props = defineProps<{ chat: Thread; depth: number; lines: TreeLine[] }>()

const { t } = useI18n()
const threads = useThreads()
const ws = useWorkspace()
const rows = useSidebarRows()

const busy = computed(() => props.chat.status === 'running' || props.chat.status === 'queued')
/** How it went, in a word; its age once it is over. */
const state = computed(() => {
  const chat = props.chat
  if (busy.value) return { text: t('shell.chat.stateWorking'), tone: 'is-run' }
  if (chat.status === 'error') return { text: t('shell.chat.stateFailed'), tone: 'is-fail' }
  if (chat.messages[chat.messages.length - 1]?.outcome === 'stopped') return { text: t('shell.chat.stateStopped'), tone: '' }
  return { text: shortAgo(chat.updatedAt, rows.now.value), tone: '' }
})
const what = computed(() => {
  const c = props.chat
  return c.forkOf ? t('shell.chat.fork') : c.callOf ? `${t('shell.chat.called')} (${AGENTS[c.agent].name})` : c.agentType ?? t('shell.chat.subAgent')
})

const menu = ref<{ showAt: (x: number, y: number) => void } | null>(null)
const items = computed<MenuItem[]>(() => {
  const chat = props.chat
  // A fork or a called agent is a chat of its own; a sub-agent's chat belongs to its parent's run.
  const own = !!(chat.forkOf || chat.callOf)
  const above = chat.parentId ?? chat.forkOf ?? chat.callOf
  return [
    { label: t('shell.chat.toSide'), icon: Columns2, onSelect: () => threads.split(chat.id) },
    ...(above ? [{ label: t('shell.sidebar.hideUnder'), onSelect: () => { rows.subsChoice.set(above, false) } }] : []),
    { label: own ? t('shell.chat.delete') : t('shell.chat.deleteSub'), icon: Trash2, danger: true, divider: true, disabled: busy.value, onSelect: () => ws.confirmThen('delete', { title: own ? t('shell.chat.deleteTitle') : t('shell.chat.deleteSubTitle'), body: t('shell.chat.deleteBody', { title: chat.title }), label: t('shell.chat.delete'), danger: true, subject: chat.id }, () => threads.remove(chat.id)) },
  ]
})
</script>

<template>
  <div
    class="m-row is-kid"
    :class="{ 'is-on': chat.id === threads.activePane.threadId }"
    :style="{ '--d': depth }"
    role="button"
    tabindex="0"
    :title="`${what}: ${chat.title}`"
    @click="rows.open(chat)"
    @keydown.enter.prevent="rows.open(chat)"
    @contextmenu.prevent="menu?.showAt($event.clientX, $event.clientY)"
  >
    <UiRipenessDot :status="chat.status" />
    <span class="m-cut">{{ chatTitle(chat.title) }}</span>
    <span class="m-row__e"><span :class="state.tone">{{ state.text }}</span></span>
    <UiTreeLines :lines="lines" />
    <UiMenu ref="menu" class="sb__ctx" :items="items" placement="bottom-end" :width="240" :label="t('shell.chat.subActions')" />
  </div>
</template>
