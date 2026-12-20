<script setup lang="ts">
import { ArrowUp, Check, Clock3, CornerDownRight, MessagesSquare, Send, Target, Zap } from 'lucide-vue-next'
import type { Attachment } from '~/types/chat'
import type { Orchestration, TeamMessage } from '~/types/orchestration'
import { leadOf } from '~/utils/orchestration'
import { comboLabel } from '~/utils/shortcuts'
import { shortAgo, useNow } from '~/utils/time'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * The person's messages to its team, including follow-ups after completion: what was said
 * and what the lead answered, and a field to say more. A message waits for the turns in flight, then the lead takes it
 * and may revise the plan (Send); Steer now also hands it to the lead's turn going at the moment.
 */
const props = defineProps<{ run: Orchestration }>()

const orch = useOrchestrator()
const { t, personaName } = useOrchestratorWords()
const now = useNow(15_000)

// A read-only overview can still send messages and goal changes to the environment's coordinator.
const canSend = computed(() => orch.canMessage(props.run.id))
const leadWorking = computed(() => orch.leadWorking(props.run.id))
const lead = computed(() => personaName(leadOf(props.run)))
const inEnvironment = computed(() => orch.drivenByEnvironment(props.run.id))

const ui = useRunWorkspace()
const open = computed({ get: () => ui.dialog === 'messages', set: value => { ui.dialog = value ? 'messages' : '' } })
const draft = reactive({ text: '', files: [] as Attachment[], recipient: '', task: '', phase: '' })
const busy = ref(false)
const recipients = computed(() => [
  { value: '', label: lead.value },
  ...props.run.personas.filter(p => p.role !== 'lead').map(p => ({ value: p.id, label: personaName(p) })),
  { value: 'team', label: t('runUI.announcement') },
])
const taskOptions = computed(() => [
  { value: '', label: props.run.phases.find(p => p.id === draft.phase)?.title ?? t('runUI.entire') },
  ...props.run.phases.flatMap(p => p.tasks?.map(task => ({ value: task.id, label: p.title + ' · ' + task.title })) ?? []),
])
const name = (id?: string) => id === 'team' ? t('runUI.announcement') : id ? personaName(props.run.personas.find(p => p.id === id)) : lead.value
watch(open, visible => {
  if (!visible || !ui.message) return
  Object.assign(draft, { ...ui.message, recipient: ui.message.recipient ?? '', task: ui.message.task ?? '', phase: ui.message.phase ?? '' })
  ui.message = null
})
const trigger = ref<HTMLButtonElement | null>(null)
const conversation = ref<HTMLElement | null>(null)
function show(event: MouseEvent) {
  trigger.value = event.currentTarget as HTMLButtonElement
  open.value = true
}
function close() {
  open.value = false
  trigger.value?.focus()
}

const text = toRef(draft, 'text')
const sending = ref<'send' | 'steer' | null>(null)
const error = ref<string | null>(null)
/** What the last send did, said once under the field. */
const said = ref<string | null>(null)

const list = computed(() => {
  const saved = (props.run.messages ?? []).map(m => ({
    ...m, at: m.at, goal: !!m.goal, steered: !!m.steered, answered: m.answered !== undefined, answer: m.answer ?? '', sending: false,
  }))
  const pending = orch.outboxOf(props.run.id).map(m => ({ ...(m as TeamMessage), at: m.at, goal: !!m.goal, steered: false, answered: false, answer: '', sending: true }))
  return [...saved, ...pending].reverse()
})

/** A message's state, in words. */
function stateOf(m: (typeof list.value)[number]): string {
  if (m.delivered?.length) return t('runUI.delivered') + ' · ' + m.delivered.map(name).join(', ')
  if (m.sending) return t('orchestrator.messages.state.sending')
  if (m.answered) return t('orchestrator.messages.state.answered', { lead: lead.value })
  if (m.steered) return t('orchestrator.messages.state.steered', { lead: lead.value })
  return t('orchestrator.messages.state.waiting')
}

