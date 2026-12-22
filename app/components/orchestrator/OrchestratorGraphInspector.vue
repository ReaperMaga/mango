<script setup lang="ts">
import type { Component } from 'vue'
import {
  AlertTriangle, ArrowDownRight, ArrowUpLeft, Ban, CircleCheck, CircleDashed, CircleDot, CircleX, Clock, Loader,
  Pause, X,
} from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import type {
  GraphDestination, GraphDetail, GraphLiveState, GraphNode, GraphStatus, RunGraph,
} from '~/types/runGraph'
import type { RunTimings } from '~/utils/runTimings'
import { scrubText } from '~/utils/runGraph'
import { attemptLabels, reasonWords } from '~/utils/runGraphCanvas'
import { inspectRunNode } from '~/utils/runGraphInspector'
import { distinctLabels, nodeLabeler, nodeLinks, type GraphLink, type LinkStyle } from '~/utils/runGraphLinks'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { formatLocale } from '~/i18n'
import { formatDuration } from '~/utils/time'

/**
 * The run graph's inspector: what the sanitized projection (`inspectRunNode`) and the timings (`runTimings`) say about
 * one node, and where its full record lives. Read-only: it emits navigation destinations and node selections, never
 * approvals, retries, edits or feedback, and renders every text from the run as plain text.
 */
const props = defineProps<{
  run: Orchestration
  graph: RunGraph
  live: GraphLiveState
  timings: RunTimings
  nodeId: string
}>()
const emit = defineEmits<{ navigate: [destination: GraphDestination]; select: [nodeId: string]; close: [] }>()
const { t } = useI18n()
const { personaName, modelText } = useOrchestratorWords()

const nodesById = computed(() => new Map(props.graph.nodes.map(n => [n.id, n])))
const node = computed<GraphNode | null>(() => nodesById.value.get(props.nodeId) ?? null)
const state = computed(() => props.live.runId === props.graph.runId ? props.live.nodes.get(props.nodeId) ?? null : null)
/** Rebuilt from the record when the selection or the run changes; never kept. */
const details = computed(() => node.value ? inspectRunNode(props.run, props.graph, props.nodeId) : null)

const kindText = (k: NonNullable<GraphNode['label']>) => t('graphUI.kind.' + k)
function attemptText(n: GraphNode): string {
  const retry = attemptLabels(props.graph).get(n.id)
  if (retry?.retry) {
    const attempt = t('graphUI.retryAttempt', { n: retry.attempt })
    return retry.round ? t('graphUI.round', { n: retry.round }) + ' · ' + attempt : attempt
  }
  const a = n.attempt
  if (!a) return ''
  if (a.round !== null) return t('graphUI.round', { n: a.round + 1 }) + (a.tryNumber !== null && a.tryNumber > 1 ? ' · ' + t('graphUI.attempt', { n: a.tryNumber }) : '')
  if (a.tryNumber !== null) return t('graphUI.attempt', { n: a.tryNumber })
  return a.revision !== null ? t('graphUI.revision', { n: a.revision }) : ''
}
/** A persona's name as the graph may show it: scrubbed, or none when the run has no such persona. */
function personaText(id: string): string | null {
  const p = props.run.personas.find(x => x.id === id)
  return p ? scrubText(personaName(p), 120) || null : null
}
/**
 * A node's name wherever the inspector links to one: its sanitized title (else its kind), the reviewer of a
 * review, which attempt, and its phase when that is not this node's (`nodeLabeler`).
 */
const labeler = computed(() => nodeLabeler(props.graph, props.live, {
  kind: kindText,
  round: n => t('graphUI.round', { n }),
  attempt: n => t('graphUI.attempt', { n }),
  revision: n => t('graphUI.revision', { n }),
  persona: personaText,
}, props.nodeId))
function nodeLabel(id: string): string {
  return nodesById.value.has(id) ? labeler.value(id) : t('graphUI.inspect.missing')
}

