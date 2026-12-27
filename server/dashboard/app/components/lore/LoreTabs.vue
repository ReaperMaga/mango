<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'

/** The parts of a Lore page, each with an address of its own. */
defineProps<{ label: string; tabs: { key: string; label: string; to: RouteLocationRaw }[]; now: string }>()
</script>

<template>
  <nav class="lt" :aria-label="label">
    <NuxtLink v-for="x in tabs" :key="x.key" :to="x.to" class="m-tab is-short" :class="{ 'is-on': x.key === now }" active-class="" exact-active-class="" :aria-current="x.key === now ? 'page' : undefined">{{ x.label }}</NuxtLink>
  </nav>
</template>

<style scoped>
/* The tabs' words start on the page's text edge, the boxes 8px before it. */
.lt { display: flex; gap: 2px; align-items: center; min-height: var(--h-bar); margin: -8px 0 8px; padding: 0 16px; overflow-x: auto; }
@media (max-width: 720px) { .lt { margin-top: 0; padding: 0 8px; } }
</style>
