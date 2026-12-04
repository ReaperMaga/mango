<script setup lang="ts">
import { FolderGit2, ListFilter, RefreshCw, Search, Trash2, X } from 'lucide-vue-next'
import type { PluginCatalogEntry, PluginRepoListing } from '~/types/ipc'
import { usePlugins } from '~/stores/plugins'
import { catalogTags, filterCatalog, originRepo, repoOrigin, type CatalogOrigin, type CatalogState } from '~/utils/pluginCatalog'
import { agoText, dismissJob, installFromCatalog, jobLabel, openPlugins, repoShort, updatePlugin, usePluginsView } from '~/composables/pluginsView'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import SettingsSegmented from '~/components/settings/SettingsSegmented.vue'
import SettingsSelect from '~/components/settings/SettingsSelect.vue'
import SettingsStatus from '~/components/settings/SettingsStatus.vue'
import PluginGlyph from './PluginGlyph.vue'
import PluginRepoDialog from './PluginRepoDialog.vue'

/**
 * Settings > Plugins > Browse: the official catalog (`plugins/catalog.json` in Mango's repository) and the
 * plugins of the repositories the user saved, as a grid of cards, searchable and filtered by origin (one saved
 * repository too), installed state and tag. Install is one click: the entry's source is checked, then the
 * plugin with the entry's id is installed and switched on. The saved repositories are listed under the grid.
 */
const { t } = useI18n()
const plugins = usePlugins()
const view = usePluginsView()

onMounted(() => {
  void plugins.loadCatalog()
  void plugins.loadRepos()
})

const text = ref('')
const origin = ref<CatalogOrigin>('all')
const origins = computed<Array<{ value: CatalogOrigin; label: string }>>(() => [
  { value: 'all', label: plugins.repos.length ? t('plugins.browse.allSources') : t('plugins.browse.all') },
  { value: 'official', label: t('plugins.browse.official') },
  { value: 'community', label: t('plugins.browse.community') },
  ...plugins.repos.map(r => ({ value: repoOrigin(r.repo.id), label: repoName(r) })),
])
/* A repository removed while it was the filter: back to everything. */
watch(() => plugins.repos.map(r => r.repo.id), (ids) => {
  const id = originRepo(origin.value)
  if (id !== null && !ids.includes(id)) origin.value = 'all'
})
const stateFilter = ref<CatalogState>('any')
const states = computed<Array<{ value: CatalogState; label: string }>>(() => [
  { value: 'any', label: t('plugins.browse.any') },
  { value: 'installed', label: t('plugins.browse.installed') },
  { value: 'available', label: t('plugins.browse.available') },
])
const tag = ref<string | null>(null)

const entries = computed(() => plugins.browseEntries)
const tags = computed(() => catalogTags(entries.value))
const shown = computed(() => filterCatalog(
  entries.value,
  { text: text.value, origin: origin.value, state: stateFilter.value, tag: tag.value },
  id => !!plugins.byId(id),
))
const filtered = computed(() => !!text.value.trim() || origin.value !== 'all' || stateFilter.value !== 'any' || !!tag.value)

function clearFilters() {
  text.value = ''
  origin.value = 'all'
  stateFilter.value = 'any'
  tag.value = null
}
function pickTag(next: string | null) {
  tag.value = tag.value === next ? null : next
}

const installed = (e: PluginCatalogEntry) => plugins.byId(e.id)
/** Installed, and the catalog (or the last update check) has something newer. */
function canUpdate(e: PluginCatalogEntry) {
  const p = installed(e)
  if (!p || p.source.kind !== 'git') return false
  return plugins.updates[e.id]?.hasUpdate || p.manifest.version !== e.version
}

const noMatch = computed(() => {
  const query = text.value.trim()
  const filters = !!tag.value || origin.value !== 'all' || stateFilter.value !== 'any'
  if (query) return filters ? t('plugins.browse.noMatchBoth', { text: query }) : t('plugins.browse.noMatchText', { text: query })
  return filters ? t('plugins.browse.noMatchFilters') : t('plugins.browse.noMatch')
})

