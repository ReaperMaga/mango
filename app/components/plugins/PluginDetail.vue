<script setup lang="ts">
import { Copy, ExternalLink, FolderOpen, MoreHorizontal, RefreshCw, RotateCw, Settings2 } from 'lucide-vue-next'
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
import PluginGlyph from './PluginGlyph.vue'
import PluginStatus from './PluginStatus.vue'
import PluginSettingsForm from './PluginSettingsForm.vue'

/**
 * A plugin's page (Settings > Plugins › its name, `ws.settingsPage` = its id). Installed: its switch, its settings and
 * settings pages, what it adds and where it came from, its log, and removing it (asked first). Not installed yet:
 * what the catalog says about it, and Install. The default slot shows above the groups (safe mode).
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
const entry = computed(() => plugins.browseEntries.find(e => e.id === props.id) ?? null)
const state = computed(() => runtime.states[props.id] ?? null)
const builtIn = computed(() => builtInPluginNote(props.id))
const status = computed<PluginRunStatus>(() => {
  if (builtIn.value) return 'builtIn'
  if (state.value) return state.value.status
  if (!p.value?.enabled) return 'disabled'
  return runtime.safeMode ? 'paused' : 'loading'
})
const showError = computed(() => !!state.value?.error && (status.value === 'error' || status.value === 'incompatible'))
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
    if (!document.activeElement || document.activeElement === document.body) root.value?.querySelector<HTMLElement>('.m-crumb')?.focus()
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
}
async function remove() {
  const done = await run('remove', () => plugins.remove(props.id, deleteDocuments.value))
  removing.value = false
  if (done) emit('removed')
}

/* ---------- about ---------- */

