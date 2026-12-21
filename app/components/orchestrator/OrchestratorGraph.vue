<script setup lang="ts">
import { ArrowLeft, Timer } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import type { GraphDestination, GraphViewport } from '~/types/runGraph'
import { projectRun, type RunProjection } from '~/utils/runGraph'
import { focusNodes, reconcileViewport } from '~/utils/runGraphTraversal'
import { createLayoutCache, phasesToReveal } from '~/utils/runGraphLayout'
import { initialViewport } from '~/utils/runGraphViewport'
import { runFreshness } from '~/utils/remoteRuns'
import { isEnvPath } from '~/utils/envPath'
import { useNow } from '~/utils/time'
import { useThreads } from '~/stores/threads'

const props = defineProps<{ run: Orchestration }>()
const { t } = useI18n()
const ui = useRunWorkspace()
const threads = useThreads()
const clock = useNow(5000)
const permissions = computed(() => props.run.status === 'running'
  ? teamPrompts(props.run).filter(p => threads.byId(p.id)?.team?.persona === p.person.id).map(p => p.person.id) : [])
const timing = ref(false)
const chatUnavailable = ref(false)
const canvas = ref<{ reveal(id: string): void; focusSelected(): void }>()
const inspector = ref<{ focus(): void }>()
const details = ref<HTMLElement>()
// projectRun keeps structural identity across ticks. An archive has no running clock.
const projection = computed<RunProjection>(previous => {
  const run = props.run
  if (isEnvPath(run.projectPath) || !run.archived && (run.status === 'running' || run.waiting)) void clock.value
  const now = Date.now()
  return projectRun(run, {
    ...runFreshness(run, now),
    now: run.archived ? null : now,
    permissions: permissions.value,
  }, previous)
})
function startView() {
  const { graph, live } = projection.value
  return initialViewport(phasesToReveal(graph, [], focusNodes(graph, live, 'active')))
}
const viewport = shallowRef<GraphViewport>(ui.graphViewport(props.run) ?? startView())
const layoutCache = createLayoutCache()
const structure = computed(() => projection.value.graph)
const expansion = computed(() => viewport.value.expandedPhaseIds)
const layout = computed(() => layoutCache.layout(structure.value, expansion.value))
function update(next: GraphViewport) {
  viewport.value = next
  ui.graphViewport(props.run, next)
}
watch(() => projection.value.graph, graph => {
  const next = reconcileViewport(viewport.value, graph)
  if (next !== viewport.value) update(next)
}, { immediate: true })

function nodeLabel(id: string) {
  const node = projection.value.graph.nodes.find(n => n.id === id)
  return node?.title || (node ? t('graphUI.kind.' + node.kind) : t('runUI.unavailable'))
}
function select(id: string) {
  canvas.value?.reveal(id)
  timing.value = false
  inspect()
}
function inspect() {
  nextTick(() => inspector.value?.focus())
}
function closeInspector() {
  update({ ...viewport.value, selectedNodeId: null })
  nextTick(() => canvas.value?.focusSelected())
}
watch(() => viewport.value.selectedNodeId, () => {
  chatUnavailable.value = false
  if (details.value) details.value.scrollTop = 0
}, { flush: 'post' })

function open(target: GraphDestination) {
  const run = props.run
  if (target.view === 'chat') {
    const id = run.chats[target.personaId]
    const chat = id && threads.byId(id)
    if (chat && chat.team?.run === run.id && chat.team.persona === target.personaId && chat.projectPath === run.projectPath) {
      threads.show(chat.id)
    } else chatUnavailable.value = true
    return
  }
  if (target.view === 'decision') {
    const decision = run.decisions?.find(d => d.id === target.decisionId)
    if (!decision) return
    if (decision.status === 'pending' && !run.archived) return showDecisionInbox(run.id)
    if (decision.status === 'answered') {
      ui.go({ view: 'overview' })
      nextTick(() => {
        const detail = ui.scroll?.querySelector<HTMLDetailsElement>(`[data-decision="${CSS.escape(decision.id)}"]`)
        if (!detail) return
        detail.open = true
        detail.querySelector('summary')?.focus()
      })
    } else ui.go({ view: decision.kind === 'plan' ? 'plan' : 'results', phase: decision.phase })
    return
  }
  if (target.phase && !run.phases.some(p => p.id === target.phase && (!target.task || p.tasks?.some(t => t.id === target.task)))) return
  ui.go(target.view === 'results' && !target.phase ? { view: 'overview' } : target)
}
</script>

<template>
  <section class="run-graph" :aria-label="t('graphUI.title')">
    <header class="run-row">
      <UiButton size="sm" variant="ghost" @click="ui.back"><ArrowLeft /> {{ t('runUI.back') }}</UiButton>
      <strong>{{ t('graphUI.title') }}</strong>
      <span class="run-muted">{{ t('graphUI.readOnly') }}</span>
      <span v-if="projection.live.freshness === 'remote-current'" class="run-muted">{{ t('graphUI.freshness.remote-current') }}</span>
      <UiButton size="sm" variant="ghost" class="run-graph__timing" @click="timing = true"><Timer /> {{ t('graphUI.timing') }}</UiButton>
    </header>
    <div class="run-graph__body">
      <OrchestratorGraphCanvas ref="canvas" @inspect="inspect" class="run-graph__canvas" :personas="run.personas" :graph="structure" :live="projection.live" :layout="layout"
        :viewport="viewport" @update:viewport="update" />
      <div v-if="viewport.selectedNodeId" ref="details" class="run-graph__details">
        <OrchestratorGraphInspector ref="inspector" :run="run" :graph="projection.graph" :live="projection.live"
          :timings="projection.timings" :node-id="viewport.selectedNodeId"
          @navigate="open" @select="select" @close="closeInspector" />
        <p v-if="chatUnavailable" role="status" class="run-note">{{ t('orchestrator.overview.noChat') }}</p>
      </div>
    </div>
    <UiDialog :open="timing" :title="t('graphUI.timing')" :width="540" @close="timing = false">
      <OrchestratorGraphTimings v-if="timing" :timings="projection.timings" :live="projection.live" :node-label="nodeLabel" @select="select" />
    </UiDialog>
  </section>
</template>

<style scoped>
.run-graph, .run-graph__body {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  gap: var(--space-2);
}
.run-graph { container: run-graph / inline-size; flex-direction: column; overflow: auto; }
.run-graph__body { min-height: 275px; }
.run-graph__timing { margin-left: auto; }
.run-graph__canvas { flex: 1; min-width: 0; min-height: 0; }
.run-graph__details { flex: 0 0 clamp(256px, 30%, 368px); overflow: auto; padding: var(--space-2); background: var(--bg-panel); border-radius: var(--radius-md); }
@container run-graph (max-width: 540px) {
  .run-graph__body { flex-direction: column; }
  .run-graph__body:has(.run-graph__details) { min-height: 460px; }
  .run-graph__details { flex-basis: 38%; }
}
</style>
