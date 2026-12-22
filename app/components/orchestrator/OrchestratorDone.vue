<script setup lang="ts">
import type { Orchestration, Decision } from '~/types/orchestration'
import { redactCredentials } from '~/utils/runRedaction'

/** Decisions already taken: the question, what was answered and by whom. */
defineProps<{ run: Orchestration; decisions: readonly Decision[] }>()
const { t } = useI18n()
</script>

<template>
  <template v-if="decisions.length">
    <div class="m-gap" />
    <div class="m-head"><h3>{{ t('teamUI.side.decided') }}</h3><span class="tabular">{{ decisions.length }}</span></div>
    <div v-for="d in decisions" :key="d.id" class="de">
      <p class="m-note selectable">{{ redactCredentials(d.question) }}</p>
      <p class="m-note de__a selectable">{{ redactCredentials(d.answer || '') || t('runUI.sign') }}</p>
      <ChatAttachmentList v-if="d.attachments?.length" class="de__f" :attachments="d.attachments" />
      <p class="m-note m-small m-quiet">{{ [t(d.auto ? 'runUI.decidedByMango' : 'teamUI.side.byYou'), new Date(d.answeredAt ?? d.at).toLocaleString()].join(' · ') }}</p>
    </div>
  </template>
</template>

<style scoped>
.m-note { padding-block: 2px; white-space: pre-wrap; }
.de + .de { margin-top: 8px; }
.de__a { color: var(--fg); }
.de__f { padding: 4px 8px; }
</style>
