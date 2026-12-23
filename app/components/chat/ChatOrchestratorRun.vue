<script setup lang="ts">
import { Network } from 'lucide-vue-next'
import type { Thread } from '~/types/chat'
import { linkedRun } from '~/utils/chatOrchestrator'
import { runState } from '~/utils/orchestratorView'
import { useOrchestrator } from '~/stores/orchestrator'
import { openOrchestrator, useOrchestratorWords } from '~/composables/orchestratorWords'

const props = defineProps<{ thread: Thread; runId: string }>()
const orch = useOrchestrator()
const { t, stateText } = useOrchestratorWords()
const run = computed(() => linkedRun(props.thread, orch.byId(props.runId)))
const current = computed(() => run.value && orch.current(props.thread.projectPath)?.id === run.value.id)
const stats = computed(() => orch.statsOf(props.runId))
const state = computed(() => run.value && stateText(runState(run.value, stats.value, !!orch.pausing[props.runId])))
</script>

<template>
  <section v-if="run" class="chat-run">
    <div class="m-row m-row--end0 is-two">
      <Network aria-hidden="true" />
      <div class="m-row__m">
        <div class="m-cut" :title="run.title">{{ run.title }}</div>
        <div class="m-second" role="status">{{ t('orchestrator.name') }} · {{ state }}</div>
      </div>
    </div>
    <OrchestratorBrief v-if="stats && run.status !== 'draft'" :run="run" :stats="stats" />
    <div v-if="current" class="chat-run__actions">
      <UiButton size="sm" @click="openOrchestrator(thread.projectPath)">{{ run.status === 'draft' ? t('agents.orch.review') : t('orchestrator.open') }}</UiButton>
      <UiButton v-if="run.status === 'running'" variant="ghost" size="sm" :loading="!!orch.pausing[run.id]" @click="orch.pause(run.id)">{{ t('orchestrator.overview.pause') }}</UiButton>
    </div>
    <p v-if="run.status === 'draft' && orch.startErrors[run.id]" class="is-fail">{{ orch.startErrors[run.id] }}</p>
    <p v-if="run.summary" class="selectable">{{ run.summary }}</p>
  </section>
  <p v-else-if="orch.loaded" class="m-second">{{ t('agents.orch.gone') }}</p>
</template>

<style scoped>
.chat-run { min-width: 0; }
.chat-run__actions { display: flex; flex-wrap: wrap; gap: var(--space-1); padding-left: var(--space-8); }
.chat-run p { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
