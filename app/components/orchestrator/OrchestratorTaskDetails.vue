<script setup lang="ts">
import { criterionState } from '~/utils/criterionEvidence'
import { FileText, GitCompare, MessageSquare, MessageSquarePlus } from 'lucide-vue-next'
import type { Orchestration, Phase, PhaseTask } from '~/types/orchestration'
import { AGENTS } from '~/types/chat'
import { useThreads } from '~/stores/threads'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { formatDuration, useNow } from '~/utils/time'
import { taskWait } from '~/utils/runGraph'

const props = defineProps<{ run: Orchestration; phase: Phase; task: PhaseTask; reason?: string }>()
const emit = defineEmits<{ select: [id: string] }>()
const { t, modelText } = useOrchestratorWords()
const ui = useRunWorkspace()
const threads = useThreads()
const now = useNow(1000)
const chat = computed(() => props.run.chats[props.task.persona])
const assignment = computed(() => props.task.assigned ?? props.run.personas.find(p => p.id === props.task.persona))
const checks = computed(() => props.phase.criteria?.filter(c => props.task.criteria?.includes(c.id)) ?? [])
const title = (id: string) => props.phase.tasks?.find(task => task.id === id)?.title ?? t('runUI.unavailable')
const orch = useOrchestrator()
/** Why it waits, naming the task that holds what it needs where the record says so; text around one link. */
const wait = computed(() => {
  const w = taskWait(props.run, props.phase, props.task)
  if (!w) return null
  if (!w.holder) return { before: t('runUI.' + w.key), holder: null, after: '' }
  const key = w.key === 'waitFiles' ? (w.label ? 'heldFiles' : 'heldFilesOverlap')
    : w.key === 'waitResource' ? (w.label ? 'heldResource' : 'heldResourceAny') : 'heldDependency'
  const [before = '', after = ''] = t('runUI.' + key, { task: '\u0000', label: w.label ?? '' }).split('\u0000')
  return { before, holder: w.holder, after }
})
function openHolder(h: { phase: string; task: string }) {
  if (h.phase === props.phase.id) emit('select', h.task)
  else ui.go({ view: 'tasks', phase: h.phase, task: h.task })
}
const resolution = ref('')
const resolving = ref(false)
const resolutionError = ref('')
async function resolveTask(task: PhaseTask) {
  if (resolving.value) return
  resolving.value = true
  resolutionError.value = ''
  try {
    const changes = await orch.resolveWorkspace(props.run.id, props.phase.id, task.id, resolution.value || undefined)
    if (props.task !== task) return
    if (!changes) resolutionError.value = t('runUI.stale')
    resolution.value = changes?.current ?? ''
  } catch (e) {
    if (props.task === task) { resolutionError.value = String(e); resolution.value = '' }
  } finally { resolving.value = false }
}
</script>

