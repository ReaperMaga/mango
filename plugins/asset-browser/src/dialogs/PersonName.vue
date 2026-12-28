<script setup lang="ts">
import type { Person } from '../model.ts'
import { strings } from './strings.ts'

/** A person in a row: the name, then the handle, which tells two people of one name apart. */
defineProps<{ person: Pick<Person, 'name' | 'handle'>; you?: boolean }>()
</script>

<template>
  <span class="ab-person" :title="`${person.name} @${person.handle}`">
    <span class="ab-person__name">{{ person.name || person.handle }}</span>
    <span class="ab-person__handle">@{{ person.handle }}<template v-if="you"> ({{ strings.you }})</template></span>
  </span>
</template>

<style scoped>
.ab-person { display: flex; align-items: baseline; gap: 8px; min-width: 0; font-size: var(--text-sm); line-height: var(--lh-sm); }
.ab-person__name, .ab-person__handle { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* The handle gives way first, but never as a whole. */
.ab-person__name { flex: 0 1 auto; color: var(--fg); }
.ab-person__handle { flex: 0 100 auto; min-width: 48px; color: var(--fg-subtle); }
</style>