const waitingHint = computed(() => {
  if (draft.files.length && leadWorking.value && !draft.recipient) return t('runUI.filesLater')
  if (draft.recipient) return t('runUI.direct')
  if (props.run.status === 'done') return t('orchestrator.messages.hintDone', { lead: lead.value })
  if (props.run.status !== 'running') return t('orchestrator.messages.hintPaused', { lead: lead.value })
  return t('orchestrator.messages.hint', { lead: lead.value })
})

async function send(how: 'send' | 'steer') {
  const body = text.value
  if (!body.trim() || sending.value || busy.value || !canSend.value) return
  sending.value = how
  error.value = null
  said.value = null
  try {
    const r = await orch.sendMessage(props.run.id, body, {
      now: how === 'steer', attachments: draft.files, recipient: draft.recipient || undefined, task: draft.task || undefined,
    })
    if ('error' in r) {
      error.value = r.error
      return
    }
    if (text.value === body) { text.value = ''; draft.files = []; draft.phase = '' }
    await nextTick()
    conversation.value?.scrollIntoView({ block: 'start' })
    said.value = r.ok === 'steered'
      ? t('orchestrator.messages.saidSteered', { lead: lead.value })
      : how === 'steer' && !inEnvironment.value
        ? t('orchestrator.messages.saidNotSteered', { lead: lead.value })
        : null
  } catch (e) { error.value = String(e) } finally {
    sending.value = null
  }
}

const steerKey = comboLabel('Mod+Enter')
</script>

<template>
  <UiButton
    v-if="canSend || list.length"
    size="sm"
    variant="ghost"
    aria-haspopup="dialog"
    :title="t('orchestrator.messages.title')"
    :aria-label="t('orchestrator.messages.button')"
    @click="show"
  >
    <MessagesSquare /><span class="secondary-label">{{ t('orchestrator.messages.button') }}</span>
    <span v-if="list.length" class="msgs__count tabular">{{ list.length }}</span>
  </UiButton>
  <UiDialog :open="open" :title="t('orchestrator.messages.title')" :width="660" @close="close">
    <ol v-if="list.length" ref="conversation" class="msgs__list" role="list">
      <li v-for="m in list" :key="m.id" class="msgs__item">
        <div class="msgs__meta">
          <span v-if="m.goal" class="msgs__tag msgs__goal"><Target aria-hidden="true" />{{ t('orchestrator.messages.goalChanged') }}</span>
          <strong v-else>{{ m.sender ? name(m.sender) : t('orchestrator.messages.you') }} → {{ name(m.recipient) }}</strong>
          <span v-if="m.task">{{ taskOptions.find(x => x.value === m.task)?.label }}</span>
          <time class="msgs__when tabular" :datetime="new Date(m.at).toISOString()" :title="new Date(m.at).toLocaleString()">{{ shortAgo(m.at, now) }}</time>
          <span class="msgs__tag msgs__state" :class="{ 'is-done': m.answered, 'is-active': !m.answered && (m.steered || m.sending) }">
            <Send v-if="m.sending" aria-hidden="true" />
            <Check v-else-if="m.answered" aria-hidden="true" />
            <Zap v-else-if="m.steered" aria-hidden="true" />
            <Clock3 v-else aria-hidden="true" />
            {{ stateOf(m) }}
          </span>
        </div>
        <button v-if="m.batch" type="button" class="run-link" @click="ui.dialog = 'review'">{{ t('runUI.review') }}</button>
        <p v-else class="msgs__text selectable">{{ m.text }}</p>
        <ChatAttachmentList v-if="m.attachments?.length" :attachments="m.attachments" />
        <div v-if="m.answer" class="msgs__answer">
          <CornerDownRight aria-hidden="true" />
          <ChatMarkdown class="msgs__answer-md selectable" :text="m.answer" />
        </div>
      </li>
    </ol>
    <template v-if="canSend" #footer>
      <div class="msgs__compose">
        <div v-if="run.format === 2" class="run-row">
          <OrchestratorSelect v-model="draft.recipient" class="recipient" :disabled="!!sending || busy" :label="t('runUI.recipient')" :options="recipients" />
          <OrchestratorSelect v-model="draft.task" class="run-grow" :disabled="!!sending || busy" :label="t('runUI.task')" :options="taskOptions" />
        </div>
        <OrchestratorComposer v-if="open" :key="draft.recipient + ':' + draft.task" v-model="text" v-model:attachments="draft.files" v-model:busy="busy"
          :run="run" :disabled="!!sending" :rows="2" :maxlength="4000" :placeholder="t('orchestrator.messages.placeholder')"
          @submit="send(leadWorking && !draft.recipient ? 'steer' : 'send')" />
        <p v-if="draft.files.length" class="msgs__names run-muted">{{ draft.files.map(f => f.name).join(' · ') }}</p>
        <div class="msgs__actions">
          <p class="msgs__hint" :title="waitingHint">{{ waitingHint }}</p>
          <UiButton
            v-if="leadWorking && !draft.recipient"
            size="sm"
            :disabled="!text.trim() || !!sending || busy"
            :loading="sending === 'steer'"
            :title="t('orchestrator.messages.steerTitle', { lead, key: steerKey })"
            :kbd="steerKey"
            @click="send('steer')"
          >
            {{ t('orchestrator.messages.steer') }}
          </UiButton>
          <UiButton size="sm" variant="primary" :disabled="!text.trim() || !!sending || busy" :loading="sending === 'send'" :title="leadWorking && !draft.recipient ? undefined : steerKey" @click="send('send')"><ArrowUp /> {{ t('orchestrator.messages.send') }}</UiButton>
        </div>
        <p v-if="error" class="msgs__error" role="alert">{{ error }}</p>
        <p v-else-if="said" class="msgs__said" role="status">{{ said }}</p>
      </div>
    </template>
  </UiDialog>
