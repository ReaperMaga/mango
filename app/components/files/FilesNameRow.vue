<script setup lang="ts">
import { File } from 'lucide-vue-next'
import UiFolderIcon from '~/components/ui/UiFolderIcon.vue'
import { fileLook } from '~/plugin-host/fileHooks'
import { pathIn, stemEnd } from '~/utils/fileOps'

/**
 * A name being typed in the Files tree, for a new entry or a rename. Enter or leaving the field
 * takes the name, Escape leaves it as it was. An error shows under it and the field stays.
 */
const props = defineProps<{
  /** The name to start from; empty for a new entry. */
  initial: string
  isDir: boolean
  /** The project and the folder the name is in. */
  project: string
  dir: string
  depth: number
  /** The folders that share the row before the name (compact folders), with their trailing slash. */
  prefix: string
  label: string
  error: string | null
  busy: boolean
}>()
const emit = defineEmits<{
  commit: [name: string, left: boolean]
  cancel: [left: boolean]
  edit: []
}>()

const value = ref(props.initial)
const field = ref<{ el: HTMLInputElement | null } | null>(null)
const input = computed(() => field.value?.el ?? null)
const errorId = useId()

const icon = computed(() => {
  const name = value.value
  if (!name) return props.isDir ? UiFolderIcon : File
  const look = fileLook({ projectPath: props.project, path: pathIn(props.dir, name), name, isDir: props.isDir, open: false })
  return look.icon ?? UiFolderIcon
})

onMounted(() => nextTick(() => {
  const el = input.value
  if (!el) return
  el.focus({ preventScroll: true })
  el.setSelectionRange(0, stemEnd(props.initial, props.isDir))
  el.scrollIntoView({ block: 'nearest' })
}))
watch(() => props.error, (error) => {
  if (error) nextTick(() => input.value?.focus())
})

function take(left: boolean) {
  if (props.busy) return
  if (value.value === props.initial || (left && !value.value.trim())) {
    // An untouched field is taken as it was; an empty one from Enter still says what is missing.
    if (left || props.initial) return emit('cancel', left)
  }
  emit('commit', value.value.trim(), left)
}

function onKey(e: KeyboardEvent) {
  // The tree's keys (arrows, Space, Delete, F2) are the field's own while typing.
  e.stopPropagation()
  if (e.isComposing) return
  if (e.key === 'Enter') {
    e.preventDefault()
    take(false)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    if (!props.busy) emit('cancel', false)
  }
}

function onBlur() {
  // Switching windows is not leaving the field, and neither is the row going away.
  if (!document.hasFocus() || !input.value?.isConnected) return
  take(true)
}
</script>

<template>
  <div class="fnr" :style="{ '--d': depth }" role="none" @click.stop @contextmenu.stop>
    <UiInput
      ref="field"
      v-model="value"
      row
      :invalid="!!error"
      :aria-label="label"
      :aria-describedby="error ? errorId : undefined"
      :aria-busy="busy || undefined"
      :readonly="busy"
      autocapitalize="off"
      @input="emit('edit')"
      @keydown="onKey"
      @blur="onBlur"
    >
      <template #lead><component :is="icon" aria-hidden="true" /><span v-if="prefix" class="m-cut fnr__prefix">{{ prefix }}</span></template>
    </UiInput>
    <p v-if="error" :id="errorId" class="fnr__error" role="alert">{{ error }}</p>
    <slot />
  </div>
</template>

<style scoped>
/* The box starts where a row at this depth does, so the icon and the text stay where they were. */
.fnr { position: relative; padding-left: calc(var(--d) * 16px); }
.fnr__prefix { flex: 0 1 auto; margin-right: -8px; }
.fnr__error { margin: 0; padding: 4px 8px 4px 32px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--ripe-error-fg); overflow-wrap: anywhere; }
</style>
