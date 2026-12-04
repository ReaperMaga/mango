<script setup lang="ts">
import { ChevronDown, CircleAlert } from 'lucide-vue-next'
import type { PluginRepoListing } from '~/types/ipc'
import { on } from '~/composables/useBackend'
import { pluginJobId, usePlugins } from '~/stores/plugins'
import { usePluginsView } from '~/composables/pluginsView'
import { parsePluginSource } from '~/utils/pluginSource'

/**
 * Add plugin repository (Settings > Plugins > Browse): a repository link (a folder in it, a branch or tag) the
 * backend scans for plugins and saves (`plugins_repo_add`); its plugins then show in Browse. Nothing is installed.
 * Closing while it scans only hides the dialog: the repository is still saved when the scan succeeds.
 */
const emit = defineEmits<{ added: [listing: PluginRepoListing] }>()
const { t } = useI18n()
const plugins = usePlugins()
const view = usePluginsView()

const link = ref('')
const ref_ = ref('')
const folder = ref('')
const more = ref(false)
const tried = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
const lines = ref<string[]>([])
const linkId = useId()
const refId = useId()
const folderId = useId()

/** Each scan has a number; a dialog closed or reopened meanwhile ignores the old answer. */
let seq = 0

watch(() => view.repoOpen, (open) => {
  if (!open) return
  seq++
  link.value = ''
  ref_.value = ''
  folder.value = ''
  more.value = false
  tried.value = false
  busy.value = false
  error.value = null
  lines.value = []
})

const parsed = computed(() => parsePluginSource(link.value, { ref: ref_.value, subpath: folder.value }))
const fieldError = computed(() => (tried.value && !parsed.value.ok ? parsed.value.error : null))

