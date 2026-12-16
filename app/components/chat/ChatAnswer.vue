<script setup lang="ts">
import { MessageCircleQuestionMark } from 'lucide-vue-next'
import { ANSWERS, type YesNoQuestion } from '~/utils/yesNo'

/**
 * The agent's last reply ended in a yes/no question (`utils/yesNo.ts`) and nothing else waits: the question
 * over the composer with No and Yes, each sending that word as your message. The words are the reply's own
 * language (an agent asked in German is answered "Ja"), so the buttons show exactly what goes out.
 */
const props = defineProps<{ question: YesNoQuestion }>()
const emit = defineEmits<{ answer: [text: string] }>()
const { t } = useI18n()
const words = computed(() => ANSWERS[props.question.language])
</script>

<template>
  <div class="ask" role="group" :aria-label="t('chat.answer.label')">
    <p class="ask__q" :title="question.question">
      <MessageCircleQuestionMark aria-hidden="true" /><span class="selectable">{{ question.question }}</span>
    </p>
    <button type="button" class="ask__btn" :title="t('chat.answer.send', { answer: words.no })" @click="emit('answer', words.no)">{{ words.no }}</button>
    <button type="button" class="ask__btn ask__btn--yes" :title="t('chat.answer.send', { answer: words.yes })" @click="emit('answer', words.yes)">{{ words.yes }}</button>
  </div>
</template>

<style scoped>
.ask {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
  font-size: var(--text-sm);
  color: var(--fg-subtle);
}
/* The question in the needs-you text grade: it waits on you, like an approval. */
.ask__q {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin: 0 auto 0 0;
  font-weight: 500;
  color: var(--ripe-waiting-fg);
}
.ask__q span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ask__q svg { width: 14px; height: 14px; flex: none; stroke-width: 1.75; }
.ask__btn {
  flex: none;
  height: 28px;
  padding: 0 14px;
  border-radius: var(--radius-sm);
  background: var(--bg-raised);
  font-size: var(--text-sm);
  font-weight: 540;
  color: var(--fg);
  transition: background var(--dur-fast) var(--ease-out);
}
.ask__btn:hover { background: var(--bg-active); }
/* In daylight the raised ground is white on near-white: a hairline keeps the button's edge. */
:root[data-theme='light'] .ask__btn:not(.ask__btn--yes) { box-shadow: inset 0 0 0 1px var(--line); }
.ask__btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.ask__btn--yes { background: var(--paint-accent); color: var(--accent-fg); }
.ask__btn--yes:hover { background: var(--paint-accent-hover); }
.ask__btn:active { transform: translateY(0.5px); }
</style>
