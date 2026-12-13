<script setup lang="ts">
/**
 * How full the chat's context window is, as a ring that fills: the composer's context button and the
 * run menu's Context row. Empty before the first reading (`pct` null); its track breathes while one is
 * being read. The level tints the fill (from 80% of where the CLI compacts, and from 95%).
 */
defineProps<{ pct: number | null; level?: 'ok' | 'high' | 'full'; pending?: boolean }>()
</script>

<template>
  <svg class="ring" :class="[level && level !== 'ok' ? `is-${level}` : '', { 'is-pending': pending }]" viewBox="0 0 16 16" aria-hidden="true">
    <circle class="ring__track" cx="8" cy="8" r="6" pathLength="100" />
    <!-- A sliver stays visible at 0%, so a reading never looks like none. -->
    <circle v-if="pct !== null" class="ring__fill" cx="8" cy="8" r="6" pathLength="100" :stroke-dasharray="`${Math.max(pct, 2)} 100`" />
  </svg>
</template>

<style scoped>
.ring { flex: none; width: 14px; height: 14px; transform: rotate(-90deg); }
.ring circle { fill: none; stroke-width: 2; }
.ring__track { stroke: var(--line-strong); }
.ring__fill { stroke: var(--fg-muted); transition: stroke-dasharray var(--dur-med) var(--ease-out), stroke var(--dur-fast) var(--ease-out); }
.ring.is-high .ring__fill { stroke: var(--ripe-running); }
.ring.is-full .ring__fill { stroke: var(--ripe-error); }
/* Asking the CLI: the empty track breathes until the reading comes. */
.ring.is-pending .ring__track { animation: ring-wait 1.2s var(--ease-in-out) infinite alternate; }
@keyframes ring-wait { from { opacity: 0.45; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .ring__fill { transition: none; }
  .ring.is-pending .ring__track { animation: none; }
}
</style>
