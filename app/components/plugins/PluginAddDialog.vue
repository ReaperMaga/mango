<script setup lang="ts">
import type { PluginProbe } from '~/types/ipc'
import { useGitProgress } from '~/composables/gitProgress'
import { pluginJobId, usePlugins } from '~/stores/plugins'
import { openPlugins, usePluginsView } from '~/composables/pluginsView'
import { parsePluginSource } from '~/utils/pluginSource'
import PluginSourceFields from './PluginSourceFields.vue'

/**
 * Add plugin: a repository link (a folder in it, a branch or tag), checked first (`plugins_probe`), then
 * the plugins found in it to pick from, with a trust notice and the commit that will be installed.
 */
const { t } = useI18n()
const plugins = usePlugins()
const view = usePluginsView()

type Step = 'link' | 'probing' | 'pick' | 'installing'
const step = ref<Step>('link')
const link = ref('')
const ref_ = ref('')
const folder = ref('')
const tried = ref(false)
const error = ref<string | null>(null)
const { lines, follow } = useGitProgress()
const probe = ref<PluginProbe | null>(null)
const picked = ref<string[]>([])

/** Each probe has a number; a dialog closed or restarted meanwhile ignores the old answer. */
let seq = 0

watch(() => view.addOpen, (open) => {
  if (!open) return
  seq++
  step.value = 'link'
  link.value = view.addLink
  ref_.value = ''
  folder.value = ''
  tried.value = false
  error.value = null
  lines.value = []
  probe.value = null
  picked.value = []
})

const parsed = computed(() => parsePluginSource(link.value, { ref: ref_.value, subpath: folder.value }))

async function check() {
  tried.value = true
  error.value = null
  const p = parsed.value
  if (!p.ok) return
  const mine = ++seq
  const jobId = pluginJobId()
  step.value = 'probing'
  const stop = await follow(jobId, () => mine === seq)
  try {
    const result = await plugins.probe({ kind: 'git', ...p.source }, jobId)
    if (mine !== seq) return
    if (!result.candidates.length) {
      error.value = t('plugins.add.noneFound')
      step.value = 'link'
      return
    }
    probe.value = result
    picked.value = result.candidates.length === 1 ? [result.candidates[0]!.subpath] : result.candidates.filter(c => !c.installed).map(c => c.subpath)
    step.value = 'pick'
  } catch (e) {
    if (mine !== seq) return
    error.value = e instanceof Error ? e.message : String(e)
    step.value = 'link'
  } finally {
    stop()
  }
}

const allPicked = computed(() => !!probe.value && picked.value.length === probe.value.candidates.length)
function toggleAll() {
  picked.value = allPicked.value ? [] : probe.value?.candidates.map(c => c.subpath) ?? []
}

async function install() {
  if (!probe.value || !picked.value.length) return
  const mine = ++seq
  step.value = 'installing'
  error.value = null
  try {
    const added = await plugins.install(probe.value.probeId, picked.value)
    for (const a of added) if (!a.enabled) await plugins.setEnabled(a.manifest.id, true)
    if (mine !== seq) return
    view.addOpen = false
    openPlugins(added.length === 1 ? { detail: added[0]!.manifest.id } : {})
  } catch (e) {
    if (mine !== seq) return
    error.value = e instanceof Error ? e.message : String(e)
    step.value = 'pick'
  }
}

function back() {
  seq++
  step.value = 'link'
  error.value = null
}
function close() {
  seq++
  view.addOpen = false
}

const title = computed(() => (step.value === 'pick' || step.value === 'installing') && probe.value && probe.value.candidates.length > 1
  ? t('plugins.add.choose')
  : t('plugins.add.title'))
const installLabel = computed(() => (picked.value.length > 1 ? t('plugins.add.installMany', picked.value.length) : t('common.actions.install')))
</script>

