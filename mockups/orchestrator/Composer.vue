<script setup>
import { computed } from 'vue'
import { ArrowUp } from 'lucide-vue-next'
import { run, byId, recipient } from './run.js'

const props = defineProps({ id: Number })
const emit = defineEmits(['submit'])
const hint = computed(() => {
  if (!props.id) return 'Message the planner about this run…'
  if (props.id === 5 && !run.answer) return 'Or type an answer…'
  return recipient(byId(props.id)) === 'Planner' ? 'Tell the planner about this slice…' : 'Message the builder…'
})
function submit() {
  const value = run.drafts[props.id]?.trim()
  if (value) emit('submit', value)
}
function key(event) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    submit()
  }
}
</script>

<template>
  <UiTextarea v-model="run.drafts[id]" :rows="1" :grow="4" :placeholder="hint" :aria-label="hint" class="composer" @keydown="key">
    <template #trail>
      <UiButton variant="primary" size="sm" :disabled="!run.drafts[id]?.trim()" title="Send (Enter)" aria-label="Send message" @click="submit"><ArrowUp /></UiButton>
    </template>
  </UiTextarea>
</template>

<style scoped>
.composer { padding: 9px 9px 9px 15px; border-radius: var(--radius-lg); gap: var(--space-2); align-items: flex-end; }
.composer :deep(textarea) { margin: 4px 0; min-height: var(--lh-sm); }
.composer .btn { width: var(--h-row); padding: 0; }
</style>