</template>

<style scoped>
.msgs__count, .msgs__tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  border-radius: var(--radius-pill);
  padding: 2px var(--space-2);
  background: var(--bg-active);
  color: var(--fg-muted);
  font-size: var(--text-xs);
  font-weight: 560;
}
.msgs__count { min-width: 20px; padding: 1px 6px; }
.msgs__list { list-style: none; margin: 0; padding: 0; }
.msgs__item { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-2); overflow-wrap: anywhere; }
.msgs__item + .msgs__item { margin-top: var(--space-4); padding-top: var(--space-4); border-top: 1px solid var(--line); }
.msgs__meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); font-size: var(--text-sm); }
.msgs__meta strong { font-weight: 600; }
.msgs__when { font-size: var(--text-xs); color: var(--fg-subtle); }
.msgs__tag svg { flex: none; width: 13px; height: 13px; }
.msgs__goal { background: var(--accent-soft); color: var(--accent-ink); }
.msgs__state { margin-left: auto; }
.msgs__state.is-active { background: color-mix(in oklch, var(--ripe-running) 12%, transparent); color: var(--ripe-running-fg); }
.msgs__state.is-done { background: color-mix(in oklch, var(--ripe-done) 12%, transparent); color: var(--ripe-done-fg); }
.msgs__text { margin: 0; font-size: var(--text-md); line-height: var(--leading-chat); white-space: pre-wrap; }
.msgs__answer { display: flex; gap: var(--space-2); color: var(--fg-muted); }
.msgs__answer > svg { flex: none; width: 15px; height: 15px; margin-top: var(--space-1); color: var(--fg-subtle); }
.msgs__answer-md { font-size: var(--text-md); min-width: 0; }
.msgs__answer-md :deep(p) { margin: 0; }
.msgs__answer-md :deep(p + p) { margin-top: var(--space-1); }

.msgs__compose {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-2);
  width: 100%;
  max-height: 48vh;
  overflow: auto;
  padding: var(--space-1);
}
.msgs__names { margin: 0; overflow-wrap: anywhere; }
.msgs__compose .recipient { flex: 0 1 36%; }

.msgs__actions { position: sticky; bottom: 0; background: var(--bg-raised); padding-block: var(--space-1); display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--space-2); }
.msgs__hint { flex: 1; min-width: 90px; margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); overflow-wrap: anywhere; }
.msgs__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); }
.msgs__said { margin: 0; font-size: var(--text-xs); color: var(--fg-muted); }
</style>