const fetched = computed(() => (plugins.catalog ? agoText(plugins.catalog.fetchedAt) : ''))
const refreshing = computed(() => plugins.catalogLoading || plugins.reposLoading)

/* ---- saved repositories ---- */

/** `owner/repo`, with the branch or folder when two saved ones share it. */
function repoName(r: PluginRepoListing): string {
  const short = repoShort(r.repo.url)
  const twin = plugins.repos.some(o => o !== r && repoShort(o.repo.url) === short)
  if (!twin) return short
  const at = [r.repo.ref, r.repo.subpath].filter(Boolean).join(':')
  return at ? `${short} (${at})` : short
}
const repoOf = (e: PluginCatalogEntry) => (e.repo ? plugins.repoById(e.repo) : null)
const failedRepos = computed(() => plugins.repos.filter(r => r.error))
const failedText = computed(() => {
  const list = failedRepos.value
  return list.length ? t('plugins.browse.reposFailed', { list: list.map(repoName).join(', ') }, list.length) : ''
})

function repoMeta(r: PluginRepoListing): string {
  if (r.repo.ref && r.repo.subpath) return `${r.repo.ref}:${r.repo.subpath}`
  return r.repo.ref ?? r.repo.subpath ?? ''
}

function showRepo(r: PluginRepoListing) {
  const o = repoOrigin(r.repo.id)
  origin.value = origin.value === o ? 'all' : o
  if (origin.value === o) void nextTick(() => searchEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
}

function onRepoAdded(r: PluginRepoListing) {
  text.value = ''
  tag.value = null
  stateFilter.value = 'any'
  origin.value = repoOrigin(r.repo.id)
}

const asking = ref<string | null>(null)
const removing = ref(false)
const removeError = ref<string | null>(null)
const reposEl = ref<HTMLElement | null>(null)
function askRemove(id: string) {
  asking.value = id
  removeError.value = null
  void nextTick(() => reposEl.value?.querySelector<HTMLElement>('.pb__ask [data-autofocus]')?.focus())
}
function keep() {
  const id = asking.value
  asking.value = null
  removeError.value = null
  void nextTick(() => reposEl.value?.querySelector<HTMLElement>(`[data-repo="${CSS.escape(id ?? '')}"] [data-remove]`)?.focus())
}
async function removeRepo(id: string) {
  removing.value = true
  removeError.value = null
  try {
    await plugins.removeRepo(id)
    asking.value = null
  } catch (e) {
    removeError.value = e instanceof Error ? e.message : String(e)
  } finally {
    removing.value = false
  }
}
const searchEl = ref<HTMLInputElement | null>(null)
function onSearchKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && text.value) {
    e.stopPropagation()
    e.preventDefault()
    text.value = ''
  }
}
</script>

