<script setup lang="ts">
import type { Orchestration } from '~/types/orchestration'
import { findingCounts, type FindingGroup } from '~/utils/reviewFindings'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{ run: Orchestration; issues: FindingGroup[] }>()
const { t, personaName } = useOrchestratorWords()
const name = (id: string) => personaName(props.run.personas.find(p => p.id === id))
const counts = computed(() => findingCounts(props.issues))
</script>

<template>
  <h5 class="counts tabular">
    {{ t('orchestrator.overview.uniqueFindings', counts.issues) }} · {{ t('orchestrator.overview.reportCount', counts.reports) }}
  </h5>
  <ul role="list">
    <li v-for="issue in issues" :key="issue.id">
      <OrchestratorDisclosure :empty="issue.reports.length === 1 && !issue.reports[0]?.finding.detail && !issue.reports[0]?.finding.where">
        <template #label>
          <span class="severity" :class="issue.severity">{{ t(`orchestrator.overview.severity.${issue.severity}`) }}</span>
          <span class="subject">
            <span class="title" :class="issue.status">{{ issue.title }}</span>
            <span v-for="r in issue.reports" :key="r.persona" class="badge">{{ name(r.persona) }}</span>
          </span>
          <span class="state" :class="issue.status">{{ t(`orchestrator.overview.findingState.${issue.status}`) }}</span>
        </template>
        <div v-for="{ persona, finding } in issue.reports" :key="finding.id" class="report">
          <template v-if="issue.reports.length > 1">
            <div class="byline">
              <strong>{{ name(persona) }}</strong>
              <span :class="finding.severity">{{ t(`orchestrator.overview.severity.${finding.severity}`) }}</span>
              <span :class="finding.status">{{ t(`orchestrator.overview.findingState.${finding.status}`) }}</span>
            </div>
            <p>{{ finding.title }}</p>
          </template>
          <p v-if="finding.detail">{{ finding.detail }}</p>
          <code v-if="finding.where">{{ finding.where }}</code>
        </div>
      </OrchestratorDisclosure>
    </li>
  </ul>
</template>

<style scoped>
.counts { margin: var(--space-3) 0 var(--space-1); font-size: var(--text-xs); font-weight: 560; color: var(--fg-subtle); }
ul { list-style: none; margin: 0; padding: 0; }
.severity, .state, .badge { font-size: var(--text-2xs); font-weight: 560; color: var(--fg-subtle); }
.severity { flex: 0 0 8ch; }
.state { flex: none; margin-left: auto; }
.blocker { color: var(--ripe-error-fg); }
.major, .open { color: var(--ripe-waiting-fg); }
.fixed { color: var(--ripe-done-fg); }
.subject, .byline { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-1); min-width: 0; }
.title { font-size: var(--text-sm); font-weight: 520; color: var(--fg); margin-right: var(--space-1); }
.title.fixed { color: var(--fg-subtle); }
.badge { border-radius: var(--radius-xs); padding: 0 var(--space-1); background: var(--bg-hover); }
.report { max-width: 75ch; font-size: var(--text-xs); color: var(--fg-muted); }
.report + .report { margin-top: var(--space-2); padding-top: var(--space-2); border-top: 1px solid var(--line-soft); }
.byline { gap: var(--space-2); color: var(--fg); }
p { margin: 0; white-space: pre-line; }
code { display: block; margin-top: var(--space-1); white-space: pre-wrap; font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--fg-subtle); }
</style>
