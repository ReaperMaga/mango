<script setup lang="ts">
import { Copy, ExternalLink, FolderOpen, MoreHorizontal, RefreshCw, RotateCw, Settings2, Trash2 } from 'lucide-vue-next'
import type { InstalledPlugin } from '~/types/ipc'
import type { MenuItem } from '~/types/ui'
import type { PluginRunStatus } from '~/plugin-host/types'
import { usePlugins } from '~/stores/plugins'
import { usePluginRuntime } from '~/plugin-host/runtime'
import { useWorkspace } from '~/stores/workspace'
import { call, isTauri, openExternal } from '~/composables/useBackend'
import { copyText, dismissJob, jobLabel, updatePlugin, usePluginsView } from '~/composables/pluginsView'
import { formatLocale } from '~/i18n'
import { builtInPluginNote } from '~/utils/builtIns'
import { repoLabel } from '~/utils/pluginSource'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import SettingsStatus from '~/components/settings/SettingsStatus.vue'
import SettingsSwitch from '~/components/settings/SettingsSwitch.vue'
import PluginGlyph from './PluginGlyph.vue'
import PluginStatus from './PluginStatus.vue'
import PluginSettingsForm from './PluginSettingsForm.vue'

/**
 * One installed plugin's page (Settings > Plugins › its name, `ws.settingsPage` = its id): its switch, run
 * state and description, its settings, where it came from and what it added, its own settings pages, its
 * log, and removing it (asked first). The default slot shows above the groups (safe mode).
 */
const props = defineProps<{ id: string }>()
const emit = defineEmits<{ back: []; removed: [] }>()

const { t } = useI18n()
const plugins = usePlugins()
const runtime = usePluginRuntime()
const ws = useWorkspace()
const view = usePluginsView()

onMounted(() => { void plugins.load(); void plugins.loadCatalog() })

const p = computed(() => plugins.byId(props.id))
const m = computed(() => p.value?.manifest)
const entry = computed(() => plugins.catalog?.catalog.plugins.find(e => e.id === props.id) ?? null)
const state = computed(() => runtime.states[props.id] ?? null)
const builtIn = computed(() => builtInPluginNote(props.id))
const status = computed<PluginRunStatus>(() => {
  if (builtIn.value) return 'builtIn'
  if (state.value) return state.value.status
  if (!p.value?.enabled) return 'disabled'
  return runtime.safeMode ? 'paused' : 'loading'
})
const job = computed(() => view.jobs[props.id] ?? null)
const update = computed(() => plugins.updates[props.id] ?? null)
const pages = computed(() => runtime.settingsPages.filter(s => s.pluginId === props.id))
const log = computed(() => runtime.logs[props.id] ?? [])
const changed = computed(() => Object.keys(plugins.settingsValues[props.id] ?? {}).length > 0)

const busy = ref<string | null>(null)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const removing = ref(false)
const root = ref<HTMLElement | null>(null)

/* Coming in from the list: focus starts at the way back. */
onMounted(() => {
  void nextTick(() => {
    if (!document.activeElement || document.activeElement === document.body) root.value?.querySelector<HTMLElement>('.spage__crumb')?.focus()
  })
})

async function run(what: string, work: () => Promise<unknown>) {
  busy.value = what
  error.value = null
  notice.value = null
  try {
    await work()
    return true
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    return false
  } finally {
    busy.value = null
  }
}

const setEnabled = (on: boolean) => run('toggle', () => plugins.setEnabled(props.id, on))
const reload = () => run('reload', () => runtime.reload(props.id))
async function check() {
  await run('check', async () => {
    const [info] = await plugins.checkUpdates([props.id])
    if (info?.error) throw new Error(t('plugins.detail.checkFailed', { error: info.error }))
    if (info && !info.hasUpdate) notice.value = t('plugins.detail.upToDate')
  })
}
async function openDir() {
  if (!isTauri()) return copyDir()
  await run('open', () => call('plugins_reveal', { id: props.id }))
}
async function copyDir() {
  if (p.value) notice.value = (await copyText(p.value.dir)) ? t('plugins.detail.copied') : null
}

/** Whether it saved documents: they stay, unless the box that then shows is ticked. */
const documents = ref(false)
const deleteDocuments = ref(false)
const removeAsk = (p: InstalledPlugin) => documents.value
  ? (p.source.kind === 'local' ? 'plugins.remove.askLocalDocuments' : 'plugins.remove.askDocuments')
  : (p.source.kind === 'local' ? 'plugins.remove.askLocal' : 'plugins.remove.ask')
