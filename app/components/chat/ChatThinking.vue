<script setup lang="ts">
import { Brain, ChevronRight } from 'lucide-vue-next'

/**
 * A thought, as a step row: "Thought for 21s", its text shown only once the person opens it. While it
 * streams it is not a row: the status line over the composer says "Thinking" (ChatWorking).
 */
const props = defineProps<{ text: string; seconds: number }>()
const { t } = useI18n()
const open = ref(false)
</script>

<template>
  <div class="th" :class="{ 'is-open': open, 'has-text': !!props.text }">
    <button type="button" class="th__head" :aria-expanded="props.text ? open : undefined" :disabled="!props.text" @click="open = !open">
      <span class="th__icon" aria-hidden="true"><Brain /></span>
      <span class="th__label">{{ t('chat.thinking.done', { n: props.seconds }) }}</span>
      <span class="th__fill" />
      <ChevronRight v-if="props.text" class="th__caret" aria-hidden="true" />
    </button>
    <UiReveal>
      <p v-if="props.text && open" class="th__body selectable">{{ props.text }}</p>
    </UiReveal>
  </div>
</template>

<style scoped>
.th { font-size: var(--text-sm); color: var(--fg-subtle); }
.th__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: calc(100% + var(--space-4));
  min-height: 28px;
  padding: 0 var(--space-2);
  margin: 0 calc(var(--space-2) * -1);
  border-radius: var(--radius-sm);
  text-align: left;
  color: var(--fg-subtle);
}
.th__head:hover:not(:disabled) { background: var(--bg-hover); }
.th__head:disabled { cursor: default; }
.th__head:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.th__icon { width: 16px; height: 16px; display: grid; place-items: center; flex: none; }
.th__icon svg { width: 14px; height: 14px; stroke-width: 1.75; }
.th__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; color: var(--fg-muted); }
.th__fill { flex: 1; }
.th__caret { width: 13px; height: 13px; flex: none; color: var(--fg-faint); transition: transform var(--dur-fast) var(--ease-out); }
.th.is-open .th__caret { transform: rotate(90deg); }
.th__body {
  margin: 2px 0 4px 7px;
  padding-left: var(--space-4);
  border-left: 1px solid var(--line);
  line-height: var(--leading-chat);
  color: var(--fg-subtle);
  max-width: 68ch;
}
</style>
