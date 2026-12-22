<script setup lang="ts">
import type { RunAttempt } from '~/types/orchestration'
import type { GraphLiveState, GraphMeasurements } from '~/types/runGraph'
import type { RunTimings, TimingInterval } from '~/utils/runTimings'
import { formatDuration } from '~/utils/time'
import { formatLocale } from '~/i18n'
import { distinctLabels } from '~/utils/runGraphLinks'

/**
 * Timing and bottlenecks for the run graph: the whole run, or one node when `nodeId` is given. Display only: it reads
 * `runTimings` and the live state the graph already has, never ticks a clock of its own and never changes the run.
 * Missing measurements stay missing; estimates say so.
 */
const props = defineProps<{
  timings: RunTimings
  live?: GraphLiveState | null
  /** One node's timing instead of the run's. */
  nodeId?: string | null
  /**
   * A node's name, for links to it. Give one that tells parallel work apart (`nodeLabeler` in `runGraphLinks.ts`:
   * reviewer, round, phase); links that would still read alike are numbered here.
   */
  nodeLabel: (id: string) => string
}>()
const emit = defineEmits<{ select: [nodeId: string] }>()
const { t } = useI18n()

type Kind = RunAttempt['kind']
type Wait = NonNullable<RunAttempt['wait']>
const node = computed(() => props.nodeId ? props.live?.nodes.get(props.nodeId) ?? null : null)
const measured = computed<GraphMeasurements | null>(() => props.nodeId ? node.value?.measurements ?? null : props.live?.measurements ?? props.timings)
const rows = computed<readonly TimingInterval[]>(() => props.nodeId
  ? props.timings.intervals.filter(r => r.nodeId === props.nodeId) : props.timings.intervals)

const duration = (ms: number | null | undefined) => typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? formatDuration(ms) : null
const instant = (at: number | null | undefined) => typeof at === 'number' && Number.isFinite(at)
  ? new Date(at).toLocaleString(formatLocale(), { dateStyle: 'short', timeStyle: 'short' }) : null
const count = (n: number | null | undefined) => typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString(formatLocale()) : null
const money = (n: number | null | undefined) => typeof n === 'number' && Number.isFinite(n)
  ? n.toLocaleString(formatLocale(), { style: 'currency', currency: 'USD', maximumFractionDigits: n < 1 ? 3 : 2 }) : null

interface Fact { key: string; label: string; value: string; nodeId?: string | null }
const facts = computed<Fact[]>(() => {
  const m = measured.value
  const out: Fact[] = []
  const put = (key: string, label: string, value: string | null, nodeId?: string | null) => { if (value) out.push({ key, label, value, nodeId }) }
  if (!m) return out
  put('started', t('graphUI.metric.startedAt'), instant(m.startedAt))
  put('ended', t('graphUI.metric.endedAt'), m.startedAt !== null && m.endedAt === null && node.value && ['running', 'integrating', 'reviewing', 'verifying'].includes(node.value.status)
    ? t('graphUI.times.running') : instant(m.endedAt))
  put('wall', t('graphUI.metric.wallMs'), duration(m.wallMs))
  put('active', t('graphUI.metric.activeMs'), duration(m.activeMs))
  put('agent', t('graphUI.metric.agentMs'), duration(m.agentMs))
  if (!props.nodeId) {
    const timing = props.timings
    put('agentWall', t('graphUI.metric.agentWallMs'), duration(timing.agentWallMs))
    put('parallel', t('graphUI.metric.parallelMs'), timing.parallelMs ? duration(timing.parallelMs) : null)
    put('peak', t('graphUI.metric.peakAgents'), timing.peakAgents && timing.peakAgents > 1 ? count(timing.peakAgents) : null)
    put('first', t('graphUI.metric.firstImplementationMs'), duration(timing.firstImplementationMs), timing.firstImplementationNodeId)
  }
  put('turns', t('graphUI.metric.turns'), count(m.turns))
  put('tokens', t('graphUI.metric.tokens'), count(m.tokens))
  put('cost', t('graphUI.metric.costUsd'), money(m.costUsd))
  put('conflicts', t('graphUI.metric.conflicts'), count(m.conflicts))
  put('avoided', t('graphUI.metric.duplicateChecksAvoided'), count(m.duplicateChecksAvoided))
  return out
})

