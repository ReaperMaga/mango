<script setup lang="ts">
import { FolderGit2, ListFilter, Trash2 } from 'lucide-vue-next'
import type { PluginRepoListing } from '~/types/ipc'
import { usePlugins } from '~/stores/plugins'
import { agoText, repoShort, usePluginsView } from '~/composables/pluginsView'
import { repoOrigin } from '~/utils/pluginCatalog'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'

/** Settings > Plugins: the repositories the user added to the list, with what each holds, and removing one. */
const { t } = useI18n()
const plugins = usePlugins()
const view = usePluginsView()

const at = (r: PluginRepoListing) => (r.repo.ref && r.repo.subpath ? `${r.repo.ref}:${r.repo.subpath}` : r.repo.ref ?? r.repo.subpath ?? '')
function meta(r: PluginRepoListing) {
  const read = plugins.reposLoading ? plugins.reposLine || t('plugins.repos.refreshing')
    : r.error ? null
      : r.scannedAt ? t('plugins.repos.scanned', { ago: agoText(r.scannedAt) }) : t('plugins.repos.never')
  return [r.entries.length ? t('plugins.repos.plugins', r.entries.length) : t('plugins.repos.noPlugins'), at(r), read]
}
const only = (r: PluginRepoListing) => view.origin === repoOrigin(r.repo.id)
function show(r: PluginRepoListing) {
  view.origin = only(r) ? 'all' : repoOrigin(r.repo.id)
  if (only(r)) document.querySelector('.settings__scroll')?.scrollTo({ top: 0 })
}

const asking = ref<PluginRepoListing | null>(null)
const removing = ref(false)
const error = ref<string | null>(null)
function ask(r: PluginRepoListing) {
  asking.value = r
  error.value = null
}
async function remove() {
  if (!asking.value) return
  removing.value = true
  error.value = null
  try {
    await plugins.removeRepo(asking.value.repo.id)
    asking.value = null
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    removing.value = false
  }
}
</script>

<template>
  <SettingsGroup v-if="plugins.repos.length || plugins.reposError" :title="t('plugins.repos.title')">
    <SettingsItem v-for="r in plugins.repos" :key="r.repo.id" :name="repoShort(r.repo.url)" :meta="meta(r)" :keywords="r.repo.url" :title="r.repo.url">
      <template #icon><FolderGit2 /></template>
      <UiIconButton :label="t('plugins.repos.show')" :active="only(r)" :disabled="!r.entries.length" @click="show(r)"><ListFilter /></UiIconButton>
      <UiIconButton :label="t('plugins.repos.remove', { repo: repoShort(r.repo.url) })" @click="ask(r)"><Trash2 /></UiIconButton>
      <template v-if="r.error" #below><p class="pr__bad selectable">{{ t('plugins.repos.failed', { error: r.error }) }}</p></template>
    </SettingsItem>
    <template #note>
      <span v-if="plugins.reposError" class="is-fail selectable" role="alert">{{ t('plugins.repos.loadError', { error: plugins.reposError }) }}</span>
      <template v-else>{{ t('plugins.repos.note') }}</template>
    </template>

    <UiDialog :open="!!asking" :title="asking ? t('plugins.repos.remove', { repo: repoShort(asking.repo.url) }) : ''" :width="440" :dismissible="!removing" @close="asking = null">
      <p class="pr__say">{{ t('plugins.repos.ask') }}</p>
      <p v-if="error" class="pr__bad selectable" role="alert">{{ error }}</p>
      <template #footer>
        <UiButton variant="ghost" :disabled="removing" @click="asking = null">{{ t('plugins.remove.keep') }}</UiButton>
        <UiButton variant="danger" :loading="removing" @click="remove">{{ t('plugins.repos.confirm') }}</UiButton>
      </template>
    </UiDialog>
  </SettingsGroup>
</template>

<style scoped>
.pr__say { margin: 0; color: var(--fg-muted); text-wrap: pretty; }
.pr__bad { margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--ripe-error-fg); overflow-wrap: anywhere; }
.pr__say + .pr__bad { margin-top: 8px; }
</style>
