<script setup lang="ts">
import type { Orchestration, Phase } from '~/types/orchestration'
import type { FindingGroup } from '~/utils/reviewFindings'
import { findingsOf } from '~/utils/orchestration'
import { withFindingTitles } from '~/utils/orchestratorView'
import { fullDateTime } from '~/utils/time'

const props = defineProps<{ label: string; phase: Phase; run: Orchestration; deferred: FindingGroup[] }>()
const { t } = useI18n()
const reports = computed(() => props.phase.tasks?.filter(task => task.report || task.screenshot) ?? [])
const findings = computed(() => findingsOf(props.phase))
const fixes = computed(() => props.phase.rounds.flatMap((round, i) => round.fixed
  ? [{ n: i + 1, text: withFindingTitles(round.fixed, findings.value) }] : []))
const shot = computed(() => props.phase.screenshot)
const beforeFixes = computed(() => fixes.value.some(f => f.n > (shot.value?.round ?? 0)))
</script>

<template>
  <section class="results" :aria-label="label">
    <header>
      <h4>{{ label }}</h4>
      <span v-if="phase.endedAt" class="tabular">{{ fullDateTime(phase.endedAt) }}</span>
    </header>
    <ChatMarkdown v-if="phase.summary" :text="phase.summary" :base="run.projectPath" />
    <OrchestratorScreenshot v-if="shot" :shot="shot" :base="run.projectPath" :title="phase.title" :before-fixes="beforeFixes" />
    <template v-for="fix in fixes" :key="fix.n">
      <h5>{{ t('orchestrator.overview.reviewFixes', { n: fix.n }) }}</h5>
      <ChatMarkdown :text="fix.text" :base="run.projectPath" />
    </template>
    <template v-if="deferred.length">
      <h5>{{ t('orchestrator.overview.findingState.deferred') }}</h5>
      <ul class="selectable">
        <li v-for="finding in deferred" :key="finding.id">{{ finding.title }}</li>
      </ul>
    </template>
    <OrchestratorTaskReports v-if="reports.length" :run="run" :tasks="reports" reports-only />
  </section>
</template>

<style scoped>
.results { font-size: var(--text-md); overflow-wrap: anywhere; }
header { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-1) var(--space-3); }
h4, h5 { margin: 0; font-size: var(--text-sm); font-weight: 600; }
h5 { margin-top: var(--space-2); font-size: var(--text-xs); color: var(--fg-muted); }
header span { font-size: var(--text-xs); color: var(--fg-subtle); }
.results :deep(.md), ul { max-width: 75ch; }
.results :deep(p) { margin: 0 0 var(--space-1); }
ul { margin: 0; padding-left: var(--space-4); color: var(--fg-muted); }
</style>
