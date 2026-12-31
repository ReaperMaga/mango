<script setup lang="ts">
/** A part of the details under its heading. */
defineProps<{ title: string }>()
</script>

<template>
  <section class="pp">
    <div class="m-head"><h3 class="pp__t">{{ title }}</h3></div>
    <slot />
  </section>
</template>

<style scoped>
.pp { margin-top: 16px; }
.pp__t { min-width: 0; overflow-wrap: anywhere; }
</style>
