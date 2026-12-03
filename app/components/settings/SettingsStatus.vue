<script setup lang="ts">
/**
 * A state in Settings: a small coloured dot and a word ("Signed in", "Not installed", "Running").
 * Never a filled badge. `busy` breathes the dot for something in progress.
 */
defineProps<{ tone?: 'good' | 'warn' | 'bad' | 'busy' | 'idle' }>()
</script>

<template>
  <span class="sstat" :class="`sstat--${tone ?? 'idle'}`"><slot /></span>
</template>

<style scoped>
.sstat {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  white-space: nowrap;
}
.sstat::before {
  content: '';
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ripe-idle);
}
.sstat--good { color: var(--ripe-done-fg); }
.sstat--good::before { background: var(--ripe-done); }
.sstat--warn { color: var(--ripe-waiting-fg); }
.sstat--warn::before { background: var(--ripe-waiting); }
.sstat--bad { color: var(--ripe-error-fg); }
.sstat--bad::before { background: var(--ripe-error); }
.sstat--busy { color: var(--ripe-running-fg); }
.sstat--busy::before { background: var(--ripe-running); animation: sstat-breathe 1.6s ease-in-out infinite; }
@keyframes sstat-breathe { 50% { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .sstat--busy::before { animation: none; } }
</style>
