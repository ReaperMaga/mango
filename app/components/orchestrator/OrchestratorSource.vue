<script setup lang="ts">
import { Link2, X } from 'lucide-vue-next'
import type { RunSource } from '~/types/orchestrationSource'
import { sourceReaders } from '~/composables/orchestratorImport'
import { openExternal } from '~/composables/useBackend'
import { useThreads } from '~/stores/threads'

/** Where a run's goal came from: the chat, issue or failed job, opened with a click. */
const props = defineProps<{ source: RunSource; removable?: boolean }>()
defineEmits<{ remove: [] }>()
const { t } = useI18n()
const threads = useThreads()
const failed = ref(false)
async function open() {
  failed.value = false
  const s = props.source
  try {
    if (s.kind === 'chat' && threads.byId(s.id)) return threads.show(s.id)
    if (s.pluginId && await sourceReaders.get(s.pluginId)?.(s.id)) return
    if (s.url?.startsWith('https://')) return await openExternal(s.url)
  } catch { /* Missing plugin, removed item or a broken link. */ }
  failed.value = true
}
</script>

<template>
  <div class="src">
    <Link2 aria-hidden="true" />
    <button type="button" class="m-cut" :title="source.url || source.id" @click="open">{{ source.kind === 'issue' ? `${source.repo}#${source.id} · ` : '' }}{{ source.title || source.id }}</button>
    <span v-if="failed" class="m-small m-quiet" role="status">{{ t('setupUI.unavailable') }}</span>
    <UiIconButton v-if="removable" :label="t('setupUI.unlink')" @click="$emit('remove')"><X /></UiIconButton>
  </div>
</template>

<style scoped>
.src { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: var(--h-row); color: var(--fg-muted); }
.src > svg { flex: none; width: 16px; height: 16px; stroke-width: 1.75; }
.src button:hover { color: var(--fg); }
</style>
