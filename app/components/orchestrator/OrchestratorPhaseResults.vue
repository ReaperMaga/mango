<script setup lang="ts">
import { CircleCheck, CircleDashed, CircleMinus, CircleX, Clock3, ClipboardCheck, Hammer, SkipForward, TriangleAlert, Wrench } from 'lucide-vue-next'
import { useOrchestrator } from '~/stores/orchestrator'
import type { Attachment } from '~/types/chat'
import type { Orchestration, Phase } from '~/types/orchestration'
import type { FindingGroup } from '~/utils/reviewFindings'
import { findingsOf } from '~/utils/orchestration'
import { phaseState, phaseUnverified, withFindingTitles } from '~/utils/orchestratorView'
import { fullDateTime } from '~/utils/time'
import { criteriaPassed, criterionState } from '~/utils/criterionEvidence'

const props = defineProps<{ label: string; phase: Phase; run: Orchestration; deferred: FindingGroup[]; active?: boolean }>()
const { t } = useI18n()
const reports = computed(() => (props.phase.tasks ?? []).filter(task => task.report || task.screenshot).map(task => ({ phase: props.phase, task })))
const findings = computed(() => findingsOf(props.phase))
const fixes = computed(() => props.phase.rounds.flatMap((round, i) => round.fixed
  ? [{ n: i + 1, text: withFindingTitles(round.fixed, findings.value) }] : []))
const shot = computed(() => props.phase.screenshot)
const beforeFixes = computed(() => fixes.value.some(f => f.n > (shot.value?.round ?? 0)))
const orch = useOrchestrator()
const state = computed(() => phaseState(props.phase))
const stateIcon = { done: CircleCheck, working: Hammer, pending: CircleDashed, reviewing: ClipboardCheck, fixing: Wrench, skipped: SkipForward }
const checkIcon = { passed: CircleCheck, failed: CircleX, pending: CircleDashed, unverified: CircleMinus }
/** Open findings and incomplete reviews (criteria have their own list below): a done phase is not shown as proven. */
const unproven = computed(() => phaseUnverified(props.run, props.phase).filter(i => i.kind !== 'criterion'))
const proven = computed(() => state.value === 'done' && !phaseUnverified(props.run, props.phase).length)
/** Each criterion as current evidence shows it (`criterionState`): a stored pass from an earlier revision, an outdated or
 * interrupted run reads as unverified, the same rule the closure gate keeps. */
const shown = computed(() => new Map((props.phase.criteria ?? []).map(c => [c.id, criterionState(props.phase, c)])))
const passed = computed(() => criteriaPassed(props.phase).passed)
/** Observations no criterion holds (a command run outside the plan, or a criterion since removed): shown, never a pass. */
const others = computed(() => (props.phase.evidence ?? []).filter(e => !e.file && e.source === 'tool' &&
  (!e.criterion || !props.phase.criteria?.some(c => c.id === e.criterion))))
const editing = ref('')
const reason = ref('')
const files = ref<Attachment[]>([])
const busy = ref(false)
const sending = ref(false)
const error = ref('')
const revision = ref(0)
function edit(id: string) {
  editing.value = id
  revision.value = props.phase.revision ?? 0
  reason.value = error.value = ''
  files.value = []
}
async function confirm() {
  if (!reason.value.trim() || busy.value || sending.value) return
  sending.value = true
  try {
    if (revision.value !== (props.phase.revision ?? 0) || !await orch.confirmCriterion(props.run.id, props.phase.id, editing.value, reason.value, files.value)) error.value = t('runUI.stale')
    else edit('')
  } catch (e) { error.value = String(e) }
  finally { sending.value = false }
}
</script>

