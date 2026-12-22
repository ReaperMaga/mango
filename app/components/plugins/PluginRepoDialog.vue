<script setup lang="ts">
import { useGitProgress } from '~/composables/gitProgress'
import { pluginJobId, usePlugins } from '~/stores/plugins'
import { clearPluginFilters, usePluginsView } from '~/composables/pluginsView'
import { repoOrigin } from '~/utils/pluginCatalog'
import { parsePluginSource } from '~/utils/pluginSource'
import PluginSourceFields from './PluginSourceFields.vue'

/**
 * Add repository (Settings > Plugins): a repository link (a folder in it, a branch or tag) the backend scans for
 * plugins and saves (`plugins_repo_add`); its plugins then stand in the list, which shows only them at first. Nothing
 * is installed. Closing while it scans only hides the dialog: the repository is still saved when the scan succeeds.
 */
const { t } = useI18n()
const plugins = usePlugins()
const view = usePluginsView()

const link = ref('')
const ref_ = ref('')
const folder = ref('')
const tried = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
const { lines, follow } = useGitProgress()

/** Each scan has a number; a dialog closed or reopened meanwhile ignores the old answer. */
let seq = 0

watch(() => view.repoOpen, (open) => {
  if (!open) return
  seq++
  link.value = ''
  ref_.value = ''
  folder.value = ''
  tried.value = false
  busy.value = false
  error.value = null
  lines.value = []
})

const parsed = computed(() => parsePluginSource(link.value, { ref: ref_.value, subpath: folder.value }))

async function add() {
  tried.value = true
  error.value = null
  const p = parsed.value
  if (!p.ok || busy.value) return
  const mine = ++seq
  const jobId = pluginJobId()
  busy.value = true
  const stop = await follow(jobId, () => mine === seq)
  try {
    const listing = await plugins.addRepo(p.source, jobId)
    if (mine !== seq) return
    view.repoOpen = false
    clearPluginFilters()
    view.origin = repoOrigin(listing.repo.id)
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
      <p class="pr__p">{{ t('plugins.repos.dialog.intro') }}</p>
      <PluginSourceFields
        v-model:link="link"
        v-model:branch="ref_"
        v-model:folder="folder"
        :tried="tried"
        :disabled="busy"
        :folder-hint="t('plugins.repos.dialog.folderHint')"
        placeholder="https://github.com/owner/plugins"
        folder-placeholder="plugins"
      />
      <div v-if="busy" aria-live="polite">
        <p class="pr__p">{{ t('plugins.repos.dialog.checking') }}</p>
        <pre v-if="lines.length" class="m-code m-code--in pr__lines selectable">{{ lines.join('\n') }}</pre>
      </div>
      <p v-if="error" class="pr__p is-fail selectable" role="alert">{{ error }}</p>
    </form>

    <template #footer>
      <UiButton variant="ghost" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton type="submit" form="plugin-repo-form" variant="primary" :loading="busy">{{ t('plugins.repos.dialog.add') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.pr { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.pr__p { margin: 0; color: var(--fg-muted); text-wrap: pretty; overflow-wrap: anywhere; }
.pr__p.is-fail { color: var(--ripe-error-fg); }
.pr__lines { margin: 8px 0 0; }
</style>