const status = computed<GraphStatus>(() => state.value?.status ?? 'unknown')
const statusIcon = computed<Component>(() => ({
  finished: CircleCheck, failed: CircleX, incomplete: AlertTriangle, stopped: Ban, paused: Pause, interrupted: AlertTriangle,
  running: Loader, integrating: Loader, reviewing: Loader, verifying: Loader, waiting: Clock, blocked: Ban, queued: Clock,
  ready: CircleDot, unverified: AlertTriangle, 'accepted-exception': AlertTriangle, planned: CircleDashed, skipped: CircleDashed,
  superseded: CircleDashed, unknown: CircleDashed,
} satisfies Record<GraphStatus, Component>)[status.value])
const tone = computed(() => {
  const s = status.value
  if (s === 'finished') return 'is-ok'
  if (s === 'failed' || s === 'incomplete' || s === 'stopped') return 'is-error'
  if (['waiting', 'blocked', 'paused', 'interrupted', 'unverified', 'accepted-exception'].includes(s)) return 'is-warning'
  if (['running', 'integrating', 'reviewing', 'verifying'].includes(s)) return 'is-running'
  return 'is-muted'
})

/** The reason as text around at most one link to the node it names. */
const reason = computed<{ before: string; nodeId: string | null; after: string } | null>(() => {
  const words = reasonWords(state.value?.reason, status.value, id => nodesById.value.has(id))
  if (!words) return null
  const { key, label, nodeId: at } = words
  const text = t('graphUI.' + key, { label, node: '\u0000' })
  const [before, after = ''] = text.split('\u0000')
  return { before: before ?? '', nodeId: text.includes('\u0000') ? at : null, after }
})
const reasonLink = computed(() => {
  const r = state.value?.reason
  if (!r || reason.value?.nodeId) return null
  if (r.code === 'file' || r.code === 'resource') return r.heldByNodeId && nodesById.value.has(r.heldByNodeId) ? r.heldByNodeId : null
  // A pending decision or approval names its node: offer it as a link after the text.
  if ('nodeId' in r && r.nodeId && r.nodeId !== props.nodeId && nodesById.value.has(r.nodeId)) return r.nodeId
  return null
})

const owner = computed(() => {
  const id = state.value?.personaId
  const p = id ? props.run.personas.find(x => x.id === id) : undefined
  if (!p) return null
  const model = state.value?.model ?? null
  return { persona: p, name: scrubText(personaName(p), 120), model: model ? scrubText(modelText(p.agent, model, props.run.projectPath), 120) : null }
})

/**
 * Inputs and dependents come from the graph's edges (`nodeLinks`): prerequisites first, then history, then planned
 * steps. A phase's are its members' links to and from outside it. Names read apart on each side.
 */
type Link = GraphLink & { name: string }
const links = computed(() => {
  const { into, out } = nodeLinks(props.graph, props.nodeId, props.live)
  const named = (list: readonly GraphLink[]): Link[] => {
    const names = distinctLabels(list.map(l => l.id), nodeLabel)
    return list.map(l => ({ ...l, name: names.get(l.id) ?? nodeLabel(l.id) }))
  }
  return { into: named(into), out: named(out) }
})
const linkKindText = (side: 'into' | 'out', kind: LinkStyle) => t(`graphUI.inspect.${side === 'into' ? 'in' : 'out'}_${kind}`)

/** A CI node's phase delivery, for its saved wait (`OrchestratorCiWait`). */
const ciDelivery = computed(() => node.value?.kind === 'ci' && node.value.phaseId
  ? props.run.phases.find(p => p.id === node.value!.phaseId)?.delivery : undefined)

