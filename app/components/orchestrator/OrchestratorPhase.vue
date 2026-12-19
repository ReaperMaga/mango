<script setup lang="ts">
import { ChevronRight, CircleCheck, CircleDashed, CircleX, FileText, Image as Picture, LoaderCircle } from 'lucide-vue-next'
import type { Orchestration, Phase } from '~/types/orchestration'
import { findingsOf } from '~/utils/orchestration'
import { phaseState, withFindingTitles } from '~/utils/orchestratorView'
import { openExternal } from '~/composables/useBackend'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * One phase: its row (number, title, state, tasks and findings at a glance), opened to its goal, the tasks
 * with each worker's report, what the lead built, and the review rounds with each reviewer's verdict and
 * findings. Everything the agents wrote is untrusted: summaries and reports go through ChatMarkdown, which
 * escapes HTML; titles and details are plain text.
 */
const props = defineProps<{ run: Orchestration; phase: Phase; index: number; current: boolean }>()

const { t, personaName } = useOrchestratorWords()
const view = ref<'details' | 'results' | null>(props.current ? 'details' : null)
const open = computed(() => view.value === 'details')
const hasResults = computed(() => props.phase.status === 'done' && !props.phase.skipped && !!(props.phase.summary || props.phase.screenshot || props.phase.rounds.some(r => r.fixed)))
const resultLabel = computed(() => t('orchestrator.overview.phaseResults', { n: props.index + 1 }))
watch(() => props.current, (now) => { if (now) view.value = 'details' })
function toggleDetails() {
  view.value = open.value ? null : 'details'
}

