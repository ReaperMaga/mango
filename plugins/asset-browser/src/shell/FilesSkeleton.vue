<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { strings } from '../strings.ts'

/** The shape of what is being read. Shows after a moment: reading is usually done by then. */
defineProps<{ head?: boolean }>()
const late = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
onMounted(() => { timer = setTimeout(() => { late.value = true }, 180) })
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="ab-skel" role="status" :aria-label="strings.loading">
    <template v-if="late">
      <div v-if="head" class="m-bar"><span class="ab-skel__bar" /></div>
      <div class="ab-skel__grid"><span v-for="i in 12" :key="i" class="ab-skel__tile" /></div>
    </template>
  </div>
</template>

<style scoped>
.ab-skel { flex: 1; min-height: 0; overflow: hidden; }
.ab-skel__bar { width: 120px; height: 10px; margin-left: 8px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.ab-skel__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(144px, 1fr)); gap: 66px 20px; padding: 16px; animation: ab-skel 1.4s ease-in-out infinite alternate; }
.ab-skel__tile { aspect-ratio: 1; border-radius: var(--radius-sm); background: var(--bg-hover); }
@keyframes ab-skel { from { opacity: 1; } to { opacity: 0.45; } }
@media (prefers-reduced-motion: reduce) { .ab-skel__grid { animation: none; } }
</style>