<template>
  <section class="results" :aria-label="label" :data-results="active ? phase.id : undefined" tabindex="-1">
    <div class="outcome">
      <div class="outcome__body">
        <header>
          <component :is="stateIcon[state]" :size="17" :class="{ 'run-ok': proven }" aria-hidden="true" />
          <h4>{{ state === 'done' ? t('runUI.phaseDone') : t('orchestrator.overview.phaseState.' + state) }}</h4>
          <span v-if="phase.endedAt" class="tabular">{{ fullDateTime(phase.endedAt) }}</span>
        </header>
        <OrchestratorExcerpt v-if="phase.summary" :text="phase.summary" :base="run.projectPath" />
        <p v-else-if="!phase.evidence?.length && !reports.length && !shot && !phase.skipped && !phase.criteria?.length && !phase.checks?.length" class="run-muted">{{ t('runUI.noResults') }}</p>
      </div>
      <div v-if="phase.closure?.exception" class="notice">
        <TriangleAlert class="run-warning" :size="15" aria-hidden="true" />
        <strong>{{ t('runUI.exception') }}</strong>
        <span class="selectable">{{ phase.closure.exception }}</span>
      </div>
      <div v-if="state === 'done' && unproven.length" class="notice">
        <CircleMinus :size="15" aria-hidden="true" />
        <strong>{{ t('runUI.phaseUnverified') }}</strong>
        <span>{{ unproven.map(i => t(i.kind === 'finding' ? 'runUI.itemFindings' : 'runUI.itemReviews', { n: i.n ?? 0 })).join(' · ') }}</span>
      </div>
      <div v-if="deferred.length === 1" class="notice">
        <Clock3 :size="15" aria-hidden="true" />
        <strong>{{ t('orchestrator.overview.findingState.deferred') }}</strong>
        <span class="selectable">{{ deferred[0]?.title }}</span>
      </div>
      <OrchestratorResultRow v-else-if="deferred.length" :icon="Clock3" :title="t('orchestrator.overview.findingState.deferred')">
        <template #meta>{{ deferred.length }}</template>
        <ul class="selectable">
          <li v-for="finding in deferred" :key="finding.id">{{ finding.title }}</li>
        </ul>
      </OrchestratorResultRow>
      <OrchestratorResultRow v-for="fix in fixes" :key="fix.n" :icon="Wrench" :title="t('orchestrator.overview.reviewFixes', { n: fix.n })">
        <ChatMarkdown :text="fix.text" :base="run.projectPath" />
      </OrchestratorResultRow>
    </div>

    <section v-if="phase.criteria?.length || phase.checks?.length || others.length">
      <div class="result-heading">
        <h4>{{ t('runUI.checks') }}</h4>
        <span v-if="phase.criteria?.length" class="run-muted tabular">{{ passed }}/{{ phase.criteria.length }} {{ t('runUI.passed') }}</span>
      </div>
      <div class="result-list">
        <OrchestratorResultRow v-for="c in phase.criteria" :key="c.id" :icon="checkIcon[shown.get(c.id) ?? 'unverified']" :title="c.description"
          :tone="shown.get(c.id) === 'passed' ? 'ok' : shown.get(c.id) === 'failed' ? 'error' : undefined"
          @collapse="editing === c.id && edit('')">
          <template #meta>
            <span :class="{ 'run-ok': shown.get(c.id) === 'passed', 'run-error': shown.get(c.id) === 'failed' }">{{ t('runUI.' + (shown.get(c.id) ?? 'unverified')) }}</span>
          </template>
          <div class="proof run-stack">
            <strong>{{ t('runUI.' + (c.method === 'review' ? 'reviewMethod' : c.method)) }}{{ c.required ? ' · ' + t('runUI.required') : '' }}</strong>
            <p v-if="!phase.evidence?.some(e => e.criterion === c.id)" class="run-muted">{{ t('runUI.noEvidence') }}</p>
            <OrchestratorEvidence v-for="e in phase.evidence?.filter(e => e.criterion === c.id)" :key="e.id" :run="run" :phase="phase" :evidence="e" />
            <template v-if="active && c.method === 'manual' && phase.status !== 'done' && orch.canMessage(run.id)">
              <div v-if="editing === c.id" class="run-stack">
                <OrchestratorComposer v-model="reason" v-model:attachments="files" v-model:busy="busy" :run="run" :disabled="sending" :maxlength="2000" :placeholder="t('runUI.proof')" @submit="confirm" />
                <p v-if="error" class="run-error" role="alert">{{ error }}</p>
                <div class="run-row">
                  <UiButton size="sm" :disabled="busy || sending || !reason.trim()" @click="confirm">{{ t('runUI.check') }}</UiButton>
                  <UiButton size="sm" variant="ghost" :disabled="sending" @click="edit('')">{{ t('common.actions.cancel') }}</UiButton>
                </div>
              </div>
              <UiButton v-else size="sm" :disabled="!!editing" @click="edit(c.id)">{{ t('runUI.check') }}</UiButton>
            </template>
          </div>
        </OrchestratorResultRow>
        <OrchestratorResultRow v-if="others.length" :icon="ClipboardCheck" :title="t('runUI.otherEvidence')">
          <template #meta>{{ others.length }}</template>
          <div class="proof run-stack">
            <OrchestratorEvidence v-for="e in others" :key="e.id" :run="run" :phase="phase" :evidence="e" />
          </div>
        </OrchestratorResultRow>
        <template v-if="!phase.criteria?.length">
          <OrchestratorResultRow v-for="check in phase.checks" :key="check" :icon="CircleMinus" :title="check">
            <template #meta>{{ t('runUI.unavailable') }}</template>
          </OrchestratorResultRow>
        </template>
      </div>
    </section>

    <section v-if="phase.delivery?.ci">
      <div class="result-heading"><h4>{{ t('runUI.delivery') }}</h4></div>
      <div class="result-list delivery"><OrchestratorCiWait :delivery="phase.delivery" /></div>
    </section>

    <OrchestratorArtifacts v-if="active" :run="run" :phase="phase" />
    <template v-else>
      <OrchestratorScreenshot v-if="shot" :shot="shot" :base="run.projectPath" :title="phase.title" :before-fixes="beforeFixes" />
      <section v-if="reports.length">
        <div class="result-heading">
          <h4>{{ t('runUI.reports') }}</h4>
          <span class="result-count tabular">{{ reports.length }}</span>
        </div>
        <div class="result-list">
          <OrchestratorTaskReports :run="run" :reports="reports" comparing />
        </div>
      </section>
    </template>
  </section>
