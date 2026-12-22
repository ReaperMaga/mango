<script setup lang="ts">
import type { InstalledPlugin, PluginCatalogEntry } from '~/types/ipc'
import type { PluginRunStatus } from '~/plugin-host/types'
import { usePlugins } from '~/stores/plugins'
import { usePluginRuntime } from '~/plugin-host/runtime'
import { dismissJob, jobLabel, openPlugins, updatePlugin, usePluginsView } from '~/composables/pluginsView'
import { builtInPluginNote } from '~/utils/builtIns'
import { filterCatalog } from '~/utils/pluginCatalog'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import PluginGlyph from './PluginGlyph.vue'
import PluginStatus from './PluginStatus.vue'

/**
 * Settings > Plugins: what is installed, a row each, opening its page. At a row's end is its switch, or the one
 * next step when there is one: its update, or starting it again after it failed. The rest is on its page.
 */
const { t } = useI18n()
const plugins = usePlugins()
const runtime = usePluginRuntime()
const view = usePluginsView()

const entry = (p: InstalledPlugin) => plugins.browseEntries.find(e => e.id === p.manifest.id) ?? null

/** An installed plugin as the search and the filters read it: its own words, the catalog's tags and origin. */
function asEntry(p: InstalledPlugin): PluginCatalogEntry {
  const { id, name, version, description = '', author = '' } = p.manifest
  const e = entry(p)
  return { id, name, version, description, author, tags: e?.tags ?? [], official: !!e?.official, repo: e?.repo, source: e?.source ?? { url: '', ref: null, subpath: null } }
}
const list = computed(() => {
  const hits = new Set(filterCatalog(plugins.installed.map(asEntry), { text: view.text, origin: view.origin, state: 'any', tag: view.tag }, () => true).map(e => e.id))
  return plugins.installed.filter(p => hits.has(p.manifest.id)).sort((a, b) => a.manifest.name.localeCompare(b.manifest.name))
})

interface Row { p: InstalledPlugin; id: string; builtIn: string | null; status: PluginRunStatus; error: string | null; update: string | null }
const rows = computed<Row[]>(() => list.value.map((p) => {
  const id = p.manifest.id
  const builtIn = builtInPluginNote(id) || null
  const state = runtime.states[id]
  const status = builtIn ? 'builtIn' : state?.status ?? (!p.enabled ? 'disabled' : runtime.safeMode ? 'paused' : 'loading')
  return { p, id, builtIn, status, error: status === 'error' || status === 'incompatible' ? state?.error ?? null : null, update: updateLabel(p) }
}))
/** What updating it would say: the last check's version, or the catalog's when it has another one. */
function updateLabel(p: InstalledPlugin): string | null {
  if (p.source.kind !== 'git') return null
  const found = plugins.updates[p.manifest.id]
  const listed = entry(p)?.version
  if (!found?.hasUpdate && (!listed || listed === p.manifest.version)) return null
  const v = found?.latestVersion ?? listed
  return v && v !== p.manifest.version ? t('plugins.updateTo', { version: v }) : t('plugins.update')
}

const busy = ref<string | null>(null)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const checking = ref(false)
async function run(work: () => Promise<unknown>) {
  error.value = null
  notice.value = null
  try { await work() } catch (e) { error.value = e instanceof Error ? e.message : String(e) }
}
async function onRow(id: string, work: () => Promise<unknown>) {
  busy.value = id
  await run(work)
  busy.value = null
}
async function checkAll() {
  checking.value = true
  await run(async () => {
    const infos = await plugins.checkUpdates(null)
    const failed = infos.filter(i => i.error)
    if (failed.length) error.value = t('plugins.list.notChecked', { list: failed.map(f => `${plugins.byId(f.id)?.manifest.name ?? f.id}: ${f.error}`).join('; ') }, failed.length)
    else if (!infos.some(i => i.hasUpdate)) notice.value = t('plugins.list.allCurrent')
  })
  checking.value = false
}
async function updateAll() {
  for (const p of plugins.installed) if (plugins.updates[p.manifest.id]?.hasUpdate) await updatePlugin(p.manifest.id)
}
</script>

<template>
  <SettingsGroup v-if="rows.length || (plugins.loaded && !plugins.installed.length) || plugins.loadError" :title="t('plugins.installed')" :aside="plugins.updateCount ? t('plugins.list.updates', plugins.updateCount) : undefined">
    <template v-if="plugins.installed.length" #actions>
      <UiButton v-if="plugins.updateCount > 1" size="sm" variant="ghost" @click="updateAll">{{ t('plugins.list.updateAll') }}</UiButton>
      <UiButton size="sm" variant="ghost" :loading="checking" @click="checkAll">{{ t('plugins.list.checkUpdates') }}</UiButton>
    </template>

    <SettingsItem
      v-for="r in rows"
      :key="r.id"
      :data-plugin-row="r.id"
      :name="r.p.manifest.name"
      :meta="[r.builtIn ?? r.p.manifest.description]"
      to
      @open="openPlugins({ detail: r.id })"
    >
      <template #icon><PluginGlyph :icon="entry(r.p)?.icon" /></template>

      <span v-if="r.builtIn" class="m-small m-quiet">{{ t('plugins.status.builtIn') }}</span>
      <UiButton v-else-if="view.jobs[r.id] && !view.jobs[r.id]!.error" loading>{{ jobLabel(view.jobs[r.id]!) }}</UiButton>
      <template v-else>
        <PluginStatus v-if="r.status !== 'active' && r.status !== 'disabled'" :status="r.status" />
        <UiButton v-if="r.update && r.p.enabled" @click="updatePlugin(r.id)">{{ r.update }}</UiButton>
        <UiButton v-else-if="r.status === 'error' && !runtime.safeMode" :loading="busy === r.id" @click="onRow(r.id, () => runtime.reload(r.id))">{{ t('plugins.reload') }}</UiButton>
        <UiSwitch
          v-else
          :model-value="r.p.enabled"
          :aria-label="r.p.manifest.name"
          :title="t(r.p.enabled ? 'plugins.turnOff' : 'plugins.turnOn', { name: r.p.manifest.name })"
          :disabled="busy === r.id"
          @update:model-value="v => onRow(r.id, () => plugins.setEnabled(r.id, v))"
        />
      </template>

      <template v-if="r.error || view.jobs[r.id]" #below>
        <p v-if="r.error" class="pi__line selectable" :class="r.status === 'incompatible' ? 'is-wait' : 'is-fail'">{{ r.error }}</p>
        <p v-if="view.jobs[r.id]?.error" class="pi__line is-fail selectable" role="alert">
          {{ view.jobs[r.id]!.error }}
          <UiButton size="sm" variant="ghost" @click="dismissJob(r.id)">{{ t('plugins.dismiss') }}</UiButton>
        </p>
        <p v-else-if="view.jobs[r.id]?.line" class="pi__line m-quiet m-mono selectable" aria-live="polite">{{ view.jobs[r.id]!.line }}</p>
      </template>
    </SettingsItem>

    <template v-if="plugins.loadError || error || notice || !rows.length" #note>
      <span v-if="plugins.loadError || error" class="is-fail selectable" role="alert">{{ plugins.loadError ? t('plugins.list.loadError', { error: plugins.loadError }) : error }}</span>
      <span v-else-if="notice" role="status">{{ notice }}</span>
      <span v-else>{{ t('plugins.list.empty') }}</span>
    </template>
  </SettingsGroup>
</template>

<style scoped>
.pi__line { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0; font-size: var(--text-xs); line-height: var(--lh-xs); overflow-wrap: anywhere; }
</style>
