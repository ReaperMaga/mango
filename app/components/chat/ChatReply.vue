<script setup lang="ts">
import { Reply, X } from 'lucide-vue-next'
import type { Message } from '~/types/chat'
import { replyPreview } from '~/utils/replies'

defineProps<{ source: Message; draft?: boolean }>()
defineEmits<{ jump: [id: string]; cancel: [] }>()
const { t } = useI18n()
</script>

<template>
  <div class="reply">
    <button type="button" class="reply__jump" :title="t('chat.message.jumpToOriginal')" @click="$emit('jump', source.id)">
      <Reply aria-hidden="true" />
      <span class="reply__author">{{ source.role === 'user' ? t('chat.message.you') : t('chat.message.agent') }}</span>
      <span class="reply__text">{{ replyPreview(source) }}</span>
    </button>
    <UiIconButton v-if="draft" size="sm" :label="t('chat.message.cancelReply')" shortcut="Esc" @click="$emit('cancel')">
      <X />
    </UiIconButton>
  </div>
</template>

<style scoped>
.reply {
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  gap: var(--space-1);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  padding: var(--space-1);
}
.reply__jump {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  gap: var(--space-2);
  padding: 0 var(--space-1);
  min-height: 22px;
  font-size: var(--text-xs);
  color: var(--fg-muted);
  border-radius: var(--radius-xs);
}
.reply__jump:hover { background: var(--bg-hover); color: var(--fg); }
.reply__jump:active { background: var(--bg-active); }
.reply__jump:focus-visible { outline: 2px solid var(--focus-ring); }
.reply__jump svg { flex: none; width: 14px; height: 14px; color: var(--accent-ink); }
.reply__author { flex: none; font-weight: 560; color: var(--accent-ink); }
.reply__text { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
</style>
