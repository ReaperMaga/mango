<script setup lang="ts">
import type { SchemeId } from '~/stores/workspace'

/**
 * Colour scheme choice as small named previews, in groups (tinted, gradient, bold, plugins'). Each preview
 * carries its own `data-scheme`, so tokens.css paints it in that scheme, in the current theme, whatever the
 * current scheme is: the window ground, a rail, an island with two lines of text and an accent button, all
 * through the `--paint-*` tokens so a gradient scheme shows its gradients. The ring around the chosen one is
 * outside the painted part, in the page's own colours. One native radio group underneath, across the groups,
 * like SettingsLayoutPicker.
 */
export interface SchemeOption {
  value: SchemeId
  label: string
  /** a plugin scheme's own colour for the accent button */
  swatch?: string
  /** who adds it (in the tooltip) */
  hint?: string
}

defineProps<{
  modelValue: SchemeId
  groups: Array<{ id: string; label: string; options: SchemeOption[] }>
  /** id of the element that names the whole group */
  labelledby?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: SchemeId] }>()
const name = useId()
</script>

<template>
  <div class="schemes" role="radiogroup" :aria-labelledby="labelledby">
    <div
      v-for="g in groups"
      v-show="g.options.length"
      :key="g.id"
      class="schemes__group"
      role="group"
      :aria-labelledby="`${name}-${g.id}`"
    >
      <div :id="`${name}-${g.id}`" class="schemes__title">{{ g.label }}</div>
      <div class="schemes__grid">
        <label
          v-for="o in g.options"
          :key="o.value"
          class="scheme"
          :class="{ 'is-on': modelValue === o.value }"
          :title="o.hint ? `${o.label} · ${o.hint}` : o.label"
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
            <span class="pv" :data-scheme="o.value">
              <span class="pv__rail" />
              <span class="pv__island">
                <span class="pv__line" />
                <span class="pv__line pv__line--short" />
                <span class="pv__button" :style="o.swatch ? { background: o.swatch } : undefined" />
              </span>
            </span>
          </span>
          <span class="scheme__cap">{{ o.label }}</span>
        </label>
      </div>
    </div>
  </div>
</template>

<style scoped>
.schemes {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  width: 100%;
  container-type: inline-size;
}
.schemes__group { display: flex; flex-direction: column; gap: var(--space-2); }
.schemes__title { font-size: var(--text-xs); color: var(--fg-subtle); }
.schemes__grid {
  /* A group's nine in one line when there is room, else rows of five or three: never one left over alone. */
  display: grid;
  grid-template-columns: repeat(9, minmax(0, 1fr));
  gap: var(--space-3) var(--space-2);
}
@container (max-width: 603px) { .schemes__grid { grid-template-columns: repeat(5, minmax(0, 1fr)); } }
@container (max-width: 331px) { .schemes__grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }

.scheme {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
/* The real radio covers the tile: clicks and focus land on it directly. */
.scheme__input {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
/* The frame and its ring are in the page's colours; only .pv inside is painted in the tile's scheme. */
.scheme__pic {
  display: block;
  height: 46px;
  border-radius: var(--radius-md);
  overflow: hidden;
  box-shadow: 0 0 0 1px var(--line);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.scheme:hover .scheme__pic { box-shadow: 0 0 0 1px var(--line-strong); }
.scheme.is-on .scheme__pic { outline: 2px solid var(--accent); outline-offset: 2px; }
.scheme:has(.scheme__input:focus-visible) .scheme__pic { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.scheme__cap {
  /* A long name may use half the gap on each side before it is cut. */
  margin-inline: calc(var(--space-2) / -2);
  font-size: var(--text-xs);
  line-height: 1.2;
  color: var(--fg-subtle);
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.scheme.is-on .scheme__cap { color: var(--fg); font-weight: 560; }

/* ---- the preview: window ground, a rail, an island with text and an accent button ---- */
.pv {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  background: var(--paint-ground);
}
.pv__rail {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 18%;
  background: var(--paint-app);
}
.pv__island {
  position: absolute;
  left: calc(18% + 4px);
  top: 5px;
  right: 5px;
  bottom: 5px;
  border-radius: var(--radius-xs);
  background: var(--paint-island);
  box-shadow: var(--island-edge);
}
.pv__line {
  position: absolute;
  left: 6px;
  top: 6px;
  width: 58%;
  height: 3px;
  border-radius: var(--radius-xs);
  background: var(--fg-faint);
  opacity: 0.55;
}
.pv__line--short { top: 12px; width: 36%; opacity: 0.35; }
.pv__button {
  position: absolute;
  right: 5px;
  bottom: 5px;
  width: 42%;
  height: 9px;
  border-radius: var(--radius-xs);
  background: var(--paint-accent);
}
</style>
