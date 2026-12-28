<script setup lang="ts">
import { useHost } from './host.ts'

/** A lucide icon by name, drawn by Mango. 16px unless styled otherwise. */
defineProps<{ name: string }>()
const { Icon } = useHost().components
</script>

<template>
  <component :is="Icon" :icon="name" class="ab-icon" />
</template>

<style scoped>
:where(.ab-icon) { width: 16px; height: 16px; stroke-width: 1.75; flex: none; }
</style>