<template>
  <div class="pb__bar">
    <label class="pb__search">
      <Search aria-hidden="true" />
      <input
        ref="searchEl"
        v-model="text"
        type="search"
        class="pb__input"
        :placeholder="t('plugins.browse.search')"
        :aria-label="t('plugins.browse.search')"
        spellcheck="false"
        autocomplete="off"
        @keydown="onSearchKey"
      >
      <UiIconButton v-if="text" size="sm" :label="t('plugins.browse.clearSearch')" class="pb__clear" @click="text = ''; searchEl?.focus()"><X /></UiIconButton>
    </label>
    <!-- with saved repositories, the origins outgrow a segmented control -->
    <SettingsSelect v-if="plugins.repos.length" v-model="origin" :label="t('plugins.browse.origin')" :options="origins" />
    <SettingsSegmented v-else v-model="origin" :label="t('plugins.browse.origin')" :options="origins" />
    <SettingsSelect v-model="stateFilter" :label="t('plugins.browse.state')" :options="states" />
    <UiButton size="sm" variant="ghost" @click="view.repoOpen = true"><FolderGit2 />{{ t('plugins.browse.addRepo') }}</UiButton>
    <UiIconButton :label="t('plugins.browse.refresh')" :disabled="refreshing" @click="plugins.refreshBrowse()">
      <RefreshCw :class="{ spin: refreshing }" />
    </UiIconButton>
  </div>

  <div v-if="tags.length" class="pb__tags" role="group" :aria-label="t('plugins.browse.filterTag')">
    <button type="button" class="pb__chip" :aria-pressed="tag === null" @click="tag = null">{{ t('plugins.browse.allTags') }}</button>
    <button v-for="name in tags" :key="name" type="button" class="pb__chip" :aria-pressed="tag === name" @click="pickTag(name)">{{ name }}</button>
  </div>

  <p v-if="plugins.catalog?.stale" class="pb__stale" role="status">
    {{ t('plugins.browse.stale', { ago: fetched, reason: plugins.catalog.stale }) }}
  </p>
  <p v-if="!plugins.catalog && plugins.catalogError && entries.length" class="pb__stale pb__stale--bad selectable" role="status">
    {{ t('plugins.browse.loadError', { error: plugins.catalogError }) }}
  </p>
  <p v-if="failedText" class="pb__stale selectable" role="status">{{ failedText }}</p>

  <!-- loading the first time: the cards' shape, not a spinner -->
  <SettingsGroup v-if="!plugins.catalog && plugins.catalogLoading" bare>
    <div class="pb__grid" aria-busy="true" :aria-label="t('plugins.browse.loading')">
      <div v-for="n in 4" :key="n" class="card card--skeleton">
        <div class="card__top">
          <span class="card__tile" />
          <div class="card__head"><span class="sk sk--name" /><span class="sk sk--short" /></div>
        </div>
        <span class="sk sk--line" />
      </div>
    </div>
  </SettingsGroup>

  <SettingsGroup v-else-if="!plugins.catalog && plugins.catalogError && !entries.length">
    <div class="pb__empty">
      <p class="pb__empty-text pb__empty-text--bad selectable" role="alert">{{ t('plugins.browse.loadError', { error: plugins.catalogError }) }}</p>
      <div class="pb__empty-actions">
        <UiButton size="sm" @click="plugins.loadCatalog(true)">{{ t('common.actions.retry') }}</UiButton>
        <UiButton size="sm" variant="ghost" @click="openPlugins({ add: true })">{{ t('plugins.addFromLink') }}</UiButton>
      </div>
    </div>
  </SettingsGroup>

  <SettingsGroup v-else-if="shown.length" bare>
    <ul class="pb__grid" :aria-label="t('plugins.browse.list')">
      <li v-for="e in shown" :key="e.id" class="card">
        <div class="card__top">
          <span class="card__tile"><PluginGlyph :icon="e.icon" /></span>
          <div class="card__head">
            <button v-if="installed(e)" type="button" class="card__name card__name--link" :title="t('plugins.details', { name: e.name })" @click="openPlugins({ detail: e.id })">{{ e.name }}</button>
            <span v-else class="card__name">{{ e.name }}</span>
            <div class="card__by">
              <button
                v-if="repoOf(e)"
                type="button"
                class="card__repo"
                :title="t('plugins.browse.fromRepo', { repo: repoOf(e)!.repo.url })"
                @click="showRepo(repoOf(e)!)"
              >
                {{ repoName(repoOf(e)!) }}
              </button>
              <span v-else :title="e.official ? t('plugins.officialHint') : undefined">{{ e.official ? t('plugins.official') : t('plugins.browse.community') }}</span>
              <span class="tabular">{{ e.version }}</span>
              <span v-if="e.author">{{ e.author }}</span>
            </div>
          </div>
          <div class="card__action">
            <UiButton v-if="view.jobs[e.id] && !view.jobs[e.id]!.error" size="sm" loading>{{ jobLabel(view.jobs[e.id]!) }}</UiButton>
            <UiButton v-else-if="canUpdate(e)" size="sm" @click="updatePlugin(e.id)">{{ t('plugins.update') }}</UiButton>
            <SettingsStatus v-else-if="installed(e)" tone="good">{{ t('plugins.installed') }}</SettingsStatus>
            <UiButton v-else size="sm" :title="t('plugins.browse.install', { name: e.name })" @click="installFromCatalog(e)">{{ t('common.actions.install') }}</UiButton>
          </div>
        </div>
        <p class="card__desc">{{ e.description }}</p>
        <div v-if="e.tags.length" class="card__tags">
          <button
            v-for="name in e.tags"
            :key="name"
            type="button"
            class="card__tag"
            :class="{ 'is-on': tag === name.toLowerCase() }"
            :title="t('plugins.browse.tagged', { tag: name })"
            @click="pickTag(name.toLowerCase())"
          >
            {{ name }}
          </button>
        </div>
        <p v-if="view.jobs[e.id]?.error" class="card__line card__line--bad selectable" role="alert">
          {{ view.jobs[e.id]!.error }}
          <button type="button" class="pb__link" @click="dismissJob(e.id)">{{ t('plugins.dismiss') }}</button>
        </p>
        <p v-else-if="view.jobs[e.id]" class="card__line card__line--mono selectable" aria-live="polite">{{ view.jobs[e.id]!.line || jobLabel(view.jobs[e.id]!) }}</p>
      </li>
    </ul>
    <template #note>
      <i18n-t keypath="plugins.browse.foot" scope="global">
        <template #link><button type="button" class="pb__link" @click="openPlugins({ add: true })">{{ t('plugins.addFromLink') }}</button></template>
        <template #ago>{{ fetched }}</template>
      </i18n-t>
    </template>
  </SettingsGroup>

  <SettingsGroup v-else-if="plugins.catalog || entries.length">
    <div class="pb__empty">
      <p class="pb__empty-text">{{ filtered ? noMatch : t('plugins.browse.empty') }}</p>
      <div class="pb__empty-actions">
        <UiButton v-if="filtered" size="sm" @click="clearFilters">{{ t('plugins.browse.clearFilters') }}</UiButton>
        <UiButton size="sm" variant="ghost" @click="openPlugins({ add: true })">{{ t('plugins.addFromLink') }}</UiButton>
      </div>
    </div>
  </SettingsGroup>

  <!-- the saved repositories: what each holds, when it was last read, and removing it -->
  <div v-if="plugins.repos.length || plugins.reposError" ref="reposEl" class="pb__repos">
    <SettingsGroup :title="t('plugins.repos.title')" :note="plugins.repos.length ? t('plugins.repos.note') : undefined">
      <p v-if="plugins.reposError" class="pb__repos-error selectable" role="alert">{{ t('plugins.repos.loadError', { error: plugins.reposError }) }}</p>
      <SettingsItem
        v-for="r in plugins.repos"
        :key="r.repo.id"
        :data-repo="r.repo.id"
        :keywords="r.repo.url"
      >
        <template #icon><FolderGit2 /></template>
        <template #name>
          <span class="pb__repo-name" :title="r.repo.url">{{ repoShort(r.repo.url) }}</span>
          <span v-if="repoMeta(r)" class="pb__repo-at" :title="repoMeta(r)">{{ repoMeta(r) }}</span>
        </template>
        <template #meta>
          <span class="tabular">{{ r.entries.length ? t('plugins.repos.plugins', r.entries.length) : t('plugins.repos.noPlugins') }}</span>
          <span v-if="plugins.reposLoading">{{ plugins.reposLine || t('plugins.repos.refreshing') }}</span>
          <span v-else-if="r.error" class="pb__repo-bad selectable">{{ t('plugins.repos.failed', { error: r.error }) }}</span>
          <span v-else>{{ r.scannedAt ? t('plugins.repos.scanned', { ago: agoText(r.scannedAt) }) : t('plugins.repos.never') }}</span>
        </template>
        <UiIconButton
          size="sm"
          :label="t('plugins.repos.show')"
          :active="origin === repoOrigin(r.repo.id)"
          :disabled="!r.entries.length"
          @click="showRepo(r)"
        >
          <ListFilter />
        </UiIconButton>
        <UiIconButton size="sm" data-remove :label="t('plugins.repos.remove', { repo: repoShort(r.repo.url) })" :disabled="asking === r.repo.id" @click="askRemove(r.repo.id)">
          <Trash2 />
        </UiIconButton>
        <template v-if="asking === r.repo.id" #below>
          <div class="pb__ask" role="alertdialog" :aria-label="t('plugins.repos.remove', { repo: repoShort(r.repo.url) })" @keydown.esc.stop.prevent="keep">
            <div class="pb__ask-body">
              <i18n-t keypath="plugins.repos.ask" tag="p" scope="global" class="pb__ask-text">
                <template #repo><strong>{{ repoShort(r.repo.url) }}</strong></template>
              </i18n-t>
              <p v-if="removeError" class="pb__repo-bad selectable" role="alert">{{ removeError }}</p>
            </div>
            <div class="pb__ask-actions">
              <UiButton size="sm" variant="ghost" data-autofocus @click="keep">{{ t('plugins.remove.keep') }}</UiButton>
              <UiButton size="sm" variant="danger" :loading="removing" @click="removeRepo(r.repo.id)">{{ t('plugins.repos.confirm') }}</UiButton>
            </div>
          </div>
        </template>
      </SettingsItem>
    </SettingsGroup>
  </div>

  <PluginRepoDialog @added="onRepoAdded" />