function askRemove() {
  removing.value = true
  documents.value = deleteDocuments.value = false
  void plugins.documentCount(props.id).then((n) => { documents.value = n > 0 })
  void nextTick(() => root.value?.querySelector<HTMLElement>('.pd__ask [data-autofocus]')?.focus())
}
function keep() {
  removing.value = false
  void nextTick(() => root.value?.querySelector<HTMLElement>('[data-remove]')?.focus())
}
async function remove() {
  if (await run('remove', () => plugins.remove(props.id, deleteDocuments.value))) emit('removed')
}

/* ---------- about ---------- */

const source = computed(() => {
  const s = p.value?.source
  if (!s) return ''
  if (s.kind === 'local') return s.path
  return [repoLabel(s.url), s.subpath].filter(Boolean).join(' / ')
})
const fmtDate = (ts: number) => new Date(ts).toLocaleString(formatLocale(), { dateStyle: 'medium', timeStyle: 'short' })

const contributions = computed(() => Object.entries(state.value?.contributions ?? {})
  .filter(([, n]) => n > 0)
  .map(([k, n]) => t(`plugins.adds.${k}`, n))
  .join(', '))

const homepage = computed(() => {
  const h = m.value?.homepage ?? entry.value?.homepage
  return h && /^https?:\/\//i.test(h) ? h : null
})

/** The About group's "…": what is used less often than Reload and Open folder. */
const more = computed<MenuItem[]>(() => {
  const items: MenuItem[] = []
  if (!builtIn.value && p.value) {
    items.push(p.value.source.kind === 'git'
      ? { label: t('plugins.checkUpdate'), icon: RefreshCw, disabled: !!job.value && !job.value.error, onSelect: () => void check() }
      : { label: t('plugins.detail.readAgain'), icon: RefreshCw, disabled: !!job.value && !job.value.error, onSelect: () => void updatePlugin(props.id) })
  }
  items.push({ label: t('plugins.copyFolder'), icon: Copy, onSelect: () => void copyDir() })
  if (homepage.value) items.push({ label: t('plugins.detail.homepage'), icon: ExternalLink, onSelect: () => void openExternal(homepage.value!) })
  return items
})

/** The update row: what runs, what failed, or what there is to update to. */
const updateTitle = computed(() => {
  if (job.value) return job.value.error ? t('plugins.detail.updateFailed') : jobLabel(job.value)
  const v = update.value?.latestVersion
  return v && v !== m.value?.version ? t('plugins.detail.updateReady', { version: v }) : t('plugins.detail.updateLatest')
})

const time = (at: number) => new Date(at).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const crumbs = computed(() => [{ label: t('settings.nav.plugins'), onClick: () => emit('back') }])
</script>