const groupOrder: GraphDetail['kind'][] = ['report', 'brief', 'evidence', 'finding', 'fix', 'change', 'scope', 'artifact']
const groups = computed(() => {
  const entries = details.value?.entries ?? []
  return groupOrder
    .map(kind => ({ kind, items: entries.filter(e => e.kind === kind) }))
    .filter(g => g.items.length)
})
const resultText = (r: Extract<GraphDetail, { kind: 'evidence' }>['result']) => t('graphUI.evidence.' + r)
const resultTone = (r: Extract<GraphDetail, { kind: 'evidence' }>['result']) =>
  r === 'observed-pass' || r === 'reused' ? 'is-ok' : r === 'observed-fail' ? 'is-error' : r === 'reported' || r === 'manual' ? 'is-muted' : 'is-warning'
/** A completion check's evidence is which check it was ("1/2"): said in words. */
function entryText(e: GraphDetail): string {
  const m = node.value?.kind === 'completion' && e.kind === 'evidence' ? /^(\d+)\/(\d+)$/.exec(e.text) : null
  return m ? t('graphUI.detail.checkOf', { n: m[1], max: m[2] }) : e.text
}
/** A tool run's exit and measured duration, when the record has them. */
function evidenceFacts(e: Extract<GraphDetail, { kind: 'evidence' }>): string {
  return [e.exit != null ? t('graphUI.detail.exitCode', { n: e.exit }) : '', e.durationMs != null ? formatDuration(e.durationMs) : ''].filter(Boolean).join(' · ')
}

function destinationText(d: GraphDestination): string {
  if (d.view === 'chat') {
    const p = props.run.personas.find(x => x.id === d.personaId)
    return p ? t('graphUI.openChat', { name: scrubText(personaName(p), 120) }) : t('runUI.chat')
  }
  return t('graphUI.destination.' + d.view)
}

const freshness = computed(() => {
  const l = props.live
  if (l.freshness === 'remote-stale') return l.observedAt ? t('graphUI.inspect.stale', { at: new Date(l.observedAt).toLocaleString(formatLocale(), { dateStyle: 'short', timeStyle: 'short' }) }) : t('graphUI.inspect.staleUnknown')
  if (l.freshness === 'unknown') return t('graphUI.inspect.freshUnknown')
  return ''
})
const historyNote = computed(() => props.live.history === 'partial' && (!state.value?.measurements || state.value.reason?.code === 'missing-history'))
/** Statuses that prove a step ran: never called planned, whatever its inputs. */
const RAN = new Set<GraphStatus>(['finished', 'failed', 'running', 'integrating', 'reviewing', 'verifying', 'waiting', 'interrupted', 'stopped', 'superseded'])
const planned = computed(() => status.value === 'planned' ||
  !RAN.has(status.value) && links.value.into.length > 0 && links.value.into.every(l => l.kind === 'planned'))
const onCritical = computed(() => !!props.live.criticalPath?.nodeIds.includes(props.nodeId))

// Focus: never taken on a live update; given back to where it came from when the inspector closes.
const heading = ref<HTMLElement | null>(null)
const headingId = useId()
function close() { emit('close') }
function focus() { heading.value?.focus({ preventScroll: true }) }
defineExpose({ focus })
</script>

