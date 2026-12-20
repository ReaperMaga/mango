<script setup lang="ts">
import { CircleCheck, CircleDashed, ClipboardCheck, FileText, Info, ListTodo, MessageSquarePlus, OctagonAlert, TriangleAlert, Wrench } from 'lucide-vue-next'
import type { Finding, Orchestration, Phase, ReviewRound } from '~/types/orchestration'
import { findingCounts, type FindingGroup } from '~/utils/reviewFindings'
import { findingsOf } from '~/utils/orchestration'
import { withFindingTitles } from '~/utils/orchestratorView'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{ run: Orchestration; phase: Phase; rounds: { round: ReviewRound; groups: FindingGroup[] }[] }>()
const { t, personaName } = useOrchestratorWords()
const ui = useRunWorkspace()
const name = (id: string) => personaName(props.run.personas.find(p => p.id === id))
const findings = computed(() => findingsOf(props.phase))
const verdicts = ['approve', 'changes', 'incomplete'] as const
const history = computed(() => props.rounds.map(({ round, groups }, index) => ({
  round, groups, n: index + 1,
  votes: verdicts.map(verdict => ({ verdict, count: round.reviews.filter(r => r.verdict === verdict).length })).filter(v => v.count),
})).reverse())
const order = ['open', 'deferred', 'fixed'] as const
const severity = { blocker: OctagonAlert, major: TriangleAlert, minor: Info }
const filter = ref<Finding['status'] | null>(null)
// Grouping stays within a round. A later recheck updates the original finding.
const issues = computed(() => history.value.flatMap(({ groups, n }) => groups.map(issue => ({ ...issue, n })))
  .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)))
const counts = computed(() => findingCounts(issues.value))
const statuses = computed(() => order.filter(status => counts.value[status]))
const visible = computed(() => issues.value.filter(issue => !filter.value || issue.status === filter.value))
watch(statuses, list => { if (filter.value && !list.includes(filter.value)) filter.value = null })
const verdictIcon = { approve: CircleCheck, changes: TriangleAlert, incomplete: CircleDashed }
const fixes = (id: string) => props.phase.tasks?.filter(task => task.fix?.findings.includes(id))
</script>

