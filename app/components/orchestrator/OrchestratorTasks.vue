<script setup lang="ts">
import { ArrowRight, GitFork, List, ListTodo } from 'lucide-vue-next'
import type { Orchestration, Phase, PhaseTask } from '~/types/orchestration'
import { taskColumns } from '~/utils/runWorkspace'
import { taskState } from '~/utils/runTasks'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{ run: Orchestration; phase: Phase }>()
const { t, personaName } = useOrchestratorWords()
const ui = useRunWorkspace()
const graph = ref(false)
const collapsed = ref(false)
const tasks = computed(() => props.phase.tasks ?? [])
const columns = computed(() => graph.value ? taskColumns(tasks.value) : [tasks.value])
const sharedDeps = computed(() => columns.value.map(column => {
  const first = column[0]?.dependsOn
  return first?.length && column.every(task => task.dependsOn?.length === first.length && first.every(id => task.dependsOn?.includes(id)))
}))
const states = computed(() => new Map(tasks.value.map(task => [task.id, taskState(props.run, props.phase, task)])))
const status = (task: PhaseTask) => states.value.get(task.id)!.status
const done = computed(() => tasks.value.filter(task => status(task) === 'done').length)
const owner = (task: PhaseTask) => task.persona ? personaName(props.run.personas.find(p => p.id === task.persona)) : t('runUI.noOwner')
const title = (id: string) => tasks.value.find(task => task.id === id)?.title ?? t('runUI.unavailable')
const selected = computed(() => tasks.value.find(task => task.id === ui.current.task)
  ?? tasks.value.find(task => status(task) === 'working')
  ?? tasks.value.find(task => ['blocked', 'failed'].includes(status(task)))
  ?? tasks.value[0])
const dot = (s: string) => s === 'failed' ? 'error' : s === 'blocked' ? 'waiting' : s === 'working' ? 'running' : s === 'done' ? 'done' : 'queued'
const list = ref<HTMLElement>()
const report = ref<HTMLElement>()
function revealSelection() {
  const target = graph.value ? report.value : list.value?.querySelector('.result-row > .disclosure__head button[aria-expanded=true]')
  if (!target || !ui.scroll) return
  const box = target.getBoundingClientRect()
  const frame = ui.scroll.getBoundingClientRect()
  if (box.top < frame.top || box.bottom + 48 > frame.bottom) target.scrollIntoView({ block: 'center' })
}
onMounted(() => {
  if (ui.current.task) nextTick(revealSelection)
})
function select(task: string) {
  ui.current = { view: 'tasks', phase: props.phase.id, task }
  collapsed.value = false
  nextTick(revealSelection)
}
</script>

<template>
  <div class="tasks phase-content">
    <div class="phase-summary">
      <div class="run-row">
        <h4 class="run-title run-grow"><ListTodo /> {{ tasks.length ? t('orchestrator.overview.completed', { done, total: tasks.length }) : t('orchestrator.overview.tasks') }}</h4>
        <div v-if="tasks.length" class="picker">
          <UiButton size="sm" :variant="graph ? 'ghost' : 'secondary'" :aria-pressed="!graph" @click="graph = false"><List /> {{ t('runUI.list') }}</UiButton>
          <UiButton size="sm" :variant="graph ? 'secondary' : 'ghost'" :aria-pressed="graph" @click="graph = true; collapsed = false"><GitFork /> {{ t('runUI.graph') }}</UiButton>
        </div>
      </div>
      <div v-if="tasks.length" class="progress" aria-hidden="true">
        <span v-for="task in tasks" :key="task.id" :class="dot(status(task))" />
      </div>
      <p v-else class="run-muted">{{ t('runUI.noTasks') }}</p>
    </div>
    <Transition name="run-swap">
      <div v-if="tasks.length" :key="graph ? 'graph' : 'list'" ref="list" :class="graph ? 'graph' : 'result-list'">
        <div v-for="(column, n) in columns" :key="n" class="stage">
          <template v-for="(task, index) in column" :key="task.id">
            <div v-if="graph" class="node">
              <div v-if="task.dependsOn?.length && (!sharedDeps[n] || !index)" class="run-row run-muted">
                <button v-for="dep in task.dependsOn" :key="dep" type="button" class="run-link" @click="select(dep)">{{ title(dep) }}</button>
                <ArrowRight :size="13" />
              </div>
              <button type="button" class="node__button" :aria-pressed="task.id === selected?.id" @click="select(task.id)">
                <UiRipenessDot :status="dot(status(task))" />
                <strong>{{ task.title }}</strong>
                <span class="run-muted">{{ owner(task) }}</span>
                <span :class="dot(status(task))">{{ t('runUI.' + status(task)) }}</span>
              </button>
            </div>
            <OrchestratorResultRow v-else :title="task.title" :subtitle="owner(task)"
              :open="!collapsed && selected?.id === task.id" @update:open="$event ? select(task.id) : collapsed = true">
              <template #icon><UiRipenessDot :status="dot(status(task))" :size="14" /></template>
              <template #meta><span :class="dot(status(task))">{{ t('runUI.' + status(task)) }}</span></template>
              <OrchestratorTaskDetails :run="run" :phase="phase" :task="task" :reason="states.get(task.id)?.reason" @select="select" />
            </OrchestratorResultRow>
          </template>
        </div>
      </div>
    </Transition>
    <Transition name="run-swap">
      <section v-if="graph && selected" :key="selected.id" ref="report" class="phase-summary run-stack">
        <h4 class="run-title">{{ selected.title }}</h4>
        <OrchestratorTaskDetails :run="run" :phase="phase" :task="selected" :reason="states.get(selected.id)?.reason" @select="select" />
      </section>
    </Transition>
  </div>
</template>

<style scoped>
.tasks { container: task-list / inline-size; }
.run-title { flex-basis: max-content; }
.phase-summary p { margin: var(--space-2) 0 0; }
.picker { display: flex; padding: 2px; border-radius: var(--radius-sm); background: var(--bg-inset); }
.progress { display: flex; gap: 2px; margin-top: var(--space-2); overflow: hidden; border-radius: var(--radius-pill); }
.progress span { flex: 1; height: 4px; background: currentColor; border-radius: var(--radius-pill); transition: color var(--dur-fast) var(--ease-out); }
.progress .queued { color: var(--line-strong); }
.done { color: var(--ripe-done-fg); }
.error { color: var(--ripe-error-fg); }
.waiting { color: var(--ripe-waiting-fg); }
.running { color: var(--ripe-running-fg); }
.graph { display: flex; overflow: auto; gap: var(--space-3); padding: var(--space-1); }
.graph .stage { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; flex: 1 0 clamp(130px, calc((100% - var(--space-3)) / 2), 190px); min-width: 0; gap: var(--space-3); }
.node .run-row { margin-bottom: var(--space-1); }
.node__button { width: 100%; display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); padding: var(--space-3); font-size: var(--text-xs); text-align: left; border: 1px solid var(--line); border-radius: var(--radius-md); }
.node__button:hover { background: var(--bg-hover); }
.node__button[aria-pressed=true] { border-color: var(--accent-line); background: var(--accent-soft); }
.node__button strong { flex: 1 1 70%; min-width: 0; font-size: var(--text-sm); font-weight: 560; }
.node__button .run-muted { margin-right: auto; }
@container task-list (max-width: 380px) {
  .phase-summary { padding: var(--space-2); }
  .picker .btn { padding-inline: var(--space-1); gap: var(--space-1); }
}
</style>
