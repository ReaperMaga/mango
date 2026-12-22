<script setup lang="ts">
import { computed } from 'vue'
import type { PersonView } from './people.ts'

/**
 * A person: their name, held back when they are no longer in the space. `youWord`: said after the name when it is whoever looks. `formerWord`: the tooltip's word for a former one.
 */
const props = defineProps<{ person: PersonView; youWord?: string; formerWord?: string }>()
const title = computed(() => [props.person.name, props.person.former && props.formerWord ? props.formerWord : ''].filter(Boolean).join(' · '))
</script>

<template>
  <span class="pl-person" :class="{ 'is-former': person.former || person.unknown }" :title="title">
    <span class="pl-person__name">{{ person.name }}</span>
    <span v-if="person.you && youWord" class="pl-person__you">{{ youWord }}</span>
  </span>
</template>

<style scoped>
.pl-person { display: inline-flex; align-items: center; gap: 8px; min-width: 0; max-width: 100%; vertical-align: middle; }
.pl-person__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pl-person__you { flex: none; font-size: var(--text-xs); color: var(--fg-subtle); }
.pl-person.is-former .pl-person__name { color: var(--fg-subtle); }
</style>
