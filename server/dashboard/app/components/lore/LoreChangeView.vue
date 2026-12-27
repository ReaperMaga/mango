<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { fullDateTime } from '~/utils/time'
import type { LoreChange, LoreRevisionDetail } from '@/api/types'
import { useLoreRead, useLoreRepo, useShown } from '@/composables/useLoreRepo'
import { bodyOf, momentOf, personName, shortRev, subjectOf } from '@/utils/loreText'

/** One revision: its message, who made it, and what it changed. */
const { t } = useI18n()
const { repo, at, to } = useLoreRepo()
const { data, error, code, loading, stale, load } = useLoreRead<LoreRevisionDetail>(() => ({ what: `revisions/${at.value.rev}`, values: {}, place: at.value.rev! }))

const subject = computed(() => subjectOf(data.value?.message ?? ''))
const body = computed(() => bodyOf(data.value?.message ?? ''))
const who = computed(() => {
  const by = data.value?.by
  return by ? (by.name ? `${personName(by)} (@${by.handle})` : by.handle) : ''
})
const branch = computed(() => repo.value.branches.find(b => b.id === data.value?.branch) ?? null)
const { shown, rest, more } = useShown<LoreChange>(() => data.value?.changes ?? [], 300, () => data.value?.rev)
</script>

<template>
  <LoreTrouble v-if="!data" :error="error" :code="code" :busy="loading" @retry="load" />
  <div v-else :inert="stale" :aria-busy="stale">
    <header class="lch__h">
      <div class="m-grow">
        <h2 class="lch__t selectable" tabindex="-1" data-page-title :class="{ 'm-quiet': !subject }">{{ subject || t('dashboard.repos.noMessage') }}</h2>
        <p v-if="body" class="lch__b selectable">{{ body }}</p>
        <p class="lch__w selectable">{{ [who, fullDateTime(momentOf(data.at)), t('dashboard.repos.number', { n: data.number })].join(' · ') }}<template v-if="branch"> · <NuxtLink :to="to({ view: 'history', branch: branch.isDefault ? null : branch.name })" class="lk m-mono">{{ branch.name }}</NuxtLink></template></p>
      </div>
      <NuxtLink :to="to({ rev: data.rev })" class="btn btn--secondary btn--md">{{ t('dashboard.repos.change.files') }}</NuxtLink>
    </header>

    <SettingsGroup>
      <EnvFact :label="t('dashboard.repos.change.rev')" :value="data.rev" mono>
        <template #end><CopyButton :value="data.rev" :what="t('dashboard.repos.change.rev')" /></template>
      </EnvFact>
      <EnvFact v-if="data.parents.length" :label="t('dashboard.repos.change.parents')">
        <template v-for="(p, i) in data.parents" :key="p">{{ i ? ', ' : '' }}<NuxtLink :to="to({ view: 'change', rev: p })" class="m-mono" :title="p">{{ shortRev(p) }}</NuxtLink></template>
      </EnvFact>
    </SettingsGroup>

    <SettingsGroup :title="t('dashboard.repos.change.changed')" :aside="data.changes.length ? `${data.changes.length}${data.more ? '+' : ''}` : undefined">
      <ul class="lrows">
        <LoreChangedFile v-for="c in shown" :key="`${data.rev} ${c.action} ${c.path}`" :change="c" :rev="data.rev" :parent="data.parents[0] ?? null" />
      </ul>
      <p v-if="!data.changes.length" class="lnote">{{ t('dashboard.repos.change.none') }}</p>
      <UiButton v-if="rest" class="lch__more" @click="more">{{ t('dashboard.repos.showMore', { n: Math.min(rest, 300) }) }}</UiButton>
      <p v-if="data.more && !rest" class="lnote">{{ t('dashboard.repos.change.cut') }}</p>
    </SettingsGroup>
  </div>
</template>

<style scoped>
.lch__h { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 8px 16px; margin-bottom: 16px; padding: 0 24px; }
.lch__h > .m-grow { flex: 1 1 280px; }
.lch__t { max-width: 72ch; margin: 0; padding: 5px 0; font-size: var(--text-lg); line-height: var(--lh-lg); font-weight: var(--strong); overflow-wrap: anywhere; }
.lch__b { max-width: 72ch; margin: 4px 0 0; color: var(--fg-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
.lch__w { margin: 4px 0 0; color: var(--fg-subtle); overflow-wrap: anywhere; }
.lch__w .m-mono { font-size: inherit; }
.lch__more { margin: 8px 24px; }
@media (max-width: 720px) { .lch__h { padding: 0 16px; } .lch__more { margin: 8px 16px; } }
</style>