const persona = (id: string) => props.run.personas.find(p => p.id === id)
const findings = computed(() => findingsOf(props.phase))
const openCount = computed(() => findings.value.filter(f => f.status === 'open').length)
const tasks = computed(() => props.phase.tasks ?? [])
const longGoal = computed(() => props.phase.goal.length > 320 || props.phase.goal.split('\n').length > 4)
const tasksDone = computed(() => tasks.value.filter(x => x.status === 'done' || x.status === 'failed').length)
const state = computed(() => phaseState(props.phase))
const tone = computed(() => (state.value === 'done' ? 'done' : state.value === 'pending' || state.value === 'skipped' ? '' : 'running'))
/** The phase's issue opens in the system browser (only an https link to it). */
function openIssue() {
  const url = props.phase.issue?.url
  if (url && /^https:\/\//i.test(url)) openExternal(url).catch(() => {})
}
const taskIcon = { pending: CircleDashed, working: LoaderCircle, done: CircleCheck, failed: CircleX } as const
const id = useId()
</script>

<template>
  <li class="ph" :class="{ 'is-open': open, 'is-current': current, 'is-skipped': phase.skipped }">
    <!-- The row: the toggle, then the issue link and the state beside it (a link cannot sit inside the button). -->
    <div class="ph__head" @click.self="toggleDetails">
    <button type="button" class="ph__row" :aria-expanded="open" :aria-controls="id" @click="toggleDetails">
      <ChevronRight class="ph__caret" :class="{ 'is-open': open }" aria-hidden="true" />
      <span class="ph__n tabular">{{ index + 1 }}</span>
      <span class="ph__title" :title="phase.title">{{ phase.title }}</span>
      <span v-if="phase.added" class="ph__tag">{{ t('orchestrator.overview.added') }}</span>
      <span class="ph__meta tabular">
        <span v-if="tasks.length">{{ t('orchestrator.overview.tasksDone', { done: tasksDone, total: tasks.length }, tasks.length) }}</span>
        <span v-if="phase.rounds.length">{{ t('orchestrator.overview.rounds', phase.rounds.length) }}</span>
        <span v-if="openCount" class="is-open-findings">{{ t('orchestrator.overview.open', { n: openCount }) }}</span>
      </span>
    </button>
    <a
      v-if="phase.issue"
      class="ph__issue tabular"
      :href="phase.issue.url"
      :title="t('orchestrator.overview.issue', { n: phase.issue.number })"
      @click.prevent="openIssue"
    >#{{ phase.issue.number }}</a>
    <button
      v-if="hasResults"
      type="button"
      class="ph__results"
      :aria-label="resultLabel"
      :aria-expanded="view === 'results'"
      :aria-controls="id + '-results'"
      @click="view = view === 'results' ? null : 'results'"
    >
      <component :is="phase.screenshot?.file ? Picture : FileText" aria-hidden="true" />
      {{ t('orchestrator.overview.results') }}
    </button>
    <span class="ph__state" :class="tone && `is-${tone}`" @click="toggleDetails">{{ t(`orchestrator.overview.phaseState.${state}`) }}</span>
    </div>

    <OrchestratorPhaseResults
      v-if="hasResults && view === 'results'"
      :id="id + '-results'"
      class="ph__body"
      :label="resultLabel"
      :phase="phase"
      :base="run.projectPath"
    />
    <div v-if="open" :id="id" class="ph__body">
      <p v-if="phase.skipped" class="ph__skipped">{{ t('orchestrator.overview.skippedNote') }}</p>
      <OrchestratorDisclosure v-if="longGoal" heading="h4">
        <template #label><span class="ph__sub">{{ t('orchestrator.overview.goal') }}</span></template>
        <p class="ph__goal">{{ phase.goal }}</p>
      </OrchestratorDisclosure>
      <p v-else class="ph__goal selectable">{{ phase.goal }}</p>

      <!-- What people with write access wrote on the phase's issue: untrusted, as everything from outside. -->
      <OrchestratorDisclosure v-if="phase.notes" heading="h4" class="ph__section">
        <template #label><span class="ph__sub">{{ t('orchestrator.overview.notes') }}</span></template>
        <ChatMarkdown class="ph__md" :text="phase.notes" />
      </OrchestratorDisclosure>

      <section v-if="tasks.length" class="ph__section">
        <h4 class="ph__sub">{{ t('orchestrator.overview.tasks') }}</h4>
        <ul class="ph__tasks" role="list">
          <li v-for="task in tasks" :key="task.id" class="ph__task" :class="`is-${task.status}`">
            <OrchestratorDisclosure :empty="!task.report && !task.brief">
              <template #label>
                <component :is="taskIcon[task.status]" class="ph__task-icon" role="img" :aria-label="t(`orchestrator.overview.taskState.${task.status}`)" />
                <span class="ph__task-title">{{ task.title }}</span>
                <span class="ph__who">{{ personaName(persona(task.persona)) }}</span>
              </template>
              <ChatMarkdown class="ph__md" :text="task.report || task.brief" />
            </OrchestratorDisclosure>
          </li>
        </ul>
      </section>

      <OrchestratorDisclosure v-if="phase.summary" heading="h4">
        <template #label><span class="ph__sub">{{ t('orchestrator.overview.leadSummary') }}</span></template>
        <ChatMarkdown class="ph__md" :text="phase.summary" :base="run.projectPath" />
      </OrchestratorDisclosure>

      <section v-for="(round, r) in phase.rounds" :key="r" class="ph__section ph__round">
        <h4 class="ph__sub">{{ t('orchestrator.overview.round', { n: r + 1 }) }}</h4>
        <article v-for="review in round.reviews" :key="review.persona" class="ph__review">
          <OrchestratorDisclosure :empty="!review.summary" heading="h5">
            <template #label>
              <span class="ph__who-strong">{{ personaName(persona(review.persona)) }}</span>
              <span class="ph__verdict" :class="review.verdict === 'approve' ? 'is-done' : 'is-waiting'">{{ t(`orchestrator.overview.verdict.${review.verdict}`) }}</span>
            </template>
            <ChatMarkdown class="ph__md ph__review-summary" :text="review.summary" />
          </OrchestratorDisclosure>
          <ul v-if="review.findings.length" class="ph__findings" role="list">
            <li v-for="f in review.findings" :key="f.id" class="ph__finding" :class="`is-${f.status}`">
              <OrchestratorDisclosure :empty="!f.detail && !f.where">
                <template #label>
                  <span class="ph__sev" :class="`is-${f.severity}`">{{ t(`orchestrator.overview.severity.${f.severity}`) }}</span>
                  <span class="ph__finding-title">{{ f.title }}</span>
                  <span class="ph__fstate" :class="`is-${f.status}`">{{ t(`orchestrator.overview.findingState.${f.status}`) }}</span>
                </template>
                <p v-if="f.detail" class="ph__detail">{{ f.detail }}</p>
                <code v-if="f.where" class="ph__where">{{ f.where }}</code>
              </OrchestratorDisclosure>
            </li>
          </ul>
          <p v-else class="ph__quiet">{{ t('orchestrator.overview.noFindings') }}</p>
        </article>
        <OrchestratorDisclosure v-if="round.fixed" heading="h5">
          <template #label><span class="ph__sub">{{ t('orchestrator.overview.leadAnswer') }}</span></template>
          <!-- The lead answers by finding id (for the reviewers); here each id reads as its finding's title. -->
          <ChatMarkdown class="ph__md" :text="withFindingTitles(round.fixed, findings)" :base="run.projectPath" />
        </OrchestratorDisclosure>
      </section>
    </div>
  </li>
</template>

<style scoped>
.ph { border-bottom: 1px solid var(--line-soft); }
.ph__head {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  align-items: center;
  column-gap: var(--space-2);
  padding-right: var(--space-2);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}
.ph__head:hover { background: var(--bg-hover); }
.ph__results {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 560;
  color: var(--fg-muted);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.ph__results svg { width: 14px; height: 14px; }
.ph__results:hover { background: var(--bg-active); color: var(--fg); }
.ph__results[aria-expanded="true"] { background: var(--accent-soft); color: var(--accent-ink); }
.ph__row {
  display: grid;
  grid-template-columns: 14px 2ch minmax(0, 1fr) auto auto;
  align-items: center;
  column-gap: var(--space-2);
  width: 100%;
  min-height: 36px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  text-align: left;
  transition: background var(--dur-fast) var(--ease-out);
}
.ph__row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.ph__caret { width: 13px; height: 13px; color: var(--fg-faint); transition: transform var(--dur-fast) var(--ease-out); }
.ph__caret.is-open { transform: rotate(90deg); }
.ph__n { font-size: var(--text-xs); color: var(--fg-faint); text-align: right; }
.ph__title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm); font-weight: 560; color: var(--fg-muted); }
.ph.is-current .ph__title, .ph__head:hover .ph__title { color: var(--fg); }
.ph.is-skipped .ph__title { color: var(--fg-subtle); }
/* The phase's issue: a quiet number that opens it on GitHub. */
.ph__issue { font-size: var(--text-xs); color: var(--fg-subtle); text-decoration: none; padding: 1px 4px; border-radius: var(--radius-xs); }
.ph__issue:hover { color: var(--accent-ink); background: var(--bg-hover); }
.ph__issue:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 0; }
.ph__tag { font-size: var(--text-2xs); font-weight: 560; color: var(--fg-subtle); padding: 0 6px; border-radius: var(--radius-pill); box-shadow: inset 0 0 0 1px var(--line-strong); }
.ph__meta { display: flex; gap: var(--space-3); font-size: var(--text-xs); color: var(--fg-faint); white-space: nowrap; }
.ph__meta .is-open-findings { color: var(--ripe-waiting-fg); }
.ph__state { min-width: 72px; text-align: right; font-size: var(--text-xs); font-weight: 560; color: var(--fg-subtle); }
.is-running { color: var(--ripe-running-fg); }
.is-done { color: var(--ripe-done-fg); }
.is-waiting { color: var(--ripe-waiting-fg); }

