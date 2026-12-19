<script setup lang="ts">
import type { Orchestration } from '~/types/orchestration'
import type { OrchestrationStats } from '~/utils/orchestration'
import { meterSegments, runRipeness, type RunState } from '~/utils/orchestratorView'

/**
 * A run's progress as a thin segmented bar: one segment per phase, done ones in ripe lime, the current one
 * filled as far as it is, in the run's own state colour (ripening while it works, blush when it needs the
 * person, bruise when it failed, the bare stem while paused). Before a plan there is one empty track.
 * The figures it stands for are always written beside it; the bar is for the eye.
 */
/** `maxSegments`: past this many phases the meter is one bar (a narrow place, where marks would shrink to dots). */
const props = withDefaults(defineProps<{ run: Orchestration; stats: OrchestrationStats | null; state: RunState; size?: 'sm' | 'md'; maxSegments?: number }>(), { size: 'md', maxSegments: Infinity })
const { t } = useI18n()

const segments = computed(() => meterSegments(props.run, props.stats))
const single = computed(() => segments.value.length > props.maxSegments)
const tone = computed(() => {
  const r = runRipeness(props.state)
  return r === 'working' ? 'idle' : r
})
const percent = computed(() => Math.round((props.stats?.progress ?? 0) * 100))
const label = computed(() => (props.run.phases.length
  ? t('orchestrator.overview.phasesDone', { done: props.stats?.phasesDone ?? 0, total: props.run.phases.length }, props.run.phases.length)
  : t('orchestrator.overview.notPlanned')))
</script>

<template>
  <div
    class="meter"
    :class="[`meter--${size}`, `is-${tone}`]"
    role="progressbar"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="percent"
    :aria-valuetext="label"
    :title="label"
  >
    <span v-if="single" class="meter__seg" :class="run.status === 'done' ? 'is-done' : 'is-current'"><span class="meter__fill" :style="{ width: `${(stats?.progress ?? 0) * 100}%` }" /></span>
    <template v-else-if="segments.length">
      <span
        v-for="s in segments"
        :key="s.phase"
        class="meter__seg"
        :class="`is-${s.state}`"
      ><span class="meter__fill" :style="{ width: `${s.fill * 100}%` }" /></span>
    </template>
    <span v-else class="meter__seg is-pending" />
  </div>
</template>

<style scoped>
/* Segments 2px apart; each a pill-ended track, its fill anchored at the left. */
.meter { display: flex; gap: 2px; width: 100%; min-width: 0; }
.meter--md { height: 6px; }
.meter--sm { height: 4px; }
.meter__seg {
  flex: 1 1 0;
  min-width: 3px;
  position: relative;
  overflow: hidden;
  border-radius: var(--radius-pill);
  background: color-mix(in oklab, var(--ripe-idle) 28%, transparent);
}
.meter__fill { position: absolute; inset: 0 auto 0 0; border-radius: inherit; transition: width var(--dur-slow) var(--ease-out), background var(--dur-med) var(--ease-out); }
.meter__seg.is-done .meter__fill { background: var(--ripe-done); }
/* A phase the person skipped: its place is taken, but quietly (the bare stem, not ripe lime). */
.meter__seg.is-skipped .meter__fill { background: color-mix(in oklab, var(--ripe-idle) 70%, transparent); }
.meter.is-running .meter__seg.is-current .meter__fill { background: var(--ripe-running); }
.meter.is-waiting .meter__seg.is-current .meter__fill { background: var(--ripe-waiting); }
.meter.is-error .meter__seg.is-current .meter__fill { background: var(--ripe-error); }
.meter.is-idle .meter__seg.is-current .meter__fill { background: var(--ripe-idle); }
.meter.is-done .meter__fill { background: var(--ripe-done); }
</style>
