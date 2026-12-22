<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'

/**
 * The first row of something opened in the forge window (a pull request, a release, a run, a job's log):
 * the way back to what it was opened from, its name, and its tools at the end.
 */
defineProps<{
  /** What the arrow says: "All releases", "Back to #64 (Esc)". */
  back: string
  /** The number or tag, and a name after it when one is needed. */
  label?: string
  name?: string
}>()
const emit = defineEmits<{ back: [] }>()
const button = ref<{ $el: HTMLElement } | null>(null)
defineExpose({ focus: () => button.value?.$el.focus() })
</script>

<template>
  <div class="m-tool__r lh">
    <UiIconButton ref="button" :label="back" @click="emit('back')"><ArrowLeft /></UiIconButton>
    <span class="m-grow m-cut lh__t" :title="[label, name].filter(Boolean).join(' ') || undefined"><span v-if="label" class="tabular">{{ label }}</span><template v-if="name">{{ ' ' }}<span class="m-quiet">{{ name }}</span></template></span>
    <slot />
  </div>
</template>

<style scoped>
/* The arrow's icon stands at 16, where the rows' icons do; the name at 40. */
.lh > .icon-btn:first-child { margin-left: 2px; }
.lh__t { padding: 0 8px 0 0; color: var(--fg); }
</style>
