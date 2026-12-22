<script setup lang="ts">
import type { RunData } from '~/composables/runWorkspace'
import { stepDot, useStepWords } from '~/composables/runStepWords'
import type { Step } from '~/utils/runSteps'
import { formatDuration } from '~/utils/time'
import { formatLocale } from '~/i18n'

/**
 * Where a run's time went: a line for each member of the team, the steps that decided how long it took brighter, then the
 * longest of those and the waits. Only what was measured is drawn; what is estimated says so.
 */
const props = defineProps<{ data: RunData }>()
const ui = runView(props.data.run)
const { t, personaName, fullTitle, who, doer } = useStepWords(() => props.data)
const timings = computed(() => props.data.projection.timings)
const live = computed(() => props.data.projection.live)

interface Bar { key: string; step: Step | null; from: number; ms: number; who: string }
/** Work, not waiting: each interval belongs to the step it was part of. */
const bars = computed<Bar[]>(() => {
  const out: Bar[] = []
  for (const [i, r] of timings.value.intervals.entries()) {
    if (r.wait || r.kind === 'idle' || r.durationMs <= 0) continue
    const step = props.data.steps.all.get(props.data.steps.of.get(r.nodeId) ?? '') ?? null
    const id = live.value.nodes.get(r.nodeId)?.personaId ?? (step && doer(step))
    if (id) out.push({ key: `${r.nodeId}:${i}`, step, from: r.startedAt, ms: r.durationMs, who: id })
  }
  return out
})
const range = computed(() => {
  const from = Math.min(...bars.value.map(b => b.from))
  const to = Math.max(...bars.value.map(b => b.from + b.ms))
  return { from, total: Math.max(1, to - from) }
})
const at = (ms: number) => Math.max(0, Math.min(100, ms / range.value.total * 100)) + '%'
const people = computed(() => props.data.run.personas.filter(p => bars.value.some(b => b.who === p.id)))
const critical = computed(() => new Set((live.value.criticalPath?.nodeIds ?? []).map(id => props.data.steps.of.get(id)).filter(Boolean)))
const phases = computed(() => props.data.run.phases.flatMap((p, i, all) => {
  if (!p.startedAt || !bars.value.length) return []
  const next = p.endedAt ?? all[i + 1]?.startedAt ?? range.value.from + range.value.total
  // Only where steps were recorded: an older phase would lie on the edge, under the first one.
  const start = Math.max(0, p.startedAt - range.value.from)
  const ms = next - range.value.from - start
  return ms > 0 && start < range.value.total ? [{ id: p.id, title: props.data.steps.phases[i]?.title ?? '', from: start, ms }] : []
}))
/** A phase too short for its name keeps it for the tooltip. */
const axis = ref<HTMLElement | null>(null)
const width = ref(0)
let sized: ResizeObserver | undefined
watch(axis, (el) => {
  sized?.disconnect()
  if (!el) return
  sized ??= new ResizeObserver(([e]) => { width.value = e!.contentRect.width })
  sized.observe(el)
})
onBeforeUnmount(() => sized?.disconnect())
const fits = (p: { title: string; ms: number }) => !width.value || p.ms / range.value.total * width.value >= p.title.length * 6.5
const phaseOf = (s: Step | null) => props.data.steps.phases.find(p => p.id === s?.phase)?.title ?? ''
const longest = computed(() => {
  const counted = new Map<string, { step: Step; ms: number }>()
  for (const b of bars.value) {
    if (!b.step || critical.value.size && !critical.value.has(b.step.id)) continue
    const row = counted.get(b.step.id) ?? { step: b.step, ms: 0 }
    row.ms += b.ms
    counted.set(b.step.id, row)
  }
  return [...counted.values()].sort((a, b) => b.ms - a.ms).slice(0, 5)
})
function ranked<K extends string>(source: Partial<Record<K, number>>, name: (k: K) => string) {
  return (Object.entries(source) as [K, number][]).filter(([, ms]) => Number.isFinite(ms) && ms > 0)
    .sort((a, b) => b[1] - a[1]).map(([key, ms]) => ({ key, label: name(key), ms }))
}
const waits = computed(() => ranked(timings.value.waits, k => t('graphUI.wait.' + k)))
const stages = computed(() => ranked(timings.value.byKind, k => t('graphUI.stage.' + k)).filter(r => r.key !== 'idle').slice(0, 8))
const facts = computed(() => {
  const m = timings.value
  const time = (ms: number | null) => (ms !== null && ms >= 1000 ? formatDuration(ms) : '')
  const first = m.firstImplementationNodeId && props.data.steps.of.get(m.firstImplementationNodeId)
  return [
    { label: t('graphUI.metric.wallMs'), value: time(m.wallMs) },
    { label: t('graphUI.metric.activeMs'), value: time(m.activeMs) },
    { label: t('graphUI.metric.agentWallMs'), value: time(m.agentWallMs) },
    { label: t('graphUI.metric.parallelMs'), value: time(m.parallelMs) },
    { label: t('graphUI.metric.peakAgents'), value: (m.peakAgents ?? 0) > 1 ? String(m.peakAgents) : '' },
    { label: t('graphUI.metric.firstImplementationMs'), value: time(m.firstImplementationMs), step: first || undefined },
    { label: t('graphUI.metric.conflicts'), value: m.conflicts ? String(m.conflicts) : '' },
    { label: t('graphUI.metric.duplicateChecksAvoided'), value: m.duplicateChecksAvoided ? String(m.duplicateChecksAvoided) : '' },
  ].filter(f => f.value)
})
const notes = computed(() => {
  const at = live.value.observedAt
  return [
    live.value.freshness === 'remote-stale' ? at ? t('graphUI.times.stale', { at: new Date(at).toLocaleString(formatLocale(), { dateStyle: 'short', timeStyle: 'short' }) }) : t('graphUI.times.staleUnknown') : '',
    timings.value.history === 'partial' ? t('graphUI.times.partial') : '',
  ].filter(Boolean)
})
const basis = computed(() => live.value.criticalPath?.nodeIds.length ? t(live.value.criticalPath.basis === 'durations' ? 'graphUI.times.basisDurations' : 'graphUI.times.basisDependencies') : '')
</script>

