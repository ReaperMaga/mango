<script setup lang="ts">
import type { Dot } from '~/slices/view'

/** What the details are about: its name with its dot, and under it how it stands (the lines in the slot). */
defineProps<{ title: string; dot?: Dot }>()
</script>

<template>
  <header class="hd" :class="{ 'is-bare': !dot }">
    <UiRipenessDot v-if="dot" :status="dot" />
    <h2 class="selectable">{{ title }}</h2>
    <div v-if="$slots.end" class="hd__e"><slot name="end" /></div>
    <slot />
  </header>
</template>

<style scoped>
.hd { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 8px; align-items: start; padding: 0 8px; }
.hd.is-bare { grid-template-columns: minmax(0, 1fr) auto; }
.hd > .ripe { margin-top: 3px; }
.hd h2 { margin: 0; font-size: var(--text-lg); line-height: var(--lh-lg); font-weight: var(--strong); overflow-wrap: anywhere; text-wrap: balance; }
.hd__e { margin: -3px -6px -3px 0; }
.hd :slotted(p) { grid-column: 2 / -1; margin: 0; overflow-wrap: anywhere; }
.hd.is-bare :slotted(p) { grid-column: 1 / -1; }
.hd :slotted(p:not(.is-fail, .is-wait)) { color: var(--fg-muted); }
</style>
