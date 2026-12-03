<script setup lang="ts">
import { useSettingsScope } from '~/composables/settingsSearch'

/**
 * A group on a settings page: a small heading (with an optional faint aside, and actions at its right),
 * then one card holding its rows (SettingsRow, SettingsItem) divided by hairlines, then an optional note.
 *
 * `bare` drops the card, for content that is its own surface (a table, a log, a grid of cards).
 * In a settings search the group shows only when its title or one of its rows matched.
 */
const props = defineProps<{
  title?: string
  aside?: string
  note?: string
  bare?: boolean
}>()

const id = useId()
const { shown } = useSettingsScope(() => props.title)
</script>

<template>
  <section v-show="shown" class="sgroup" :aria-labelledby="title || $slots.title ? id : undefined">
    <header v-if="title || $slots.title || $slots.actions" class="sgroup__head">
      <h3 v-if="title || $slots.title" :id="id" class="sgroup__title"><slot name="title">{{ title }}</slot></h3>
      <span v-if="aside" class="sgroup__aside">{{ aside }}</span>
      <div v-if="$slots.actions" class="sgroup__actions"><slot name="actions" /></div>
    </header>
    <slot v-if="bare" />
    <div v-else class="sgroup__card"><slot /></div>
    <p v-if="note || $slots.note" class="sgroup__note"><slot name="note">{{ note }}</slot></p>
  </section>
</template>

<style scoped>
.sgroup + .sgroup { margin-top: var(--space-6); }
.sgroup__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 24px;
  margin: 0 2px var(--space-2);
}
.sgroup__title { margin: 0; font-size: var(--text-sm); font-weight: 600; color: var(--fg); }
.sgroup__aside { min-width: 0; font-size: var(--text-xs); color: var(--fg-faint); }
.sgroup__actions { margin-left: auto; margin-right: -4px; display: flex; align-items: center; gap: var(--space-1); }
.sgroup__note {
  margin: var(--space-2) 2px 0;
  max-width: 64ch;
  font-size: var(--text-xs);
  color: var(--fg-faint);
  text-wrap: pretty;
}
</style>

<style>
/* The card: rows on a raised surface, divided by hairlines. Not scoped, so the rows inside (other components) get the divider. */
.sgroup__card {
  border-radius: calc(var(--radius-md) * 1);
  background: var(--bg-panel);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
:root[data-theme='light'] .sgroup__card { background: var(--bg-canvas); box-shadow: inset 0 0 0 1px var(--line); }
.sgroup__card > :not([style*='display: none']) ~ * { box-shadow: 0 -1px 0 var(--line-soft); }
</style>
