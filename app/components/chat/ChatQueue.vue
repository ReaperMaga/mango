<script setup lang="ts">
import { Clock, X } from 'lucide-vue-next'
import type { Thread } from '~/types/chat'
import { useThreads } from '~/stores/threads'
import { isCommand } from '~/utils/replies'
import { formatLocale } from '~/i18n'

/** The messages waiting for their turn, in the composer's box. One can go into the running turn; the rest keep their place. */
const props = defineProps<{ thread: Thread }>()
const { t } = useI18n()
const threads = useThreads()

/** A message that is already in the chat only waits for its turn: nothing to offer there. */
const waiting = computed(() => (threads.queue[props.thread.id] ?? []).filter(q => !q.shown))

const steerable = computed(() => !!threads.live[props.thread.id]?.steer)
</script>

<template>
  <ul v-if="waiting.length" class="qu" :aria-label="t('chat.queue.label')">
    <li v-for="q in waiting" :key="q.id">
      <Clock aria-hidden="true" />
      <span class="m-cut" :title="q.text">{{ q.text || t('chat.attachment') }}</span>
      <span v-if="q.attachments.length" class="qu__s m-small m-quiet">{{ t('chat.queue.attached', { n: q.attachments.length }) }}</span>
      <time v-if="q.queuedAt" class="qu__s m-small m-quiet tabular" :datetime="new Date(q.queuedAt).toISOString()" :title="t('chat.queue.written', { time: new Date(q.queuedAt).toLocaleTimeString(formatLocale()) })">{{ new Date(q.queuedAt).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' }) }}</time>
      <span class="qu__e">
        <UiButton v-if="steerable && !isCommand(q.text)" variant="ghost" size="sm" :title="t('chat.queue.toTurn')" @click="threads.steer(thread.id, q.id)">{{ t('chat.queue.steer') }}</UiButton>
        <UiIconButton :label="t('chat.queue.remove')" @click="threads.dropQueued(thread.id, q.id)"><X /></UiIconButton>
      </span>
    </li>
  </ul>
</template>

<style scoped>
.qu { margin: 0; padding: 7px 7px 7px 23px; list-style: none; border-bottom: 1px solid var(--line-soft); }
.qu li { display: flex; align-items: center; gap: 8px; min-height: var(--h-ctl); }
.qu li > svg { flex: none; width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.qu__s { flex: none; }
.qu__e { display: flex; flex: none; margin-left: auto; }
</style>