<template>
  <div class="reviews phase-content">
    <div class="phase-summary">
      <div class="run-row">
        <h4 class="run-title run-grow">
          <ClipboardCheck /> {{ t('orchestrator.overview.findings') }} <span class="result-count tabular">{{ counts.issues }}</span>
          <span v-if="counts.reports > counts.issues" class="run-muted">{{ t('orchestrator.overview.reportCount', counts.reports) }}</span>
        </h4>
        <UiButton v-if="run.format === 2" size="sm" @click="ui.dialog = 'review'">{{ t('runUI.review') }}</UiButton>
        <UiButton v-if="ui.canFeedback" variant="ghost" size="sm" @click="ui.feedback({ phase: phase.id })"><MessageSquarePlus /> {{ t('runUI.add') }}</UiButton>
      </div>
      <div v-if="statuses.length > 1" class="filters run-row">
        <UiButton size="sm" :variant="filter ? 'ghost' : 'secondary'" :aria-pressed="!filter" @click="filter = null">{{ t('runUI.all') }}</UiButton>
        <UiButton v-for="status in statuses" :key="status" size="sm" :variant="filter === status ? 'secondary' : 'ghost'"
          :aria-pressed="filter === status" @click="filter = filter === status ? null : status">
          <span class="tabular" :class="status">{{ counts[status] }}</span>{{ t('orchestrator.overview.findingState.' + status) }}
        </UiButton>
      </div>
      <p v-if="!rounds.length" class="run-muted">{{ t('runUI.noReviews') }}</p>
      <p v-if="phase.closure?.exception" class="run-note run-warning selectable">{{ t('runUI.exception') }} · {{ phase.closure.exception }}</p>
    </div>

    <div v-if="issues.length" class="result-list">
      <OrchestratorResultRow v-for="issue in visible" :key="issue.id" :icon="severity[issue.severity]" :title="issue.title"
        :tone="issue.status === 'open' && issue.severity !== 'minor' ? issue.severity === 'blocker' ? 'error' : 'warning' : undefined">
        <template #meta>
          <span class="level">{{ t('orchestrator.overview.severity.' + issue.severity) }}</span>
          <span :class="issue.status">{{ t('orchestrator.overview.findingState.' + issue.status) }}</span>
        </template>
        <div v-for="{ persona, finding } in issue.reports" :key="finding.id" class="report run-stack">
          <div class="run-row">
            <strong>{{ name(persona) }}</strong>
            <span class="run-muted">{{ t('orchestrator.overview.round', { n: issue.n }) }}</span>
            <template v-if="issue.reports.length > 1">
              <span>{{ t('orchestrator.overview.severity.' + finding.severity) }}</span>
              <span :class="finding.status">{{ t('orchestrator.overview.findingState.' + finding.status) }}</span>
            </template>
          </div>
          <p v-if="finding.title !== issue.title" class="run-note selectable">{{ finding.title }}</p>
          <p v-if="finding.detail" class="run-note selectable">{{ finding.detail }}</p>
          <button v-if="finding.where" type="button" class="run-link" @click="ui.go({ view: 'changes', phase: phase.id, path: finding.where.replace(/:\d+(?::\d+)?$/, '') })">
            <code>{{ finding.where }}</code>
          </button>
          <p v-if="finding.recheck" class="run-note selectable">{{ t('orchestrator.overview.round', { n: finding.recheck.round }) }} · {{ finding.recheck.note }}</p>
          <button v-for="fix in fixes(finding.id)" :key="fix.id" type="button" class="run-link" @click="ui.go({ view: 'tasks', phase: phase.id, task: fix.id })">
            <ListTodo :size="14" /> {{ fix.title }}
          </button>
        </div>
      </OrchestratorResultRow>
    </div>

    <section v-if="history.length || phase.summary">
      <div v-if="history.length" class="result-heading">
        <h4>{{ t('orchestrator.overview.roundsLabel') }}</h4>
        <span class="result-count tabular">{{ history.length }}</span>
      </div>
      <div class="result-list">
        <OrchestratorResultRow v-for="{ round, n, votes } in history" :key="n" :icon="ClipboardCheck" :title="t('orchestrator.overview.round', { n })"
          :default-open="!issues.length && n === history.length">
          <template #meta>
            <span v-for="{ verdict, count } in votes" :key="verdict" class="verdict tabular" :class="verdict" :title="t('orchestrator.overview.verdict.' + verdict)">
              <component :is="verdictIcon[verdict]" aria-hidden="true" />
              <span class="sr-only">{{ t('orchestrator.overview.verdict.' + verdict) }}</span>{{ count }}
            </span>
          </template>
          <div v-for="review in round.reviews" :key="review.persona" class="report run-stack">
            <div class="run-row">
              <strong>{{ name(review.persona) }}</strong>
              <span :class="review.verdict">{{ t('orchestrator.overview.verdict.' + review.verdict) }}</span>
            </div>
            <OrchestratorExcerpt v-if="review.summary" :text="review.summary" :base="run.projectPath" />
          </div>
          <div v-if="round.fixed" class="report run-stack">
            <strong class="run-row"><Wrench :size="14" /> {{ t('orchestrator.overview.leadAnswer') }}</strong>
            <OrchestratorExcerpt :text="withFindingTitles(round.fixed, findings)" :base="run.projectPath" />
          </div>
        </OrchestratorResultRow>
        <OrchestratorResultRow v-if="phase.summary" :icon="FileText" :title="t('orchestrator.overview.leadSummary')">
          <ChatMarkdown :text="phase.summary" :base="run.projectPath" />
        </OrchestratorResultRow>
      </div>
    </section>
  </div>
</template>

<style scoped>
.reviews .run-title { flex-basis: max-content; flex-wrap: wrap; }
.filters { margin-top: var(--space-2); gap: var(--space-1); }
.phase-summary p { margin: var(--space-2) 0 0; }
.level { margin-right: var(--space-2); }
.open, .changes, .incomplete { color: var(--ripe-waiting-fg); }
.fixed, .approve { color: var(--ripe-done-fg); }
.verdict { display: inline-flex; gap: var(--space-1); align-items: center; }
.verdict + .verdict { margin-left: var(--space-2); }
.report { gap: var(--space-1); }
.report strong { color: var(--fg); font-weight: 560; }
.report + .report { padding-top: var(--space-3); border-top: 1px solid var(--line-soft); }
.report .run-link { align-self: flex-start; }
</style>
