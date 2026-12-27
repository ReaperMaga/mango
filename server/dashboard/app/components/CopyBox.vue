<script setup lang="ts">
/** A line to copy: a command, a key, an address. */
defineProps<{ value: string; what: string }>()
</script>

<template>
  <div class="m-box is-mono"><code class="m-box__v selectable" :title="value">{{ value }}</code><CopyButton :value="value" :what="what" /></div>
</template>
