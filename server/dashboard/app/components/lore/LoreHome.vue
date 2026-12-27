<script setup lang="ts">
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import { api, ApiError } from '@/api/http'
import type { LoreRecent, LoreRepo, LoreRepos } from '@/api/types'
import { changeAt, loreTo } from '@/composables/useLoreRepo'

/** What is in the Lore server: its repositories, and what was done in them last. */
defineProps<{ url: string }>()
const emit = defineEmits<{ /** It stopped meanwhile. */ off: [] }>()
const { t } = useI18n()

const { data, error, loading, load } = useRead(async () => {
  try {
    return await api<LoreRepos>('GET', '/api/lore/repos')
  } catch (e) {
    if (e instanceof ApiError && e.code === 'lore_off') emit('off')
    throw e
  }
})
usePoll(load, 15_000)

/** The latest that fit at a glance; the rest is asked for. */
const FIRST = 8
const all = ref(false)
const recent = computed(() => (all.value ? data.value?.recent : data.value?.recent.slice(0, FIRST)) ?? [])

const inRepo = (r: LoreRepo) => loreTo(r.name, r.latest ? changeAt(r.latest) : {})
/** The default branch needs no name in the address. */
const branchOf = (x: LoreRecent) => {
  const main = data.value?.repos.find(r => r.id === x.repo.id)?.defaultBranch
  return main === x.branch.name || main === x.branch.id ? null : x.branch.name
}
</script>

<template>
  <PageState v-if="!data" :error="error" :busy="loading" @retry="load" />
  <LoreFirst v-else-if="!data.repos.length" :url="url" />
  <template v-else>
    <section :aria-label="t('dashboard.repos.list')">
      <ul class="lrows">
        <li v-for="r in data.repos" :key="r.id" class="lh__r">
          <div class="lh__c">
            <NuxtLink :to="loreTo(r.name)" class="lk m-name lh__n">{{ r.name }}</NuxtLink>
            <span v-if="r.description" class="lh__s" :title="r.description">{{ r.description }}</span>
          </div>
          <div v-if="r.latest" class="lh__c">
            <LoreMessage :revision="r.latest" :to="inRepo(r)" class="m-second" />
            <span class="lh__s"><LoreWho :person="r.latest.by" /> · <LoreWhen :at="r.latest.at" /></span>
          </div>
          <div v-else class="lh__c m-quiet">{{ t('dashboard.repos.empty') }}</div>
        </li>
      </ul>
    </section>

    <SettingsGroup v-if="recent.length" :title="t('dashboard.repos.recent')">
      <ul class="lrows">
        <li v-for="x in recent" :key="`${x.repo.id} ${x.branch.id} ${x.revision.rev}`" class="lh__r">
          <div class="lh__c">
            <LoreMessage :revision="x.revision" :to="loreTo(x.repo.name, { ...changeAt(x.revision), branch: branchOf(x) })" />
            <span class="lh__s"><LoreWho :person="x.revision.by" /> · <LoreWhen :at="x.revision.at" /></span>
          </div>
          <div class="lh__c">
            <NuxtLink :to="loreTo(x.repo.name)" class="lk m-second">{{ x.repo.name }}</NuxtLink>
            <NuxtLink :to="loreTo(x.repo.name, { view: 'history', branch: branchOf(x) })" class="lk lh__s m-mono lh__b" :title="t('dashboard.repos.historyOf', { name: x.branch.name })">{{ x.branch.name }}</NuxtLink>
          </div>
        </li>
      </ul>
      <template v-if="!all && data.recent.length > FIRST" #note>
        <UiButton variant="ghost" size="sm" class="lh__more" @click="all = true">{{ t('dashboard.repos.showMore', { n: data.recent.length - FIRST }) }}</UiButton>
      </template>
    </SettingsGroup>
  </template>
</template>

<style scoped>
.lh__r { position: relative; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 24px; padding: 10px 24px; }
.lh__r::before { content: ''; position: absolute; top: 0; left: 24px; right: 24px; height: 1px; background: var(--line-soft); }
.lh__r:hover::after { content: ''; position: absolute; inset: 1px 12px 0; border-radius: var(--radius-sm); background: var(--bg-hover); }
.lh__c { position: relative; z-index: 1; min-width: 0; }
.lh__c > * { display: block; width: fit-content; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lh__s { color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.lh__b { font-size: var(--text-xs); }
.lh__c .lk:focus-visible { outline-offset: -1px; }
.lh__more { margin-left: -8px; }
@media (max-width: 720px) {
  .lh__r { grid-template-columns: minmax(0, 1fr); row-gap: 4px; padding: 10px 16px; }
  .lh__r::before { left: 16px; right: 16px; }
  .lh__r:hover::after { inset: 1px 4px 0; }
  .sgroup .lh__c:last-child { display: flex; gap: 8px; align-items: baseline; }
}
</style>
