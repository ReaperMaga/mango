<script setup lang="ts">
import { FileText, Image as Picture } from 'lucide-vue-next'
import type { Orchestration, Phase, ReviewRound } from '~/types/orchestration'
import type { FindingGroup } from '~/utils/reviewFindings'
import { findingsOf } from '~/utils/orchestration'
import { withFindingTitles } from '~/utils/orchestratorView'
import { openExternal } from '~/composables/useBackend'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * The selected phase, its tasks, reviews and findings. Everything the agents wrote is untrusted: summaries and reports go through ChatMarkdown, which
 * escapes HTML; titles and details are plain text.
 */
const props = defineProps<{ run: Orchestration; phase: Phase; index: number; results: boolean; rounds: { round: ReviewRound; groups: FindingGroup[] }[] }>()

const { t, personaName } = useOrchestratorWords()
const emit = defineEmits<{ results: [] }>()
const resultLabel = computed(() => t('orchestrator.overview.phaseResults', { n: props.index + 1 }))
const persona = (id: string) => props.run.personas.find(p => p.id === id)
const findings = computed(() => findingsOf(props.phase))
const groups = computed(() => props.rounds.flatMap(r => r.groups))
const incomplete = computed(() => props.rounds.some(({ round }) => round.reviews.some(v => v.verdict === 'incomplete')))
const openCount = computed(() => groups.value.filter(f => f.status === 'open').length)
const tasks = computed(() => props.phase.tasks ?? [])
const longGoal = computed(() => props.phase.goal.length > 320 || props.phase.goal.split('\n').length > 4)
/** The phase's issue opens in the system browser (only an https link to it). */
function openIssue() {
  const url = props.phase.issue?.url
  if (url && /^https:\/\//i.test(url)) openExternal(url).catch(() => {})
}

</script>

<template>
  <article class="ph">
    <div class="ph__head">
      <h3 class="ph__title selectable">{{ phase.title }}</h3>
      <a
        v-if="phase.issue"
        class="ph__issue tabular"
        :href="phase.issue.url"
        :title="t('orchestrator.overview.issue', { n: phase.issue.number })"
        @click.prevent="openIssue"
      >#{{ phase.issue.number }}</a>
      <UiButton v-if="phase.status === 'done' && !phase.skipped" size="sm" :aria-pressed="results" @click="emit('results')">
        <component :is="phase.screenshot?.file ? Picture : FileText" />
        {{ t(results ? 'orchestrator.overview.tasks' : 'orchestrator.overview.results') }}
      </UiButton>
      <span class="ph__position tabular">{{ t('orchestrator.overview.position', { n: index + 1, total: run.phases.length }) }}</span>
    </div>
    <div v-if="incomplete || phase.added || openCount || phase.rounds.length" class="ph__meta">
      <span v-if="phase.added">{{ t('orchestrator.overview.added') }}</span>
      <span v-if="phase.rounds.length">{{ t('orchestrator.overview.rounds', phase.rounds.length) }}</span>
      <span v-if="openCount" class="is-waiting">{{ t('orchestrator.overview.open', { n: openCount }) }}</span>
      <span v-if="incomplete" class="is-waiting">{{ t('orchestrator.overview.incompleteReview') }}</span>
    </div>
    <OrchestratorPhaseResults
      v-if="results"
      class="ph__results"
      :label="resultLabel"
      :phase="phase"
      :deferred="groups.filter(f => f.status === 'deferred')"
      :run="run"
    />
    <div v-else class="ph__body">
      <p v-if="phase.skipped" class="ph__skipped">{{ t('orchestrator.overview.skippedNote') }}</p>
      <OrchestratorDisclosure v-if="longGoal" heading="h4">
        <template #label><span class="ph__sub">{{ t('orchestrator.overview.goal') }}</span></template>
        <p class="ph__goal">{{ phase.goal }}</p>
      </OrchestratorDisclosure>
      <p v-else-if="phase.goal" class="ph__goal selectable">{{ phase.goal }}</p>

      <!-- What people with write access wrote on the phase's issue: untrusted, as everything from outside. -->
      <OrchestratorDisclosure v-if="phase.notes" heading="h4" class="ph__section">
        <template #label><span class="ph__sub">{{ t('orchestrator.overview.notes') }}</span></template>
        <ChatMarkdown class="ph__md" :text="phase.notes" />
      </OrchestratorDisclosure>

      <OrchestratorTaskReports v-if="tasks.length" :run="run" :tasks="tasks" />

      <OrchestratorDisclosure v-if="phase.summary" heading="h4">
        <template #label><span class="ph__sub">{{ t('orchestrator.overview.leadSummary') }}</span></template>
        <ChatMarkdown class="ph__md" :text="phase.summary" :base="run.projectPath" />
      </OrchestratorDisclosure>

      <section v-for="({ round, groups: issues }, r) in rounds" :key="r" class="ph__section ph__round">
        <h4 class="ph__sub">{{ t('orchestrator.overview.round', { n: r + 1 }) }}</h4>
        <article v-for="review in round.reviews" :key="review.persona" class="ph__review">
          <OrchestratorDisclosure :empty="!review.summary" heading="h5">
            <template #label>
              <span class="ph__who-strong">{{ personaName(persona(review.persona)) }}</span>
              <span class="ph__verdict" :class="review.verdict === 'approve' ? 'is-done' : 'is-waiting'">{{ t(`orchestrator.overview.verdict.${review.verdict}`) }}</span>
            </template>
            <ChatMarkdown class="ph__md ph__review-summary" :text="review.summary" />
          </OrchestratorDisclosure>
        </article>
        <OrchestratorFindings v-if="issues.length" :run="run" :issues="issues" />
        <OrchestratorDisclosure v-if="round.fixed" heading="h5">
          <template #label><span class="ph__sub">{{ t('orchestrator.overview.leadAnswer') }}</span></template>
          <!-- The lead answers by finding id (for the reviewers); here each id reads as its finding's title. -->
          <ChatMarkdown class="ph__md" :text="withFindingTitles(round.fixed, findings)" :base="run.projectPath" />
        </OrchestratorDisclosure>
      </section>
    </div>
  </article>
</template>

<style scoped>
.ph__head, .ph__meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.ph__title { flex: 1 1 160px; min-width: 0; margin: 0; font-size: var(--text-xl); font-weight: 620; line-height: var(--leading-tight); overflow-wrap: anywhere; }
.ph__position, .ph__meta { color: var(--fg-subtle); font-size: var(--text-sm); }
.ph__meta { margin-top: var(--space-2); }
/* The phase's issue: a quiet number that opens it on GitHub. */
.ph__issue { font-size: var(--text-xs); color: var(--fg-subtle); text-decoration: none; padding: 1px 4px; border-radius: var(--radius-xs); }
.ph__issue:hover { color: var(--accent-ink); background: var(--bg-hover); }
.ph__issue:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 0; }
.is-done { color: var(--ripe-done-fg); }
.is-waiting { color: var(--ripe-waiting-fg); }

.ph__results { margin-top: var(--space-3); }
.ph__body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-3); padding-top: var(--space-2); }
.ph__skipped { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); }
.ph__goal { margin: 0; font-size: var(--text-md); color: var(--fg-muted); line-height: var(--leading-chat); max-width: 75ch; overflow-wrap: anywhere; white-space: pre-line; }
.ph__section { margin-top: var(--space-2); }
.ph__sub { margin: 0; font-size: var(--text-md); font-weight: 600; color: var(--fg-muted); }
h4.ph__sub { margin-bottom: var(--space-2); font-size: var(--text-lg); color: var(--fg); }
.ph__md { font-size: var(--text-md); max-width: 75ch; }
.ph__md :deep(p) { margin: 0 0 var(--space-1); }

.ph__who-strong { font-size: var(--text-sm); font-weight: 600; color: var(--fg); }

.ph__review + .ph__review { margin-top: var(--space-1); }
.ph__verdict { font-size: var(--text-xs); font-weight: 560; }
.ph__review-summary { color: var(--fg-muted); }

</style>