.ph__body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-1); padding: var(--space-1) var(--space-2) var(--space-4) calc(14px + 2ch + var(--space-4) + var(--space-2)); }
.ph__skipped { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); }
.ph__goal { margin: 0; font-size: var(--text-sm); color: var(--fg-muted); line-height: var(--leading-chat); max-width: 75ch; overflow-wrap: anywhere; white-space: pre-line; }
.ph__section { margin-top: var(--space-2); }
.ph__sub { margin: 0; font-size: var(--text-xs); font-weight: 600; color: var(--fg-subtle); }
h4.ph__sub { margin-bottom: var(--space-1); }
.ph__md { font-size: var(--text-sm); max-width: 75ch; }
.ph__md :deep(p) { margin: 0 0 var(--space-1); }

.ph__tasks, .ph__findings { list-style: none; margin: 0; padding: 0; }
.ph__task-icon { flex: none; width: 14px; height: 14px; color: var(--fg-faint); }
.ph__task.is-done .ph__task-icon { color: var(--ripe-done); }
.ph__task.is-working .ph__task-icon { color: var(--ripe-running); animation: ph-spin 1.2s linear infinite; }
.ph__task.is-failed .ph__task-icon { color: var(--ripe-error); }
@keyframes ph-spin { to { transform: rotate(360deg); } }
.ph__task-title, .ph__finding-title { min-width: 0; font-size: var(--text-sm); font-weight: 520; color: var(--fg); }
.ph__who { flex: none; max-width: 35%; margin-left: auto; font-size: var(--text-xs); color: var(--fg-subtle); text-align: right; }
.ph__who-strong { font-size: var(--text-sm); font-weight: 600; color: var(--fg); }

.ph__review + .ph__review { margin-top: var(--space-1); }
.ph__verdict { font-size: var(--text-xs); font-weight: 560; }
.ph__review-summary { color: var(--fg-muted); }
.ph__findings, .ph__quiet { padding-left: calc(14px + var(--space-2)); }
.ph__finding.is-fixed .ph__finding-title { color: var(--fg-subtle); }
.ph__sev { flex: 0 0 8ch; font-size: var(--text-2xs); font-weight: 600; color: var(--fg-subtle); }
.ph__sev.is-blocker { color: var(--ripe-error-fg); }
.ph__sev.is-major { color: var(--ripe-waiting-fg); }
.ph__fstate { flex: none; margin-left: auto; font-size: var(--text-2xs); font-weight: 560; color: var(--fg-faint); }
.ph__fstate.is-open { color: var(--ripe-waiting-fg); }
.ph__fstate.is-fixed { color: var(--ripe-done-fg); }
.ph__detail { margin: 0; font-size: var(--text-xs); color: var(--fg-muted); line-height: var(--leading-normal); max-width: 75ch; white-space: pre-line; }
.ph__where { display: block; margin-top: var(--space-1); white-space: pre-wrap; font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--fg-subtle); }
.ph__quiet { margin: 0; font-size: var(--text-xs); color: var(--fg-faint); }

@container orc (max-width: 620px) {
  .ph__meta { display: none; }
  .ph__body { padding-left: var(--space-3); }
}
</style>
