<script setup lang="ts">
import { computed } from 'vue'
import type { PersonView } from './people.ts'
import PersonAvatar from './PersonAvatar.vue'

/** A few people in little room: the first ones, and how many more. `label` names them all, for the tooltip and to be read out. */
const props = withDefaults(defineProps<{ people: readonly PersonView[]; label: string; most?: number }>(), { most: 3 })
// "+1" takes the room of the one it stands for.
const shown = computed(() => (props.people.length > props.most ? props.people.slice(0, props.most - 1) : props.people))
</script>

<template>
  <span v-if="people.length" class="pl-stack" role="img" :aria-label="label" :title="label">
    <PersonAvatar v-for="p in shown" :key="p.id" :person="p" />
    <span v-if="people.length > shown.length" class="pl-stack__more">+{{ people.length - shown.length }}</span>
  </span>
</template>

<style scoped>
.pl-stack { flex: none; display: inline-flex; align-items: center; gap: 2px; }
.pl-stack__more { padding-left: 2px; font-size: var(--text-xs); color: var(--fg-subtle); font-variant-numeric: tabular-nums; }
</style>
