<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { useThreads } from '~/stores/threads'

/**
 * The one line over a work pane that shows a file: its path at the left (folder, then the name) with what is
 * worth knowing beside it, what can be done at the right. A pane beside another gets its close button here.
 */
const props = defineProps<{ file: string; paneId: string; split: boolean; active: boolean; title?: string }>()

const { t } = useI18n()
const threads = useThreads()

const cut = computed(() => props.file.lastIndexOf('/') + 1)
</script>

<template>
  <header class="m-bar gph" :class="{ 'is-idle': split && !active }">
    <h2 class="gph__path" :title="title ?? file"><span v-if="cut" class="gph__dir"><bdi>{{ file.slice(0, cut) }}</bdi></span><span class="m-name gph__name">{{ file.slice(cut) }}</span></h2>
    <span class="gph__meta"><slot /></span>
    <div class="m-bar__e">
      <slot name="actions" />
      <UiIconButton v-if="split" :label="t('git.closePane')" @click.stop="threads.closePane(paneId)"><X /></UiIconButton>
    </div>
  </header>
</template>

<style scoped>
.gph { padding-left: 16px; }
.gph.is-idle { color: var(--fg-muted); }
/* The folder gives way first, from its start: the end of a long path says more. */
.gph__path { display: flex; min-width: 0; margin: 0; font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: 400; white-space: nowrap; }
.gph__dir { flex: 0 1000 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; direction: rtl; }
.gph__name { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.gph__meta { display: flex; flex: 0 1 auto; align-items: center; gap: 8px; min-width: 0; margin: 0 8px; color: var(--fg-subtle); font-size: var(--text-xs); line-height: var(--lh-xs); white-space: nowrap; }
.gph__meta:empty { display: none; }
@container pane (max-width: 620px) {
  .gph__dir { display: none; }
}
</style>