<template>
  <div class="tl">
    <h1 class="m-h1 tl__p">{{ t('teamUI.time.title') }}</h1>
    <p class="tl__p tl__lead m-second">{{ bars.length ? t('teamUI.time.lead') : t('graphUI.noHistory') }}</p>
    <p v-for="n in notes" :key="n" class="tl__p tl__warn m-small m-second">{{ n }}</p>
    <template v-if="bars.length">
      <div class="tl__p tl__in">
        <div class="tl__h" aria-hidden="true"><span /><div ref="axis"><span v-for="p in phases" :key="p.id" class="m-cut" :title="p.title" :style="{ left: at(p.from), width: at(p.ms) }">{{ fits(p) ? p.title : '' }}</span></div></div>
        <div v-for="p in people" :key="p.id" class="tl__r" role="group" :aria-label="personaName(p)">
          <span class="m-cut" :title="personaName(p)">{{ personaName(p) }}</span>
          <div>
            <i v-for="x in phases" :key="x.id" :style="{ left: at(x.from) }" />
            <button
              v-for="b in bars.filter(x => x.who === p.id)"
              :key="b.key"
              type="button"
              class="tb"
              :class="{ 'is-long': b.step && critical.has(b.step.id), 'is-now': b.step?.state === 'run', on: b.step && ui.selected === b.step.id }"
              :style="{ left: at(b.from - range.from), width: at(b.ms) }"
              :title="[b.step && fullTitle(b.step), phaseOf(b.step), formatDuration(b.ms)].filter(Boolean).join(' · ')"
              :aria-label="[b.step && fullTitle(b.step), formatDuration(b.ms)].filter(Boolean).join(', ')"
              @click="b.step && selectStep(data.run, b.step.id)"
            />
          </div>
        </div>
        <div class="tl__h tl__f tabular" aria-hidden="true"><span /><div><span v-for="f in [0, 0.25, 0.5, 0.75, 1]" :key="f" :style="{ left: f * 100 + '%', transform: `translateX(${-f * 100}%)` }">{{ f ? formatDuration(range.total * f) : t('teamUI.time.start') }}</span></div></div>
      </div>
      <h2 class="m-h2">{{ t('teamUI.time.longest') }}</h2>
      <button v-for="{ step, ms } in longest" :key="step.id" type="button" class="m-set is-go" @click="selectStep(data.run, step.id)">
        <span class="m-set__i"><UiRipenessDot :status="stepDot(step.state)" /></span>
        <span><span class="m-cut">{{ fullTitle(step) }}</span><span class="m-set__s">{{ [phaseOf(step), who(doer(step))].filter(Boolean).join(' · ') }}</span></span>
        <span class="m-small m-quiet tabular">{{ formatDuration(ms) }}</span>
      </button>
      <p v-if="basis" class="tl__p tl__basis m-small m-quiet">{{ basis }}</p>
      <template v-if="waits.length">
        <h2 class="m-h2">{{ t('teamUI.time.waits') }}</h2>
        <div v-for="r in waits" :key="r.key" class="m-it is-flat"><span class="tl__n m-cut">{{ r.label }}</span><span /><span class="m-small m-quiet tabular">{{ formatDuration(r.ms) }}</span></div>
      </template>
      <h2 class="m-h2">{{ t('teamUI.time.kinds') }}</h2>
      <div v-for="r in stages" :key="r.key" class="m-it is-flat"><span class="tl__n m-cut">{{ r.label }}</span><span /><span class="m-small m-quiet tabular">{{ formatDuration(r.ms) }}</span></div>
      <p class="tl__p tl__basis m-small m-quiet">{{ t('graphUI.overlap') }}</p>
      <h2 class="m-h2">{{ t('orchestrator.overview.numbers') }}</h2>
      <component :is="f.step ? 'button' : 'div'" v-for="f in facts" :key="f.label" :type="f.step ? 'button' : undefined" class="m-it is-flat" :class="{ 'is-go': f.step }" @click="f.step && selectStep(data.run, f.step)">
        <span class="tl__n m-cut">{{ f.label }}</span><span /><span class="m-small m-quiet tabular">{{ f.value }}</span>
      </component>
    </template>
  </div>