<template>
  <UiDialog :open="view.addOpen" :title="title" :width="560" :dismissible="step !== 'installing'" @close="close">
    <form v-if="step === 'link' || step === 'probing'" id="plugin-add-form" class="pa" @submit.prevent="check">
      <PluginSourceFields
        v-model:link="link"
        v-model:branch="ref_"
        v-model:folder="folder"
        :tried="tried"
        :disabled="step === 'probing'"
        :folder-hint="t('plugins.add.folderHint')"
        placeholder="https://github.com/owner/repo"
        folder-placeholder="plugins/my-plugin"
      />
      <div v-if="step === 'probing'" aria-live="polite">
        <p class="pa__p">{{ t('plugins.add.checking') }}</p>
        <pre v-if="lines.length" class="m-code m-code--in pa__lines selectable">{{ lines.join('\n') }}</pre>
      </div>
      <p v-if="error" class="pa__p is-fail selectable" role="alert">{{ error }}</p>
    </form>

    <div v-else class="pa">
      <i18n-t :keypath="probe?.ref ? 'plugins.add.fromAt' : 'plugins.add.from'" tag="p" scope="global" class="pa__p">
        <template #repo><span class="m-mono selectable">{{ parsed.ok ? parsed.repo : probe?.url }}</span></template>
        <template #ref><span class="m-mono">{{ probe?.ref }}</span></template>
        <template #commit><span class="m-mono selectable" :title="probe?.commit">{{ probe?.commit.slice(0, 10) }}</span></template>
      </i18n-t>

      <div v-if="probe" class="pa__list" role="group" :aria-label="t('plugins.add.list')">
        <UiCheckbox v-if="probe.candidates.length > 1" :model-value="allPicked" :indeterminate="picked.length > 0 && !allPicked" :disabled="step === 'installing'" @update:model-value="toggleAll">
          <i18n-t keypath="plugins.add.selectAll" tag="span" scope="global">
            <template #count><span class="m-quiet tabular">{{ t('plugins.add.picked', { picked: picked.length, total: probe.candidates.length }) }}</span></template>
          </i18n-t>
        </UiCheckbox>
        <UiCheckbox v-for="c in probe.candidates" :key="c.subpath" v-model="picked" :value="c.subpath" :disabled="step === 'installing' || probe.candidates.length === 1">
          {{ c.manifest.name }} <span class="m-quiet tabular">{{ c.manifest.version }}</span>
          <span v-if="c.installed" class="is-wait"> · {{ t('plugins.add.replaces') }}</span>
          <span v-if="c.manifest.description" class="pa__sub">{{ c.manifest.description }}</span>
          <span class="pa__sub" :title="c.subpath || t('plugins.add.root')">
            <span class="m-mono">{{ c.manifest.id }}</span> · <span class="m-mono">{{ c.subpath || '/' }}</span><template v-if="c.manifest.author"> · {{ c.manifest.author }}</template>
          </span>
        </UiCheckbox>
      </div>

      <p class="pa__trust">{{ t('plugins.add.trust') }}</p>
      <p v-if="error" class="pa__p is-fail selectable" role="alert">{{ error }}</p>
    </div>

    <template #footer>
      <UiButton v-if="step === 'pick' || step === 'installing'" variant="ghost" class="pa__back" :disabled="step === 'installing'" @click="back">{{ t('common.actions.back') }}</UiButton>
      <UiButton variant="ghost" :disabled="step === 'installing'" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton v-if="step === 'link' || step === 'probing'" type="submit" form="plugin-add-form" variant="primary" :loading="step === 'probing'">{{ t('plugins.add.check') }}</UiButton>
      <UiButton v-else variant="primary" :loading="step === 'installing'" :disabled="!picked.length" @click="install">{{ installLabel }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.pa { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.pa__p { margin: 0; color: var(--fg-muted); overflow-wrap: anywhere; }
.pa__p.is-fail { color: var(--ripe-error-fg); }
.pa__lines { margin: 8px 0 0; }
.pa__list { display: grid; gap: 12px; }
.pa__sub { display: block; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); overflow-wrap: anywhere; }
.pa__trust { margin: 0; text-wrap: pretty; }
.pa__back { margin-right: auto; }
</style>
