<script setup lang="ts">
import type { Decision, DecisionAction, Orchestration } from '~/types/orchestration'
import type { Attachment } from '~/types/chat'
import { reviewCap, reviewRequired } from '~/utils/orchestratorView'
import { closureHolds } from '~/utils/runDecisions'
import { redactCredentials } from '~/utils/runRedaction'
import { graphTitle } from '~/utils/runGraph'
import { shortAgo, useNow } from '~/utils/time'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { useOrchestrator } from '~/stores/orchestrator'

/** A question the team waits on: what it asks, the answers on offer and a field for one's own. */
const props = defineProps<{ run: Orchestration; decision: Decision }>()
defineEmits<{ jump: [] }>()
const { t, personaName, phaseName } = useOrchestratorWords()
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
const from = computed(() => [props.decision.persona && personaName(props.run.personas.find(p => p.id === props.decision.persona)), phaseName(phase.value), graphTitle(task.value?.title), shortAgo(props.decision.at, now.value)].filter(Boolean).join(' · '))

async function respond(action: DecisionAction) {
  if (busy.value || sending.value || !writable.value) return
  const d = props.decision
  sending.value = true
  error.value = ''
  try {
    if (!await orch.answer(props.run.id, d.id, d.revision, answer.value, action, files.value)) error.value = t('runUI.stale')
    else queued.value = orch.drivenByEnvironment(props.run.id)
  } catch (e) { error.value = String(e) } finally { sending.value = false }
}
const canSign = computed(() => phase.value && !mandatory.value && !closureHolds(props.run, phase.value, true).length)
</script>

<template>
  <div class="dc">
    <p class="m-small m-quiet" :title="new Date(decision.at).toLocaleString()">{{ from }}</p>
    <p v-if="!cap || !mandatory" class="dc__q selectable">{{ redactCredentials(decision.question) }}</p>
    <p v-if="cap" class="dc__q">{{ t(`runUI.${cap}`) }}</p>
    <p v-if="!writable" class="m-quiet">{{ t('orchestrator.overview.elsewhere') }}</p>
    <p v-else-if="queued" class="m-quiet" role="status">{{ t('runUI.awaitSync') }}</p>
    <template v-else-if="decision.kind !== 'plan' && cap !== 'mandatoryCap'">
      <div v-if="decision.options?.length" class="dc__o" role="group" :aria-label="t('runUI.answer')">
        <UiButton v-for="option in decision.options" :key="option" size="sm" :aria-pressed="choice === option" :class="{ 'is-picked': choice === option }" :disabled="sending" @click="choice = choice === option ? '' : option">{{ option }}</UiButton>
      </div>
      <OrchestratorComposer v-model="reason" v-model:attachments="files" v-model:busy="busy" :run="run" :disabled="sending" :placeholder="t('runUI.reason')" :rows="2" :maxlength="4000" @submit="answer && decision.kind !== 'closure' && respond('answer')" />
      <p v-if="error" class="is-fail" role="alert">{{ error }}</p>
      <div class="dc__o">
        <template v-if="decision.kind === 'closure'">
          <UiButton v-if="canSign" size="sm" variant="primary" :disabled="busy || sending" @click="respond('approve')">{{ t('runUI.sign') }}</UiButton>
          <UiButton v-if="!cap" size="sm" :disabled="busy || sending || !reason.trim()" @click="respond('changes')">{{ t('runUI.changesRequest') }}</UiButton>
          <UiButton v-if="!mandatory" size="sm" :disabled="busy || sending || !reason.trim()" @click="respond('accept')">{{ t('runUI.accept') }}</UiButton>
        </template>
        <template v-else>
          <UiButton size="sm" variant="primary" :disabled="busy || sending || !answer" @click="respond('answer')">{{ t('runUI.answer') }}</UiButton>
          <UiButton v-if="decision.kind !== 'publication'" size="sm" :disabled="busy || sending || !reason.trim()" @click="respond('clarify')">{{ t('runUI.clarify') }}</UiButton>
        </template>
        <UiButton v-if="phase" size="sm" variant="ghost" @click="$emit('jump')">{{ t('runUI.evidence') }}</UiButton>
      </div>
    </template>
    <div v-if="decision.kind === 'plan'" class="dc__o"><UiButton size="sm" @click="$emit('jump')">{{ t('runUI.reviewPlan') }}</UiButton></div>
    <div v-else-if="phase && (!writable || queued || cap === 'mandatoryCap')" class="dc__o"><UiButton size="sm" @click="$emit('jump')">{{ t('runUI.evidence') }}</UiButton></div>
  </div>
</template>

<style scoped>
.dc { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; min-width: 0; }
.dc p { margin: 0; overflow-wrap: anywhere; }
.dc__q { color: var(--fg); white-space: pre-wrap; }
.dc__o { display: flex; flex-wrap: wrap; gap: 4px; }
.dc__o :deep(.btn) { height: auto; min-height: var(--h-row); padding-block: 3px; white-space: normal; text-align: left; }
.dc__o .is-picked { border-color: var(--focus-ring); background: var(--bg-active); }
</style>
