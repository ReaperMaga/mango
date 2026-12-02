<script setup lang="ts">
import type { Layout } from '~/stores/workspace'

/**
 * Settings > Appearance > Layout: islands or classic, each a card with a small drawing of the window.
 * Native radios underneath (one covers each card), so arrow keys, Space and screen readers work as
 * for any radio group; Enter picks too, as on a button. The drawings are boxes in the theme's own
 * colours, so they follow the theme and the colour scheme.
 */
defineProps<{ modelValue: Layout; labelledby?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: Layout] }>()
const { t } = useI18n()
const name = useId()

const options = computed<Array<{ value: Layout; label: string; hint: string }>>(() => [
  { value: 'islands', label: t('appearance.layout.islands'), hint: t('appearance.layout.islandsHint') },
  { value: 'classic', label: t('appearance.layout.classic'), hint: t('appearance.layout.classicHint') },
])
</script>

<template>
  <div class="lay" role="radiogroup" :aria-labelledby="labelledby">
    <label
      v-for="o in options"
      :key="o.value"
      class="lay__opt"
      :class="{ 'is-on': modelValue === o.value }"
    >
      <input
        class="lay__input"
        type="radio"
        :name="name"
        :value="o.value"
        :checked="modelValue === o.value"
        @change="emit('update:modelValue', o.value)"
        @keydown.enter.prevent="emit('update:modelValue', o.value)"
      >
      <span class="mini" :class="`mini--${o.value}`" aria-hidden="true">
        <span class="mini__b mini__side" />
        <span class="mini__b mini__main" />
        <span class="mini__b mini__tool" />
        <span class="mini__b mini__panel" />
      </span>
      <span class="lay__cap">
        <span class="lay__radio" aria-hidden="true" />
        <span class="lay__name">{{ o.label }}</span>
        <span class="lay__hint">{{ o.hint }}</span>
      </span>
    </label>
  </div>
</template>

<style scoped>
.lay {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}
.lay__opt {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-2);
  border-radius: var(--radius-md);
  background: var(--bg-panel);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.lay__opt:hover { box-shadow: inset 0 0 0 1px var(--line-strong); }
.lay__opt.is-on { box-shadow: inset 0 0 0 1.5px var(--accent); }
.lay__opt:has(.lay__input:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
/* The real radio covers the card: clicks and focus land on it directly. */
.lay__input {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.lay__cap {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  min-width: 0;
  padding: 0 var(--space-1) var(--space-1);
}
.lay__radio {
  flex: none;
  align-self: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1.5px var(--line-strong);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.lay__opt.is-on .lay__radio { box-shadow: inset 0 0 0 4px var(--accent); }
.lay__name { flex: none; font-size: var(--text-sm); font-weight: 600; color: var(--fg); }
.lay__hint {
  min-width: 0;
  overflow: hidden;
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ---- the drawings: the titlebar band on top, then sidebar, chat, tool window and the panel under them ---- */
.mini {
  position: relative;
  aspect-ratio: 2 / 1;
  border-radius: var(--radius-sm);
  overflow: hidden;
}
.mini__b { position: absolute; }

/* Islands: rounded boxes with space between them on the darker ground; the chat has the focus hairline. */
.mini--islands { background: var(--bg-ground); }
.mini--islands .mini__b {
  background: var(--bg-island);
  border-radius: var(--radius-xs);
  box-shadow: var(--island-edge);
}
.mini--islands .mini__side { left: 2%; top: 10%; width: 20%; bottom: 3%; }
.mini--islands .mini__main { left: 23.5%; top: 10%; right: 27%; bottom: 31%; box-shadow: inset 0 0 0 1px var(--accent-line); }
.mini--islands .mini__tool { left: 74.5%; top: 10%; right: 7%; bottom: 31%; }
.mini--islands .mini__panel { left: 23.5%; right: 7%; top: 70.5%; bottom: 3%; }

/* Classic: the same parts edge to edge, a hairline between them. */
.mini--classic { background: var(--bg-app); }
.mini--classic .mini__b {
  background: var(--bg-canvas);
  box-shadow: 0 0 0 1px var(--line);
}
.mini--classic .mini__side { left: 0; top: 8%; width: 22%; bottom: 0; background: var(--bg-app); }
.mini--classic .mini__main { left: 22%; top: 8%; right: 26%; bottom: 30%; }
.mini--classic .mini__tool { left: 74%; top: 8%; right: 6%; bottom: 30%; }
.mini--classic .mini__panel { left: 22%; right: 6%; top: 70%; bottom: 0; }
</style>
