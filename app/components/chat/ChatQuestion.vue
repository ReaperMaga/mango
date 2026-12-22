<script setup lang="ts">
import type { AgentQuestion, Part, QuestionAnswers } from '~/types/chat'
import { askTitle } from '~/utils/chatTexts'

/**
 * Questions for the user, from the agent (Claude Code's AskUserQuestion, Codex's
 * request_user_input) or from an MCP server through it (an elicitation form). While pending: each
 * question with its options (one, or several when it allows) and, where an answer may be typed,
 * an "Other" field (or only a field, when there are no options); then Answer or Dismiss.
 * Settled: what was answered, in one quiet block.
 */
type QuestionPart = Extract<Part, { type: 'question' }>
const props = defineProps<{ part: QuestionPart; agentName: string }>()
const emit = defineEmits<{ answer: [answers: QuestionAnswers | null] }>()

const { t } = useI18n()
const uid = useId()
const typed = (q: AgentQuestion) => q.freeText === true || !q.options.length
const isOption = (q: AgentQuestion, v: string) => q.options.some(o => o.label === v)

/** Picked option labels per question, and the typed text (counted while `other` is on, or always without options). */
const picked = reactive(props.part.questions.map((q) => {
  const preset = q.preset ?? []
  const labels = preset.filter(v => isOption(q, v))
  const text = preset.find(v => !isOption(q, v)) ?? ''
  return { labels, other: !!text && q.options.length > 0, text }
}))

function toggle(qi: number, label: string) {
  const q = props.part.questions[qi]!
  const p = picked[qi]!
  if (q.multiSelect) p.labels = p.labels.includes(label) ? p.labels.filter(l => l !== label) : [...p.labels, label]
  else { p.labels = [label]; p.other = false }
}
function pickOther(qi: number, on = true) {
  const p = picked[qi]!
  p.other = on
  if (on && !props.part.questions[qi]!.multiSelect) p.labels = []
}
function typeOther(qi: number, text: string) {
  picked[qi]!.text = text
  if (text.trim() && props.part.questions[qi]!.options.length) pickOther(qi)
}

const answerOf = (qi: number): string[] => {
  const q = props.part.questions[qi]!
  const p = picked[qi]!
  const own = (p.other || !q.options.length) ? p.text.trim() : ''
  return [...p.labels, ...(own ? [own] : [])]
}
/** Why a question's answer can't be sent yet; empty when it can. */
const problemOf = (qi: number): string => {
  const q = props.part.questions[qi]!
  const a = answerOf(qi)
  if (!a.length) return q.optional ? '' : 'needed'
  const own = (picked[qi]!.other || !q.options.length) ? picked[qi]!.text.trim() : ''
  if (own && q.format) {
    const n = Number(own)
    if (!Number.isFinite(n)) return t('chat.question.number')
    if (q.format === 'integer' && !Number.isInteger(n)) return t('chat.question.integer')
  }
  return ''
}
const ready = computed(() => props.part.questions.every((_, i) => !problemOf(i)))

function submit() {
  if (!ready.value) return
  emit('answer', props.part.questions.map((_, i) => answerOf(i)))
}

const title = computed(() => {
  if (props.part.title) return askTitle(props.part.title)
  return t('chat.question.has', { agent: props.agentName }, props.part.questions.length)
})
const shown = (qi: number) => {
  const a = props.part.answers?.[qi] ?? []
  return a.length ? a.join(', ') : t('chat.question.noAnswer')
}
</script>

