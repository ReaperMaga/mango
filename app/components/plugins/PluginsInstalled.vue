<script setup lang="ts">
import { FolderPlus, Plus, RefreshCw, Store } from 'lucide-vue-next'
import type { InstalledPlugin } from '~/types/ipc'
import type { PluginRunStatus } from '~/plugin-host/types'
import { usePlugins } from '~/stores/plugins'
import { usePluginRuntime } from '~/plugin-host/runtime'
import { call, isTauri } from '~/composables/useBackend'
import { addLocalFolder, copyText, dismissJob, jobLabel, openPlugins, updatePlugin, usePluginsView } from '~/composables/pluginsView'
import { builtInPluginNote } from '~/utils/builtIns'
import { repoLabel } from '~/utils/pluginSource'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import SettingsSwitch from '~/components/settings/SettingsSwitch.vue'
import PluginGlyph from './PluginGlyph.vue'
import PluginStatus from './PluginStatus.vue'

/**
 * Settings > Plugins > Installed: every installed plugin as a row (its switch, run state, source and an
 * update when there is one), opening its own page; update checks for all of them in the group's header.
 * Reload, folders and Remove are on the plugin's page.
 */
const { t } = useI18n()
const plugins = usePlugins()
const runtime = usePluginRuntime()
const view = usePluginsView()

/* The catalog gives installed plugins their icon and says which are official. */
onMounted(() => { void plugins.load(); void plugins.loadCatalog() })

const busy = ref<string | null>(null)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const checking = ref(false)

const list = computed(() => [...plugins.installed].sort((a, b) => a.manifest.name.localeCompare(b.manifest.name)))
const entry = (p: InstalledPlugin) => plugins.catalog?.catalog.plugins.find(e => e.id === p.manifest.id) ?? null

function statusOf(p: InstalledPlugin): PluginRunStatus {
  if (builtInPluginNote(p.manifest.id)) return 'builtIn'
  const s = runtime.states[p.manifest.id]?.status
  if (s) return s
  if (!p.enabled) return 'disabled'
  return runtime.safeMode ? 'paused' : 'loading'
}
/** The switch says on and off; the word shows for every other state. */
const showStatus = (p: InstalledPlugin) => !['active', 'disabled'].includes(statusOf(p))
const errorOf = (p: InstalledPlugin) => {
  const st = runtime.states[p.manifest.id]
  return st && (st.status === 'error' || st.status === 'incompatible') ? st.error : null
}

function sourceText(p: InstalledPlugin) {
  if (p.source.kind === 'local') return p.source.path
  const parts = [repoLabel(p.source.url)]
  if (p.source.subpath) parts.push(p.source.subpath)
  return parts.join(' / ') + (p.source.ref ? ` @ ${p.source.ref}` : '')
}

const update = (p: InstalledPlugin) => plugins.updates[p.manifest.id]
const updateLabel = (p: InstalledPlugin) => {
  const v = update(p)?.latestVersion
  return v && v !== p.manifest.version ? t('plugins.updateTo', { version: v }) : t('plugins.update')
}

async function toggle(p: InstalledPlugin, on: boolean) {
  busy.value = p.manifest.id
  error.value = null
  notice.value = null
  try {
    await plugins.setEnabled(p.manifest.id, on)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = null
  }
}

async function checkAll() {
  checking.value = true
  error.value = null
  notice.value = null
  try {
    const infos = await plugins.checkUpdates(null)
    const failed = infos.filter(i => i.error)
    const found = infos.filter(i => i.hasUpdate).length
    if (failed.length) error.value = t('plugins.list.notChecked', { list: failed.map(f => `${plugins.byId(f.id)?.manifest.name ?? f.id}: ${f.error}`).join('; ') }, failed.length)
    else if (!found) notice.value = t('plugins.list.allCurrent')
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    checking.value = false
  }
}

async function updateAll() {
  for (const p of list.value) if (update(p)?.hasUpdate) await updatePlugin(p.manifest.id)
}

