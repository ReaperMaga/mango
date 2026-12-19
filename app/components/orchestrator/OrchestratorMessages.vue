<script setup lang="ts">
import { Pencil } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import { leadOf } from '~/utils/orchestration'
import { comboLabel } from '~/utils/shortcuts'
import { shortAgo, useNow } from '~/utils/time'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * A run's goal and the person's messages to its team, including follow-ups after completion: what was said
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

/* ---------- the goal ---------- */
const goalOpen = ref(false)
const editingGoal = ref(false)
const goalDraft = ref('')
const goalField = ref<HTMLTextAreaElement | null>(null)
/** Long goals fold to a few lines until opened. */
const goalLong = computed(() => props.run.goal.length > 320 || props.run.goal.split('\n').length > 4)
function editGoal() {
  goalDraft.value = props.run.goal
  editingGoal.value = true
  error.value = null
  nextTick(() => goalField.value?.focus())
}
const goalChanged = computed(() => !!goalDraft.value.trim() && goalDraft.value.trim() !== props.run.goal.trim())

/* ---------- messages ---------- */
const text = ref('')
const sending = ref<'send' | 'steer' | 'goal' | null>(null)
const error = ref<string | null>(null)
/** What the last send did, said once under the field. */
const said = ref<string | null>(null)

const list = computed(() => {
  const saved = (props.run.messages ?? []).map(m => ({
    id: m.id, text: m.text, at: m.at, goal: !!m.goal, steered: !!m.steered, answered: m.answered !== undefined, answer: m.answer ?? '', sending: false,
  }))
  const pending = orch.outboxOf(props.run.id).map(m => ({ id: m.id, text: m.text, at: m.at, goal: !!m.goal, steered: false, answered: false, answer: '', sending: true }))
  return [...saved, ...pending].reverse()
})

/** A message's state, in words. */
function stateOf(m: (typeof list.value)[number]): string {
  if (m.sending) return t('orchestrator.messages.state.sending')
  if (m.answered) return t('orchestrator.messages.state.answered', { lead: lead.value })
  if (m.steered) return t('orchestrator.messages.state.steered', { lead: lead.value })
  return t('orchestrator.messages.state.waiting')
}

const waitingHint = computed(() => {
  if (props.run.status === 'done') return t('orchestrator.messages.hintDone', { lead: lead.value })
  if (props.run.status !== 'running') return t('orchestrator.messages.hintPaused', { lead: lead.value })
  return t('orchestrator.messages.hint', { lead: lead.value })
})

async function send(how: 'send' | 'steer' | 'goal') {
  const body = how === 'goal' ? goalDraft.value : text.value
  if (!body.trim() || sending.value) return
  sending.value = how
  error.value = null
  said.value = null
  try {
    const r = await orch.sendMessage(props.run.id, body, { now: how === 'steer', goal: how === 'goal' })
    if ('error' in r) {
      error.value = r.error
      return
    }
    if (how === 'goal') editingGoal.value = false
    else if (text.value === body) text.value = ''
    said.value = r.ok === 'steered'
      ? t('orchestrator.messages.saidSteered', { lead: lead.value })
      : how === 'steer' && !inEnvironment.value
        ? t('orchestrator.messages.saidNotSteered', { lead: lead.value })
        : null
  } finally {
    sending.value = null
  }
}

const steerKey = comboLabel('Mod+Enter')
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
  e.preventDefault()
  send((e.ctrlKey || e.metaKey) && leadWorking.value ? 'steer' : 'send')
}
function onGoalKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); editingGoal.value = false }
  else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && goalChanged.value) { e.preventDefault(); send('goal') }
}
watch(() => props.run.id, () => { text.value = ''; editingGoal.value = false; error.value = null; said.value = null })
</script>