<template>
  <form
    v-if="part.state === 'pending'"
    class="m-card"
    :aria-label="title"
    @submit.prevent="submit"
    @keydown.enter.ctrl.exact.prevent="submit"
    @keydown.enter.meta.exact.prevent="submit"
  >
    <div class="m-card__h m-name">{{ title }}</div>
    <div class="m-card__b qa">
      <p v-if="part.message" class="m-second qa__pre selectable">{{ part.message }}</p>
      <fieldset v-for="(q, qi) in part.questions" :key="qi">
        <legend class="selectable">{{ q.question }}<span v-if="q.multiSelect || q.optional" class="m-quiet"> · {{ q.multiSelect ? t('chat.question.pickAny') : t('chat.question.optional') }}</span></legend>
        <p v-if="q.detail" class="m-small m-quiet selectable">{{ q.detail }}</p>
        <template v-for="(o, oi) in q.options" :key="oi">
          <UiCheckbox v-if="q.multiSelect" :model-value="picked[qi]!.labels.includes(o.label)" :label="o.label" :hint="o.description" @update:model-value="toggle(qi, o.label)" />
          <UiRadio v-else :model-value="picked[qi]!.labels[0] ?? null" :value="o.label" :name="`${uid}-${qi}`" :label="o.label" :hint="o.description" @update:model-value="toggle(qi, o.label)" />
        </template>
        <div v-if="typed(q) && q.options.length" class="qa__own">
          <UiCheckbox v-if="q.multiSelect" :model-value="picked[qi]!.other" :aria-label="q.placeholder ?? t('chat.question.other')" @update:model-value="pickOther(qi, !picked[qi]!.other)" />
          <UiRadio v-else :model-value="picked[qi]!.other" :value="true" :name="`${uid}-${qi}`" :aria-label="q.placeholder ?? t('chat.question.other')" @update:model-value="pickOther(qi)" />
          <UiInput
            :type="q.secret ? 'password' : 'text'"
            :model-value="picked[qi]!.text"
            :placeholder="q.placeholder ?? t('chat.question.other')"
            :aria-label="t('chat.question.ownAnswer', { question: q.question })"
            autocomplete="off"
            @update:model-value="v => typeOther(qi, String(v))"
            @focus="picked[qi]!.text.trim() && pickOther(qi)"
            @keydown.enter.exact.prevent="submit"
          />
        </div>
        <UiInput
          v-else-if="typed(q)"
          :type="q.secret ? 'password' : 'text'"
          :inputmode="q.format ? 'decimal' : undefined"
          :model-value="picked[qi]!.text"
          :placeholder="q.placeholder ?? (q.format ? t('chat.question.aNumber') : t('chat.question.yourAnswer'))"
          :aria-label="q.question"
          :invalid="!!picked[qi]!.text.trim() && !!problemOf(qi)"
          autocomplete="off"
          @update:model-value="v => typeOther(qi, String(v))"
          @keydown.enter.exact.prevent="submit"
        />
        <p v-if="picked[qi]!.text.trim() && problemOf(qi) && problemOf(qi) !== 'needed'" class="m-small is-fail" role="alert">{{ problemOf(qi) }}</p>
        <p v-if="q.secret" class="m-small m-quiet">{{ t('chat.question.secret') }}</p>
      </fieldset>
    </div>
    <div class="m-acts">
      <span class="m-grow" />
      <UiButton @click="emit('answer', null)">{{ t('chat.question.dismiss') }}</UiButton>
      <UiButton variant="primary" type="submit" :disabled="!ready || undefined">{{ t('chat.question.answer') }}</UiButton>
    </div>
  </form>

  <div v-else-if="part.state === 'answered' && part.answers" class="qa-done m-small m-quiet" role="group" :aria-label="t('chat.question.answers')">
    <p>{{ part.title ? t('chat.question.answeredWho', { name: part.title.replace(/ asks$/, '') }) : t('chat.question.answered') }}</p>
    <dl class="selectable">
      <template v-for="(q, qi) in part.questions" :key="qi"><dt>{{ q.header || q.question }}</dt><dd>{{ shown(qi) }}</dd></template>
    </dl>
  </div>
  <p v-else class="qa-done m-small m-quiet">{{ part.state === 'dismissed' ? t('chat.question.dismissed') : t('chat.notAnswered') }}</p>
</template>

<style scoped>
.qa { gap: 16px; }
.qa p, .qa-done p, .qa-done dl { margin: 0; }
.qa__pre { white-space: pre-wrap; overflow-wrap: anywhere; }
fieldset { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; min-width: 0; margin: 0; padding: 0; border: 0; }
legend { padding: 0; margin-bottom: 8px; overflow-wrap: anywhere; }
.qa__own { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 8px; align-items: center; }
.qa__own > :first-child { height: 20px; }
.qa-done { margin: 0; padding: 0 24px; }
.qa-done dl { display: grid; grid-template-columns: fit-content(40%) minmax(0, 1fr); gap: 4px 16px; margin-top: 4px; }
.qa-done dd { margin: 0; color: var(--fg-muted); overflow-wrap: anywhere; }
</style>
