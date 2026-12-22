<script setup lang="ts">
/** A state in one or two words, with a small dot in its colour: "Signed in", "Not installed", "Running". Never a filled badge. */
defineProps<{ tone?: 'good' | 'warn' | 'bad' | 'busy' | 'idle' }>()
</script>

<template>
  <span class="state" :class="`is-${tone ?? 'idle'}`"><slot /></span>
</template>

<style scoped>
.state { --c: var(--ripe-idle); display: inline-flex; align-items: center; gap: 8px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); white-space: nowrap; }
.state::before { content: ''; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--c); }
.is-good { --c: var(--ripe-done); color: var(--ripe-done-fg); }
.is-warn { --c: var(--ripe-waiting); color: var(--ripe-waiting-fg); }
.is-bad { --c: var(--ripe-error); color: var(--ripe-error-fg); }
.is-busy { --c: var(--ripe-running); color: var(--ripe-running-fg); }
.is-busy::before { animation: breathe 1.6s ease-in-out infinite; }
@keyframes breathe { 50% { opacity: 0.35; } }
</style>
