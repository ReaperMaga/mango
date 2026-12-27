<script setup lang="ts">
import SettingsSection from '~/components/settings/SettingsSection.vue'
import { api, ApiError } from '@/api/http'
import { forgetLore, loreUrl } from '@/api/lore'
import type { LoreRepoDetail, LoreRepos } from '@/api/types'
import { loreTo, provideLoreRepo } from '@/composables/useLoreRepo'
import { nameOf, readAt, type LoreAt } from '@/utils/loreAt'
import { shortRev } from '@/utils/loreText'

/** One Lore repository. Where in it is all in the address (`utils/loreAt.ts`); its views are `components/lore/Lore…View.vue`. */
const { t } = useI18n()
const route = useRoute()
const name = [route.params.repo ?? []].flat().filter(Boolean).join('/')

/** The address has its name, the server knows it by its id. */
let id: string | null = null
const off = ref(false)
const gone = ref(false)
const { data: repo, error, loading, load } = useRead(async () => {
  try {
    id ??= (await api<LoreRepos>('GET', '/api/lore/repos')).repos.find(r => r.name === name)?.id ?? null
    if (!id) throw new ApiError(404, 'no_repo', '')
    const got = await api<LoreRepoDetail>('GET', loreUrl(id))
    off.value = gone.value = false
    return got
  } catch (e) {
    const code = e instanceof ApiError ? e.code : ''
    off.value = code === 'lore_off'
    gone.value = code === 'no_repo'
    // Made again under the same name it has another id.
    if (gone.value) id = null
    throw e
  }
})
usePoll(load, 15_000)
onBeforeUnmount(forgetLore)

const at = computed<LoreAt>(() => readAt(route.query))
const branch = computed(() => repo.value?.branches.find(b => (at.value.branch ? b.name === at.value.branch : b.isDefault)) ?? (at.value.branch ? null : repo.value?.branches[0] ?? null))
const tip = computed(() => branch.value?.latest?.rev ?? null)
const rev = computed(() => at.value.rev ?? tip.value)
/** A branch that is gone is not carried on: its revisions may still be there. */
const on = computed(() => (branch.value ? at.value.branch : null))
const to = (place: Partial<LoreAt>) => loreTo(name, { branch: on.value, ...place })

/* ---------- moving inside the page: the address changes, the page stays ---------- */
const tops = new Map<string, number>()
const scroller = () => document.getElementById('page')
let back = false
let moved = false
let wanted: { top: number; until: number } | null = null
const onPop = () => { back = true }
onMounted(() => window.addEventListener('popstate', onPop))
onBeforeUnmount(() => window.removeEventListener('popstate', onPop))
onBeforeRouteUpdate((_, from) => { tops.set(from.fullPath, scroller()?.scrollTop ?? 0) })

/** Back is where it was left, everywhere else starts at the top. What had the focus may be gone with the place before. */
async function settle() {
  await nextTick()
  const el = scroller()
  // What was open there may be closed now, so it may never be that long again: someone reading on must not be moved.
  if (wanted && Date.now() > wanted.until) wanted = null
  if (wanted && el) {
    el.scrollTop = wanted.top
    if (Math.abs(el.scrollTop - wanted.top) < 2) wanted = null
  }
  if (moved && document.activeElement === document.body) {
    const title = document.querySelector<HTMLElement>('[data-page-title]')
    if (title) { title.focus({ preventScroll: true }); moved = false }
  }
}
watch(() => route.fullPath, (now) => {
  wanted = { top: back ? tops.get(now) ?? 0 : 0, until: Date.now() + 3000 }
  back = false
  moved = true
  void settle()
}, { flush: 'post' })

provideLoreRepo({
  repo: computed(() => repo.value!),
  at,
  branch,
  rev,
  other: computed(() => !!at.value.rev && at.value.rev !== tip.value),
  to,
  settle: () => void settle(),
})

const tab = computed(() => ({ files: 'files', file: 'files', history: 'history', change: 'history', branches: 'branches', people: 'people' })[at.value.view])
const tabs = computed(() => (['files', 'history', 'branches', 'people'] as const).map(key => ({ key, label: t(`dashboard.repos.views.${key}`), to: to({ view: key }) })))
const cloning = ref(false)

const place = computed(() => {
  const a = at.value
  if (a.view === 'change') return t('dashboard.repos.change.title', { rev: shortRev(a.rev!) })
  if (a.path) return a.view === 'history' ? t('dashboard.repos.historyOf', { name: nameOf(a.path) }) : nameOf(a.path)
  return a.view === 'files' ? '' : t(`dashboard.repos.views.${tab.value as 'files'}`)
})
useTitle(() => [place.value, name].filter(Boolean).join(' · '))
</script>

<template>
  <SettingsSection :title="name" :description="repo?.description || undefined" class="lrepo">
    <template #title><NuxtLink to="/lore" class="m-crumb lk">{{ t('dashboard.nav.lore') }} <span aria-hidden="true">/</span></NuxtLink>{{ name }}</template>
    <template v-if="repo" #actions>
      <UiButton :aria-expanded="cloning" aria-controls="lore-clone" @click="cloning = !cloning">{{ t('dashboard.repos.clone.action') }}</UiButton>
    </template>

    <div v-if="!repo && (off || gone)" class="m-strip" role="alert">
      <span class="m-grow">{{ off ? t('dashboard.repos.off') : t('dashboard.repos.gone', { name }) }}</span>
      <NuxtLink to="/lore" class="btn btn--secondary btn--md">{{ off ? t('dashboard.repos.toServer') : t('dashboard.repos.toList') }}</NuxtLink>
    </div>
    <PageState v-else-if="!repo" :error="error" :busy="loading" @retry="load" />
    <template v-else>
      <div id="lore-clone"><LoreClone v-if="cloning" :name="name" /></div>
      <LoreTabs :label="name" :tabs="tabs" :now="tab" />
      <LoreBranchesView v-if="at.view === 'branches'" />
      <LoreChangeView v-else-if="at.view === 'change'" />
      <div v-else-if="!branch && at.branch" class="m-strip" role="alert">
        <span class="m-grow">{{ t('dashboard.repos.noBranch', { name: at.branch }) }}</span>
        <NuxtLink :to="loreTo(name)" class="btn btn--secondary btn--md">{{ t('dashboard.repos.toDefault') }}</NuxtLink>
      </div>
      <p v-else-if="!rev" class="lnote">{{ t('dashboard.repos.nothing') }}</p>
      <LoreHistoryView v-else-if="at.view === 'history'" />
      <LorePeopleView v-else-if="at.view === 'people'" />
      <LoreFileView v-else-if="at.view === 'file'" />
      <LoreFilesView v-else />
    </template>
  </SettingsSection>
</template>

<style>
/* Code, diffs and file names need more room than settings do. */
.m-col:has(> .lrepo) { --col: 960px; }
/* Beside the sidebar there is less room than the window has: its rows go by their own width. */
.lrepo { container: lore / inline-size; }
</style>
