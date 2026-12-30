<script setup lang="ts">
import { ref } from 'vue'
import { usePlanner } from '../context.ts'
import { strings as main } from '../strings.ts'
import { strings } from './strings.ts'

/** A page's title, typed over where it stands: on the page and on the draft of one. */
defineProps<{ modelValue: string; readonly?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [title: string]; enter: []; blur: [] }>()
const { Textarea } = usePlanner().mango.ui.components
const field = ref<{ focus(): void }>()
defineExpose({ focus: () => field.value?.focus() })
</script>

<template>
  <component :is="Textarea" ref="field" class="ws-title" :model-value="modelValue" :readonly="readonly" :aria-label="strings.pageTitle" :placeholder="main.untitled" :rows="1" :grow="8"
    @update:model-value="(value: string) => emit('update:modelValue', value.replace(/[\r\n]+/g, ' '))" @keydown.enter.prevent="emit('enter')" @blur="emit('blur')" />
</template>

<style scoped>
.ws-title.m-box { background: none; border: 0; padding: 0; border-radius: 0; }
.ws-title :deep(textarea) { font: var(--strong) calc(var(--text-xl) * 1.6)/var(--h-bar) var(--font-ui); letter-spacing: -0.03em; overflow-wrap: anywhere; }
@container paper (max-width: 640px) {
  .ws-title :deep(textarea) { font-size: var(--text-xl); line-height: var(--h-ctl); }
}
</style>
