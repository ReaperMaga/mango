<script setup lang="ts">
import { Minus, Plus, UsersRound, X } from 'lucide-vue-next'
import type { Orchestration, OrchestrationDefaults, WorkerGroup } from '~/types/orchestration'
import { MAX_WORKERS, suggestedGroups } from '~/utils/runWorkflow'
import { useOrchestrator } from '~/stores/orchestrator'

const props = defineProps<{ run: Orchestration; defaults: OrchestrationDefaults }>()
const { t } = useI18n()
const orch = useOrchestrator()
const preview = ref<WorkerGroup[]>(props.run.format ? [] : suggestedGroups(props.run))
const groups = computed(() => props.run.format ? props.run.workerGroups ?? [] : preview.value)
const total = computed(() => groups.value.reduce((sum, group) => sum + group.count, 0))
const locked = computed(() => props.run.status !== 'draft')
function save(next: WorkerGroup[]) {
  if (props.run.format) orch.setGroups(props.run.id, next)
  else preview.value = next
}
function change(group: WorkerGroup, patch: Partial<WorkerGroup>) {
  save(groups.value.map(g => group.id === g.id ? { ...g, ...patch } : g))
}
function add() {
  if (total.value >= MAX_WORKERS) return
  const { agent, model, effort } = props.defaults
  save([...groups.value, { id: crypto.randomUUID(), agent, model, effort, count: total.value ? 1 : 2 }])
}
</script>

<template>
  <section class="workers">
    <header>
      <UsersRound :size="16" />
      <h4>{{ t('setupUI.workers') }}</h4>
      <span class="tabular" aria-live="polite">{{ total }} / {{ MAX_WORKERS }}</span>
      <UiButton v-if="!locked" size="sm" variant="ghost" :disabled="total >= MAX_WORKERS" @click="add">
        <Plus /> {{ t(total ? 'setupUI.group' : 'setupUI.enable') }}
      </UiButton>
    </header>
    <div v-for="group in groups" :key="group.id" class="row">
      <div class="count">
        <UiIconButton v-if="!locked" size="sm" :label="t('orchestrator.setup.fewer')" :disabled="group.count <= 1" @click="change(group, { count: group.count - 1 })"><Minus /></UiIconButton>
        <b class="tabular">{{ group.count }}</b>
        <UiIconButton v-if="!locked" size="sm" :label="t('orchestrator.setup.more')" :disabled="total >= MAX_WORKERS" @click="change(group, { count: group.count + 1 })"><Plus /></UiIconButton>
      </div>
      <OrchestratorRunPicker :project-path="run.projectPath" :agent="group.agent" :model="group.model" :effort="group.effort" @change="change(group, $event)" />
      <UiIconButton v-if="!locked" size="sm" :label="t('setupUI.removeGroup')" @click="save(groups.filter(g => g.id !== group.id))"><X /></UiIconButton>
    </div>
    <p>{{ t(total ? 'setupUI.workersHint' : 'setupUI.solo') }}</p>
    <template v-if="!run.format">
      <p>{{ t('setupUI.legacy') }}</p>
      <details v-for="worker in run.personas.filter(p => p.role === 'worker')" :key="worker.id">
        <summary>{{ worker.name }} · {{ worker.model }}</summary>
        <p>{{ worker.focus }}</p><p>{{ worker.brief }}</p>
      </details>
      <UiButton @click="orch.setGroups(run.id, groups, true)">{{ t('setupUI.convert') }}</UiButton>
    </template>
  </section>
</template>

<style scoped>
.workers { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-2); }
header, .row, .count { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); }
header, p { color: var(--fg-subtle); font-size: var(--text-xs); }
header span, .count { margin-right: auto; }
h4, p { margin: 0; overflow-wrap: anywhere; }
h4 { font-size: var(--text-md); color: var(--fg); }
.count { flex-wrap: nowrap; border-radius: var(--radius-sm); border: 1px solid var(--line); }
.count b { text-align: center; min-width: 2ch; }
.row { position: relative; margin-left: var(--space-5); }
@container (500px <= width <= 630px) {
  .row { flex-wrap: nowrap; }
}
.row::before { content: ''; position: absolute; left: -14px; top: -5px; width: 10px; height: 20px; border-left: 1px solid var(--line-strong); border-bottom: 1px solid var(--line-strong); border-bottom-left-radius: var(--radius-sm); }
</style>