</template>

<style scoped>
/* ---- search and filters: one row, wrapping when narrow ---- */
.pb__bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); margin-bottom: var(--space-4); }
.pb__search {
  position: relative;
  flex: 1 1 160px;
  min-width: 140px;
  display: flex;
  align-items: center;
}
.pb__search > svg {
  position: absolute;
  left: 9px;
  width: 14px;
  height: 14px;
  stroke-width: 1.85;
  color: var(--fg-faint);
  pointer-events: none;
}
.pb__input {
  width: 100%;
  height: 28px;
  padding: 0 30px;
  color: var(--fg);
  background: var(--bg-canvas);
  border: 0;
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-sm);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.pb__input::placeholder { color: var(--fg-faint); }
.pb__input::-webkit-search-cancel-button { display: none; }
.pb__input:hover:not(:focus) { box-shadow: inset 0 0 0 1px var(--line-strong); }
.pb__input:focus-visible { outline: none; }
.pb__input:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.pb__clear { position: absolute; right: 2px; }
.spin { animation: spin 0.9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.pb__tags { display: flex; flex-wrap: wrap; gap: var(--space-1); margin: calc(var(--space-1) * -1) 0 var(--space-4); }
.pb__chip {
  height: 22px;
  padding: 0 var(--space-2);
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  border-radius: var(--radius-pill);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.pb__chip:hover { background: var(--bg-hover); color: var(--fg); }
.pb__chip[aria-pressed='true'] { background: var(--bg-active); box-shadow: inset 0 0 0 1px var(--line-strong); color: var(--fg); }

.pb__stale { margin: 0 2px var(--space-3); font-size: var(--text-xs); color: var(--ripe-waiting-fg); overflow-wrap: anywhere; text-wrap: pretty; }
.pb__stale--bad { color: var(--ripe-error-fg); }

/* ---- the catalog: two columns of cards, one when narrow ---- */
.pb__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-3) 14px;
  border-radius: var(--radius-md);
  background: var(--bg-panel);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
:root[data-theme='light'] .card { background: var(--bg-canvas); box-shadow: inset 0 0 0 1px var(--line); }
.card__top { display: flex; align-items: center; gap: 10px; }
.card__tile {
  flex: none;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
  color: var(--fg-muted);
}
:root[data-theme='light'] .card__tile { background: var(--bg-panel); box-shadow: inset 0 0 0 1px var(--line); }
.card__tile :deep(.glyph) { width: 15px; height: 15px; }
.card__head { flex: 1; min-width: 0; display: grid; gap: 1px; justify-items: start; }
.card__name {
  font-size: var(--text-md);
  font-weight: 500;
  color: var(--fg);
  text-align: left;
  overflow-wrap: anywhere;
}
.card__name--link { border-radius: var(--radius-xs); }
.card__name--link:hover { text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--line-strong); }
.card__by { display: flex; flex-wrap: wrap; gap: 0 var(--space-2); font-size: var(--text-xs); color: var(--fg-faint); }
.card__action { flex: none; display: flex; align-items: center; }
.card__desc { margin: 0; font-size: var(--text-xs); line-height: 1.5; color: var(--fg-subtle); text-wrap: pretty; }
.card__tags { display: flex; flex-wrap: wrap; gap: 4px; }
.card__tag {
  height: 18px;
  padding: 0 6px;
  font-size: var(--text-2xs);
  color: var(--fg-subtle);
  background: var(--bg-hover);
  border-radius: var(--radius-xs);
  transition: color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}
