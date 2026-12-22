<script setup lang="ts">
import type { Phase } from '~/types/orchestration'
import type { RunData } from '~/composables/runWorkspace'
import { stepDot, useStepWords } from '~/composables/runStepWords'
import { openExternal } from '~/composables/useBackend'
import { formatDuration } from '~/utils/time'
import { graphNote, graphTitle } from '~/utils/runGraph'
import { redactCredentials } from '~/utils/runRedaction'
import { phaseStepId } from '~/utils/runSteps'

/** A phase: its goal, what people wrote on its issue, what the lead built, what is proven, every finding and all it changed. */
const props = defineProps<{ data: RunData; phase: Phase }>()
const { t, phaseSays, personaName, title, doer } = useStepWords(() => props.data)
const run = computed(() => props.data.run)
const at = computed(() => props.data.steps.phases.find(p => p.id === props.phase.id))
const findings = computed(() => props.phase.rounds.flatMap(r => r.reviews.flatMap(v => v.findings.map(finding => ({ persona: v.persona, finding })))))
const decided = computed(() => (run.value.decisions ?? []).filter(d => d.status === 'answered' && d.phase === props.phase.id))
const pending = computed(() => (run.value.decisions ?? []).filter(d => d.status === 'pending' && d.phase === props.phase.id && !d.task))
const tasks = computed(() => at.value?.layers.flat().filter(s => s.kind === 'task') ?? [])
const says = computed(() => (at.value ? phaseSays(at.value) : null))
function openIssue() {
  const url = props.phase.issue?.url
  if (url && /^https:\/\//i.test(url)) openExternal(url).catch(() => {})
}
</script>

<template>
  <div class="m-row m-row--end0 is-two">
    <UiRipenessDot :status="stepDot(at?.state ?? 'plan')" />
    <span class="m-row__m"><span class="pp__h m-name">{{ graphTitle(phase.title) }}</span><span class="m-row__s" :class="says?.tone">{{ [t('orchestrator.overview.position', { n: (at?.index ?? 0) + 1, total: run.phases.length }), says?.text].filter(Boolean).join(' · ') }}</span></span>
  </div>
  <div v-if="phase.issue || canFeedback(run)" class="m-acts pp__acts">
    <UiButton v-if="canFeedback(run)" size="sm" @click="feedback(run, { phase: phase.id })">{{ t('teamUI.side.comment') }}</UiButton>
    <UiButton v-if="phase.issue" size="sm" :title="t('orchestrator.overview.issue', { n: phase.issue.number })" @click="openIssue">#{{ phase.issue.number }}</UiButton>
  </div>
  <p v-if="phase.skipped" class="m-note">{{ t('orchestrator.overview.skippedNote') }}</p>
  <p v-if="phase.added" class="m-note m-small m-quiet">{{ t('orchestrator.overview.added') }}</p>

  <template v-for="d in pending" :key="d.id">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('teamUI.side.question') }}</h3></div>
    <div class="pp__q"><OrchestratorDecision :run="run" :decision="d" @jump="selectStep(run, phaseStepId(phase.id), { reveal: true })" /></div>
  </template>

  <template v-if="phase.goal">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('orchestrator.overview.goal') }}</h3></div>
    <p class="m-note pp__text selectable">{{ redactCredentials(phase.goal) }}</p>
  </template>
  <template v-if="phase.notes">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('orchestrator.overview.notes') }}</h3></div>
    <!-- What people with write access wrote on the phase's issue: untrusted, as everything from outside. -->
    <div class="m-note pp__md"><ChatMarkdown :text="redactCredentials(phase.notes)" /></div>
  </template>
  <template v-if="phase.summary">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('orchestrator.overview.leadSummary') }}</h3></div>
    <div class="m-note pp__md"><ChatMarkdown :text="redactCredentials(phase.summary)" :base="run.projectPath" /></div>
  </template>
  <template v-if="phase.closure?.exception">
    <div class="m-gap" />
    <div class="m-head"><h3 class="is-wait">{{ t('runUI.exception') }}</h3></div>
    <p class="m-note selectable">{{ graphNote(phase.closure.exception) }}</p>
  </template>
  <template v-if="tasks.length">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('orchestrator.overview.tasks') }}</h3><span class="tabular">{{ tasks.length }}</span></div>
    <button v-for="s in tasks" :key="s.id" type="button" class="m-row" @click="selectStep(run, s.id, { reveal: true })"><UiRipenessDot :status="stepDot(s.state)" /><span class="m-cut">{{ title(s) }}</span><span class="m-row__e">{{ personaName(run.personas.find(p => p.id === doer(s))) }}</span></button>
  </template>
  <OrchestratorChecks :run="run" :phase="phase" />
  <OrchestratorFindings :run="run" :phase="phase" :findings="findings" />
  <OrchestratorDone :run="run" :decisions="decided" />
  <template v-if="phase.delivery?.ci"><div class="m-gap" /><OrchestratorCiWait :delivery="phase.delivery" /></template>
  <OrchestratorFiles :run="run" :phase="phase.id" :changes="phase.changes" />
  <template v-if="at?.ms">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('teamUI.side.numbers') }}</h3></div>
    <div class="m-kv tabular"><span>{{ t('teamUI.side.took') }}</span><span>{{ formatDuration(at.ms) }}</span></div>
    <div v-if="phase.rounds.length" class="m-kv tabular"><span>{{ t('orchestrator.overview.roundsLabel') }}</span><span>{{ phase.rounds.length }}</span></div>
  </template>
</template>

<style scoped>
.pp__h { color: var(--fg); overflow-wrap: anywhere; }
.pp__acts { padding: 8px 8px 0; }
.pp__q { padding: 4px 8px; }
.pp__text { margin: 0; white-space: pre-wrap; }
.pp__md :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
</style>
