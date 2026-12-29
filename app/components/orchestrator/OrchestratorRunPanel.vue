<script setup lang="ts">
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { orchestratorTabId } from '~/utils/orchestratorTabs'

/** The Run tool window: what stands behind the run in the project's tab, or behind what is chosen there (AppToolPanel draws the bar). */
const { t } = useI18n()
const ws = useWorkspace()
const shown = computed(() => shownHere(ws.activeProjectPath))
const drafting = computed(() => !!(shown.value.run ?? shownRun(ws.activeProjectPath)))
/** The setup is what the person is looking at: there is nothing to open. */
const there = computed(() => !!ws.activeProjectPath && useThreads().panes.some(p => p.threadId === orchestratorTabId(ws.activeProjectPath!)))
</script>

<template>
  <OrchestratorAside v-if="shown.old" :key="shown.old.id" :run="shown.old" />
  <SlicesPanel v-else-if="shown.run && shown.run.status !== 'draft'" :key="shown.run.id" :run="shown.run" />
  <div v-else class="m-tool">
    <div class="m-tool__b">
      <p class="m-note">{{ t(drafting ? 'slices.side.draft' : 'teamUI.side.empty') }}</p>
      <div v-if="!there" class="m-acts panel__go"><UiButton size="sm" @click="openOrchestrator(ws.activeProjectPath)">{{ t(drafting ? 'teamUI.side.open' : 'orchestrator.empty.setUp') }}</UiButton></div>
    </div>
  </div>
</template>

<style scoped>
.panel__go { padding: 4px 8px; }
</style>
