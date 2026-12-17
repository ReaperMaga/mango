<script setup lang="ts">
/**
 * Ripe: one solid mango silhouette and a detached leaf. Same geometry as
 * assets/icon.svg (the source for the app icons), with theme-aware colours.
 */
withDefaults(defineProps<{ size?: number }>(), { size: 18 })
</script>

<template>
  <svg class="mark" :width="size" :height="size" viewBox="0 0 120 120" role="img" aria-label="Mango">
    <path class="mark__flesh" d="M61 30C80 23 99 37 97 59C95 84 77 104 52 106C31 108 15 98 15 83C15 69 29 63 34 49C39 37 48 32 61 30Z" />
    <path class="mark__leaf" d="M63 24C64 11 77 5 94 9C90 22 78 28 63 24Z" />
  </svg>
</template>

<style scoped>
.mark { display: block; flex: none; }
.mark__flesh { fill: var(--accent); }
.mark__leaf { fill: var(--ripe-queued); }
</style>
