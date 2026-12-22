<script setup lang="ts">
import { RefreshCw } from 'lucide-vue-next'
import type { PluginCatalogEntry } from '~/types/ipc'
import { usePlugins } from '~/stores/plugins'
import { filterCatalog } from '~/utils/pluginCatalog'
import { agoText, clearPluginFilters, dismissJob, jobLabel, openPlugins, repoName, usePluginsView } from '~/composables/pluginsView'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import PluginGlyph from './PluginGlyph.vue'

/**
 * Settings > Plugins: what can be installed, from the official catalog (`plugins/catalog.json` in Mango's repository)
 * and the repositories the user added. Install asks first (PluginInstallDialog); a row opens the plugin's page.
 */
const { t } = useI18n()
const plugins = usePlugins()
const view = usePluginsView()

const query = computed(() => ({ text: view.text, origin: view.origin, tag: view.tag }))
const shown = computed(() => filterCatalog(plugins.browseEntries, { ...query.value, state: 'available' }, id => !!plugins.byId(id)))
/** Nothing here and nothing above either: say so once. */
const nothing = computed(() => !filterCatalog(plugins.browseEntries, { ...query.value, state: 'any' }, () => true).length)
const filtered = computed(() => view.origin !== 'all' || !!view.tag)
/** The search or the filter leaves nothing anywhere: only the words that say so. */
const empty = computed(() => nothing.value && (filtered.value || !!view.text.trim()))
const failed = computed(() => plugins.repos.filter(r => r.error))
const refreshing = computed(() => plugins.catalogLoading || plugins.reposLoading)

const running = (e: PluginCatalogEntry) => view.jobs[e.id]
/** What the list says about itself, under it. */
const note = computed(() => {
  const text = view.text.trim()
  if (!plugins.catalog && plugins.catalogLoading) return t('plugins.browse.loading')
  if (!shown.value.length) {
    if (text && nothing.value) return t(filtered.value ? 'plugins.browse.noMatchBoth' : 'plugins.browse.noMatchText', { text })
    if (filtered.value && nothing.value) return t('plugins.browse.noMatchFilters')
    if (text || filtered.value) return t('plugins.browse.noMore')
    return plugins.browseEntries.length ? t('plugins.browse.allInstalled') : plugins.catalog ? t('plugins.browse.empty') : ''
  }
  return plugins.catalog && !plugins.catalog.stale ? t('plugins.browse.fetched', { ago: agoText(plugins.catalog.fetchedAt) }) : ''
})
</script>

<template>
  <SettingsGroup :title="empty ? undefined : t('plugins.browse.available')">
    <template v-if="!empty" #actions>
      <UiIconButton :label="t('plugins.browse.refresh')" :disabled="refreshing" @click="plugins.refreshBrowse()"><RefreshCw :class="{ 'pc__turn': refreshing }" /></UiIconButton>
    </template>

    <SettingsItem
      v-for="e in shown"
      :key="e.id"
      :data-plugin-row="e.id"
      :name="e.name"
      :meta="[e.description]"
      :keywords="e.tags.join(' ')"
      to
      @open="openPlugins({ detail: e.id })"
    >
      <template #icon><PluginGlyph :icon="e.icon" /></template>
      <UiButton v-if="running(e) && !running(e)!.error" loading>{{ jobLabel(running(e)!) }}</UiButton>
      <UiButton v-else :title="t('plugins.browse.install', { name: e.name })" @click="view.asking = e">{{ t('plugins.browse.installMore') }}</UiButton>

      <template v-if="running(e)?.error || running(e)?.line" #below>
        <p v-if="running(e)!.error" class="pc__line is-fail selectable" role="alert">
          {{ running(e)!.error }}
          <UiButton size="sm" variant="ghost" @click="dismissJob(e.id)">{{ t('plugins.dismiss') }}</UiButton>
        </p>
        <p v-else class="pc__line m-quiet m-mono selectable" aria-live="polite">{{ running(e)!.line }}</p>
      </template>
    </SettingsItem>

    <template #note>
      <span v-if="note" class="pc__note">{{ note }}</span>
      <span v-if="plugins.catalog?.stale" class="pc__note is-wait selectable" role="status">{{ t('plugins.browse.stale', { ago: agoText(plugins.catalog.fetchedAt), reason: plugins.catalog.stale }) }}</span>
      <span v-if="!plugins.catalog && plugins.catalogError" class="pc__note is-fail selectable" role="alert">{{ t('plugins.browse.loadError', { error: plugins.catalogError }) }}</span>
      <span v-if="failed.length" class="pc__note is-wait selectable" role="status">{{ t('plugins.browse.reposFailed', { list: failed.map(repoName).join(', ') }, failed.length) }}</span>
      <UiButton v-if="!plugins.catalog && plugins.catalogError" size="sm" class="pc__act" @click="plugins.loadCatalog(true)">{{ t('common.actions.retry') }}</UiButton>
      <UiButton v-else-if="empty" size="sm" class="pc__act" @click="clearPluginFilters">{{ t('plugins.browse.showAll') }}</UiButton>
    </template>
  </SettingsGroup>
</template>

<style scoped>
.pc__line { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); overflow-wrap: anywhere; }
.pc__note { display: block; overflow-wrap: anywhere; }
.pc__act { margin-top: 8px; }
.pc__turn { animation: pc-turn 0.9s linear infinite; }
@keyframes pc-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .pc__turn { animation: none; } }
</style>
