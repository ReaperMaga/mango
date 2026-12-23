<script setup lang="ts">
import { Check, ChevronRight, CircleAlert, CircleDashed, Play } from 'lucide-vue-next'
import type { Orchestration, Phase, PhaseTask } from '~/types/orchestration'
import type { OrchestrationStats } from '~/utils/orchestration'
import { runBrief } from '~/utils/runBrief'
import { graphTitle, scrubText } from '~/utils/runGraph'
import { fullDateTime, longAgo, useNow } from '~/utils/time'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { useOrchestrator } from '~/stores/orchestrator'

const props = defineProps<{ run: Orchestration; stats: OrchestrationStats }>()
const { t, stateText, phaseName, personaName, jobText } = useOrchestratorWords()
const orch = useOrchestrator()
const now = useNow()
const expanded = ref(true)
const details = ref(false)
const brief = computed(() => runBrief(props.run, props.stats, !!orch.pausing[props.run.id]))
const title = (item: Phase | PhaseTask) => 'persona' in item ? graphTitle(item.title) : phaseName(item)
const who = (id: string) => personaName(props.run.personas.find(p => p.id === id))
const activity = computed(() => {
  const { state, active } = brief.value
  if (props.run.status !== 'running' || state.key === 'pausing' || state.key === 'needs-you') return stateText(state)
  if (active.length && props.stats.job.kind === 'work') return ''
  return jobText(props.run, props.stats.job) || stateText(state)
})
// Describe the recorded assignments only. A scheduled task may still be waiting for a worker.
const summary = computed(() => {
  const { latest, active, next, waiting, state } = brief.value
  const { run, stats: { job } } = props
  const lines: string[] = []
  if (latest) lines.push(t('orchestrator.brief.completed', { name: title(latest) }))
  if (state.key === 'pausing') lines.push(t('orchestrator.brief.pausing'))
  else if (state.key === 'paused') lines.push(t('orchestrator.brief.paused'))
  else if (run.status === 'failed') lines.push(t('orchestrator.brief.failedRun'))
  else if (run.status === 'running') {
    const working = active.filter(task => !waiting.has(task.persona))
    if (state.key === 'needs-you') lines.push(t('orchestrator.brief.needs'))
    else if (job.kind === 'review') {
      lines.push(t('orchestrator.brief.reviewing', {
        phase: phaseName(run.phases[job.phase]), round: job.round + 1,
        who: job.personas.map(id => scrubText(who(id), 60)).join(', '),
      }))
    } else if (job.kind === 'work') {
      if (!working.length) lines.push(t('orchestrator.brief.preparing', { phase: phaseName(run.phases[job.phase]) }))
    } else if (activity.value) lines.push(scrubText(activity.value, 220).replace(/[.]?$/, '.'))
    for (const [i, task] of working.slice(0, 2).entries()) {
      lines.push(t(i ? 'orchestrator.brief.parallel' : 'orchestrator.brief.working', {
        who: scrubText(who(task.persona), 60), task: title(task),
      }))
    }
    if (working.length > 2) lines.push(t('orchestrator.brief.more', { n: working.length - 2 }, working.length - 2))
    if (next) lines.push(t('orchestrator.brief.remaining', { name: title(next) }))
  }
  else if (state.key !== 'done' || !lines.length) lines.push(stateText(state) + '.')
  return lines.join(' ')
})
</script>

<template>
  <section class="brief" :aria-label="t('orchestrator.brief.title')">
    <button class="m-head brief__head" type="button" :aria-expanded="expanded" @click="expanded = !expanded">
      <ChevronRight :class="{ expanded }" aria-hidden="true" />
      <b>{{ t('orchestrator.brief.title') }}</b>
      <span v-if="brief.percent !== null" class="tabular">{{ brief.percent }}%</span>
      <span class="m-head__e m-cut" :title="fullDateTime(run.updatedAt)">{{ t('orchestrator.brief.updated', { time: longAgo(run.updatedAt, now) }) }}</span>
    </button>
    <div v-if="brief.percent !== null" class="brief__track" role="progressbar" :aria-label="t('orchestrator.brief.title')" :aria-valuenow="brief.percent">
      <div :style="{ width: brief.percent + '%' }" />
    </div>
    <div v-if="expanded" class="brief__body">
      <div v-if="stats.phasesTotal" class="brief__counts m-second tabular">
        <span>{{ t('orchestrator.brief.phases', { n: stats.phasesDone, total: stats.phasesTotal }) }}</span>
        <span v-if="stats.tasks.total">{{ t('orchestrator.brief.tasks', { n: stats.tasks.done, total: stats.tasks.total }) }}</span>
        <span v-if="stats.tasks.failed" class="is-fail">{{ t('orchestrator.brief.failed', { n: stats.tasks.failed }) }}</span>
        <span v-if="stats.findings.open" class="is-wait">{{ t('orchestrator.brief.findings', { n: stats.findings.open }, stats.findings.open) }}</span>
      </div>
      <p v-if="summary" class="brief__summary selectable" role="status">{{ summary }}</p>
      <button type="button" class="brief__toggle m-small" :aria-expanded="details" @click="details = !details">
        <ChevronRight :class="{ expanded: details }" aria-hidden="true" />{{ t('orchestrator.brief.details') }}
      </button>
      <template v-if="details">
        <div v-if="brief.latest" class="brief__line">
          <Check class="brief__done" aria-hidden="true" />
          <span>{{ t('orchestrator.brief.finished', { name: title(brief.latest) }) }}</span>
        </div>
        <div v-if="activity" class="brief__line">
          <CircleAlert v-if="brief.state.key === 'needs-you' || run.status === 'failed'" class="is-wait" aria-hidden="true" />
          <Play v-else-if="run.status === 'running'" class="brief__active" aria-hidden="true" />
          <span>{{ activity }}</span>
        </div>
        <div v-for="task in brief.active" :key="task.id" class="brief__line">
          <CircleAlert v-if="brief.waiting.has(task.persona)" class="is-wait" aria-hidden="true" />
          <Play v-else class="brief__active" aria-hidden="true" />
          <span>{{ who(task.persona) }} · {{ title(task) }}</span>
        </div>
        <div v-if="brief.next" class="brief__line m-second">
          <CircleDashed aria-hidden="true" />
          <span>{{ t('orchestrator.brief.pending', { name: title(brief.next) }) }}</span>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.brief { margin-top: var(--space-3); min-width: 0; }
.brief__head { color: var(--fg-muted); }
.brief__head b, .brief__head .tabular { flex: none; }
.brief__summary { margin: 0; overflow-wrap: anywhere; }
.brief__toggle { display: inline-flex; align-items: center; gap: var(--space-1); justify-self: start; color: var(--fg-muted); min-height: var(--h-row); }
.brief__toggle:hover { color: var(--fg); }
.brief__toggle svg { width: 14px; height: 14px; }
.brief .expanded { transform: rotate(90deg); }
.brief__track { margin: var(--space-1) var(--space-2); height: 3px; border-radius: var(--radius-sm); background: var(--line); }
.brief__track > div { height: 100%; background: var(--accent); border-radius: inherit; }
.brief__body { display: grid; gap: var(--space-1); padding: var(--space-1) var(--space-2); }
.brief__counts { display: flex; flex-wrap: wrap; column-gap: var(--space-3); }
.brief__line { display: flex; gap: var(--space-2); align-items: baseline; overflow-wrap: anywhere; }
.brief__line svg { flex: none; width: 14px; height: 14px; align-self: flex-start; margin-top: 2px; }
.brief__active { color: var(--ripe-running-fg); }
.brief__done { color: var(--ripe-done-fg); }
</style>
