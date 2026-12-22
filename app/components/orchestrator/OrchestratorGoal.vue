<script setup lang="ts">
import type { Orchestration } from '~/types/orchestration'
import { leadOf } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/** The run's goal: read it, or change it while the team works (it goes to the lead like a message, after a look at both). */
const props = defineProps<{ run: Orchestration }>()
const orch = useOrchestrator()
const ui = runView(props.run)
const { t, personaName } = useOrchestratorWords()
const preview = ref(false)
const error = ref('')
const busy = ref(false)
const saving = ref(false)
const editable = computed(() => orch.canMessage(props.run.id))
const lead = computed(() => personaName(leadOf(props.run)))
const original = ref('')
const changed = computed(() => ui.goal && (ui.goal.text.trim() !== props.run.goal.trim()
  || ui.goal.files.map(a => a.id).join() !== (props.run.goalAttachments ?? []).map(a => a.id).join()))
watch(() => ui.dialog === 'goal', on => {
  if (!on || !editable.value) return
  ui.goal ??= { text: props.run.goal, files: [...(props.run.goalAttachments ?? [])] }
  original.value = props.run.goal
  preview.value = false
  error.value = ''
}, { immediate: true })
function close() { ui.dialog = ''; ui.goal = null }

async function save() {
  if (!ui.goal?.text.trim() || !changed.value || busy.value || saving.value || !editable.value) return
  if (original.value !== props.run.goal) { error.value = t('runUI.stale'); return }
  if (!preview.value) { preview.value = true; return }
  saving.value = true
  try {
    const result = await orch.sendMessage(props.run.id, ui.goal.text, { goal: true, attachments: ui.goal.files })
    if ('error' in result) error.value = result.error
    else close()
  } catch (e) { error.value = String(e) } finally { saving.value = false }
}
</script>

<template>
  <UiDialog :open="ui.dialog === 'goal'" :title="t('orchestrator.overview.goal')" :width="640" :dismissible="!saving" @close="close">
    <OrchestratorSource v-if="run.source" :source="run.source" />
    <template v-if="preview || !editable || !ui.goal">
      <h3 v-if="preview" class="goal__h">{{ t('runUI.current') }}</h3>
      <p class="goal__t selectable">{{ run.goal }}</p>
      <ChatAttachmentList v-if="run.goalAttachments?.length" :attachments="run.goalAttachments" />
    </template>
    <template v-if="ui.goal && editable">
      <template v-if="preview">
        <h3 class="goal__h">{{ t('runUI.proposed') }}</h3>
        <p class="goal__t selectable">{{ ui.goal.text }}</p>
        <ChatAttachmentList v-if="ui.goal.files.length" :attachments="ui.goal.files" />
      </template>
      <OrchestratorComposer v-else v-model="ui.goal.text" v-model:attachments="ui.goal.files" v-model:busy="busy" :run="run" tall :rows="6" :maxlength="20000" :label="t('orchestrator.overview.goal')" @submit="save" />
      <p class="m-small m-quiet">{{ t(run.status === 'done' ? 'orchestrator.messages.hintDone' : 'orchestrator.messages.goalHint', { lead }) }}</p>
      <p v-if="error" class="is-fail" role="alert">{{ error }}</p>
    </template>
    <template v-if="editable" #footer>
      <UiButton variant="ghost" :disabled="saving" @click="preview ? preview = false : close()">{{ t(preview ? 'runUI.edit' : 'common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" :loading="saving" :disabled="busy || !changed || !ui.goal?.text.trim()" @click="save">{{ t(preview ? 'orchestrator.messages.saveGoal' : 'runUI.preview') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.goal__h { font-size: var(--text-sm); line-height: var(--lh-sm); font-weight: var(--strong); }
.goal__t { white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--text-lg); line-height: var(--lh-lg); }
</style>
