<script setup lang="ts">
defineProps<{ text: string }>()
</script>

<template>
  <p class="or">{{ text }}</p>
</template>

<style scoped>
.or { display: flex; align-items: center; gap: 12px; margin: 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.or::before, .or::after { content: ''; flex: 1; height: 1px; background: var(--line-soft); }
</style>
