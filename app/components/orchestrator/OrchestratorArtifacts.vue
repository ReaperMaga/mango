<script setup lang="ts">
import { FileText, Files, Images, Terminal } from 'lucide-vue-next'
import type { Evidence, Orchestration, Phase } from '~/types/orchestration'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { fullDateTime } from '~/utils/time'
import { captureGroups, reportTasks } from '~/utils/runWorkspace'
import { plainLine } from '~/utils/orchestratorView'
import { exitedRun, outdatedEvidence } from '~/utils/criterionEvidence'
const props = defineProps<{ run: Orchestration; phase?: Phase }>()
const { t, personaName } = useOrchestratorWords()
const ui = useRunWorkspace()
const filter = computed(() => props.phase?.id ?? ui.gallery.phase)
const phases = computed(() => props.run.phases.filter(p => !filter.value || p.id === filter.value))
const shots = computed(() => ui.shots.filter(s => !filter.value || s.phase === filter.value))
const tests = computed(() => phases.value.flatMap(p => (p.evidence ?? []).filter(e => e.source === 'tool' && e.file?.kind !== 'image').map(e => ({ p, e }))))
const records = computed(() => phases.value.flatMap(p => (p.evidence ?? []).filter(e => e.source !== 'tool' && e.file?.kind !== 'image').map(e => ({ p, e }))))
const reports = computed(() => phases.value.flatMap(phase => reportTasks(phase).map(task => ({ phase, task }))))
const show = (type: string) => !!props.phase || !ui.gallery.kind || ui.gallery.kind === type
const person = (id: string) => props.run.personas.find(p => p.id === id)
const actor = (id: string) => person(id) ? personaName(person(id)) : id
const groups = computed(() => [
  { id: 'screens', count: captureGroups(shots.value).length, items: [] },
  { id: 'tests', count: tests.value.length, items: tests.value },
  { id: 'reports', count: records.value.length + reports.value.length, items: records.value },
].filter(g => g.count && show(g.id)))

function evidenceTitle(p: Phase, e: Evidence) {
  return e.command || e.file?.name || p.tasks?.find(task => task.id === e.task)?.title
    || p.criteria?.find(c => c.id === e.criterion)?.description || plainLine(e.summary.split('\n')[0] ?? '') || t('runUI.' + e.source)
}
function gallery() {
  ui.gallery = { kind: '', phase: '' }
  ui.go({ view: 'artifacts', phase: props.phase?.id })
}
</script>

<template>
  <section class="artifacts run-stack">
    <div v-if="!phase" class="run-row">
      <h3 class="run-title run-grow">{{ t('runUI.artifacts') }}</h3>
      <OrchestratorSelect v-model="ui.gallery.kind" :label="t('runUI.artifacts')"
        :options="['', 'screens', 'tests', 'reports'].map(value => ({ value, label: t('runUI.' + (value || 'all')) }))" />
      <OrchestratorSelect v-model="ui.gallery.phase" class="phase-filter" :label="t('runUI.phase')"
        :options="[{ value: '', label: t('orchestrator.overview.phases') }, ...run.phases.map(p => ({ value: p.id, label: p.title }))]" />
    </div>

    <section v-for="(group, index) in groups" :key="group.id">
      <div class="result-heading">
        <h4>{{ t('runUI.' + group.id) }}</h4>
        <span class="result-count tabular">{{ group.count }}</span>
        <UiButton v-if="phase && !index" class="gallery" size="sm" variant="ghost" @click="gallery"><Images /> {{ t('runUI.gallery') }}</UiButton>
      </div>
      <OrchestratorCaptures v-if="group.id === 'screens'" :key="filter" :shots="shots" :run="run" :in-phase="!!phase" />
      <div v-else class="result-list">
        <OrchestratorResultRow v-for="{ p, e } in group.items" :key="[p.id, 'evidence', e.id].join('/')"
          :icon="e.source === 'tool' ? Terminal : e.file ? Files : FileText" :tone="e.exit && exitedRun(e) && !outdatedEvidence(p, e) ? 'error' : undefined"
          :title="evidenceTitle(p, e)" :subtitle="phase ? undefined : p.title">
          <template #meta>
            <span v-if="outdatedEvidence(p, e)" class="run-warning">{{ t('runUI.outdated') }}</span>
            <span v-else-if="e.source === 'tool' && !exitedRun(e)" class="run-warning">{{ t('runUI.unverified') }}</span>
            <span v-else-if="e.exit != null" :class="e.exit ? 'run-error' : 'run-ok'">{{ t('runUI.exit', { n: e.exit }) }}</span>
            <template v-else>
              <UiAgentIcon v-if="person(e.actor)" :agent="person(e.actor)!.agent" />
              <span class="author" :title="actor(e.actor)">{{ actor(e.actor) }}</span>
            </template>
          </template>
          <div class="run-row run-muted">
            <span v-if="e.exit != null">{{ actor(e.actor) }}</span>
            <span>{{ t('runUI.' + e.source) }}</span>
            <span>{{ t('runUI.revision', { n: e.revision }) }}</span>
            <span v-if="e.round != null">{{ t('orchestrator.overview.round', { n: e.round }) }}</span>
            <span>{{ fullDateTime(e.at) }}</span>
          </div>
          <code v-if="e.command" class="selectable">{{ e.command }}</code>
          <p class="run-note selectable">{{ e.summary }}</p>
          <ChatAttachmentList v-if="e.file" :attachments="[e.file]" />
          <button v-if="e.task || !phase" type="button" class="run-link" @click="ui.go({ view: e.task ? 'tasks' : 'results', phase: p.id, task: e.task })">
            {{ t(e.task ? 'runUI.openTask' : 'orchestrator.overview.results') }}
          </button>
        </OrchestratorResultRow>
        <OrchestratorTaskReports v-if="group.id === 'reports'" :run="run" :reports="reports" :gallery="!phase" />
      </div>
    </section>
    <div v-if="!groups.length" class="run-row run-muted">
      <UiButton v-if="phase" size="sm" variant="ghost" @click="gallery"><Images /> {{ t('runUI.gallery') }}</UiButton>
      <template v-else>
        {{ t('runUI.noArtifacts') }}
        <button v-if="ui.gallery.kind || filter" type="button" class="run-link" @click="ui.gallery = { kind: '', phase: '' }">{{ t('runUI.clearFilters') }}</button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.artifacts { gap: var(--space-5); }
.phase-filter { flex: 0 1 190px; }
.run-row h3 { flex-basis: 110px; }
.gallery { margin-left: auto; }
.author { max-width: 24ch; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.result-list :deep(.run-link) { align-self: flex-start; }
</style>
