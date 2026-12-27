<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import { GitMerge } from 'lucide-vue-next'
import type { LoreRevision } from '@/api/types'
import { subjectOf } from '@/utils/loreText'

/** A revision by the first line of its message, leading to its page. */
const props = defineProps<{ revision: LoreRevision; to: RouteLocationRaw }>()
const { t } = useI18n()
const subject = computed(() => subjectOf(props.revision.message))
</script>

<template>
  <NuxtLink :to="to" class="lk" :class="{ 'm-quiet': !subject }" :title="revision.message.trim() || undefined">{{ subject || t('dashboard.repos.noMessage') }}<template v-if="revision.merge"> <GitMerge class="lm__i" role="img" :aria-label="t('dashboard.repos.merge')" /></template></NuxtLink>
</template>

<style scoped>
.lm__i { width: 14px; height: 14px; margin-left: 2px; stroke-width: 1.75; vertical-align: -2px; color: var(--fg-subtle); }
</style>