<template>
  <section class="gi run-stack" :aria-labelledby="headingId" @keydown.esc.stop.prevent="close">
    <header class="gi__head">
      <div class="gi__titles">
        <h3 :id="headingId" ref="heading" class="gi__title" tabindex="-1">{{ node ? (node.title || kindText(node.label ?? node.kind)) : t('graphUI.inspector') }}</h3>
        <span v-if="node && attemptText(node)" class="run-muted">{{ attemptText(node) }}</span>
      </div>
      <UiIconButton :label="t('graphUI.closeInspector')" size="sm" @click="close"><X /></UiIconButton>
    </header>

    <template v-if="node">
      <div class="run-row gi__status">
        <span class="gi__chip" :class="tone"><component :is="statusIcon" aria-hidden="true" />{{ node.kind === 'goal' && status === 'unknown' ? kindText('goal') : t('graphUI.status.' + status) }}</span>
        <span v-if="state?.operation">{{ t('graphUI.operation.' + state.operation) }}</span>
        <span v-if="onCritical" class="gi__chip is-muted">{{ t('graphUI.inspect.critical') }}</span>
        <span v-if="reason" class="gi__reason">
          {{ reason.before }}<button v-if="reason.nodeId" type="button" class="run-link" @click="emit('select', reason.nodeId)">{{ nodeLabel(reason.nodeId) }}</button>{{ reason.after }}
          <template v-if="reasonLink">· <button type="button" class="run-link" @click="emit('select', reasonLink)">{{ nodeLabel(reasonLink) }}</button></template>
        </span>
      </div>
      <p v-if="node.kind === 'outcome' && run.outcome?.reason" class="run-note">{{ t(`runUI.why_${run.outcome.reason}`) }}</p>
      <p v-if="!state" class="run-note run-muted">{{ t('graphUI.inspect.noState') }}</p>
      <p v-else-if="planned && status !== 'planned'" class="run-note run-muted">{{ t('graphUI.plannedNote') }}</p>
      <p v-if="freshness" class="run-note run-warning" role="note">{{ freshness }}</p>
      <p v-if="historyNote" class="run-note run-warning" role="note">{{ t('graphUI.inspect.partial') }}</p>

      <dl v-if="owner" class="gi__owner">
        <div>
          <dt class="run-muted">{{ t('graphUI.owner') }}</dt>
          <dd class="run-row"><UiAgentIcon :agent="owner.persona.agent" class="gi__agent" />{{ owner.name }}</dd>
        </div>
        <div v-if="owner.model">
          <dt class="run-muted">{{ t('graphUI.model') }}</dt>
          <dd>{{ owner.model }}</dd>
        </div>
      </dl>

      <OrchestratorCiWait v-if="ciDelivery" :delivery="ciDelivery" />

      <OrchestratorGraphTimings :timings="timings" :live="live" :node-id="nodeId" :node-label="nodeLabel" @select="emit('select', $event)" />

      <div v-for="group in groups" :key="group.kind" class="gi__group">
        <OrchestratorDisclosure heading="h4" :default-open="group.kind === 'report' || group.kind === 'brief' && !groups.some(g => g.kind === 'report') || group.kind === 'evidence'">
          <template #label><span class="run-grow">{{ t('graphUI.detail.' + group.kind) }}</span><span class="run-muted tabular">{{ group.items.length }}</span></template>
          <ul class="gi__entries">
            <li v-for="(e, i) in group.items" :key="i" class="gi__entry">
              <span class="run-note" :class="{ gi__mono: e.kind === 'change' }">{{ entryText(e) }}</span>
              <span v-if="e.kind === 'evidence'" class="gi__chip" :class="resultTone(e.result)">{{ resultText(e.result) }}</span>
              <span v-if="e.kind === 'evidence' && evidenceFacts(e)" class="gi__facts run-muted tabular">{{ evidenceFacts(e) }}</span>
              <button v-if="e.kind === 'evidence' && e.source" type="button" class="run-link gi__facts" @click="emit('navigate', e.source)">{{ t('graphUI.detail.reusedSource') }}</button>
            </li>
          </ul>
        </OrchestratorDisclosure>
      </div>
      <p v-if="details && !groups.length && state && !state.reason && !details.destinations.length" class="run-note run-muted">{{ t('graphUI.noDetails') }}</p>
      <p v-if="details?.truncated" class="run-note run-muted">{{ t('graphUI.truncated') }}</p>

      <div v-if="links.into.length || links.out.length" class="gi__links">
        <div v-for="side in (['into', 'out'] as const)" v-show="links[side].length" :key="side" class="gi__side">
          <h4 class="run-muted">{{ t(side === 'into' ? 'graphUI.inputs' : 'graphUI.dependents') }}</h4>
          <ul>
            <li v-for="l in links[side]" :key="l.id">
              <component :is="side === 'into' ? ArrowUpLeft : ArrowDownRight" class="gi__arrow" aria-hidden="true" />
              <button type="button" class="run-link gi__node" :title="l.name" @click="emit('select', l.id)">{{ l.name }}</button>
              <span class="run-muted">{{ linkKindText(side, l.kind) }}</span>
            </li>
          </ul>
        </div>
      </div>

      <nav v-if="details?.destinations.length" class="run-row gi__go" :aria-label="t('graphUI.inspect.open')">
        <UiButton v-for="d in details.destinations" :key="JSON.stringify(d)" size="sm" variant="ghost" @click="emit('navigate', d)">{{ destinationText(d) }}</UiButton>
      </nav>
    </template>
    <p v-else class="run-note run-muted">{{ t('graphUI.inspect.missing') }}</p>
  </section>
