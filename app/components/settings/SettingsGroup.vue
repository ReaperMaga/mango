<script setup lang="ts">
import { useSettingsScope } from '~/composables/settingsSearch'

/**
 * A group on a settings page: a heading (with a quiet word after it, and actions at its right), then its rows
 * (SettingsRow, SettingsItem), each under a hairline, then an optional note. No card: the page is the surface.
 *
 * `bare`: the content is its own surface (a table, a log), so it only gets the page's edges.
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
    <h2 v-if="title || $slots.title || $slots.actions" :id="id" class="m-h2 sgroup__h">
      <slot name="title">{{ title }}</slot>
      <span v-if="aside" class="sgroup__aside">{{ aside }}</span>
      <span v-if="$slots.actions" class="m-h2__e"><slot name="actions" /></span>
    </h2>
    <div class="sgroup__rows" :class="{ 'is-bare': bare }"><slot /></div>
    <p v-if="note || $slots.note" class="sgroup__note"><slot name="note">{{ note }}</slot></p>
  </section>
</template>

<style scoped>
/* Under a page's strip; under its heading the margins meet, 32px either way. */
.sgroup__aside { color: var(--fg-subtle); font-weight: 400; }
.sgroup__rows.is-bare { padding: 0 24px; }
.sgroup__note { max-width: 60ch; margin: 8px 0 0; padding: 0 24px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); text-wrap: pretty; }
</style>
