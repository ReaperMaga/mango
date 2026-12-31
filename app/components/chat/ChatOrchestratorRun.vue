<script setup lang="ts">
import { Network } from 'lucide-vue-next'
import type { Thread } from '~/types/chat'
import { linkedRun } from '~/utils/chatOrchestrator'
import { runState } from '~/utils/orchestratorView'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'
import { openOrchestrator, useOrchestratorWords } from '~/composables/orchestratorWords'
import { openRun, runLine, sliceAsking, steerRun } from '~/composables/projectRun'
import { questionsOf } from '~/slices/questions'
import { factsOf } from '~/slices/view'
import { plain } from '~/slices/words'
import { useNow } from '~/utils/time'

/** The run a chat started, in that chat: where it is and the way to it. What happens in a run of slices is on its page. */
const props = defineProps<{ thread: Thread; runId: string }>()
const orch = useOrchestrator()
const { t, stateText } = useOrchestratorWords()
const run = computed(() => linkedRun(props.thread, orch.byId(props.runId)))
const current = computed(() => run.value && orch.current(props.thread.projectPath)?.id === run.value.id)
const stats = computed(() => orch.statsOf(props.runId))
const state = computed(() => run.value && stateText(runState(run.value, stats.value, !!orch.pausing[props.runId])))

/* ---------- a run of slices ---------- */
const slices = useSlices()
const now = useNow(30_000)
const { facts, question } = useSliceWords(() => props.thread.projectPath)
const sliced = computed(() => {
  const own = linkedRun(props.thread, slices.byId(props.runId))
  if (!own) return null
  const line = runLine({ kind: 'slices', run: own }, now.value)
  // What it asks says that it waits. What goes on by itself, or is over, its line says.
  const asks = questionsOf(own, { asking: sliceAsking(own) }).find(q => q.what.code !== 'done' && q.what.code !== 'paused' && !(q.what.code === 'need' && q.what.need.quiet))
  const says = asks && question(asks, now.value)
  return {
    run: own, line,
    // The page's own facts, once there are some; before that and at rest, where it is.
    second: (own.status === 'running' && facts(factsOf(own, now.value))) || line.text,
    asks: says ? { title: says.title, said: plain(says.said) } : null,
  }
})
const problem = ref('')
async function pause() {
  problem.value = ''
  try { await steerRun({ kind: 'slices', run: sliced.value!.run }, 'pause') } catch (e) { problem.value = e instanceof Error ? e.message : String(e) }
}
</script>

<template>
  <section v-if="sliced" class="chat-run">
    <div class="m-row m-row--end0 is-two">
      <Network aria-hidden="true" />
      <div class="m-row__m">
        <div class="m-cut" :title="sliced.line.name">{{ sliced.line.title }}</div>
        <div class="m-second" :class="sliced.line.tone" role="status">{{ sliced.second }}</div>
      </div>
    </div>
    <p v-if="sliced.asks" class="chat-run__in"><strong>{{ sliced.asks.title }}</strong> {{ sliced.asks.said }}</p>
    <p v-if="problem || slices.trouble[runId]" class="chat-run__in is-fail" role="alert">{{ problem || slices.trouble[runId] }}</p>
    <div class="chat-run__actions">
      <UiButton size="sm" @click="openRun({ kind: 'slices', run: sliced.run })">{{ sliced.line.draft ? t('agents.orch.review') : t('orchestrator.open') }}</UiButton>
      <UiButton v-if="sliced.line.going" variant="ghost" size="sm" :disabled="!sliced.line.canPause" @click="pause">{{ t('slices.pause') }}</UiButton>
    </div>
  </section>
  <section v-else-if="run" class="chat-run">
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
    <p v-if="orch.startErrors[run.id]" class="is-fail">{{ orch.startErrors[run.id] }}</p>
    <p v-if="run.summary" class="selectable">{{ run.summary }}</p>
  </section>
  <p v-else-if="orch.loaded && slices.loaded" class="m-second">{{ t('agents.orch.gone') }}</p>
</template>

<style scoped>
.chat-run { min-width: 0; }
.chat-run__actions { display: flex; flex-wrap: wrap; gap: var(--space-1); padding-left: var(--space-8); }
.chat-run__in { margin: 0 0 var(--space-2); padding-left: var(--space-8); }
.chat-run p { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
