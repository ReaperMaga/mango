<script setup lang="ts">
import type { SchemeId } from '~/stores/workspace'

/**
 * Colour scheme choice as round swatches, named in their tooltip. Each swatch carries its own `data-scheme`,
 * so tokens.css paints it in that scheme whatever the current one is: the accent in the middle, the scheme's
 * ground around it. Native radios underneath, like SettingsSegmented.
 */
defineProps<{
  modelValue: SchemeId
  /** `swatch`: a plugin scheme's own colour for the middle; `hint`: who adds it (in the tooltip). */
  options: Array<{ value: SchemeId; label: string; swatch?: string; hint?: string }>
  /** id of the element that names the group */
  labelledby?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: SchemeId] }>()
const name = useId()
</script>

<template>
  <div class="swatches" role="radiogroup" :aria-labelledby="labelledby">
    <label v-for="o in options" :key="o.value" class="swatch" :title="o.hint ? `${o.label} · ${o.hint}` : o.label">
      <input
        class="swatch__input"
        type="radio"
        :name="name"
        :value="o.value"
        :checked="modelValue === o.value"
        :aria-label="o.label"
        @change="emit('update:modelValue', o.value)"
      >
      <span class="swatch__face" :data-scheme="o.value" aria-hidden="true">
        <span class="swatch__accent" :style="o.swatch ? { background: o.swatch } : undefined" />
      </span>
    </label>
  </div>
</template>

<style scoped>
.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  max-width: 100%;
}
.swatch { position: relative; display: flex; padding: 3px; }
/* The real radio covers the swatch: clicks and focus land on it directly. */
.swatch__input {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
/* The scheme's ground as a ring, its accent in the middle. */
.swatch__face {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--paint-app);
  box-shadow: inset 0 0 0 1px var(--line);
}
.swatch__accent { width: 12px; height: 12px; border-radius: 50%; background: var(--paint-accent); }

/* The ring sits outside the swatch, in the page's colours (not the swatch's scheme). */
.swatch::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1.5px transparent;
  pointer-events: none;
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.swatch:hover::after { box-shadow: inset 0 0 0 1.5px var(--line-strong); }
.swatch:has(.swatch__input:checked)::after { box-shadow: inset 0 0 0 1.5px var(--fg); }
.swatch:has(.swatch__input:focus-visible)::after { box-shadow: inset 0 0 0 2px var(--focus-ring); }
</style>