</template>

<style scoped>
.gi { overflow-wrap: anywhere; gap: var(--space-3); min-width: 0; color: var(--fg-muted); }
.gi__head { display: flex; align-items: flex-start; gap: var(--space-2); }
.gi__titles { display: flex; flex-direction: column; flex: 1; min-width: 0; gap: 2px; }
.gi__title { margin: 0; color: var(--fg); font-size: var(--text-md); font-weight: 600; overflow-wrap: anywhere; }
.gi__title:focus { outline: none; }
.gi__title:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--radius-xs); }
.gi__status { row-gap: var(--space-1); }
.gi__chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  flex: none;
  padding: 1px var(--space-2);
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--bg-inset);
  font-size: var(--text-xs);
  white-space: nowrap;
}
.gi__chip svg { width: 13px; height: 13px; flex: none; }
.gi__chip.is-ok { color: var(--ripe-done-fg); }
.gi__chip.is-error { color: var(--ripe-error-fg); }
.gi__chip.is-warning { color: var(--ripe-waiting-fg); }
.gi__chip.is-running { color: var(--ripe-running-fg); }
.gi__chip.is-muted { color: var(--fg-subtle); }
.gi__reason { min-width: 0; color: var(--fg); overflow-wrap: anywhere; }
.gi__owner { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-5); margin: 0; }
.gi__owner div { display: flex; flex-direction: column; min-width: 0; }
.gi__owner dd { margin: 0; color: var(--fg); gap: var(--space-1); }
.gi__agent { width: 14px; height: 14px; flex: none; }
.gi__group { border-top: 1px solid var(--line-soft); padding-top: var(--space-1); }
.gi__entries { display: flex; flex-direction: column; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.gi__entry { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-1) var(--space-2); color: var(--fg); }
.gi__entry .run-note { flex: 1 1 20ch; min-width: 0; }
.gi__facts { flex: none; font-size: var(--text-xs); }
.gi__mono { font-family: var(--font-mono); font-size: var(--text-xs); }
.gi__links { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: var(--space-3); border-top: 1px solid var(--line-soft); padding-top: var(--space-2); }
.gi__side { display: flex; flex-direction: column; gap: var(--space-1); min-width: 0; }
.gi__side h4 { margin: 0; font-weight: 560; }
.gi__side ul { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.gi__side li { display: flex; align-items: baseline; gap: var(--space-1); min-width: 0; }
.gi__arrow { width: 12px; height: 12px; flex: none; align-self: flex-start; margin-block-start: 0.3em; color: var(--fg-faint); }
/* A related step's name wraps rather than losing its end ("Completion check · Attempt 2"). */
.gi__node { flex: 0 1 auto; min-width: 0; text-align: start; overflow-wrap: anywhere; }
.gi__side li .run-muted { flex: none; }
.gi__go :deep(.btn) { white-space: normal; max-width: 100%; height: auto; min-height: 26px; }
.gi__go { gap: var(--space-1); border-top: 1px solid var(--line-soft); padding-top: var(--space-2); }
button.run-link:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; border-radius: var(--radius-xs); }
</style>