.card__tag:hover, .card__tag.is-on { color: var(--fg); background: var(--bg-active); }
.card__line { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); overflow-wrap: anywhere; text-wrap: pretty; }
.card__line--bad { color: var(--ripe-error-fg); }
.card__line--mono { font-family: var(--font-mono); font-size: 11px; }

.card--skeleton { pointer-events: none; }
.sk { display: block; height: 10px; border-radius: var(--radius-xs); background: var(--bg-hover); }
.sk--name { width: 50%; height: 12px; }
.sk--short { width: 30%; margin-top: 4px; }
.sk--line { width: 82%; }

/* a repository's plugin names where it came from; a click shows only its plugins */
.card__repo {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: inherit;
  color: var(--fg-subtle);
  border-radius: var(--radius-xs);
  transition: color var(--dur-fast) var(--ease-out);
}
.card__repo:hover { color: var(--fg); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--line-strong); }

/* ---- saved repositories ---- */
.pb__repos { margin-top: var(--space-6); }
.pb__repo-name { min-width: 0; overflow-wrap: anywhere; }
.pb__repo-at { min-width: 0; font-family: var(--font-mono); font-size: 11px; font-weight: 400; color: var(--fg-subtle); overflow-wrap: anywhere; }
.pb__repo-bad { color: var(--ripe-error-fg); }
.pb__repos-error { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); color: var(--ripe-error-fg); overflow-wrap: anywhere; }
.pb__ask { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-4); padding-top: var(--space-1); }
.pb__ask-body { flex: 1 1 30ch; display: grid; gap: var(--space-1); }
.pb__ask-text { margin: 0; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.pb__ask-text strong { font-weight: 600; color: var(--fg); }
.pb__ask-body .pb__repo-bad { margin: 0; font-size: var(--text-xs); }
.pb__ask-actions { display: flex; gap: var(--space-2); margin-left: auto; }

/* ---- empty, error, foot ---- */
.pb__empty { display: grid; justify-items: start; gap: var(--space-3); padding: var(--space-4); }
.pb__empty-text { margin: 0; max-width: 62ch; font-size: var(--text-sm); color: var(--fg-subtle); text-wrap: pretty; }
.pb__empty-text--bad { color: var(--ripe-error-fg); }
.pb__empty-actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.pb__link {
  font-size: inherit;
  color: var(--fg-muted);
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-color: var(--line-strong);
  border-radius: var(--radius-xs);
}
.pb__link:hover { color: var(--fg); }

@media (prefers-reduced-motion: reduce) {
  .spin { animation: none; }
}
</style>
