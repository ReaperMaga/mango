<script setup lang="ts">
import type { LoreRevision } from '@/api/types'
import { changeAt, useLoreRepo } from '@/composables/useLoreRepo'

/** What changed this place last, in one line. The line is there before it is known, so nothing moves. */
defineProps<{ revision: LoreRevision | null }>()
const { t } = useI18n()
const { to } = useLoreRepo()
</script>

<template>
  <p class="llast">
    <template v-if="revision">
      <span class="m-cut llast__m"><LoreMessage :revision="revision" :to="to(changeAt(revision))" /></span>
      <span class="llast__w m-cut"><LoreWho :person="revision.by" /> · <LoreWhen :at="revision.at" /> · {{ t('dashboard.repos.number', { n: revision.number }) }}</span>
    </template>
  </p>
</template>

<style scoped>
.llast { display: flex; align-items: baseline; gap: 0 16px; min-height: 36px; margin: 0; padding: 8px 24px; }
.llast__m { flex: 0 1 auto; }
.llast__w { flex: none; max-width: 60%; color: var(--fg-subtle); font-size: var(--text-xs); }
@media (max-width: 720px) { .llast { display: block; min-height: 52px; padding: 8px 16px; } .llast > * { display: block; max-width: none; } }
</style>
