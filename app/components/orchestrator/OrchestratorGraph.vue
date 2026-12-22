<script setup lang="ts">
import { ArrowLeft, Timer } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import type { GraphDestination, GraphViewport } from '~/types/runGraph'
import { graphRoute, navigationGraph } from '~/utils/runGraphNavigation'
import { scrubText } from '~/utils/runGraph'
import { nodeLabeler } from '~/utils/runGraphLinks'
import { useRunGraphProjection } from '~/composables/runGraphProjection'
import { runningLegacyJobs } from '~/composables/runSignals'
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
const { personaName } = useOrchestratorWords()
const permissions = computed(() => props.run.status === 'running'
  ? teamPrompts(props.run).filter(p => {
    const chat = threads.byId(p.id)
    return chat?.team?.persona === p.person.id && chat.projectPath === props.run.projectPath
  }).map(p => p.person.id) : [])
const timing = ref(false)
const timingContent = ref<HTMLElement>()
let trigger: HTMLElement | null = null
function openTiming(event: MouseEvent) {
  trigger = event.currentTarget as HTMLElement
  timing.value = true
}
function dismissTiming() {
  timing.value = false
  nextTick(() => trigger?.focus())
}

// UiDialog handles Escape and initial focus. Isolate its teleported layer until it closes.
// A timing link closes directly and moves focus to the inspector, bypassing trigger restoration.
watchPostEffect(cleanup => {
  const panel = timing.value && timingContent.value?.closest<HTMLElement>('[role="dialog"]')
  if (!panel) return
  const background = Array.from(document.body.children).filter((el): el is HTMLElement =>
    el instanceof HTMLElement && !el.contains(panel) && !el.inert)
  for (const el of background) el.inert = true
  function trap(event: KeyboardEvent) {
    if (event.key !== 'Tab' || !panel) return
    const buttons = Array.from(panel.querySelectorAll<HTMLElement>('button:enabled, a[href], [tabindex="0"]'))
      .filter(el => el.tabIndex >= 0 && el.getClientRects().length)
    const current = buttons.findIndex(el => el === document.activeElement)
    if (current >= 0 && (event.shiftKey ? current > 0 : current < buttons.length - 1)) return
    event.preventDefault()
    ;((event.shiftKey ? buttons.at(-1) : buttons[0]) ?? panel).focus()
  }
  panel.addEventListener('keydown', trap)
  cleanup(() => {
    panel.removeEventListener('keydown', trap)
    for (const el of background) el.inert = false
  })
})
const chatUnavailable = ref(false)
const canvas = ref<{ reveal(id: string): void; focusSelected(): void }>()
const inspector = ref<{ focus(): void }>()
const details = ref<HTMLElement>()
const projection = useRunGraphProjection(() => props.run, clock, () => {
  const run = props.run
  if (isEnvPath(run.projectPath)) void clock.value
  return runFreshness(run, Date.now())
}, () => ({ permissions: permissions.value, running: runningLegacyJobs(props.run, threads.byId) }))

function startView() {
  const { graph, live } = projection.value
  return initialViewport(phasesToReveal(graph, [], focusNodes(graph, live, 'active')))
}
const viewport = shallowRef<GraphViewport>(ui.graphViewport(props.run) ?? startView())
const layoutCache = createLayoutCache()
const structure = computed(() => navigationGraph(projection.value.graph))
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

const nodeLabel = computed(() => nodeLabeler(structure.value, projection.value.live, {
  kind: kind => t('graphUI.kind.' + kind),
  round: n => t('graphUI.round', { n }),
  attempt: n => t('graphUI.attempt', { n }),
  revision: n => t('graphUI.revision', { n }),
  persona: id => {
    const p = props.run.personas.find(person => person.id === id)
    return p ? scrubText(personaName(p), 120) : null
  },
}))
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
  const route = graphRoute(props.run, target, threads.byId)
  if (!route) return
  chatUnavailable.value = route.kind === 'unavailable'
  if (route.kind === 'unavailable') return
  if (route.kind === 'chat') return threads.show(route.id)
  if (route.kind === 'inbox') return showDecisionInbox(props.run.id, route.decisionId)
  ui.go(route.location)
  const { decisionId } = route
  if (decisionId) nextTick(() => {
    const detail = ui.scroll?.querySelector<HTMLDetailsElement>('[data-decision="' + CSS.escape(decisionId) + '"]')
    if (!detail) return
    detail.open = true
    detail.querySelector('summary')?.focus()
  })
}
</script>

<template>
  <section class="run-graph" :aria-label="t('graphUI.title')">
    <header class="run-row">
      <UiButton size="sm" variant="ghost" @click="ui.back"><ArrowLeft /> {{ t('runUI.back') }}</UiButton>
      <strong>{{ t('graphUI.title') }}</strong>
      <span class="run-muted">{{ t('graphUI.readOnly') }}</span>
      <span v-if="projection.live.freshness === 'remote-current'" class="run-muted">{{ t('graphUI.freshness.remote-current') }}</span>
      <UiButton size="sm" variant="ghost" class="run-graph__timing" @click="openTiming"><Timer /> {{ t('graphUI.timing') }}</UiButton>
    </header>
    <div class="run-graph__body">
      <OrchestratorGraphCanvas ref="canvas" @inspect="inspect" class="run-graph__canvas" :personas="run.personas" :graph="structure" :live="projection.live" :layout="layout"
        :viewport="viewport" @update:viewport="update" />
      <div v-if="viewport.selectedNodeId" ref="details" class="run-graph__details">
        <OrchestratorGraphInspector ref="inspector" :run="run" :graph="structure" :live="projection.live"
          :timings="projection.timings" :node-id="viewport.selectedNodeId"
          @navigate="open" @select="select" @close="closeInspector" />
        <p v-if="chatUnavailable" role="status" class="run-note">{{ t('orchestrator.overview.noChat') }}</p>
      </div>
    </div>
    <UiDialog :open="timing" :title="t('graphUI.timing')" :width="540" @close="dismissTiming">
      <div v-if="timing" ref="timingContent">
        <OrchestratorGraphTimings :timings="projection.timings" :live="projection.live" :node-label="nodeLabel" @select="select" />
      </div>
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