<template>
  <div ref="root">
    <SettingsSection v-if="p && m" :title="m.name" :crumbs="crumbs">
      <template #actions>
        <SettingsSwitch
          v-if="!builtIn"
          :model-value="p.enabled"
          :aria-label="m.name"
          :title="p.enabled ? t('plugins.turnOff', { name: m.name }) : t('plugins.turnOn', { name: m.name })"
          :disabled="busy === 'toggle'"
          @update:model-value="setEnabled"
        />
      </template>
      <template #description>
        <template v-if="m.description">{{ m.description }}</template>
        <span class="pd__status">
          <PluginStatus :status="status" />
          <span class="pd__facts">
            <span class="tabular">{{ m.version }}</span>
            <span v-if="m.author">{{ t('plugins.detail.by', { author: m.author }) }}</span>
            <span v-if="entry?.official" :title="t('plugins.officialHint')">{{ t('plugins.official') }}</span>
            <span v-else-if="p.source.kind === 'local'">{{ t('plugins.localFolder') }}</span>
          </span>
        </span>
      </template>

      <slot />

      <!-- What is wrong, and the update: above everything else -->
      <SettingsGroup v-if="builtIn">
        <SettingsRow :label="t('plugins.status.builtIn')" :hint="builtIn" role="status" />
      </SettingsGroup>
      <SettingsGroup v-else-if="state?.error && (status === 'error' || status === 'incompatible')">
        <SettingsRow :label="status === 'incompatible' ? t('plugins.detail.incompatible') : t('plugins.detail.error')" role="alert">
          <template #label>
            <SettingsStatus :tone="status === 'incompatible' ? 'warn' : 'bad'" class="pd__word">{{ status === 'incompatible' ? t('plugins.detail.incompatible') : t('plugins.detail.error') }}</SettingsStatus>
          </template>
          <template #hint><span class="pd__why selectable">{{ state.error }}</span></template>
          <UiButton v-if="!job && p.enabled && !runtime.safeMode" size="sm" :loading="busy === 'reload'" @click="reload"><RotateCw v-if="busy !== 'reload'" />{{ t('plugins.reload') }}</UiButton>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup v-if="!builtIn && (job || update?.hasUpdate)">
        <SettingsRow :label="updateTitle">
          <template v-if="job?.error" #hint><span class="pd__bad selectable" role="alert">{{ job.error }}</span></template>
          <template v-else-if="job" #hint><span class="pd__mono selectable" aria-live="polite">{{ job.line || jobLabel(job) }}</span></template>
          <UiButton v-if="job && !job.error" size="sm" loading>{{ jobLabel(job) }}</UiButton>
          <template v-else>
            <UiButton v-if="job?.error" size="sm" variant="ghost" @click="dismissJob(id)">{{ t('plugins.dismiss') }}</UiButton>
            <UiButton v-if="update?.hasUpdate" size="sm" variant="primary" @click="updatePlugin(id)">
              {{ update.latestVersion && update.latestVersion !== m.version ? t('plugins.updateTo', { version: update.latestVersion }) : t('plugins.update') }}
            </UiButton>
          </template>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup v-if="m.settings?.length" :title="t('plugins.detail.settings')">
        <template #actions>
          <UiButton size="sm" variant="ghost" :disabled="!changed" @click="plugins.resetSettings(id)">{{ t('plugins.form.reset') }}</UiButton>
        </template>
        <PluginSettingsForm :plugin-id="id" :fields="m.settings" />
      </SettingsGroup>

      <SettingsGroup v-if="pages.length" :title="t('plugins.detail.pages')">
        <SettingsItem v-for="pg in pages" :key="pg.fullId" :name="pg.title" to @open="ws.openSettings(`plugin:${pg.fullId}`)">
          <template #icon><PluginGlyph v-if="pg.icon" :icon="pg.icon" /><Settings2 v-else /></template>
        </SettingsItem>
      </SettingsGroup>

      <SettingsGroup :title="t('plugins.detail.about')">
        <template #actions>
          <UiButton v-if="!builtIn" size="sm" variant="ghost" :disabled="!p.enabled || runtime.safeMode" :loading="busy === 'reload'" @click="reload"><RotateCw v-if="busy !== 'reload'" />{{ t('plugins.reload') }}</UiButton>
          <UiButton size="sm" variant="ghost" @click="openDir"><FolderOpen />{{ t('plugins.openFolder') }}</UiButton>
          <UiMenu :items="more" placement="bottom-end" :width="220" :label="t('plugins.list.actions', { name: m.name })">
            <template #default="{ toggle, open }">
              <UiIconButton size="sm" :label="t('plugins.list.more', { name: m.name })" :active="open" aria-haspopup="menu" @click="toggle"><MoreHorizontal /></UiIconButton>
            </template>
          </UiMenu>
        </template>

        <SettingsRow :label="p.source.kind === 'local' ? t('plugins.localFolder') : t('plugins.detail.source')">
          <span class="pd__val pd__mono selectable">{{ source }}</span>
        </SettingsRow>
        <SettingsRow v-if="p.source.kind === 'git' && p.source.ref" :label="t('plugins.branchOrTag')">
          <span class="pd__val pd__mono selectable">{{ p.source.ref }}</span>
        </SettingsRow>
        <SettingsRow v-if="p.commit" :label="t('plugins.commit')">
          <span class="pd__val pd__mono selectable" :title="p.commit">{{ p.commit.slice(0, 10) }}</span>
        </SettingsRow>
        <SettingsRow v-if="p.source.kind === 'git'" :label="t('plugins.folder')">
          <span class="pd__val pd__mono selectable">{{ p.dir }}</span>
        </SettingsRow>
        <SettingsRow :label="t('plugins.installed')">
          <span class="pd__val tabular">{{ p.updatedAt > p.installedAt + 1000 ? t('plugins.detail.updated', { installed: fmtDate(p.installedAt), updated: fmtDate(p.updatedAt) }) : fmtDate(p.installedAt) }}</span>
        </SettingsRow>
        <SettingsRow v-if="m.minAppVersion" :label="t('plugins.detail.needs')">
          <span class="pd__val">{{ t('plugins.detail.needsVersion', { version: m.minAppVersion }) }}</span>
        </SettingsRow>
        <SettingsRow :label="t('plugins.detail.adds')">
          <span class="pd__val">{{ contributions || (status === 'active' ? t('plugins.detail.addsNothing') : t('plugins.detail.addsLater')) }}</span>
        </SettingsRow>

        <template v-if="error || notice" #note>
          <span v-if="error" class="pd__bad selectable" role="alert">{{ error }}</span>
          <span v-else role="status">{{ notice }}</span>
        </template>
      </SettingsGroup>

      <SettingsGroup :title="t('plugins.detail.log')" bare>
        <template #actions>
          <UiButton size="sm" variant="ghost" :disabled="!log.length" @click="runtime.clearLog(id)">{{ t('plugins.detail.clear') }}</UiButton>
        </template>
        <ol v-if="log.length" class="pd__log selectable" :aria-label="t('plugins.detail.logLines')">
          <li v-for="(l, i) in log" :key="i" class="pd__line" :class="`is-${l.level}`">
            <span class="pd__time tabular">{{ time(l.at) }}</span>
            <span class="pd__level">{{ l.level }}</span>
            <span class="pd__text">{{ l.text }}</span>
          </li>
        </ol>
        <i18n-t v-else keypath="plugins.detail.logEmpty" tag="p" scope="global" class="pd__log pd__log--empty">
          <template #code><code>mango.log</code></template>
        </i18n-t>
      </SettingsGroup>

      <SettingsGroup>
        <SettingsRow :label="t('plugins.remove.label', { name: m.name })" :hint="p.source.kind === 'local' ? t('plugins.detail.removeHintLocal') : t('plugins.detail.removeHint')">
          <UiButton size="sm" variant="danger" data-remove :disabled="removing" @click="askRemove"><Trash2 />{{ t('plugins.detail.remove') }}</UiButton>
        </SettingsRow>
        <div v-if="removing" class="pd__ask" role="alertdialog" :aria-label="t('plugins.remove.label', { name: m.name })" @keydown.esc.stop.prevent="keep">
          <div class="pd__ask-body">
            <i18n-t :keypath="removeAsk(p)" tag="p" scope="global" class="pd__ask-text">
              <template #name><strong>{{ m.name }}</strong></template>
            </i18n-t>
            <label v-if="documents" class="pd__ask-docs">
              <span>{{ t('plugins.remove.documents') }}</span>
              <input v-model="deleteDocuments" type="checkbox" :disabled="busy === 'remove'">
            </label>
          </div>
          <div class="pd__ask-actions">
            <UiButton size="sm" variant="ghost" data-autofocus @click="keep">{{ t('plugins.remove.keep') }}</UiButton>
            <UiButton size="sm" variant="danger" :loading="busy === 'remove'" @click="remove">{{ t('plugins.remove.confirm') }}</UiButton>
          </div>
        </div>
      </SettingsGroup>
    </SettingsSection>

    <SettingsSection v-else :title="id" :crumbs="crumbs">
      <SettingsGroup>
        <SettingsRow :label="t('plugins.detail.gone')" />
      </SettingsGroup>
    </SettingsSection>
  </div>