<template>
  <div class="task-detail run-stack">
    <div v-if="assignment || task.startedAt || task.workspace" class="run-row run-muted">
      <template v-if="assignment">
        <UiAgentIcon :agent="assignment.agent" />
        <span>{{ AGENTS[assignment.agent].name }} · {{ modelText(assignment.agent, assignment.model, run.projectPath) }}</span>
      </template>
      <code v-if="task.workspace" class="selectable" :title="task.workspace.head">{{ task.workspace.branch }} · {{ task.workspace.head.slice(0, 10) }}</code>
      <span v-if="task.startedAt" class="tabular">{{ formatDuration(Math.max(0, (task.endedAt ?? now) - task.startedAt)) }}</span>
    </div>
    <div v-if="task.integration === 'conflict'" class="run-stack">
      <p class="run-note run-warning">{{ t('runUI.resolveHint') }}</p>
      <div class="run-row">
        <UiButton size="sm" @click="ui.go({ view: 'changes', phase: phase.id, task: task.id })">{{ t('runUI.proposal') }}</UiButton>
        <UiButton size="sm" @click="ui.go({ view: 'changes', phase: phase.id })">{{ t('runUI.integrated') }}</UiButton>
      </div>
      <template v-if="run.status === 'paused' && !run.archived && !orch.drivenElsewhere(run.id)">
        <p v-if="resolution" class="run-note">{{ t('runUI.resolveCheck') }} <code>{{ resolution.slice(0, 12) }}</code></p>
        <div class="run-row">
          <UiButton size="sm" :loading="resolving" :disabled="resolving" @click="resolveTask(task)">{{ t(resolution ? 'runUI.acceptFiles' : 'runUI.inspectFiles') }}</UiButton>
          <UiButton v-if="resolution" size="sm" variant="ghost" :disabled="resolving" @click="resolution = ''">{{ t('common.actions.cancel') }}</UiButton>
        </div>
        <p v-if="resolutionError" role="alert" class="run-note run-warning">{{ resolutionError }}</p>
      </template>
    </div>
    <p v-else-if="task.resolvedTree && task.integration === 'pending'" class="run-note">{{ t('runUI.resolvePending') }}</p>
    <p v-else-if="wait" class="run-warning">{{ wait.before }}<button v-if="wait.holder" type="button" class="run-link holder" @click="openHolder(wait.holder)">{{ wait.holder.title }}</button>{{ wait.after }}</p>
    <p v-else-if="reason" class="run-warning selectable">{{ reason }}</p>
    <OrchestratorExcerpt v-if="task.report || task.brief && task.brief !== task.title" :text="task.report || task.brief" :plain="!task.report" :base="run.projectPath" />
    <OrchestratorScreenshot v-if="task.screenshot" :shot="task.screenshot" :base="run.projectPath" :title="task.title" />
    <div v-if="task.dependsOn?.length" class="run-row">
      <span class="run-muted">{{ t('runUI.deps') }}</span>
      <button v-for="dep in task.dependsOn" :key="dep" type="button" class="run-link" @click="emit('select', dep)">{{ title(dep) }}</button>
    </div>
    <div v-if="checks.length || task.reads?.length || task.writes?.length" class="resources">
      <details v-if="checks.length">
        <summary>{{ t('runUI.checks') }} <span class="result-count tabular">{{ checks.length }}</span></summary>
        <button v-for="c in checks" :key="c.id" type="button" class="run-row" @click="ui.go({ view: 'results', phase: phase.id })">
          <span class="run-grow run-link">{{ c.description }}</span>
          <span :class="criterionState(phase, c) === 'passed' ? 'run-ok' : 'run-warning'">{{ t('runUI.' + criterionState(phase, c)) }}</span>
        </button>
      </details>
      <template v-for="field in ['reads', 'writes'] as const" :key="field">
        <details v-if="task[field]?.length">
          <summary>{{ t('runUI.' + field) }} <span class="result-count tabular">{{ task[field]?.length }}</span></summary>
          <button v-for="path in task[field]" :key="path" type="button" class="run-link"
            @click="ui.go({ view: 'changes', phase: phase.id, task: task.id, path })"><FileText :size="13" /><code>{{ path }}</code></button>
        </details>
      </template>
    </div>
    <div class="run-row actions">
      <UiButton v-if="chat && threads.byId(chat)" size="sm" @click="threads.show(chat)"><MessageSquare /> {{ t('runUI.chat') }}</UiButton>
      <UiButton v-if="ui.canFeedback" size="sm" variant="ghost" @click="ui.feedback({ phase: phase.id, task: task.id })"><MessageSquarePlus /> {{ t('runUI.add') }}</UiButton>
      <UiButton size="sm" variant="ghost" @click="ui.go({ view: 'changes', phase: phase.id, task: task.id })"><GitCompare /> {{ t('runUI.changes') }}</UiButton>
    </div>
  </div>
</template>

<style scoped>
.task-detail { color: var(--fg-muted); }
/* Inside a warning line the link shares its hue: the underline tells it apart. */
.holder { text-decoration: underline; text-underline-offset: 2px; }
.tabular { margin-left: auto; }
.run-muted svg { width: 14px; height: 14px; flex: none; }
.resources { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-1); }
.resources summary { cursor: pointer; }
.result-count { margin-left: var(--space-1); }
details button { width: 100%; padding: var(--space-1) var(--space-2); }
details button.run-link { display: flex; align-items: baseline; gap: var(--space-1); }
details button svg { flex: none; }
.actions { gap: var(--space-1); }
</style>
