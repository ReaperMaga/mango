<script setup lang="ts">
import { ChevronRight, Paperclip, Pencil } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import { leadOf } from '~/utils/orchestration'
import { comboLabel } from '~/utils/shortcuts'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{ run: Orchestration; preview: string }>()
const orch = useOrchestrator()
const { t, personaName } = useOrchestratorWords()
const open = ref(false)
const expanded = ref(false)
const goalId = useId()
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
    <button type="button" class="goal__toggle" :aria-expanded="expanded" :aria-controls="goalId" @click="expanded = !expanded">
      <ChevronRight class="goal__caret" aria-hidden="true" />
      {{ t('orchestrator.overview.goal') }}
      <span v-if="run.goalAttachments?.length" class="goal__files tabular" :title="t('chat.attachments')">
        <Paperclip aria-hidden="true" />{{ run.goalAttachments.length }}
      </span>
      <span v-if="!expanded && preview" class="goal__preview" :title="preview">{{ preview }}</span>
    </button>
    <UiIconButton v-if="editable" size="sm" :label="t('orchestrator.messages.changeGoal')" @click="show">
      <Pencil />
    </UiIconButton>
  </div>
  <div v-show="expanded" :id="goalId" class="goal__details">
    <ChatAttachmentList v-if="run.goalAttachments?.length" :attachments="run.goalAttachments" />
    <p class="goal__full selectable">{{ run.goal }}</p>
  </div>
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
.goal { display: flex; align-items: center; gap: var(--space-1); min-width: 0; }
.goal__toggle { display: flex; align-items: center; gap: var(--space-2); min-width: 0; min-height: 26px; padding: 0 var(--space-1); border-radius: var(--radius-sm); font-size: var(--text-sm); font-weight: 560; }
.goal__toggle:hover { background: var(--bg-hover); }
.goal__toggle svg { flex: none; width: 14px; height: 14px; color: var(--fg-subtle); }
.goal__toggle[aria-expanded="true"] .goal__caret { transform: rotate(90deg); }
.goal__files { display: inline-flex; align-items: center; gap: var(--space-1); color: var(--fg-subtle); }
.goal__preview { max-width: 75ch; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 400; color: var(--fg-muted); }
.goal__details { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-2); padding-left: var(--space-6); min-height: 4lh; overflow: auto; }
.goal__full { max-width: 75ch; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--fg-muted); line-height: var(--leading-chat); }
.goal__field { width: 100%; padding: var(--space-3); font: inherit; color: var(--fg); border: 1px solid var(--line); background: var(--bg-inset); border-radius: var(--radius-md); resize: vertical; }
.goal__field:focus { outline: none; border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.goal__hint { margin: var(--space-2) 0 0; font-size: var(--text-sm); color: var(--fg-subtle); }
.goal__error { color: var(--ripe-error-fg); }
</style>
