<script setup lang="ts">
import { computed } from 'vue'

/** A name on one line that is cut in the middle: `tile_0001` and `tile_0002` differ at the end, and so does what kind they are. */
const props = defineProps<{ name: string }>()
const KEEP = 4
const MOST = 12
const parts = computed(() => {
  const { name } = props
  const dot = name.lastIndexOf('.')
  const from = Math.max(0, (dot > 0 ? dot : name.length) - KEEP)
  return from && name.length - from <= MOST ? [name.slice(0, from), name.slice(from)] : [name, '']
})
</script>

<template>
  <span class="ab-name"><span class="ab-name__head">{{ parts[0] }}</span><span v-if="parts[1]" class="ab-name__tail">{{ parts[1] }}</span></span>
</template>

<style scoped>
.ab-name { display: flex; min-width: 0; white-space: pre; }
.ab-name__head { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ab-name__tail { flex: none; }
</style>