</template>

<style scoped>
.tl { padding: 24px 0 32px; }
.tl__p { margin-block: 0; padding: 0 24px; }
.tl__lead { max-width: 76ch; margin: 4px 0 20px; }
.tl__warn { margin-bottom: 12px; }
.tl__basis { margin-top: 8px; }
.tl__n { grid-column: 1 / 3; }
.tl__r, .tl__h { display: grid; grid-template-columns: 104px minmax(0, 1fr); column-gap: 8px; align-items: center; height: var(--h-row); color: var(--fg-muted); }
.tl__r > div, .tl__h > div { position: relative; height: 100%; }
.tl__r i { position: absolute; inset-block: 0; width: 1px; background: var(--line-soft); }
.tl__h { font-size: var(--text-xs); color: var(--fg-subtle); }
.tl__h > div > span { position: absolute; line-height: 28px; white-space: nowrap; padding-right: 8px; }
.tl__f > div > span { padding: 0; }
.tb { position: absolute; top: 6px; height: 16px; min-width: 3px; border-radius: 3px; background: var(--line); box-shadow: inset -1px 0 0 var(--bg-canvas); }
.tb.is-long { background: var(--fg-subtle); }
.tb.is-now { background: var(--ripe-running); }
.tb:is(:hover, .on) { outline: 1.5px solid var(--fg); outline-offset: 1px; z-index: 1; }
</style>
