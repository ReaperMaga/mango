<script setup lang="ts">
import { Expand, Pencil } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import { leadOf } from '~/utils/orchestration'
import { comboLabel } from '~/utils/shortcuts'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{ run: Orchestration }>()
const orch = useOrchestrator()
const { t, personaName } = useOrchestratorWords()
const open = ref(false)
const draft = ref('')
const error = ref('')
const saving = ref(false)
const editable = computed(() => orch.canMessage(props.run.id))
const changed = computed(() => !!draft.value.trim() && draft.value.trim() !== props.run.goal.trim())
const lead = computed(() => personaName(leadOf(props.run)))

function show() {
  draft.value = props.run.goal
  error.value = ''
  open.value = true
}

async function save() {
  if (!changed.value || saving.value || !editable.value) return
  saving.value = true
  try {
    const result = await orch.sendMessage(props.run.id, draft.value, { goal: true })
    if ('error' in result) error.value = result.error
    else open.value = false
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="goal">
    <p class="goal__text selectable">{{ run.goal }}</p>
    <UiIconButton size="sm" :label="t(editable ? 'orchestrator.messages.changeGoal' : 'orchestrator.messages.showAll')" @click="show">
      <Pencil v-if="editable" /><Expand v-else />
    </UiIconButton>
  </div>
  <ChatAttachmentList v-if="run.goalAttachments?.length" :attachments="run.goalAttachments" />
  <UiDialog :open="open" :title="t('orchestrator.overview.goal')" :width="620" :dismissible="!saving" @close="open = false">
    <template v-if="editable">
      <textarea
        v-model="draft"
        class="goal__field"
        rows="9"
        :disabled="saving"
        :aria-label="t('orchestrator.overview.goal')"
        @keydown.ctrl.enter.prevent="save"
        @keydown.meta.enter.prevent="save"
      />
      <p class="goal__hint">{{ t(run.status === 'done' ? 'orchestrator.messages.hintDone' : 'orchestrator.messages.goalHint', { lead }) }}</p>
      <p v-if="error" class="goal__error" role="alert">{{ error }}</p>
    </template>
    <p v-else class="goal__full selectable">{{ run.goal }}</p>
    <template v-if="editable" #footer>
      <UiButton variant="ghost" :disabled="saving" @click="open = false">{{ t('common.actions.cancel') }}</UiButton>
      <UiButton variant="primary" :loading="saving" :disabled="!changed" :kbd="comboLabel('Mod+Enter')" @click="save">{{ t('orchestrator.messages.saveGoal') }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.goal { display: flex; align-items: flex-start; gap: var(--space-1); min-width: 0; }
.goal__text, .goal__full { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--fg-muted); line-height: var(--leading-chat); }
.goal__text { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.goal__field { width: 100%; padding: var(--space-3); font: inherit; color: var(--fg); border: 1px solid var(--line); background: var(--bg-inset); border-radius: var(--radius-md); resize: vertical; }
.goal__field:focus { outline: none; border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.goal__hint { margin: var(--space-2) 0 0; font-size: var(--text-sm); color: var(--fg-subtle); }
.goal__error { color: var(--ripe-error-fg); }
@container orc (max-height: 580px) {
  .goal__text { -webkit-line-clamp: 1; }
}
</style>
