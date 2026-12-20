<script setup lang="ts">
import { FileText, Image as Picture } from 'lucide-vue-next'
import type { Orchestration, Phase, PhaseTask } from '~/types/orchestration'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{
  run: Orchestration
  reports: { phase: Phase; task: PhaseTask }[]
  gallery?: boolean
  comparing?: boolean
}>()
const { t, personaName } = useOrchestratorWords()
const ui = useRunWorkspace()
const rows = computed(() => props.reports.map(({ phase, task }) => {
  const author = props.run.personas.find(p => p.id === task.persona)
  return { phase, task, agent: author?.agent, name: author ? personaName(author) : task.persona }
}))
</script>

<template>
  <OrchestratorResultRow v-for="{ phase, task, agent, name } in rows" :key="[phase.id, 'task', task.id].join('/')"
    :icon="comparing && task.screenshot ? Picture : FileText" :title="task.title" :subtitle="gallery ? phase.title : undefined">
    <template #meta>
      <UiAgentIcon v-if="agent" :agent="agent" />
      <span class="author" :title="name">{{ name }}</span>
    </template>
    <ChatMarkdown :text="task.report || task.brief" :base="run.projectPath" />
    <OrchestratorScreenshot v-if="comparing && task.screenshot" :shot="task.screenshot" :base="run.projectPath" :title="task.title" />
    <div class="run-row">
      <button type="button" class="run-link" @click="ui.go({ view: 'tasks', phase: phase.id, task: task.id })">{{ t('runUI.openTask') }}</button>
      <span class="run-muted">{{ t('orchestrator.overview.taskState.' + task.status) }}</span>
    </div>
  </OrchestratorResultRow>
</template>

<style scoped>
.author { max-width: 24ch; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
