<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'

/** The Run tool window: the team of the project's run, or the step chosen in its graph (AppToolPanel draws the bar). */
const { t } = useI18n()
const ws = useWorkspace()
const run = computed(() => shownRun(ws.activeProjectPath))
</script>

<template>
  <OrchestratorAside v-if="run && run.status !== 'draft'" :key="run.id" :run="run" />
  <div v-else class="m-tool">
    <div class="m-tool__b">
      <p class="m-note">{{ t(run ? 'teamUI.side.draft' : 'teamUI.side.empty') }}</p>
      <div class="m-acts panel__go"><UiButton size="sm" @click="openOrchestrator(ws.activeProjectPath, { enable: true })">{{ t(run ? 'teamUI.side.open' : 'orchestrator.empty.setUp') }}</UiButton></div>
    </div>
  </div>
</template>

<style scoped>
.panel__go { padding: 4px 8px; }
</style>