</template>

<style scoped>
/* Under the description: the run state, then the version, author and origin, dot-separated. */
.pd__status { display: flex; flex-wrap: wrap; align-items: center; gap: 2px var(--space-3); margin-top: var(--space-2); }
.pd__facts { display: inline-flex; flex-wrap: wrap; font-size: var(--text-xs); color: var(--fg-faint); }
.pd__facts > * + *::before { content: '·'; margin: 0 6px; }
.pd__word { font-size: var(--text-md); }
.pd__why { white-space: pre-wrap; overflow-wrap: anywhere; }
.pd__bad { color: var(--ripe-error-fg); overflow-wrap: anywhere; }
.pd__mono { font-family: var(--font-mono); font-size: var(--text-xs); }
.pd__val { display: block; max-width: 100%; font-size: var(--text-sm); color: var(--fg-muted); overflow-wrap: anywhere; }

/* ---- log: the plugin's own lines, newest last ---- */
.pd__log {
  margin: 0;
  padding: 10px 12px;
  list-style: none;
  max-height: 280px;
  overflow: auto;
  background: var(--bg-inset);
  border-radius: var(--radius-md);
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.6;
}
.pd__log--empty { font-family: var(--font-sans); font-size: var(--text-xs); color: var(--fg-subtle); }
.pd__log--empty code { font-family: var(--font-mono); color: var(--fg-muted); }
.pd__line { display: grid; grid-template-columns: auto 5ch minmax(0, 1fr); gap: var(--space-3); }
.pd__time { color: var(--fg-faint); }
.pd__level { color: var(--fg-subtle); }
.pd__text { color: var(--fg-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
.pd__line.is-warn .pd__level, .pd__line.is-warn .pd__text { color: var(--ripe-waiting-fg); }
.pd__line.is-error .pd__level, .pd__line.is-error .pd__text { color: var(--ripe-error-fg); }

/* ---- remove, asked first under its row ---- */
.pd__ask {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-4);
  padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
}
.pd__ask-body { flex: 1 1 30ch; display: grid; gap: var(--space-2); }
.pd__ask-text { margin: 0; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.pd__ask-text strong { font-weight: 600; color: var(--fg); }
.pd__ask-docs { display: flex; align-items: center; gap: var(--space-2); font-size: var(--text-sm); color: var(--fg-muted); cursor: pointer; }
.pd__ask-docs input { flex: none; width: 14px; height: 14px; margin: 0; accent-color: var(--accent); }
.pd__ask-actions { display: flex; gap: var(--space-2); margin-left: auto; }
</style>