function ranked<K extends string>(source: Readonly<Partial<Record<K, number>>>, label: (k: K) => string) {
  return (Object.entries(source) as [K, number][])
    .filter(([, ms]) => Number.isFinite(ms) && ms > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, ms]) => ({ key: k, label: label(k), ms }))
}
/** For one node: union per category of its own intervals, so a retried wait is not counted twice. */
function union(list: readonly TimingInterval[], key: (r: TimingInterval) => string | null) {
  const groups = new Map<string, [number, number][]>()
  for (const r of list) {
    const k = key(r)
    if (!k || !r.durationMs) continue
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push([r.startedAt, r.startedAt + r.durationMs])
  }
  const result: Record<string, number> = {}
  for (const [k, spans] of groups) {
    spans.sort((a, b) => a[0] - b[0])
    let total = 0, from = -Infinity, to = -Infinity
    for (const [a, b] of spans) {
      if (a > to) { if (to > from) total += to - from; from = a; to = b } else to = Math.max(to, b)
    }
    if (to > from) total += to - from
    result[k] = total
  }
  return result
}
const kindLabel = (k: Kind) => t('graphUI.stage.' + k)
const waitLabel = (k: Wait) => t('graphUI.wait.' + k)
const waits = computed(() => ranked<Wait>(props.nodeId ? union(rows.value, r => r.wait) as Partial<Record<Wait, number>> : props.timings.waits, waitLabel))
const stages = computed(() => props.nodeId ? [] : ranked<Kind>(props.timings.byKind, kindLabel).filter(r => r.key !== 'idle').slice(0, 8))
const stageMax = computed(() => Math.max(1, ...stages.value.map(s => s.ms)))
const waitMax = computed(() => Math.max(1, ...waits.value.map(s => s.ms)))
const longest = computed(() => props.nodeId ? [] : [...props.timings.intervals]
  .filter(r => r.durationMs > 0 && !r.wait)
  .sort((a, b) => b.durationMs - a.durationMs)
  .filter((r, i, all) => all.findIndex(x => x.nodeId === r.nodeId) === i)
  .slice(0, 5))
/** Accessible names for the longest steps' links, told apart when two different nodes would read alike. */
const longestNames = computed(() => distinctLabels(longest.value.map(r => r.nodeId), props.nodeLabel))
const attempts = computed(() => props.nodeId ? rows.value.filter(r => !r.wait).length : 0)

const critical = computed(() => props.nodeId ? null : props.live?.criticalPath ?? null)

const notes = computed(() => {
  const out: { key: string; text: string; tone?: 'warning' }[] = []
  const live = props.live
  // The inspector says this once for a node; only the run's summary repeats it.
  if (!props.nodeId && live?.freshness === 'remote-stale') {
    out.push({ key: 'stale', tone: 'warning', text: live.observedAt ? t('graphUI.times.stale', { at: instant(live.observedAt)! }) : t('graphUI.times.staleUnknown') })
  }
  if (!props.nodeId) {
    if (props.timings.history === 'partial') out.push({ key: 'partial', tone: 'warning', text: t('graphUI.times.partial') })
    else if (props.timings.history === 'unknown' && !facts.value.length) out.push({ key: 'none', text: t('graphUI.noHistory') })
  } else if (!facts.value.length && !waits.value.length) out.push({ key: 'none', text: t('graphUI.times.notMeasured') })
  return out
})
</script>

