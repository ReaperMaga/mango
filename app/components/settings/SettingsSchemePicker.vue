<script setup lang="ts">
import type { SchemeId } from '~/stores/workspace'

/**
 * The colour schemes as small swatches: each is painted in its own scheme (its own `data-scheme`, so tokens.css gives
 * it that scheme's ground and accent in the current theme). One native radio group. `peek` names the swatch under the
 * pointer or the keyboard, for the row's end.
 */
export interface SchemeOption {
  value: SchemeId
  label: string
  /** a plugin scheme's own colour for the dot */
  swatch?: string
  /** who adds it (in the tooltip) */
  hint?: string
}

defineProps<{
  modelValue: SchemeId
  options: SchemeOption[]
  /** id of the element that names the whole group */
  labelledby?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: SchemeId]; peek: [label: string | null] }>()
const name = useId()
</script>

<template>
  <div class="schemes" role="radiogroup" :aria-labelledby="labelledby" @pointerleave="emit('peek', null)">
    <label
      v-for="o in options"
      :key="o.value"
      class="scheme"
      :class="{ 'is-on': modelValue === o.value }"
      :title="o.hint ? `${o.label} · ${o.hint}` : o.label"
      @pointerenter="emit('peek', o.label)"
    >
      <input
        class="scheme__input"
        type="radio"
        :name="name"
        :value="o.value"
        :checked="modelValue === o.value"
        :aria-label="o.label"
        @change="emit('update:modelValue', o.value)"
        @keydown.enter.prevent="emit('update:modelValue', o.value)"
      >
      <span class="scheme__pic" :data-scheme="o.value" aria-hidden="true"><i :style="o.swatch ? { background: o.swatch } : undefined" /></span>
    </label>
  </div>
</template>

<style scoped>
.schemes { display: flex; flex-wrap: wrap; gap: 8px; padding-bottom: 4px; }
.scheme { position: relative; width: 40px; height: 28px; }
/* The real radio covers the swatch: clicks and focus land on it directly. */
.scheme__input { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.scheme__pic { display: grid; place-items: center; height: 100%; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--paint-sheet); }
.scheme__pic i { width: 12px; height: 12px; border-radius: 50%; background: var(--paint-accent); }
.scheme:hover .scheme__pic { border-color: var(--line-strong); }
/* The ring is drawn on the label, so it is in the page's accent and not the swatch's. */
.scheme.is-on, .scheme:has(.scheme__input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: var(--radius-sm); }
.scheme:has(.scheme__input:focus-visible) { outline-color: var(--focus-ring); }
</style>
