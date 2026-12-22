<script setup lang="ts">
import type { Thread } from '~/types/chat'
import { formatTokens } from '~/agents/context'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { breakToAsk } from '~/utils/idleCompaction'
import { longAgo, useNow } from '~/utils/time'

/**
 * A large Claude Code chat after a break: its next message has the whole conversation read again. Says so
 * in the composer's box and offers to compact it first; writing on as usual ignores the offer.
 */
const props = defineProps<{
  thread: Thread
  /** Something is written in the composer: it goes out once the chat is compacted. */
  written: boolean
}>()
const emit = defineEmits<{ compact: [] }>()

const { t } = useI18n()
const threads = useThreads()
const ws = useWorkspace()
const now = useNow()
// Another chat in the pane counts from now, not from the last tick.
watch(() => props.thread.id, () => { now.value = Date.now() })
const pause = computed(() => breakToAsk(props.thread, ws.idleCompaction, now.value, ws.idleTokensFor(props.thread.projectPath)))
</script>

<template>
  <div v-if="pause" class="m-comp__s brk" role="note">
    <p class="m-second">
      {{ t('chat.break.text', { ago: longAgo(pause.since, now), tokens: formatTokens(pause.tokens) }) }}
      <span class="m-quiet">{{ t('chat.break.more') }}</span>
    </p>
    <span class="m-acts">
      <UiButton variant="ghost" @click="threads.keepContext(thread.id)">{{ t('chat.break.never') }}</UiButton>
      <UiButton @click="emit('compact')">{{ written ? t('chat.break.compactSend') : t('chat.break.compact') }}</UiButton>
    </span>
  </div>
</template>

<style scoped>
.brk { flex-wrap: wrap; justify-content: flex-end; }
.brk p { flex: 1 1 320px; margin: 0; padding: 6px 0; text-wrap: pretty; }
</style>
