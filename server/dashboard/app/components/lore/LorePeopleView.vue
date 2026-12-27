<script setup lang="ts">
import type { LorePeople } from '@/api/types'
import { useLoreRead, useLoreRepo } from '@/composables/useLoreRepo'
import { formatLocale } from '~/i18n'
import { personName } from '@/utils/loreText'

/** Who made the branch's newest revisions. It says how many were looked at: a long history is not counted to its start. */
const { t } = useI18n()
const { at, rev, branch } = useLoreRepo()
const { data, error, code, loading, stale, load } = useLoreRead<LorePeople>(() => ({ what: 'people', values: { rev: rev.value }, place: `${at.value.branch}` }))
const number = (n: number) => n.toLocaleString(formatLocale())
const counted = computed(() => {
  const d = data.value
  if (!d) return ''
  const values = { n: number(d.counted), branch: branch.value?.name ?? '' }
  return d.all ? t('dashboard.repos.people.all', values, d.counted) : t('dashboard.repos.people.newest', values, d.counted)
})
const COLS = '--cols: minmax(0, 1fr) 128px 128px'
</script>

<template>
  <h2 class="sr-only" tabindex="-1" data-page-title>{{ t('dashboard.repos.views.people') }}</h2>
  <LoreBar />
  <LoreTrouble v-if="!data" :error="error" :code="code" :busy="loading" @retry="load" />
  <div v-else :inert="stale" :aria-busy="stale">
    <p class="lnote">{{ counted }}</p>
    <div role="table" :aria-label="t('dashboard.repos.views.people')" :style="COLS">
      <div class="lrow is-table lrow--h" role="row">
        <span class="lrow__a" role="columnheader">{{ t('dashboard.repos.cols.name') }}</span>
        <span class="lrow__d" role="columnheader">{{ t('dashboard.repos.cols.lastOne') }}</span>
        <span class="lrow__z" role="columnheader">{{ t('dashboard.repos.cols.revisions') }}</span>
      </div>
      <div v-for="p in data.people" :key="p.person.handle" class="lrow is-table" role="row">
        <span class="lrow__a" role="cell">{{ personName(p.person) }}<span v-if="p.person.name" class="m-quiet m-small lp__h">@{{ p.person.handle }}</span></span>
        <span class="lrow__d" role="cell"><LoreWhen :at="p.lastAt" /></span>
        <span class="lrow__z" role="cell">{{ number(p.revisions) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.lp__h { margin-left: 8px; }
@container lore (max-width: 480px) { .lrow { grid-template-columns: minmax(0, 1fr) 88px 72px; column-gap: 8px; } }
</style>
