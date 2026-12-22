<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'
import { installFromCatalog, usePluginsView } from '~/composables/pluginsView'
import { repoLabel } from '~/utils/pluginSource'

/** The question before a plugin from the list is installed: where it comes from, and what it may do. */
const { t } = useI18n()
const view = usePluginsView()
const ws = useWorkspace()

const entry = computed(() => view.asking)
/** The words stay while the dialog goes away. */
const last = shallowRef(entry.value)
watch(entry, (e) => { if (e) last.value = e })
const from = computed(() => (last.value ? [repoLabel(last.value.source.url), last.value.source.subpath].filter(Boolean).join(' / ') : ''))

function install() {
  const e = entry.value
  view.asking = null
  if (e) void installFromCatalog(e)
}
/* Settings closed under it. */
watch(() => ws.settings, () => { view.asking = null })
</script>

<template>
  <UiDialog :open="!!entry" :title="t('plugins.browse.install', { name: last?.name ?? '' })" @close="view.asking = null">
    <p class="pid__from">{{ t('plugins.browse.from') }} <span class="m-mono selectable">{{ from }}</span></p>
    <p class="pid__trust">{{ t('plugins.browse.trust') }}</p>
    <template #footer>
      <UiButton variant="ghost" @click="view.asking = null">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" @click="install">{{ t('common.actions.install') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.pid__from { margin: 0 0 8px; color: var(--fg-muted); overflow-wrap: anywhere; }
.pid__trust { margin: 0; text-wrap: pretty; }
</style>
