<script setup lang="ts">
import { CircleCheck, CircleDashed, CircleX, FileText, Image as Picture, LoaderCircle } from 'lucide-vue-next'
import type { Orchestration, PhaseTask } from '~/types/orchestration'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{ run: Orchestration; tasks: PhaseTask[]; reportsOnly?: boolean }>()
const { t, personaName } = useOrchestratorWords()
const persona = (id: string) => props.run.personas.find(p => p.id === id)
const done = computed(() => props.tasks.filter(t => t.status === 'done').length)
const taskIcon = { pending: CircleDashed, working: LoaderCircle, done: CircleCheck, failed: CircleX } as const
</script>

<template>
  <section class="reports">
    <h4 class="ph__sub">{{ t(reportsOnly ? 'orchestrator.overview.taskReports' : 'orchestrator.overview.tasks') }}
      <span v-if="!reportsOnly" class="tabular">{{ t('orchestrator.overview.completed', { done, total: tasks.length }) }}</span>
    </h4>
    <ul class="ph__tasks" role="list">
      <li v-for="task in tasks" :key="task.id" class="ph__task" :class="`is-${task.status}`">
        <OrchestratorDisclosure :empty="!task.report && !task.screenshot && !task.brief">
          <template #label>
            <component :is="taskIcon[task.status]" class="ph__task-icon" aria-hidden="true" />
            <span class="ph__task-title">
              {{ task.title }}
              <span class="ph__who">
                <UiAgentIcon v-if="persona(task.persona)" :agent="persona(task.persona)!.agent" />
                {{ personaName(persona(task.persona)) }}
              </span>
            </span>
            <span class="ph__state">{{ t(`orchestrator.overview.taskState.${task.status}`) }}</span>
            <span v-if="task.report || task.screenshot" class="ph__report" role="img" :aria-label="t('orchestrator.overview.report')" :title="t('orchestrator.overview.report')">
              <component :is="task.screenshot?.file ? Picture : FileText" aria-hidden="true" />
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
.reports { margin-top: var(--space-3); }
.ph__sub { display: flex; justify-content: space-between; gap: var(--space-2); margin: 0 0 var(--space-2); font-size: var(--text-lg); font-weight: 600; }
.ph__sub span { font-size: var(--text-sm); color: var(--fg-subtle); font-weight: 450; }
.ph__tasks { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line-soft); }
.ph__task { border-bottom: 1px solid var(--line-soft); }
.ph__task :deep(.disclosure__row) { padding: var(--space-3) var(--space-1); }
.ph__task :deep(.disclosure__caret) { order: 1; }
.ph__task-icon { flex: none; width: 16px; height: 16px; color: var(--fg-faint); }
.ph__state { font-size: var(--text-xs); color: var(--fg-subtle); }
.is-done .ph__state { color: var(--ripe-done-fg); }
.is-working .ph__state { color: var(--ripe-running-fg); }
.is-failed .ph__state { color: var(--ripe-error-fg); }
.ph__task.is-done .ph__task-icon { color: var(--ripe-done); }
.ph__task.is-working .ph__task-icon { color: var(--ripe-running); animation: ph-spin 1.2s linear infinite; }
.ph__task.is-failed .ph__task-icon { color: var(--ripe-error); }
@keyframes ph-spin { to { transform: rotate(360deg); } }
.ph__task-title { flex: 1; min-width: 0; font-size: var(--text-md); font-weight: 540; color: var(--fg); }
.ph__who { display: flex; align-items: center; gap: var(--space-1); margin-top: 2px; font-size: var(--text-xs); font-weight: 440; color: var(--fg-subtle); }
.ph__who svg { width: 13px; height: 13px; flex: none; }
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
@container orc (max-height: 620px) {
  .ph__task :deep(.disclosure__row) { padding-block: var(--space-2); }
}
</style>
