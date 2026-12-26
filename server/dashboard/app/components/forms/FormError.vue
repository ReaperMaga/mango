<script setup lang="ts">
defineProps<{ text: string | null }>()
</script>

<template>
  <p v-if="text" class="fe" role="alert">{{ text }}</p>
</template>

<style scoped>
.fe { margin: 0; color: var(--ripe-error-fg); text-wrap: pretty; overflow-wrap: anywhere; }
</style>
