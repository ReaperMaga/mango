<script setup lang="ts">
import { ArrowUp, ChevronRight, MessagesSquare } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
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
const props = defineProps<{ run: Orchestration; phaseId?: string }>()

const orch = useOrchestrator()
const { t, personaName } = useOrchestratorWords()
const now = useNow(15_000)

// A read-only overview can still send messages and goal changes to the environment's coordinator.
const canSend = computed(() => orch.canMessage(props.run.id))
const leadWorking = computed(() => orch.leadWorking(props.run.id))
const lead = computed(() => personaName(leadOf(props.run)))
const inEnvironment = computed(() => orch.drivenByEnvironment(props.run.id))

const scroller = ref<HTMLElement | null>(null)
const conversation = ref<HTMLElement | null>(null)
const expanded = ref(true)
watch(() => props.phaseId, () => scroller.value?.scrollTo({ top: 0 }))
async function showMessages() {
  expanded.value = true
  await nextTick()
  const area = scroller.value
  const talk = conversation.value
  if (area && talk) area.scrollTop += talk.getBoundingClientRect().top - area.getBoundingClientRect().top - 12
}

const text = ref('')
const sending = ref<'send' | 'steer' | null>(null)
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

async function send(how: 'send' | 'steer') {
  const body = text.value
  if (!body.trim() || sending.value) return
  sending.value = how
  error.value = null
  said.value = null
  try {
    const r = await orch.sendMessage(props.run.id, body, { now: how === 'steer' })
    if ('error' in r) {
      error.value = r.error
      return
    }
    if (text.value === body) text.value = ''
    showMessages()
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
</script>

<template>
  <div class="msgs island">
    <div ref="scroller" class="msgs__scroll">
      <slot />
      <section v-if="list.length" ref="conversation" class="msgs__talk">
        <h3 class="msgs__head">
          <button type="button" :aria-expanded="expanded" @click="expanded = !expanded">
            <ChevronRight aria-hidden="true" />
            {{ t('orchestrator.messages.title') }}
            <span class="msgs__count tabular">{{ list.length }}</span>
          </button>
        </h3>
        <ol v-if="expanded" class="msgs__list" role="list">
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
      </section>
    </div>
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
        <UiIconButton v-if="list.length" size="sm" :label="t('orchestrator.messages.title')" @click="showMessages"><MessagesSquare /></UiIconButton>
        <p class="msgs__hint" :title="waitingHint">{{ waitingHint }}</p>
        <UiButton
          v-if="leadWorking"
          size="sm"
          :disabled="!text.trim()"
          :loading="sending === 'steer'"
          :title="t('orchestrator.messages.steerTitle', { lead, key: steerKey })"
          :kbd="steerKey"
          @click="send('steer')"
        >
          {{ t('orchestrator.messages.steer') }}
        </UiButton>
        <UiButton size="sm" variant="primary" :disabled="!text.trim()" :loading="sending === 'send'" :title="comboLabel('Enter')" @click="send('send')"><ArrowUp /> {{ t('orchestrator.messages.send') }}</UiButton>
      </div>
      <p v-if="error" class="msgs__error" role="alert">{{ error }}</p>
      <p v-else-if="said" class="msgs__said" role="status">{{ said }}</p>
    </div>
  </div>
</template>

<style scoped>
.msgs { display: flex; flex-direction: column; padding: 0 var(--orc-pad); }
.msgs__scroll { flex: 1; min-height: 120px; overflow: auto; padding: var(--orc-pad) var(--space-1); }
.msgs__talk { margin-top: var(--space-6); }
.msgs__head { margin: 0 0 var(--space-2); }
.msgs__head button { display: flex; align-items: center; gap: var(--space-2); font-size: var(--text-lg); font-weight: 620; }
.msgs__head svg { width: 14px; height: 14px; color: var(--fg-subtle); }
.msgs__head [aria-expanded="true"] svg { transform: rotate(90deg); }
.msgs__count { font-size: var(--text-sm); color: var(--fg-subtle); }
.msgs__list { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--line-soft); }
.msgs__item { display: grid; gap: 2px; padding: var(--space-2) 0; border-bottom: 1px solid var(--line-soft); }
.msgs__meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2); font-size: var(--text-xs); }
.msgs__who { font-weight: 600; color: var(--fg); }
.msgs__when { color: var(--fg-faint); }
.msgs__state { margin-left: auto; font-weight: 560; color: var(--fg-subtle); }
/* Waiting is the lead's to do, not the person's: no "needs you" tone. */
.msgs__state.is-waiting { color: var(--fg-muted); }
.msgs__state.is-done { color: var(--ripe-done-fg); }
.msgs__text { margin: 0; font-size: var(--text-md); line-height: var(--leading-chat); color: var(--fg); white-space: pre-wrap; overflow-wrap: anywhere; max-width: 75ch; }
.msgs__text.is-goal { color: var(--fg-muted); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.msgs__answer { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-2); margin-top: 2px; max-width: 75ch; }
.msgs__answer-who { font-size: var(--text-sm); line-height: var(--leading-normal); font-weight: 600; color: var(--fg-subtle); }
.msgs__answer-md { font-size: var(--text-md); color: var(--fg-muted); min-width: 0; }
.msgs__answer-md :deep(p) { margin: 0; }
.msgs__answer-md :deep(p + p) { margin-top: var(--space-1); }

.msgs__compose {
  display: grid;
  gap: var(--space-2);
  background: var(--bg-panel);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-lg);
  padding: var(--space-3);
  margin: var(--space-2) 0 var(--orc-pad);
  max-height: 45%;
  overflow: auto;
  flex: none;
}
.msgs__compose:focus-within { border-color: var(--accent-line); box-shadow: 0 0 0 3px var(--accent-soft); }
.msgs__field { width: 100%; padding: 0; border: 0; background: none; font: inherit; color: var(--fg); resize: vertical; min-height: 1.5em; }
.msgs__field::placeholder { color: var(--fg-faint); }
.msgs__field:focus { outline: none; }
.msgs__actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--space-2); }
.msgs__hint { flex: 1; min-width: 90px; margin: 0; font-size: var(--text-xs); color: var(--fg-subtle); overflow-wrap: anywhere; }
@container orc (max-height: 620px) {
  .msgs__compose { padding: var(--space-2); margin-bottom: var(--space-2); }
  .msgs__field { height: 1.5em; }
}
.msgs__error { margin: 0; font-size: var(--text-xs); color: var(--ripe-error-fg); }
.msgs__said { margin: 0; font-size: var(--text-xs); color: var(--fg-muted); }
</style>
