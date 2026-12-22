<script setup lang="ts">
import { ChevronDown, Copy, FolderGit2, FolderOpen, FolderPlus, Link, ListFilter } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { usePlugins } from '~/stores/plugins'
import { useWorkspace } from '~/stores/workspace'
import { useSettingsQuery } from '~/composables/settingsSearch'
import { call, isTauri } from '~/composables/useBackend'
import { addLocalFolder, clearPluginFilters, copyText, openPlugins, repoName, usePluginsView } from '~/composables/pluginsView'
import { catalogTags, originRepo, repoOrigin, type CatalogOrigin } from '~/utils/pluginCatalog'
import SettingsSection from './SettingsSection.vue'
import PluginsInstalled from '~/components/plugins/PluginsInstalled.vue'
import PluginsCatalog from '~/components/plugins/PluginsCatalog.vue'
import PluginsRepos from '~/components/plugins/PluginsRepos.vue'
import PluginDetail from '~/components/plugins/PluginDetail.vue'
import PluginAddDialog from '~/components/plugins/PluginAddDialog.vue'
import PluginRepoDialog from '~/components/plugins/PluginRepoDialog.vue'
import PluginInstallDialog from '~/components/plugins/PluginInstallDialog.vue'
import PluginsSafeMode from '~/components/plugins/PluginsSafeMode.vue'

/**
 * Settings > Plugins: one list, what is installed and then what can be, with a search and a filter over both;
 * the repositories added to it; and a plugin's own page (`ws.settingsPage` = its id, with a crumb back, Alt+Left too).
 */
const { t } = useI18n()
const plugins = usePlugins()
const view = usePluginsView()
const ws = useWorkspace()
/** Among the results of a settings search: only the rows. */
const query = useSettingsQuery()

onMounted(() => {
  void plugins.load()
  void plugins.loadCatalog()
  if (!query.value) void plugins.loadRepos()
})

/* ---- the filter: who a plugin comes from, and a tag ---- */

const filters = computed<MenuItem[]>(() => {
  const origins: Array<[CatalogOrigin, string]> = [
    ['all', t('plugins.browse.allSources')],
    ['official', t('plugins.browse.official')],
    ['community', t('plugins.browse.community')],
    ...plugins.repos.map(r => [repoOrigin(r.repo.id), repoName(r)] as [CatalogOrigin, string]),
  ]
  const tags: Array<[string | null, string]> = [[null, t('plugins.browse.allTags')], ...catalogTags(plugins.browseEntries).map(name => [name, name] as [string, string])]
  return [
    ...origins.map(([id, label], i): MenuItem => ({ label, check: 'radio', checked: view.origin === id, group: i ? undefined : t('plugins.browse.origin'), onSelect: () => { view.origin = id } })),
    ...tags.map(([id, label], i): MenuItem => ({ label, check: 'radio', checked: view.tag === id, group: i ? undefined : t('plugins.browse.tag'), onSelect: () => { view.tag = id } })),
  ]
})
/* A repository removed while it was the filter: back to everything. */
watch(() => plugins.repos.map(r => r.repo.id), (ids) => {
  const id = originRepo(view.origin)
  if (id !== null && !ids.includes(id)) view.origin = 'all'
})

/* ---- adding ---- */

const error = ref<string | null>(null)
const notice = ref<string | null>(null)
async function run(work: () => Promise<unknown>) {
  error.value = null
  notice.value = null
  try { await work() } catch (e) { error.value = e instanceof Error ? e.message : String(e) }
}
const addLocal = () => run(async () => {
  const id = await addLocalFolder()
  if (id) openPlugins({ detail: id })
})
/** Shows the plugins folder in the file manager; the browser preview has none, so it copies the path. */
const openDir = () => run(async () => {
  if (isTauri()) return call('plugins_reveal', { id: null })
  const dir = await call('plugins_dir', {})
  notice.value = (await copyText(dir)) ? t('plugins.list.copied', { path: dir }) : dir
})
const adding = computed<MenuItem[]>(() => [
  { label: t('plugins.list.addLink'), icon: Link, onSelect: () => openPlugins({ add: true }) },
  { label: t('plugins.list.addLocal'), icon: FolderPlus, onSelect: addLocal },
  { label: t('plugins.list.addRepo'), icon: FolderGit2, onSelect: () => { view.repoOpen = true } },
  { label: t('plugins.list.openDir'), icon: isTauri() ? FolderOpen : Copy, divider: true, onSelect: openDir },
])

/* ---- a plugin's page ---- */

const detail = computed(() => ws.settingsPage)
const root = ref<HTMLElement | null>(null)
const search = ref<{ focus: () => void } | null>(null)

function back() {
  const was = ws.settingsPage
  ws.settingsPage = null
  void nextTick(() => {
    const row = was ? root.value?.querySelector<HTMLElement>(`[data-plugin-row="${CSS.escape(was)}"] .sitem__open`) : null
    if (row) row.focus()
    else search.value?.focus()
  })
}

/* Into a plugin and back: start at the top. */
watch(detail, async () => {
  await nextTick()
  document.querySelector('.settings__scroll')?.scrollTo({ top: 0 })
})

function onKey(e: KeyboardEvent) {
  if (!detail.value || e.defaultPrevented || view.addOpen || view.asking || ws.settings !== 'plugins') return
  if (!(e.altKey && e.key === 'ArrowLeft') || e.ctrlKey || e.metaKey || e.shiftKey) return
  if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable]')) return
  e.preventDefault()
  back()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div ref="root">
    <PluginDetail v-if="detail" :id="detail" :key="detail" @back="back" @removed="back">
      <PluginsSafeMode />
    </PluginDetail>

    <SettingsSection v-else :title="t('settings.nav.plugins')" :description="t('settings.plugins.description')">
      <template #actions>
        <UiMenu :items="adding" placement="bottom-end" :width="248" :label="t('plugins.add.title')">
          <template #default="{ toggle }">
            <UiButton @click="toggle">{{ t('plugins.list.add') }}<ChevronDown class="btn__chev" /></UiButton>
          </template>
        </UiMenu>
      </template>

      <PluginsSafeMode />

      <div v-if="!query" class="sp__find">
        <UiSearch ref="search" v-model="view.text" :label="t('plugins.browse.search')" autocomplete="off" spellcheck="false" />
        <UiMenu :items="filters" placement="bottom-end" :width="232" :max-height="420" :label="t('plugins.browse.filter')">
          <template #default="{ toggle, open }">
            <UiIconButton :label="t('plugins.browse.filter')" :active="open || view.origin !== 'all' || !!view.tag" @click="toggle"><ListFilter /></UiIconButton>
          </template>
        </UiMenu>
        <UiButton v-if="view.origin !== 'all' || view.tag" size="sm" variant="ghost" @click="clearPluginFilters">{{ t('plugins.browse.clearFilters') }}</UiButton>
      </div>
      <p v-if="error" class="sp__say is-fail selectable" role="alert">{{ error }}</p>
      <p v-else-if="notice" class="sp__say selectable" role="status">{{ notice }}</p>

      <PluginsInstalled />
      <PluginsCatalog />
      <PluginsRepos />
    </SettingsSection>

    <PluginAddDialog />
    <PluginRepoDialog />
    <PluginInstallDialog />
  </div>
</template>

<style scoped>
.sp__find { display: flex; align-items: center; gap: 8px; padding: 0 24px; }
.sp__find > .m-box { flex: 1; }
.sp__say { margin: 8px 0 0; padding: 0 24px; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-muted); overflow-wrap: anywhere; }
.sp__say.is-fail { color: var(--ripe-error-fg); }
</style>