async function add() {
  tried.value = true
  error.value = null
  const p = parsed.value
  if (!p.ok || busy.value) return
  const mine = ++seq
  const jobId = pluginJobId()
  busy.value = true
  lines.value = []
  const stop = await on('plugins://progress', (e) => {
    if (e.jobId !== jobId || mine !== seq) return
    const line = e.line.trim()
    if (!line) return
    // git rewrites one line while it counts: keep the latest of each kind.
    const head = line.replace(/[\d(].*$/, '')
    const last = lines.value[lines.value.length - 1]
    if (last && head && last.startsWith(head)) lines.value[lines.value.length - 1] = line
    else lines.value = [...lines.value.slice(-5), line]
  })
  try {
    const listing = await plugins.addRepo(p.source, jobId)
    if (mine !== seq) return
    view.repoOpen = false
    emit('added', listing)
  } catch (e) {
    if (mine !== seq) return
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    stop()
    if (mine === seq) busy.value = false
  }
}

function close() {
  seq++
  busy.value = false
  view.repoOpen = false
}
</script>

<template>
  <UiDialog :open="view.repoOpen" :title="t('plugins.repos.dialog.title')" :width="560" @close="close">
    <form id="plugin-repo-form" class="pr" @submit.prevent="add">
      <p class="pr__intro">{{ t('plugins.repos.dialog.intro') }}</p>

      <UiField :label="t('plugins.add.link')" :for="linkId" :error="fieldError">
        <input
          :id="linkId"
          v-model="link"
          class="input mono-input"
          type="text"
          placeholder="https://github.com/owner/plugins"
          spellcheck="false"
          autocomplete="off"
          :disabled="busy"
        >
      </UiField>

      <!-- What the link is read as, live -->
      <dl v-if="parsed.ok" class="pr__read" :aria-label="t('plugins.add.readAs')">
        <div><dt>{{ t('plugins.add.repository') }}</dt><dd class="selectable">{{ parsed.repo }}</dd></div>
        <div><dt>{{ t('plugins.branchOrTag') }}</dt><dd :class="{ 'is-default': !parsed.source.ref }">{{ parsed.source.ref ?? t('plugins.add.defaultBranch') }}</dd></div>
        <div><dt>{{ t('plugins.folder') }}</dt><dd :class="{ 'is-default': !parsed.source.subpath }">{{ parsed.source.subpath ?? t('plugins.add.everyPlugin') }}</dd></div>
      </dl>
      <p v-else-if="!fieldError && !parsed.empty" class="pr__hint" :class="{ 'is-local': parsed.local }">{{ parsed.error }}</p>
      <i18n-t v-else-if="!fieldError" keypath="plugins.add.hint" tag="p" scope="global" class="pr__hint">
        <template #ssh><code>git@host:owner/repo.git</code></template>
        <template #suffix><code>#branch:folder</code></template>
      </i18n-t>

      <button type="button" class="pr__more" :aria-expanded="more" @click="more = !more">
        <ChevronDown aria-hidden="true" :class="{ 'is-open': more }" />{{ t('plugins.add.more') }}
      </button>
      <div v-if="more" class="pr__fields">
        <UiField :label="t('plugins.add.ref')" :for="refId" :hint="t('plugins.add.refHint')">
          <input :id="refId" v-model="ref_" class="input mono-input" type="text" placeholder="main" spellcheck="false" autocomplete="off" :disabled="busy">
        </UiField>
        <UiField :label="t('plugins.folder')" :for="folderId" :hint="t('plugins.repos.dialog.folderHint')">
          <input :id="folderId" v-model="folder" class="input mono-input" type="text" placeholder="plugins" spellcheck="false" autocomplete="off" :disabled="busy">
        </UiField>
      </div>

      <div v-if="busy" class="pr__progress" aria-live="polite">
        <p class="pr__progress-title">{{ t('plugins.repos.dialog.checking') }}</p>
        <pre v-if="lines.length" class="pr__lines selectable">{{ lines.join('\n') }}</pre>
      </div>
      <p v-if="error" class="pr__error selectable" role="alert"><CircleAlert aria-hidden="true" /><span>{{ error }}</span></p>
    </form>

    <template #footer>
      <UiButton variant="ghost" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton type="submit" form="plugin-repo-form" variant="primary" :loading="busy">{{ t('plugins.repos.dialog.add') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.pr { display: grid; gap: var(--space-3); }
.pr :deep(.mono-input) { font-family: var(--font-mono); font-size: var(--text-xs); }
.pr code { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg-muted); }

.pr__intro { margin: 0; max-width: 62ch; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.pr__hint { margin: calc(var(--space-1) * -1) 0 0; font-size: var(--text-xs); color: var(--fg-subtle); text-wrap: pretty; }
.pr__hint.is-local { color: var(--ripe-waiting-fg); }

.pr__read {
  display: grid;
  gap: 2px;
  margin: calc(var(--space-1) * -1) 0 0;
  padding: var(--space-2) var(--space-3);
  background: var(--bg-inset);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-sm);
}
.pr__read > div { display: grid; grid-template-columns: 100px minmax(0, 1fr); gap: var(--space-2); align-items: baseline; }
.pr__read dt { font-size: var(--text-xs); color: var(--fg-subtle); }
.pr__read dd {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--fg);
}
.pr__read dd.is-default { font-family: var(--font-sans); color: var(--fg-faint); }

.pr__more {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 6px 0 2px;
  font-size: var(--text-xs);
  font-weight: 560;
  color: var(--fg-subtle);
  border-radius: var(--radius-xs);
}
.pr__more:hover { color: var(--fg); background: var(--bg-hover); }
.pr__more svg { width: 14px; height: 14px; stroke-width: 1.85; transform: rotate(-90deg); transition: transform var(--dur-fast) var(--ease-out); }
.pr__more svg.is-open { transform: none; }
.pr__fields { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3); }
.pr__fields :deep(.field + .field) { margin-top: 0; }

.pr__progress { display: grid; gap: var(--space-2); }
.pr__progress-title { margin: 0; font-size: var(--text-sm); color: var(--ripe-running-fg); }
.pr__lines {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  max-height: 120px;
  overflow: auto;
  background: var(--bg-inset);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-sm);
  font-family: var(--font-mono);
  font-size: var(--text-2xs);
  line-height: 1.55;
  color: var(--fg-subtle);
  white-space: pre-wrap;
}

.pr__error {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: 0;
  font-size: var(--text-sm);
  color: var(--ripe-error-fg);
}
.pr__error svg { flex: none; width: 15px; height: 15px; margin-top: 2px; stroke-width: 1.85; color: var(--ripe-error); }
.pr__error span { min-width: 0; overflow-wrap: anywhere; text-wrap: pretty; }
</style>
