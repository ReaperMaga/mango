<script setup lang="ts">
import { CircleCheck, CircleDashed, CircleX, FileText, Image as Picture, LoaderCircle } from 'lucide-vue-next'
import type { Orchestration, PhaseTask } from '~/types/orchestration'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{ run: Orchestration; tasks: PhaseTask[]; reportsOnly?: boolean }>()
const { t, personaName } = useOrchestratorWords()
const persona = (id: string) => props.run.personas.find(p => p.id === id)
const taskIcon = { pending: CircleDashed, working: LoaderCircle, done: CircleCheck, failed: CircleX } as const
</script>

<template>
  <section class="reports">
    <h4 class="ph__sub">{{ t(reportsOnly ? 'orchestrator.overview.taskReports' : 'orchestrator.overview.tasks') }}</h4>
    <ul class="ph__tasks" role="list">
      <li v-for="task in tasks" :key="task.id" class="ph__task" :class="`is-${task.status}`">
        <OrchestratorDisclosure :empty="!task.report && !task.screenshot && !task.brief">
          <template #label>
            <component :is="taskIcon[task.status]" class="ph__task-icon" role="img" :aria-label="t(`orchestrator.overview.taskState.${task.status}`)" />
            <span class="ph__task-title" :title="task.title">{{ task.title }}</span>
            <span class="ph__who">{{ personaName(persona(task.persona)) }}</span>
            <span v-if="task.report || task.screenshot" class="ph__report">
              <component :is="task.screenshot?.file ? Picture : FileText" aria-hidden="true" />
              {{ t('orchestrator.overview.report') }}
            </span>
          </template>
          <ChatMarkdown class="ph__md" :text="task.report || task.brief" :base="run.projectPath" />
          <OrchestratorScreenshot v-if="task.screenshot" :shot="task.screenshot" :base="run.projectPath" :title="task.title" />
        </OrchestratorDisclosure>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.reports { margin-top: var(--space-2); }
.ph__sub { margin: 0 0 var(--space-1); font-size: var(--text-xs); font-weight: 600; color: var(--fg-subtle); }
.ph__tasks { list-style: none; margin: 0; padding: 0; }
.ph__task-icon { flex: none; width: 14px; height: 14px; color: var(--fg-faint); }
.ph__task.is-done .ph__task-icon { color: var(--ripe-done); }
.ph__task.is-working .ph__task-icon { color: var(--ripe-running); animation: ph-spin 1.2s linear infinite; }
.ph__task.is-failed .ph__task-icon { color: var(--ripe-error); }
@keyframes ph-spin { to { transform: rotate(360deg); } }
.ph__task-title { min-width: 0; font-size: var(--text-sm); font-weight: 520; color: var(--fg); }
.ph__who { flex: none; max-width: 35%; margin-left: auto; font-size: var(--text-xs); color: var(--fg-subtle); text-align: right; }
.ph__report {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--text-xs);
  font-weight: 560;
  color: var(--fg-muted);
}
.ph__report svg { width: 14px; height: 14px; }
.ph__task :deep([aria-expanded="true"] .ph__report) { color: var(--accent-ink); }
.ph__md { font-size: var(--text-sm); max-width: 75ch; }
.ph__md :deep(p) { margin: 0 0 var(--space-1); }
</style>
