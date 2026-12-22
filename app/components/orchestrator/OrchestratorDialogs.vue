<script setup lang="ts">
import type { RunData } from '~/composables/runWorkspace'
import { titleOf } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/** Every dialog of a run: opened from its tab, the Run tool window or the graph, and drawn once (`useDialogHost`). */
const props = defineProps<{ data: RunData }>()
const orch = useOrchestrator()
const { t, personaName } = useOrchestratorWords()
const run = computed(() => props.data.run)
const ui = runView(run.value)
const id = useId()
const close = () => { ui.dialog = '' }

const name = ref('')
watch(() => ui.dialog, d => { if (d === 'name') name.value = run.value.title }, { immediate: true })
function rename() {
  orch.update(run.value.id, { title: name.value.trim() })
  close()
}
const person = computed(() => run.value.personas.find(p => p.id === ui.person))
</script>

<template>
  <OrchestratorGoal :run="run" />
  <OrchestratorFeedback :data="data" />
  <OrchestratorChanges :data="data" />
  <OrchestratorLog :run="run" />
  <OrchestratorPlans :run="run" />
  <OrchestratorViewer :data="data" />
  <UiDialog :open="ui.dialog === 'name'" :title="t('teamUI.menu.name')" :width="440" @close="close">
    <form :id="id" @submit.prevent="rename"><UiField :label="t('setupUI.name')" :for="id + 'n'"><UiInput :id="id + 'n'" v-model="name" maxlength="200" :placeholder="titleOf(run) || t('orchestrator.untitled')" /></UiField></form>
    <template #footer>
      <UiButton variant="ghost" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" type="submit" :form="id">{{ t('runUI.save') }}</UiButton>
    </template>
  </UiDialog>
  <UiDialog :open="ui.dialog === 'settings'" :title="t('teamUI.set.title')" :width="600" @close="close">
    <div class="dlgs__rows"><OrchestratorSettings :run="run" /></div>
    <template #note>{{ t('teamUI.set.next') }}</template>
    <template #footer><UiButton variant="primary" @click="close">{{ t('common.actions.done') }}</UiButton></template>
  </UiDialog>
  <UiDialog :open="!!person" :title="personaName(person)" :width="480" @close="ui.person = null">
    <OrchestratorPersonaEditor v-if="person" :run="run" :persona="person" />
    <template #note>{{ t('teamUI.set.next') }}</template>
    <template #footer><UiButton variant="primary" @click="ui.person = null">{{ t('common.actions.done') }}</UiButton></template>
  </UiDialog>
</template>

<style scoped>
.dlgs__rows { margin: 0 -23px; }
</style>
