<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { strings } from '../strings.ts'
import { useHost } from '../ui/host.ts'

/** A name typed where it stands. Enter and leaving keep it, Escape does not (null). */
const props = defineProps<{ name: string }>()
const emit = defineEmits<{ done: [name: string | null] }>()
const { Input } = useHost().components
const text = ref(props.name)
const field = ref<{ el: HTMLInputElement | null } | null>(null)
let over = false
function done(name: string | null) {
  if (over) return
  over = true
  emit('done', name?.trim() ? name.trim() : null)
}
function onKey(e: KeyboardEvent) {
  e.stopPropagation()
  if (e.isComposing) return
  if (e.key === 'Enter') done(text.value)
  else if (e.key === 'Escape') done(null)
  else return
  e.preventDefault()
}
onMounted(() => {
  const input = field.value?.el
  if (!input) return
  input.focus({ preventScroll: true })
  // The extension stays unless one means to change it.
  const dot = props.name.lastIndexOf('.')
  input.setSelectionRange(0, dot > 0 ? dot : props.name.length)
})
</script>

<template>
  <component :is="Input" ref="field" v-model="text" row class="ab-naming" :aria-label="strings.newName" data-own-escape @keydown="onKey" @blur="done(text)" @dblclick.stop />
</template>

<style scoped>
/* As high as the line it stands for, so nothing moves: its text stays where the name was. */
.ab-naming { height: 24px; width: auto; margin: -2px -8px; border-radius: var(--radius-xs); }
</style>
