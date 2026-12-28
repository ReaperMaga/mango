<script setup lang="ts">
import { ref } from 'vue'
import { strings } from '../strings.ts'
import { useHost } from '../ui/host.ts'
import { keyLabel } from '../ui/keys.ts'

/** The search, always there: in the header, or in a row of its own where that is too narrow. `place`: what is searched. */
const props = defineProps<{ place: string; query: string; /** Says its key. */ hint?: boolean }>()
const emit = defineEmits<{ 'update:query': [text: string]; leave: []; 'to-files': [] }>()
const host = useHost()
const { Search } = host.components

const field = ref<{ focus(): void; select(): void } | null>(null)
function focus() {
  field.value?.focus()
  field.value?.select()
}
function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  // Escape empties the field first (the field's own doing), then goes back to the files.
  if (e.key === 'Escape' && !props.query) emit('leave')
  else if (e.key === 'ArrowDown' || e.key === 'Enter') emit('to-files')
  else return
  e.preventDefault()
  e.stopPropagation()
}
defineExpose({ focus })
</script>

<template>
  <component :is="Search" ref="field" row :label="strings.searchIn(place)" :model-value="query" aria-keyshortcuts="Control+F Meta+F" @update:model-value="(t: string) => emit('update:query', t)" @keydown="onKey">
    <template #trail><span v-if="hint && !query" class="kbd-chip" aria-hidden="true">{{ keyLabel(host, 'F') }}</span></template>
  </component>
</template>
