<script setup lang="ts">
/** One step at a command line: what it does, and the line to copy. */
defineProps<{ title: string; hint?: string; command: string }>()
</script>

<template>
  <div class="m-set is-stacked">
    <div>{{ title }}<p v-if="hint" class="m-set__s">{{ hint }}</p></div>
    <div class="m-set__c"><CopyBox :value="command" :what="title" /></div>
  </div>
</template>
