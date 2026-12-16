<script setup lang="ts" generic="T extends string">
import { useSettingsMatch } from '~/composables/settingsSearch'

/**
 * Picture tiles inside a SettingsGroup (Appearance's theme and layout): each choice a small drawing of the
 * window with its name under it, an accent ring around the chosen one. Native radios underneath (one covers
 * each tile), so arrow keys, Space and screen readers work as for any radio group; Enter picks too.
 *
 * A drawing is `look` (islands or classic) in `theme`: none is the current theme, `system` is dark and light
 * side by side. The current theme is drawn with its own tokens, so it follows the colour scheme. The other
 * one is drawn from the same scheme hues with the lightness steps tokens.css gives that theme (a theme can't
 * be set on one element: tokens.css reads it from the root).
 */
const props = defineProps<{
  modelValue: T
  options: Array<{ value: T; label: string; look: 'islands' | 'classic'; theme?: 'dark' | 'light' | 'system' }>
  labelledby?: string
  label?: string
  /** Extra words a settings search finds the tiles by. */
  keywords?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
const name = useId()
const { shown } = useSettingsMatch(() => [props.label, props.keywords, ...props.options.map(o => o.label)])

/** The drawings in a tile: two halves for `system`. */
const layers = (theme: 'dark' | 'light' | 'system' | undefined) => (theme === 'system' ? ['dark', 'light'] as const : [theme])
</script>

<template>
  <div v-show="shown" class="tiles" role="radiogroup" :aria-labelledby="labelledby" :aria-label="label" :style="{ '--n': options.length }">
    <label v-for="o in options" :key="o.value" class="tile" :class="{ 'is-on': modelValue === o.value }">
      <input
        class="tile__input"
        type="radio"
        :name="name"
        :value="o.value"
        :checked="modelValue === o.value"
        @change="emit('update:modelValue', o.value)"
        @keydown.enter.prevent="emit('update:modelValue', o.value)"
      >
      <span class="tile__pic" aria-hidden="true">
        <span
          v-for="(th, i) in layers(o.theme)"
          :key="i"
          class="mini"
          :class="[`mini--${o.look}`, th && `mini--${th}`, { 'mini--right': i === 1 }]"
        >
          <span class="mini__b mini__side" />
          <span class="mini__b mini__main" />
          <span class="mini__b mini__tool" />
          <span class="mini__b mini__panel" />
        </span>
      </span>
      <span class="tile__cap">{{ o.label }}</span>
    </label>
  </div>
</template>

<style scoped>
.tiles {
  display: grid;
  grid-template-columns: repeat(var(--n), minmax(0, 1fr));
  gap: var(--space-3);
  padding: var(--space-4);
}
.tile {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}
/* The real radio covers the tile: clicks and focus land on it directly. */
.tile__input {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.tile__pic {
  position: relative;
  height: 76px;
  border-radius: var(--radius-md);
  overflow: hidden;
  box-shadow: 0 0 0 1px var(--line);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.tile:hover .tile__pic { box-shadow: 0 0 0 1px var(--line-strong); }
.tile.is-on .tile__pic { box-shadow: 0 0 0 2px var(--accent); }
.tile:has(.tile__input:focus-visible) .tile__pic { outline: 2px solid var(--focus-ring); outline-offset: 3px; }
.tile__cap {
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  text-align: center;
  overflow-wrap: anywhere;
}
.tile.is-on .tile__cap { color: var(--fg); font-weight: 560; }

/* ---- the drawings: sidebar, chat, tool window and the panel under them ---- */
.mini {
  /* The current theme: its own tokens. */
  --pv-app: var(--paint-app);
  --pv-ground: var(--paint-ground);
  --pv-island: var(--paint-island);
  --pv-line: var(--line);
  --pv-edge: var(--island-edge);
  position: absolute;
  inset: 0;
}
/* The other theme: the scheme's hues at that theme's lightness steps (tokens.css, Dark and Light). */
:root[data-theme='light'] .mini--dark {
  --pv-app: oklch(0.165 calc(0.010 * var(--ground-tint)) var(--hue-ground));
  --pv-ground: color-mix(in oklab, var(--pv-app) 80%, black);
  --pv-island: oklch(0.195 calc(0.010 * var(--ground-tint)) var(--hue-ground));
  --pv-line: oklch(0.30 calc(0.012 * var(--ground-tint)) var(--hue-ground));
  --pv-edge: none;
}
:root:not([data-theme='light']) .mini--light {
  --pv-app: oklch(0.955 calc(0.007 * var(--ground-tint)) var(--hue-ink));
  --pv-ground: color-mix(in oklab, var(--pv-app) 96%, black);
  --pv-island: oklch(0.985 calc(0.004 * var(--ground-tint)) var(--hue-ink));
  --pv-line: oklch(0.88 calc(0.008 * var(--ground-tint)) var(--hue-ink));
  --pv-edge: 0 0 0 1px oklch(0.92 calc(0.006 * var(--ground-tint)) var(--hue-ink));
}
/* System: dark on the left, light on the right. */
.mini--right { clip-path: inset(0 0 0 50%); }
.mini__b { position: absolute; }

/* Islands: rounded boxes with space between them on the darker ground; the chat has the focus hairline. */
.mini--islands { background: var(--pv-ground); }
.mini--islands .mini__b {
  background: var(--pv-island);
  border-radius: var(--radius-xs);
  box-shadow: var(--pv-edge);
}
.mini--islands .mini__side { left: 3%; top: 12%; width: 20%; bottom: 8%; }
.mini--islands .mini__main { left: 25%; top: 12%; right: 26%; bottom: 36%; box-shadow: inset 0 0 0 1px var(--accent-line); }
.mini--islands .mini__tool { left: 76%; top: 12%; right: 3%; bottom: 36%; }
.mini--islands .mini__panel { left: 25%; right: 3%; top: 67%; bottom: 8%; }

/* Classic: the same parts edge to edge, a hairline between them. */
.mini--classic { background: var(--pv-app); }
.mini--classic .mini__b {
  background: var(--pv-island);
  box-shadow: 0 0 0 1px var(--pv-line);
}
.mini--classic .mini__side { left: 0; top: 10%; width: 22%; bottom: 0; background: var(--pv-app); }
.mini--classic .mini__main { left: 22%; top: 10%; right: 24%; bottom: 32%; }
.mini--classic .mini__tool { left: 76%; top: 10%; right: 0; bottom: 32%; }
.mini--classic .mini__panel { left: 22%; right: 0; top: 68%; bottom: 0; }
</style>