const source = computed(() => {
  const s = p.value?.source ?? entry.value?.source
  if (!s) return ''
  if ('path' in s) return s.path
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

interface Fact { name: string; value: string; code?: boolean; title?: string }
const facts = computed<Fact[]>(() => {
  const i = p.value
  const e = entry.value
  const version = m.value?.version ?? e?.version
  const author = m.value?.author ?? e?.author
  const needs = m.value?.minAppVersion ?? e?.minAppVersion
  const src = i?.source ?? e?.source
  const adds = contributions.value || t(status.value === 'active' ? 'plugins.detail.addsNothing' : 'plugins.detail.addsLater')
  return [
    i && !builtIn.value && { name: t('plugins.detail.adds'), value: adds },
    version && { name: t('plugins.detail.version'), value: version },
    author && { name: t('plugins.detail.author'), value: e?.official ? `${author} · ${t('plugins.official')}` : author, title: e?.official ? t('plugins.officialHint') : undefined },
    source.value && { name: i?.source.kind === 'local' ? t('plugins.localFolder') : t('plugins.detail.source'), value: source.value, code: true },
    src && 'ref' in src && src.ref && { name: t('plugins.branchOrTag'), value: src.ref, code: true },
    i?.commit && { name: t('plugins.commit'), value: i.commit.slice(0, 10), code: true, title: i.commit },
    i?.source.kind === 'git' && { name: t('plugins.folder'), value: i.dir, code: true },
    i && { name: t('plugins.installed'), value: i.updatedAt > i.installedAt + 1000 ? t('plugins.detail.updated', { installed: fmtDate(i.installedAt), updated: fmtDate(i.updatedAt) }) : fmtDate(i.installedAt) },
    needs && { name: t('plugins.detail.needs'), value: t('plugins.detail.needsVersion', { version: needs }) },
    !i && e?.tags.length && { name: t('plugins.browse.tag'), value: e.tags.join(', ') },
  ].filter((f): f is Fact => !!f)
})

/** The About group's "…": its folder, its page, and reading it again. */
const more = computed<MenuItem[]>(() => {
  const items: MenuItem[] = [
    { label: t('plugins.openFolder'), icon: FolderOpen, onSelect: () => void openDir() },
    { label: t('plugins.copyFolder'), icon: Copy, onSelect: () => void copyDir() },
  ]
  if (homepage.value) items.push({ label: t('plugins.detail.homepage'), icon: ExternalLink, onSelect: () => void openExternal(homepage.value!) })
  if (!builtIn.value && p.value) items.push({ label: t('plugins.reload'), icon: RotateCw, divider: true, disabled: !p.value.enabled || runtime.safeMode || busy.value === 'reload', onSelect: () => void reload() })
  if (!builtIn.value && p.value) {
    items.push(p.value.source.kind === 'git'
      ? { label: t('plugins.checkUpdate'), icon: RefreshCw, disabled: !!job.value && !job.value.error, onSelect: () => void check() }
      : { label: t('plugins.detail.readAgain'), icon: RefreshCw, disabled: !!job.value && !job.value.error, onSelect: () => void updatePlugin(props.id) })
  }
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
    <SettingsSection v-if="p && m" :title="m.name" :description="m.description" :crumbs="crumbs">
      <template #actions>
        <PluginStatus v-if="status !== 'active' && status !== 'disabled'" :status="status" />
        <UiSwitch
          v-if="!builtIn"
          :model-value="p.enabled"
          :aria-label="m.name"
          :title="t(p.enabled ? 'plugins.turnOff' : 'plugins.turnOn', { name: m.name })"
          :disabled="busy === 'toggle'"
          @update:model-value="setEnabled"
        />
      </template>

      <slot />

      <!-- What is wrong, and the update: above everything else -->
      <SettingsGroup v-if="builtIn || showError || job || update?.hasUpdate">
        <SettingsRow v-if="builtIn" :label="t('plugins.status.builtIn')" :hint="builtIn" role="status" />
        <SettingsRow v-if="showError" :label="t(status === 'incompatible' ? 'plugins.detail.incompatible' : 'plugins.detail.error')" role="alert">
          <template #hint><span class="pd__why selectable" :class="status === 'incompatible' ? 'is-wait' : 'is-fail'">{{ state?.error }}</span></template>
          <UiButton v-if="!job && p.enabled && !runtime.safeMode" :loading="busy === 'reload'" @click="reload">{{ t('plugins.reload') }}</UiButton>
        </SettingsRow>
        <SettingsRow v-if="!builtIn && (job || update?.hasUpdate)" :label="updateTitle">
          <template v-if="job?.error" #hint><span class="is-fail selectable" role="alert">{{ job.error }}</span></template>
          <template v-else-if="job?.line" #hint><span class="m-mono selectable" aria-live="polite">{{ job.line }}</span></template>
          <UiButton v-if="job && !job.error" loading>{{ jobLabel(job) }}</UiButton>
          <template v-else>
            <UiButton v-if="job?.error" variant="ghost" @click="dismissJob(id)">{{ t('plugins.dismiss') }}</UiButton>
            <UiButton v-if="update?.hasUpdate" variant="primary" @click="updatePlugin(id)">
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
          <UiMenu :items="more" placement="bottom-end" :width="232" :label="t('plugins.list.actions', { name: m.name })">
            <template #default="{ toggle, open }">
              <UiIconButton :label="t('plugins.list.more', { name: m.name })" :active="open" @click="toggle"><MoreHorizontal /></UiIconButton>
            </template>
          </UiMenu>
        </template>
        <dl class="pd__facts">
          <div v-for="f in facts" :key="f.name" class="m-it is-flat">
            <dt>{{ f.name }}</dt>
            <dd class="selectable" :class="{ 'm-mono': f.code }" :title="f.title">{{ f.value }}</dd>
          </div>
        </dl>
        <template v-if="error || notice" #note>
          <span v-if="error" class="is-fail selectable" role="alert">{{ error }}</span>
          <span v-else role="status">{{ notice }}</span>
        </template>
      </SettingsGroup>

      <SettingsGroup :title="t('plugins.detail.log')" bare>
        <template v-if="log.length" #actions>
          <UiButton size="sm" variant="ghost" @click="runtime.clearLog(id)">{{ t('plugins.detail.clear') }}</UiButton>
        </template>
        <ol v-if="log.length" class="m-code pd__log selectable" :aria-label="t('plugins.detail.logLines')">
          <li v-for="(l, i) in log" :key="i" :class="{ 'is-wait': l.level === 'warn', 'is-fail': l.level === 'error' }">
            <span class="m-quiet tabular">{{ time(l.at) }}</span><span>{{ l.level }}</span><span>{{ l.text }}</span>
          </li>
        </ol>
        <i18n-t v-else keypath="plugins.detail.logEmpty" tag="p" scope="global" class="pd__empty">
          <template #code><code>mango.log</code></template>
        </i18n-t>
      </SettingsGroup>

      <SettingsGroup class="pd__end">
        <SettingsRow :label="t('plugins.remove.label', { name: m.name })" :hint="t(p.source.kind === 'local' ? 'plugins.detail.removeHintLocal' : 'plugins.detail.removeHint')">
          <UiButton variant="danger" @click="askRemove">{{ t('plugins.detail.removeMore') }}</UiButton>
        </SettingsRow>
      </SettingsGroup>

      <UiDialog :open="removing" :title="t('plugins.remove.label', { name: m.name })" :width="440" :dismissible="busy !== 'remove'" @close="removing = false">
        <p class="pd__ask">{{ t(removeAsk(p)) }}</p>
        <UiCheckbox v-if="documents" v-model="deleteDocuments" class="pd__docs" :label="t('plugins.remove.documents')" :disabled="busy === 'remove'" />
        <template #footer>
          <UiButton variant="ghost" :disabled="busy === 'remove'" @click="removing = false">{{ t('plugins.remove.keep') }}</UiButton>
          <UiButton variant="danger" :loading="busy === 'remove'" @click="remove">{{ t('plugins.remove.confirm') }}</UiButton>
        </template>
      </UiDialog>
    </SettingsSection>

    <!-- In the list, not installed yet -->
    <SettingsSection v-else-if="entry" :title="entry.name" :description="entry.description" :crumbs="crumbs">
      <template #actions>
        <UiButton v-if="job && !job.error" loading>{{ jobLabel(job) }}</UiButton>
        <UiButton v-else variant="primary" @click="view.asking = entry">{{ t('plugins.browse.installMore') }}</UiButton>
      </template>
      <SettingsGroup :title="t('plugins.detail.about')">
        <template v-if="homepage" #actions>
          <UiButton size="sm" variant="ghost" @click="openExternal(homepage)">{{ t('plugins.detail.homepage') }}</UiButton>
        </template>
        <dl class="pd__facts">
          <div v-for="f in facts" :key="f.name" class="m-it is-flat">
            <dt>{{ f.name }}</dt>
            <dd class="selectable" :class="{ 'm-mono': f.code }" :title="f.title">{{ f.value }}</dd>
          </div>
        </dl>
        <template #note>
          <span v-if="job?.error" class="is-fail selectable" role="alert">{{ job.error }}</span>
          <span v-else-if="job?.line" class="m-mono" aria-live="polite">{{ job.line }}</span>
          <template v-else>{{ t('plugins.browse.trust') }}</template>
        </template>
      </SettingsGroup>
    </SettingsSection>

    <SettingsSection v-else :title="id" :description="t('plugins.detail.gone')" :crumbs="crumbs" />
  </div>
</template>

<style scoped>
.pd__why { white-space: pre-wrap; }
.pd__facts { margin: 0; }
.pd__facts dd { grid-column: 2 / -1; margin: 0; padding: 10px 0; color: var(--fg-muted); overflow-wrap: anywhere; }
.pd__log { max-height: 280px; margin: 0; overflow: auto; list-style: none; }
.pd__log li { display: grid; grid-template-columns: auto 5ch minmax(0, 1fr); gap: 16px; }
.pd__empty { margin: 0; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); }
.pd__end { margin-top: 32px; }
.pd__ask { margin: 0; color: var(--fg-muted); text-wrap: pretty; }
.pd__docs { margin-top: 16px; }
</style>
