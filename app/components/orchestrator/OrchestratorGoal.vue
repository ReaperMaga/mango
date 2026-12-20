<script setup lang="ts">
import { Target } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import { leadOf } from '~/utils/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{ run: Orchestration }>()
const orch = useOrchestrator()
const ui = useRunWorkspace()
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
function edit() {
  ui.goal ??= { text: props.run.goal, files: [...(props.run.goalAttachments ?? [])] }
  original.value = props.run.goal
  preview.value = false
  error.value = ''
}
watch(() => ui.dialog, dialog => { if (dialog === 'goal' && ui.goal) edit() })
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
  } catch (e) { error.value = String(e) }
  finally { saving.value = false }
}
</script>

<template>
  <UiButton size="sm" variant="ghost" aria-haspopup="dialog" :aria-label="t('orchestrator.overview.goal')" :title="t('orchestrator.overview.goal')" @click="ui.dialog = 'goal'"><Target /><span class="secondary-label">{{ t('orchestrator.overview.goal') }}</span></UiButton>
  <UiDialog :open="ui.dialog === 'goal'" :title="t('orchestrator.overview.goal')" :width="640" :dismissible="!saving" @close="close">
    <div class="run-stack">
      <OrchestratorSource v-if="run.source" :source="run.source" />
      <b v-if="ui.goal">{{ t('runUI.current') }}</b>
      <p class="run-note selectable">{{ run.goal }}</p>
      <ChatAttachmentList v-if="run.goalAttachments?.length" :attachments="run.goalAttachments" />
      <template v-if="ui.goal && editable">
        <b>{{ t('runUI.proposed') }}</b>
        <template v-if="preview">
          <p class="run-note selectable">{{ ui.goal.text }}</p>
          <ChatAttachmentList v-if="ui.goal.files.length" :attachments="ui.goal.files" />
        </template>
        <OrchestratorComposer v-else v-model="ui.goal.text" v-model:attachments="ui.goal.files" v-model:busy="busy" :run="run" :rows="6" :maxlength="20000" :label="t('runUI.proposed')" @submit="save" />
        <p class="run-muted">{{ t(run.status === 'done' ? 'orchestrator.messages.hintDone' : 'orchestrator.messages.goalHint', { lead }) }}</p>
        <p v-if="error" class="run-error" role="alert">{{ error }}</p>
      </template>
    </div>
    <template v-if="editable" #footer>
      <UiButton variant="ghost" :disabled="saving" @click="close">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton v-if="preview" :disabled="saving" @click="preview = false">{{ t('runUI.edit') }}</UiButton>
      <UiButton v-if="ui.goal" variant="primary" :loading="saving" :disabled="busy || !changed || !ui.goal.text.trim()" @click="save">{{ t(preview ? 'orchestrator.messages.saveGoal' : 'runUI.preview') }}</UiButton>
      <UiButton v-else @click="edit">{{ t('orchestrator.messages.changeGoal') }}</UiButton>
    </template>
  </UiDialog>
</template>
