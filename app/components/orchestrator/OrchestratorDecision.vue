<script setup lang="ts">
import type { Decision, DecisionAction, Orchestration } from '~/types/orchestration'
import type { Attachment } from '~/types/chat'
import { reviewCap, reviewRequired } from '~/utils/orchestratorView'
import { closureHolds } from '~/utils/runDecisions'
import { shortAgo, useNow } from '~/utils/time'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { useOrchestrator } from '~/stores/orchestrator'
const props = defineProps<{ run: Orchestration; decision: Decision }>()
defineEmits<{ jump: [] }>()
const { t, personaName } = useOrchestratorWords()
const now = useNow(10000)
const orch = useOrchestrator()
const phase = computed(() => props.run.phases.find(p => p.id === props.decision.phase))
const cap = computed(() => props.decision.kind === 'closure' && phase.value ? reviewCap(props.run, phase.value) : null)
const mandatory = computed(() => phase.value && reviewRequired(props.run, phase.value))
const task = computed(() => phase.value?.tasks?.find(x => x.id === props.decision.task))
const choice = ref('')
const reason = ref('')
const files = ref<Attachment[]>([])
const busy = ref(false)
const sending = ref(false)
const error = ref('')
const queued = ref(false)
const writable = computed(() => !orch.drivenElsewhere(props.run.id) || orch.drivenByEnvironment(props.run.id))
const answer = computed(() => [choice.value, reason.value.trim()].filter(Boolean).join('\n'))

async function respond(action: DecisionAction) {
  if (busy.value || sending.value || !writable.value) return
  const d = props.decision
  sending.value = true
  error.value = ''
  try {
    if (!await orch.answer(props.run.id, d.id, d.revision, answer.value, action, files.value)) error.value = t('runUI.stale')
    else queued.value = orch.drivenByEnvironment(props.run.id)
  } catch (e) { error.value = String(e) }
  finally { sending.value = false }
}
</script>

<template>
  <div class="run-section run-stack">
    <div class="run-row run-muted">
      <span class="run-grow">{{ [decision.persona && personaName(run.personas.find(p => p.id === decision.persona)), phase?.title, task?.title].filter(Boolean).join(' · ') }}</span>
      <time :title="new Date(decision.at).toLocaleString()">{{ shortAgo(decision.at, now) }}</time>
    </div>
    <p v-if="!cap || !mandatory" class="run-note selectable">{{ decision.question }}</p>
    <p v-if="cap" class="run-note">{{ t(`runUI.${cap}`) }}</p>
    <div v-if="decision.kind === 'plan' || phase" class="run-row">
      <UiButton size="sm" @click="$emit('jump')">{{ t(decision.kind === 'plan' ? 'runUI.reviewPlan' : 'runUI.evidence') }}</UiButton>
    </div>
    <p v-if="!writable" class="run-muted">{{ t('orchestrator.overview.elsewhere') }}</p>
    <p v-else-if="queued" class="run-muted" role="status">{{ t('runUI.awaitSync') }}</p>
    <template v-else-if="decision.kind !== 'plan' && cap !== 'mandatoryCap'">
      <div v-if="decision.options?.length" class="run-row">
        <UiButton v-for="option in decision.options" :key="option" class="option" size="sm" :variant="choice === option ? 'secondary' : 'ghost'" :aria-pressed="choice === option" :disabled="sending" @click="choice = choice === option ? '' : option">{{ option }}</UiButton>
      </div>
      <OrchestratorComposer v-model="reason" v-model:attachments="files" v-model:busy="busy" :run="run" :disabled="sending" :placeholder="t('runUI.reason')" :rows="2" :maxlength="4000" />
      <div class="run-row">
        <template v-if="decision.kind === 'closure'">
          <UiButton v-if="phase && !mandatory && !closureHolds(run, phase, true).length" size="sm" :disabled="busy || sending" @click="respond('approve')">{{ t('runUI.sign') }}</UiButton>
          <UiButton v-if="!cap" size="sm" :disabled="busy || sending || !reason.trim()" @click="respond('changes')">{{ t('runUI.changesRequest') }}</UiButton>
          <UiButton v-if="!mandatory" size="sm" :disabled="busy || sending || !reason.trim()" @click="respond('accept')">{{ t('runUI.accept') }}</UiButton>
        </template>
        <template v-else>
          <UiButton size="sm" variant="primary" :disabled="busy || sending || !answer" @click="respond('answer')">{{ t('runUI.answer') }}</UiButton>
          <UiButton v-if="decision.kind !== 'publication'" size="sm" :disabled="busy || sending || !reason.trim()" @click="respond('clarify')">{{ t('runUI.clarify') }}</UiButton>
        </template>
      </div>
      <p v-if="error" class="run-error" role="alert">{{ error }}</p>
    </template>
  </div>
</template>

<style scoped>
.option { height: auto; min-height: 26px; max-width: 100%; padding-block: var(--space-1); text-align: left; white-space: normal; overflow-wrap: anywhere; }
.option[aria-pressed=true] { border-color: var(--accent-line); background: var(--accent-soft); color: var(--accent-ink); }
</style>
