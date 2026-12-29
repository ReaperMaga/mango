<script setup lang="ts">
import { parseOrchestratorTab } from '~/utils/orchestratorTabs'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'

/**
 * A project's Orchestrator, as a tab in the main pane. New runs are runs of slices (`components/slices/`). A run of the
 * earlier kind keeps its own view until it is put away; an earlier one can be looked at in its place.
 */
const props = defineProps<{ tabId: string; paneId: string; split: boolean; active: boolean }>()
const orch = useOrchestrator()
const slices = useSlices()
const { t } = useI18n()

const path = computed(() => parseOrchestratorTab(props.tabId)?.projectPath ?? '')
const run = computed(() => slices.current(path.value))
/** One of the earlier kind that may still be a draft. */
const before = computed(() => shownRun(path.value))
const shown = computed(() => shownHere(path.value))
/** An earlier run is looked at. */
const viewing = computed(() => { const r = shown.value.old ?? shown.value.run; return r?.archived ? r.id : null })

/* Without a run there is a draft. One of the earlier kind hands over what was written in it, and goes. */
watch([path, () => slices.loaded, () => props.active, run, before, shown], () => {
  if (!path.value || !slices.loaded || !props.active || viewing.value || shown.value.old || (run.value && run.value.status !== 'draft')) return
  const o = before.value?.status === 'draft' ? before.value : null
  if (!o) { if (!run.value) slices.draft(path.value); return }
  if (run.value?.goal.trim() && o.goal.trim()) return
  slices.draft(path.value, {
    ...(o.goal.trim() ? { goal: o.goal } : {}), ...(o.title ? { title: o.title } : {}), ...(o.goalAttachments?.length ? { attachments: o.goalAttachments } : {}),
    ...(o.source ? { source: o.source } : {}), ...(o.chatContext ? { chatContext: o.chatContext } : {}),
  })
  orch.remove(o.id)
}, { immediate: true })

const history = ref(false)
function view(id: string | null) {
  if (id) viewedRuns.set(path.value, id)
  else viewedRuns.delete(path.value)
}
</script>

<template>
  <section class="orc" :aria-label="t('orchestrator.name')">
    <OrchestratorRun v-if="shown.old" :key="shown.old.id" :run="shown.old" :pane-id="paneId" :active="active" @history="history = true" @back="view(null)" />
    <SlicesSetup v-else-if="shown.run?.status === 'draft' && !shown.run.archived" :key="`${shown.run.id} draft`" :run="shown.run" :active="active" @history="history = true" />
    <SlicesPage v-else-if="shown.run" :key="shown.run.id" :run="shown.run" :active="active" @history="history = true" @back="view(null)" />
    <OrchestratorHistory :open="history" :project-path="path" :viewing="viewing" @view="view" @close="history = false" />
  </section>
</template>

<style scoped>
.orc { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
</style>
