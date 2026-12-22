<script setup lang="ts">
/** A project's icon: always the same folder. (Name, path and hue are what older versions drew initials from; plugins may still pass them.) */
defineProps<{ name?: string; path?: string; hue?: number; size?: 'sm' | 'md' }>()
</script>

<template>
  <UiFolderIcon class="badge" />
</template>

<style scoped>
.badge { flex: none; width: 16px; height: 16px; color: var(--fg-subtle); }
</style>
