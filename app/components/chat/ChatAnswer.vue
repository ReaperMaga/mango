<script setup lang="ts">
import { ANSWERS, type YesNoQuestion } from '~/utils/yesNo'

/**
 * The agent's last reply ended in a yes/no question (`utils/yesNo.ts`) and nothing else waits: the question
 * in the composer's box with No and Yes, each sending that word as your message. The words are the reply's own
 * language (an agent asked in German is answered "Ja"), so the buttons show exactly what goes out.
 */
const props = defineProps<{ question: YesNoQuestion }>()
const emit = defineEmits<{ answer: [text: string] }>()
const { t } = useI18n()
const words = computed(() => ANSWERS[props.question.language])
</script>

<template>
  <div class="m-comp__s" role="group" :aria-label="t('chat.answer.label')">
    <p class="ask__q m-grow selectable">{{ question.question }}</p>
    <UiButton :title="t('chat.answer.send', { answer: words.no })" @click="emit('answer', words.no)">{{ words.no }}</UiButton>
    <UiButton variant="primary" :title="t('chat.answer.send', { answer: words.yes })" @click="emit('answer', words.yes)">{{ words.yes }}</UiButton>
  </div>
</template>

<style scoped>
.ask__q { margin: 0; padding: 6px 0; overflow-wrap: anywhere; }
</style>