/** Shows the plugins folder in the file manager; the browser preview has none, so it copies the path. */
async function revealAll() {
  error.value = null
  notice.value = null
  try {
    if (isTauri()) {
      await call('plugins_reveal', { id: null })
      return
    }
    const dir = await call('plugins_dir', {})
    notice.value = (await copyText(dir)) ? t('plugins.list.copied', { path: dir }) : dir
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

const adding = ref(false)
async function addLocal() {
  adding.value = true
  error.value = null
  try {
    const id = await addLocalFolder()
    if (id) openPlugins({ detail: id })
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    adding.value = false
  }
}
</script>

<template>
  <p v-if="plugins.loadError" class="pi__line pi__line--top pi__line--bad selectable" role="alert">
    {{ t('plugins.list.loadError', { error: plugins.loadError }) }}
  </p>

  <SettingsGroup v-if="list.length" :aside="plugins.updateCount ? t('plugins.list.updates', plugins.updateCount) : undefined">
    <template #actions>
      <UiButton v-if="plugins.updateCount > 1" size="sm" variant="ghost" @click="updateAll">{{ t('plugins.list.updateAll') }}</UiButton>
      <UiButton size="sm" variant="ghost" :loading="checking" @click="checkAll"><RefreshCw v-if="!checking" />{{ t('plugins.list.checkUpdates') }}</UiButton>
    </template>

    <SettingsItem
      v-for="p in list"
      :key="p.manifest.id"
      :data-plugin-row="p.manifest.id"
      :name="p.manifest.name"
      :dim="!p.enabled && !builtInPluginNote(p.manifest.id)"
      :keywords="sourceText(p)"
      to
      @open="openPlugins({ detail: p.manifest.id })"
    >
      <template #icon><PluginGlyph :icon="entry(p)?.icon" /></template>
      <template #meta>
        <template v-if="builtInPluginNote(p.manifest.id)">
          <span>{{ t('plugins.status.builtIn') }}</span>
        </template>
        <template v-else>
          <span class="tabular">{{ p.manifest.version }}</span>
          <span v-if="p.source.kind === 'local'">{{ t('plugins.localFolder') }}</span>
          <span v-else-if="entry(p)?.official">{{ t('plugins.official') }}</span>
          <span class="pi__mono selectable">{{ sourceText(p) }}</span>
        </template>
      </template>

      <UiButton v-if="view.jobs[p.manifest.id] && !view.jobs[p.manifest.id]!.error" size="sm" loading>{{ jobLabel(view.jobs[p.manifest.id]!) }}</UiButton>
      <UiButton
        v-else-if="update(p)?.hasUpdate"
        size="sm"
        :title="update(p)?.latestVersion ? undefined : t('plugins.list.updateLatest')"
        @click="updatePlugin(p.manifest.id)"
      >
        {{ updateLabel(p) }}
      </UiButton>
      <PluginStatus v-if="showStatus(p) && !builtInPluginNote(p.manifest.id)" :status="statusOf(p)" />
      <SettingsSwitch
        v-if="!builtInPluginNote(p.manifest.id)"
        :model-value="p.enabled"
        :aria-label="p.manifest.name"
        :title="p.enabled ? t('plugins.turnOff', { name: p.manifest.name }) : t('plugins.turnOn', { name: p.manifest.name })"
        :disabled="busy === p.manifest.id"
        @update:model-value="v => toggle(p, v)"
      />

      <template v-if="builtInPluginNote(p.manifest.id) || errorOf(p) || view.jobs[p.manifest.id]" #below>
        <p v-if="builtInPluginNote(p.manifest.id)" class="pi__line selectable">{{ builtInPluginNote(p.manifest.id) }}</p>
        <p v-else-if="errorOf(p)" class="pi__line selectable" :class="statusOf(p) === 'incompatible' ? 'pi__line--warn' : 'pi__line--bad'">{{ errorOf(p) }}</p>
        <p v-if="view.jobs[p.manifest.id]?.error" class="pi__line pi__line--bad selectable" role="alert">
          {{ view.jobs[p.manifest.id]!.error }}
          <button type="button" class="pi__link" @click="dismissJob(p.manifest.id)">{{ t('plugins.dismiss') }}</button>
        </p>
        <p v-else-if="view.jobs[p.manifest.id]" class="pi__line pi__line--mono selectable" aria-live="polite">
          {{ view.jobs[p.manifest.id]!.line || jobLabel(view.jobs[p.manifest.id]!) }}
        </p>
      </template>
    </SettingsItem>

    <template #note>
      <span v-if="error" class="pi__note pi__line--bad selectable" role="alert">
        {{ error }}
        <button type="button" class="pi__link" @click="error = null">{{ t('plugins.dismiss') }}</button>
      </span>
      <span v-else-if="notice" class="pi__note selectable" role="status">{{ notice }}</span>
      <span class="pi__note">
        {{ t('plugins.list.foot') }}
        <button type="button" class="pi__link" @click="revealAll">{{ t('plugins.list.openDir') }}</button>
      </span>
    </template>
  </SettingsGroup>

  <SettingsGroup v-else-if="plugins.loaded">
    <div class="pi__empty">
      <p class="pi__empty-text">{{ t('plugins.list.empty') }}</p>
      <div class="pi__empty-actions">
        <UiButton size="sm" variant="primary" @click="openPlugins({ tab: 'browse' })"><Store />{{ t('plugins.list.browse') }}</UiButton>
        <UiButton size="sm" @click="openPlugins({ add: true })"><Plus />{{ t('plugins.addFromLink') }}</UiButton>
        <UiButton size="sm" variant="ghost" :loading="adding" @click="addLocal"><FolderPlus v-if="!adding" />{{ t('plugins.list.addLocal') }}</UiButton>
      </div>
    </div>
    <template v-if="error" #note>
      <span class="pi__note pi__line--bad selectable" role="alert">{{ error }}</span>
    </template>
  </SettingsGroup>
</template>

<style scoped>
.pi__line { margin: 0; font-size: var(--text-xs); line-height: 1.45; color: var(--fg-subtle); overflow-wrap: anywhere; text-wrap: pretty; }
.pi__line + .pi__line { margin-top: 2px; }
.pi__line--bad { color: var(--ripe-error-fg); }
.pi__line--warn { color: var(--ripe-waiting-fg); }
.pi__line--mono { font-family: var(--font-mono); font-size: 11px; }
.pi__line--top { margin-bottom: var(--space-3); }
.pi__mono { font-family: var(--font-mono); font-size: 11px; }

.pi__note { display: block; }
.pi__note + .pi__note { margin-top: var(--space-1); }
.pi__link {
  font-size: inherit;
  color: var(--fg-muted);
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-color: var(--line-strong);
  border-radius: var(--radius-xs);
}
.pi__link:hover { color: var(--fg); }

.pi__empty { display: grid; justify-items: start; gap: var(--space-3); padding: var(--space-4); }
.pi__empty-text { margin: 0; max-width: 62ch; font-size: var(--text-sm); color: var(--fg-subtle); text-wrap: pretty; }
.pi__empty-actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
</style>
