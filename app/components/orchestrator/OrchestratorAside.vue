<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import { phaseStepId } from '~/utils/runSteps'

/** Beside a run: its team, or everything the record holds about the step or phase that is chosen. */
const props = defineProps<{ run: Orchestration }>()
const { t } = useI18n()
const { data } = useRunData(props.run)
const ui = runView(props.run)
const host = useDialogHost(props.run)
const step = computed(() => (ui.selected ? data.value.steps.all.get(ui.selected) ?? null : null))
const phase = computed(() => props.run.phases.find(p => phaseStepId(p.id) === ui.selected) ?? null)
/** A phase can be changed while its plan waits for the person. */
const planning = computed(() => !!props.run.decisions?.some(d => d.kind === 'plan' && d.status === 'pending'))
const body = ref<HTMLElement>()
function back() {
  if (ui.selected) ui.selected = null
  else ui.desk = null
}
watch([() => ui.selected, () => ui.desk, () => ui.look], () => { if (body.value) body.value.scrollTop = 0 })
</script>

<template>
  <OrchestratorPlanPanel v-if="planning && (phase || ui.plan)" :key="phase?.id ?? 'plan'" :data="data" :phase-id="phase?.id ?? null" />
  <div v-else class="m-tool">
    <div ref="body" class="m-tool__b" @keydown.esc="back">
      <template v-if="step || phase">
        <button type="button" class="m-row m-row--end0" @click="ui.selected = null"><ArrowLeft /><span>{{ t('orchestrator.overview.team') }}</span></button>
        <div class="m-gap" />
        <OrchestratorStepPanel v-if="step" :key="step.id" :data="data" :step="step" />
        <OrchestratorPhasePanel v-else :key="phase!.id" :data="data" :phase="phase!" />
      </template>
      <OrchestratorTeamPanel v-else :data="data" />
    </div>
  </div>
  <OrchestratorDialogs v-if="host" :data="data" />
</template>
