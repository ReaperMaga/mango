<script setup lang="ts">
import type { LoreRevisionDetail } from '@/api/types'
import { changeAt, useLoreRead, useLoreRepo } from '@/composables/useLoreRepo'
import { fullDateTime } from '~/utils/time'
import { momentOf } from '@/utils/loreText'

/** Said over files and history that are not the branch's newest, with the way back. */
const { t } = useI18n()
const { at, branch, other, to } = useLoreRepo()
const { data } = useLoreRead<LoreRevisionDetail>(() => (other.value ? { what: `revisions/${at.value.rev}`, values: {}, place: at.value.rev! } : null))
</script>

<template>
  <div v-if="other" class="m-strip lother" role="status">
    <span class="m-grow">
      <i18n-t v-if="data" keypath="dashboard.repos.other.text" scope="global">
        <template #number><NuxtLink :to="to(changeAt(data))">{{ t('dashboard.repos.number', { n: data.number }) }}</NuxtLink></template>
        <template #when>{{ fullDateTime(momentOf(data.at)) }}</template>
        <template #branch><span class="m-mono">{{ branch?.name }}</span></template>
      </i18n-t>
      <template v-else>{{ t('dashboard.repos.other.short') }}</template>
    </span>
    <NuxtLink :to="to({ view: at.view, path: at.path })" class="btn btn--secondary btn--md">{{ t('dashboard.repos.other.back') }}</NuxtLink>
  </div>
</template>

<style scoped>
.lother { margin-bottom: 8px; }
</style>
