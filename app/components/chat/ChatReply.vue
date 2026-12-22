<script setup lang="ts">
import { Reply, X } from 'lucide-vue-next'
import type { Message } from '~/types/chat'
import { replyPreview } from '~/utils/replies'

/** What a message answers: a line in the composer's box while it is written (`draft`), then a quiet one over the message. */
defineProps<{ source: Message; draft?: boolean }>()
defineEmits<{ jump: [id: string]; cancel: [] }>()
const { t } = useI18n()
</script>

<template>
  <div :class="draft ? 'm-comp__s' : 'reply'">
    <button type="button" class="reply__jump" :class="{ 'm-small': !draft }" :title="t('chat.message.jumpToOriginal')" @click="$emit('jump', source.id)">
      <Reply aria-hidden="true" />
      <span>{{ source.role === 'user' ? t('chat.message.you') : t('chat.message.agent') }}</span>
      <span class="m-cut m-quiet">{{ replyPreview(source) }}</span>
    </button>
    <UiIconButton v-if="draft" :label="t('chat.message.cancelReply')" shortcut="Esc" @click="$emit('cancel')"><X /></UiIconButton>
  </div>
</template>

<style scoped>
.reply { margin-bottom: 4px; }
.reply__jump { display: flex; align-items: center; gap: 8px; min-width: 0; max-width: 100%; color: var(--fg-muted); text-align: left; border-radius: var(--radius-xs); }
.m-comp__s .reply__jump { flex: 1; }
.reply__jump > :not(.m-cut) { flex: none; }
.reply__jump svg { width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.reply__jump:hover, .reply__jump:hover .m-quiet { color: var(--fg); }
</style>