<template>
  <section class="gt run-stack" :aria-label="t('graphUI.timing')">
    <p v-for="n in notes" :key="n.key" class="run-note" :class="n.tone && 'run-warning'">{{ n.text }}</p>
    <dl v-if="facts.length" class="gt__facts">
      <div v-for="f in facts" :key="f.key" class="gt__fact">
        <dt class="run-muted">{{ f.label }}</dt>
        <dd class="tabular">
          <button v-if="f.nodeId" type="button" class="run-link" :title="nodeLabel(f.nodeId)" @click="emit('select', f.nodeId)">{{ f.value }}</button>
          <template v-else>{{ f.value }}</template>
        </dd>
      </div>
      <div v-if="attempts > 1" class="gt__fact">
        <dt class="run-muted">{{ t('graphUI.attempts') }}</dt>
        <dd class="tabular">{{ count(attempts) }}</dd>
      </div>
    </dl>

    <div v-if="waits.length" class="gt__group">
      <h5 class="run-muted">{{ t('graphUI.waits') }}</h5>
      <ul class="gt__bars">
        <li v-for="r in waits" :key="r.key">
          <span class="gt__label">{{ r.label }}</span>
          <span class="gt__bar" aria-hidden="true"><span class="is-wait" :style="{ inlineSize: (r.ms / waitMax * 100) + '%' }" /></span>
          <span class="tabular">{{ duration(r.ms) }}</span>
        </li>
      </ul>
    </div>

    <div v-if="stages.length" class="gt__group">
      <h5 class="run-muted">{{ t('graphUI.stages') }}</h5>
      <ul class="gt__bars">
        <li v-for="r in stages" :key="r.key">
          <span class="gt__label">{{ r.label }}</span>
          <span class="gt__bar" aria-hidden="true"><span :style="{ inlineSize: (r.ms / stageMax * 100) + '%' }" /></span>
          <span class="tabular">{{ duration(r.ms) }}</span>
        </li>
      </ul>
      <p class="run-muted">{{ t('graphUI.overlap') }}</p>
    </div>

    <div v-if="longest.length" class="gt__group">
      <h5 class="run-muted">{{ t('graphUI.longest') }}</h5>
      <ol class="gt__list">
        <li v-for="r in longest" :key="r.nodeId">
          <button type="button" class="run-link gt__label" :title="longestNames.get(r.nodeId)" @click="emit('select', r.nodeId)">{{ longestNames.get(r.nodeId) }}</button>
          <span class="tabular">{{ duration(r.durationMs) }}</span>
        </li>
      </ol>
    </div>

    <div v-if="critical && critical.nodeIds.length" class="gt__group">
      <h5 class="run-muted">{{ t('graphUI.criticalPath') }}</h5>
      <p class="run-row">
        <button type="button" class="run-link" @click="emit('select', critical.nodeIds[0]!)">{{ t('graphUI.criticalSteps', { n: critical.nodeIds.length }, critical.nodeIds.length) }}</button>
        <span v-if="duration(critical.durationMs)" class="tabular">≈ {{ duration(critical.durationMs) }}</span>
      </p>
      <p class="run-muted">{{ t(critical.basis === 'durations' ? 'graphUI.times.basisDurations' : 'graphUI.times.basisDependencies') }}</p>
    </div>
  </section>
</template>

<style scoped>
.gt { gap: var(--space-2); }
.gt h5 { margin: 0; font-weight: 560; }
.gt__facts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 132px), 1fr));
  gap: var(--space-1) var(--space-3);
  margin: 0;
}
.gt__fact { display: flex; flex-direction: column; min-width: 0; }
.gt__fact dd { margin: 0; color: var(--fg); }
.gt__group { display: flex; flex-direction: column; gap: var(--space-1); min-width: 0; }
.gt__bars, .gt__list { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.gt__bars li {
  display: grid;
  grid-template-columns: minmax(0, 11em) minmax(24px, 1fr) auto;
  align-items: center;
  gap: var(--space-2);
  min-height: 20px;
}
.gt__list li { display: flex; align-items: baseline; gap: var(--space-2); min-height: 22px; }
.gt__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-muted); }
button.gt__label { color: var(--accent-ink); }
.gt__bar { display: block; height: 4px; border-radius: var(--radius-pill); background: var(--line-soft); overflow: hidden; }
.gt__bar > span { display: block; height: 100%; border-radius: inherit; background: var(--ripe-queued); }
.gt__bar > span.is-wait { background: var(--ripe-waiting); }
</style>