</template>

<style scoped>
.results { scroll-margin-top: var(--space-3); }
.results:focus { outline: none; }
.results:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: var(--space-1); border-radius: var(--radius-sm); }
.results { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-5); font-size: var(--text-md); overflow-wrap: anywhere; }
.outcome { background: var(--bg-panel); border: 1px solid var(--line); border-radius: var(--radius-md); overflow: clip; }
.outcome__body { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: var(--space-2); padding: var(--space-3) var(--space-4); }
header { width: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-2); }
header h4 { margin: 0; font-size: var(--text-lg); font-weight: 620; }
header span { margin-left: auto; font-size: var(--text-xs); color: var(--fg-subtle); }
.outcome__body p { margin: 0; }
.outcome > .result-row, .notice { border-top: 1px solid var(--line); }
.notice { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--space-1) var(--space-2); padding: var(--space-2) var(--space-4); background: var(--bg-canvas); color: var(--fg-muted); font-size: var(--text-sm); }
.notice svg { align-self: flex-start; margin-top: 2px; }
.notice strong { color: var(--fg); font-weight: 560; }
.notice span { flex: 1 1 14ch; min-width: 0; }
.proof { gap: var(--space-2); }
.delivery { padding: var(--space-3) var(--space-4); background: var(--bg-panel); }
ul { margin: 0; padding-left: var(--space-4); color: var(--fg-muted); }
li + li { margin-top: var(--space-2); }
@container phase (max-width: 375px) {
  header span { flex-basis: 100%; margin-left: calc(17px + var(--space-2)); }
  .outcome__body, .notice { padding-inline: var(--space-3); }
}
</style>
