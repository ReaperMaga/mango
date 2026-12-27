<script setup lang="ts">
import { changeAt, useLoreRepo } from '@/composables/useLoreRepo'

/** The branches, each leading to its files. */
const { t } = useI18n()
const { repo, to } = useLoreRepo()
const nameFor = (b: { name: string; isDefault: boolean }) => (b.isDefault ? null : b.name)
const COLS = '--cols: minmax(0, 3fr) minmax(0, 2fr) 112px 88px'
</script>

<template>
  <h2 class="sr-only" tabindex="-1" data-page-title>{{ t('dashboard.repos.views.branches') }}</h2>
  <div v-if="repo.branches.length" role="table" :aria-label="t('dashboard.repos.views.branches')" :style="COLS">
    <div class="lrow lrow--h" role="row">
      <span class="lrow__a" role="columnheader">{{ t('dashboard.repos.cols.name') }}</span>
      <span class="lrow__b" role="columnheader">{{ t('dashboard.repos.cols.change') }}</span>
      <span class="lrow__c" role="columnheader">{{ t('dashboard.repos.cols.who') }}</span>
      <span class="lrow__d" role="columnheader">{{ t('dashboard.repos.cols.when') }}</span>
    </div>
    <div v-for="b in repo.branches" :key="b.id" class="lrow" role="row">
      <span class="lrow__a lb__n" role="cell"><NuxtLink :to="to({ branch: nameFor(b) })" class="lk m-mono" :title="b.name">{{ b.name }}</NuxtLink><span v-if="b.isDefault" class="m-quiet m-small">{{ t('dashboard.repos.default') }}</span></span>
      <span class="lrow__b" role="cell"><LoreMessage v-if="b.latest" :revision="b.latest" :to="to({ ...changeAt(b.latest), branch: nameFor(b) })" /><span v-else class="m-quiet">{{ t('dashboard.repos.empty') }}</span></span>
      <span class="lrow__c" role="cell"><LoreWho :person="(b.latest ?? { by: b.createdBy }).by" /></span>
      <span class="lrow__d" role="cell"><LoreWhen :at="b.latest?.at ?? b.createdAt" /></span>
    </div>
  </div>
  <p v-else class="lnote">{{ t('dashboard.repos.nothing') }}</p>
</template>

<style scoped>
.lb__n { display: flex; align-items: baseline; gap: 8px; }
</style>
