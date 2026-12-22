<script setup lang="ts">
import type { SchemeId } from '~/stores/workspace'

/**
 * The colour schemes as small windows with their names, in groups: solid, gradient, plugins'. Each is painted in its own
 * scheme (its own `data-scheme`, so tokens.css gives it that scheme's colours in the current theme): the window, the sheet
 * on it, a line of text and an accent button. A gradient scheme's wash is drawn stronger than the window has it, so
 * that it shows at this size. One native radio group across the groups.
 */
export interface SchemeOption {
  value: SchemeId
  label: string
  /** a plugin scheme's own colour for the accent button */
  swatch?: string
  /** who adds it (in the tooltip) */
  hint?: string
}
export interface SchemeGroup {
  id: string
  label: string
  options: SchemeOption[]
  gradient?: boolean
}

defineProps<{
  modelValue: SchemeId
  groups: SchemeGroup[]
  /** id of the element that names the whole group */
  labelledby?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: SchemeId] }>()
const name = useId()
</script>

<template>
  <div class="schemes" role="radiogroup" :aria-labelledby="labelledby">
    <div v-for="g in groups" :key="g.id" role="group" :aria-labelledby="`${name}-${g.id}`">
      <div :id="`${name}-${g.id}`" class="schemes__h">{{ g.label }}</div>
      <div class="schemes__grid">
        <label
          v-for="o in g.options"
          :key="o.value"
          class="scheme"
          :class="{ 'is-on': modelValue === o.value }"
          :title="o.hint ? `${o.label} · ${o.hint}` : undefined"
        >
          <input
            class="scheme__input"
            type="radio"
            :name="name"
            :value="o.value"
            :checked="modelValue === o.value"
            @change="emit('update:modelValue', o.value)"
            @keydown.enter.prevent="emit('update:modelValue', o.value)"
          >
          <span class="scheme__pic" aria-hidden="true">
            <span class="pv" :class="{ 'pv--wash': g.gradient }" :data-scheme="o.value">
              <span class="pv__sheet">
                <span class="pv__line" />
                <span class="pv__accent" :style="o.swatch ? { background: o.swatch } : undefined" />
              </span>
            </span>
          </span>
          <span class="scheme__name">{{ o.label }}</span>
        </label>
      </div>
    </div>
  </div>
</template>

<style scoped>
.schemes { display: flex; flex-direction: column; gap: 16px; width: 100%; padding: 8px 0 4px; container-type: inline-size; }
.schemes__h { margin-bottom: 8px; font-size: var(--text-sm); color: var(--fg-muted); }
/* The nine gradients in one line when there is room, else five to a line. */
.schemes__grid { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); gap: 12px 8px; }
@container (max-width: 640px) { .schemes__grid { grid-template-columns: repeat(5, minmax(0, 1fr)); } }

.scheme { position: relative; display: block; min-width: 0; }
/* The real radio covers the swatch and its name: clicks and focus land on it directly. */
.scheme__input { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
/* The frame and the ring are in the page's colours; only .pv inside is painted in the swatch's scheme. */
.scheme__pic { display: block; height: 48px; overflow: hidden; border: 1px solid var(--line); border-radius: var(--radius-sm); }
.scheme:hover .scheme__pic { border-color: var(--line-strong); }
.scheme.is-on .scheme__pic { outline: 2px solid var(--accent); outline-offset: 2px; }
.scheme:has(.scheme__input:focus-visible) .scheme__pic { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.scheme__name { display: block; margin-top: 6px; overflow: hidden; font-size: var(--text-xs); color: var(--fg-muted); line-height: 1.35; text-overflow: ellipsis; }
.scheme:hover .scheme__name { color: var(--fg); }
.scheme.is-on .scheme__name { color: var(--fg); font-weight: var(--strong); }

.pv { position: relative; display: block; height: 100%; background: var(--paint-app); }
.pv__sheet { position: absolute; inset: 6px 0 0 25%; border: solid var(--line); border-width: 1px 0 0 1px; border-top-left-radius: var(--radius-sm); background: var(--paint-sheet); }
.pv--wash { background: var(--swatch-app); }
.pv--wash .pv__sheet { background: var(--swatch-sheet); }
.pv__line { position: absolute; top: 8px; left: 8px; width: 45%; height: 3px; border-radius: var(--radius-xs); background: var(--fg-muted); }
.pv__accent { position: absolute; right: 6px; bottom: 6px; width: 20px; height: 10px; border-radius: var(--radius-xs); background: var(--paint-accent); }
</style>