<template>
  <section class="msgs" :aria-label="t('orchestrator.messages.label')">
    <div class="msgs__goal">
      <div class="msgs__goal-head">
        <h3 class="msgs__head">{{ t('orchestrator.overview.goal') }}</h3>
        <UiButton v-if="canSend && !editingGoal" size="sm" variant="ghost" @click="editGoal"><Pencil /> {{ t('orchestrator.messages.changeGoal') }}</UiButton>
      </div>
      <template v-if="canSend && editingGoal">
        <textarea
          ref="goalField"
          v-model="goalDraft"
          class="msgs__field msgs__field--goal"
          rows="5"
          :aria-label="t('orchestrator.overview.goal')"
          @keydown="onGoalKey"
        />
        <p class="msgs__hint">{{ run.status === 'done' ? waitingHint : t('orchestrator.messages.goalHint', { lead }) }}</p>
        <div class="msgs__actions">
          <UiButton size="sm" variant="ghost" kbd="Esc" @click="editingGoal = false">{{ t('common.actions.cancel') }}</UiButton>
          <UiButton size="sm" variant="primary" :loading="sending === 'goal'" :disabled="!goalChanged" :kbd="comboLabel('Mod+Enter')" @click="send('goal')">{{ t('orchestrator.messages.saveGoal') }}</UiButton>
        </div>
      </template>
      <template v-else>
        <p class="msgs__goal-text selectable" :class="{ 'is-folded': goalLong && !goalOpen }">{{ run.goal }}</p>
        <button v-if="goalLong" type="button" class="msgs__more" :aria-expanded="goalOpen" @click="goalOpen = !goalOpen">
          {{ goalOpen ? t('orchestrator.messages.showLess') : t('orchestrator.messages.showAll') }}
        </button>
      </template>
      <ChatAttachmentList v-if="run.goalAttachments?.length" :attachments="run.goalAttachments" />
    </div>

    <OrchestratorDisclosure v-if="list.length || canSend" :key="run.id" heading="h3" default-open>
      <template #label>
        <span class="msgs__head">{{ t('orchestrator.messages.title') }}</span>
        <span v-if="list.length" class="msgs__count tabular">{{ list.length }}</span>
      </template>
      <div class="msgs__talk">
        <div v-if="canSend" class="msgs__compose">
          <textarea
            v-model="text"
            class="msgs__field"
            rows="2"
            :placeholder="t('orchestrator.messages.placeholder')"
            :aria-label="t('orchestrator.messages.title')"
            @keydown="onKey"
          />
          <div class="msgs__actions">
            <p class="msgs__hint">{{ waitingHint }}</p>
            <UiButton
              v-if="run.status !== 'done'"
              size="sm"
              :disabled="!leadWorking || !text.trim()"
              :loading="sending === 'steer'"
              :title="leadWorking ? t('orchestrator.messages.steerTitle', { lead, key: steerKey }) : t('orchestrator.messages.steerIdle', { lead })"
              :kbd="leadWorking ? steerKey : undefined"
              @click="send('steer')"
            >
              {{ t('orchestrator.messages.steer') }}
            </UiButton>
            <UiButton size="sm" variant="primary" :disabled="!text.trim()" :loading="sending === 'send'" kbd="Enter" @click="send('send')">{{ t('orchestrator.messages.send') }}</UiButton>
          </div>
          <p v-if="error" class="msgs__error" role="alert">{{ error }}</p>
          <p v-else-if="said" class="msgs__said" role="status">{{ said }}</p>
        </div>

        <ol v-if="list.length" class="msgs__list" role="list">
          <li v-for="m in list" :key="m.id" class="msgs__item">
            <div class="msgs__meta">
              <span class="msgs__who">{{ m.goal ? t('orchestrator.messages.goalChanged') : t('orchestrator.messages.you') }}</span>
              <time class="msgs__when tabular" :datetime="new Date(m.at).toISOString()" :title="new Date(m.at).toLocaleString()">{{ shortAgo(m.at, now) }}</time>
              <span class="msgs__state" :class="{ 'is-waiting': !m.answered && !m.sending, 'is-done': m.answered }">{{ stateOf(m) }}</span>
            </div>
            <p class="msgs__text selectable" :class="{ 'is-goal': m.goal }">{{ m.text }}</p>
            <!-- The lead's words: agent output, so through ChatMarkdown (raw HTML escaped). -->
            <div v-if="m.answer" class="msgs__answer">
              <span class="msgs__answer-who">{{ lead }}</span>
              <ChatMarkdown class="msgs__answer-md selectable" :text="m.answer" />
            </div>
          </li>
        </ol>
      </div>
    </OrchestratorDisclosure>
  </section>
</template>

<style scoped>
.msgs { display: grid; gap: var(--space-5); }
.msgs__head { margin: 0; font-size: var(--text-md); font-weight: 620; color: var(--fg); }
.msgs__count { font-size: var(--text-xs); color: var(--fg-subtle); }
.msgs__goal, .msgs__talk { display: grid; gap: var(--space-2); }
.msgs__goal-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); min-height: 26px; }
.msgs__goal-text { margin: 0; font-size: var(--text-md); line-height: var(--leading-chat); color: var(--fg-muted); white-space: pre-wrap; overflow-wrap: anywhere; max-width: 75ch; }
.msgs__goal-text.is-folded { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.msgs__more { justify-self: start; padding: 0; font-size: var(--text-xs); color: var(--accent-ink); }
.msgs__more:hover { text-decoration: underline; }
.msgs__more:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--radius-xs); }

.msgs__list { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--line-soft); }
.msgs__item { display: grid; gap: 2px; padding: var(--space-2) 0; border-bottom: 1px solid var(--line-soft); }
.msgs__meta { display: flex; align-items: baseline; gap: var(--space-2); font-size: var(--text-xs); }
.msgs__who { font-weight: 600; color: var(--fg); }
.msgs__when { color: var(--fg-faint); }
.msgs__state { margin-left: auto; font-weight: 560; color: var(--fg-subtle); }
/* Waiting is the lead's to do, not the person's: no "needs you" tone. */
.msgs__state.is-waiting { color: var(--fg-muted); }
.msgs__state.is-done { color: var(--ripe-done-fg); }
.msgs__text { margin: 0; font-size: var(--text-sm); line-height: var(--leading-normal); color: var(--fg); white-space: pre-wrap; overflow-wrap: anywhere; max-width: 75ch; }
.msgs__text.is-goal { color: var(--fg-muted); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.msgs__answer { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-2); margin-top: 2px; max-width: 75ch; }
.msgs__answer-who { font-size: var(--text-sm); line-height: var(--leading-normal); font-weight: 600; color: var(--fg-subtle); }
.msgs__answer-md { font-size: var(--text-sm); color: var(--fg-muted); min-width: 0; }
.msgs__answer-md :deep(p) { margin: 0; }
.msgs__answer-md :deep(p + p) { margin-top: var(--space-1); }

.msgs__compose { display: grid; gap: var(--space-2); }
.msgs__field {
  width: 100%;
  min-height: 60px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-inset);
  color: var(--fg);
  font: inherit;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  resize: vertical;
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.msgs__field--goal { min-height: 110px; font-size: var(--text-md); line-height: var(--leading-chat); }
.msgs__field::placeholder { color: var(--fg-faint); }
.msgs__field:focus { outline: none; border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.msgs__actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--space-2); }
.msgs__actions .msgs__hint { flex: 1 1 260px; margin: 0; }
.msgs__hint { margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); max-width: 75ch; }
.msgs__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); }
.msgs__said { margin: 0; font-size: var(--text-xs); color: var(--fg-muted); }
</style>
