<script setup lang="ts">
import { Link2, X } from 'lucide-vue-next'
import type { RunSource } from '~/types/orchestrationSource'
import { sourceReaders } from '~/composables/orchestratorImport'
import { openExternal } from '~/composables/useBackend'
import { useThreads } from '~/stores/threads'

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
  <div class="source">
    <Link2 :size="14" />
    <button type="button" :title="source.url || source.id" @click="open">
      <template v-if="source.kind === 'issue'">{{ source.repo }}#{{ source.id }} · </template>
      {{ source.title || source.id }}
    </button>
    <UiIconButton v-if="removable" size="sm" :label="t('setupUI.unlink')" @click="$emit('remove')"><X /></UiIconButton>
    <span v-if="failed" role="status">{{ t('setupUI.unavailable') }}</span>
  </div>
</template>

<style scoped>
.source { display: flex; align-items: center; gap: var(--space-2); color: var(--fg-muted); }
.source button:first-of-type { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--accent-ink); }
.source button:first-of-type:hover { text-decoration: underline; }
</style>
