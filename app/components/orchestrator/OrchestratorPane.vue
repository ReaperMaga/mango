<script setup lang="ts">
import { parseOrchestratorTab } from '~/utils/orchestratorTabs'
import { useOrchestrator } from '~/stores/orchestrator'

/**
 * A project's Orchestrator, as a tab in the main pane: its current run (the setup while a draft, the run once started),
 * or an earlier one looked at in its place. With no run, it says what the Orchestrator does and offers to set up a team.
 */
const props = defineProps<{ tabId: string; paneId: string; split: boolean; active: boolean }>()
const orch = useOrchestrator()
const { t } = useI18n()

const path = computed(() => parseOrchestratorTab(props.tabId)?.projectPath ?? '')
const run = computed(() => shownRun(path.value))
const earlier = computed(() => orch.archivedFor(path.value).length)
const history = ref(false)
function view(id: string | null) {
  if (id) viewedRuns.set(path.value, id)
  else viewedRuns.delete(path.value)
}
</script>

<template>
  <section class="orc" :aria-label="t('orchestrator.name')">
    <OrchestratorSetup v-if="run?.status === 'draft' && !run.archived" :key="run.id" :run="run" @history="history = true" />
    <OrchestratorRun v-else-if="run" :key="run.id" :run="run" :pane-id="paneId" :active="active" @history="history = true" @back="view(null)" />
    <div v-else class="orc__empty">
      <div class="m-col">
        <h1 class="m-h1">{{ t('orchestrator.empty.title') }}</h1>
        <p class="m-second">{{ t('orchestrator.empty.body') }}</p>
        <div class="m-acts">
          <UiButton variant="primary" :loading="!!orch.looking[path]" @click="orch.enable(path)">{{ t('orchestrator.empty.setUp') }}</UiButton>
          <UiButton v-if="earlier" variant="ghost" @click="history = true">{{ t('orchestrator.history.title') }}</UiButton>
        </div>
      </div>
    </div>
    <OrchestratorHistory :open="history" :project-path="path" :viewing="run?.archived ? run.id : null" @view="view" @close="history = false" />
  </section>
</template>

<style scoped>
.orc { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.orc__empty { flex: 1; overflow: auto; padding: 12vh 0 48px; }
.orc__empty .m-col { padding: 0 24px; }
.orc__empty p { max-width: 62ch; margin: 8px 0 16px; font-size: var(--text-lg); line-height: var(--lh-lg); }
</style>
