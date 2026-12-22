<script setup lang="ts">
import { Archive, Pause, Play, Plus, Settings2, Square } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'
import { canRecheck, leadOf } from '~/utils/orchestration'
import { followUpNeeded, followUpQueued, resumable, reviewLimitPhase, runOutcomeView } from '~/utils/orchestratorView'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * What a run offers now: Pause (turns under way finish first) and Stop (they end now, asked twice) while it
 * runs; Resume, New run and Archive once it is paused or failed; New run and Archive when it is done.
 * New run puts this one away under Earlier runs first, so a project shows one run at a time.
 */
const props = defineProps<{ run: Orchestration; settingsOpen?: boolean }>()
/** A paused or failed run's settings, shown in place by the pane. */
const emit = defineEmits<{ settings: [] }>()

const orch = useOrchestrator()
const { t, personaName } = useOrchestratorWords()

/** Resume is the only recovery offered here, and only while it would do something: not while the saved completion gate
 * waits for a follow-up, nor while the record's next job holds on a decision (the review limit can rise in Settings
 * first). Its title says what it spends before it is pressed. Nothing starts until it is. */
const next = computed(() => orch.statsOf(props.run.id)?.job ?? null)
const canResume = computed(() => resumable(props.run, next.value))
const resumeHint = computed(() => {
  if (followUpNeeded(props.run)) return canRecheck(props.run) ? t('runUI.recheckHint') : t('runUI.reviseHint')
  if (props.run.status !== 'paused' && props.run.status !== 'failed') return t('orchestrator.overview.resume')
  if (!canResume.value) return reviewLimitPhase(props.run) ? t('runUI.reviewLimitHint') : t('runUI.resumeHeld')
  if (followUpQueued(props.run)) return t('runUI.followUpQueued')
  const v = runOutcomeView(props.run, next.value)
  return v?.checkOnResume ? t('runUI.checkQuota', { lead: personaName(leadOf(props.run)) }) : t('orchestrator.overview.resume')
})

const pausing = computed(() => !!orch.pausing[props.run.id])
const busy = ref(false)
async function act(fn: () => Promise<void> | void) {
  if (busy.value) return
  busy.value = true
  try { await fn() } finally { busy.value = false }
}

/* Stop asks once more for a few seconds, as cancelling a release build does. */
const confirming = ref(false)
let confirmTimer: ReturnType<typeof setTimeout> | undefined
function stop() {
  if (!confirming.value) {
    confirming.value = true
    clearTimeout(confirmTimer)
    confirmTimer = setTimeout(() => (confirming.value = false), 4000)
    return
  }
  clearTimeout(confirmTimer)
  confirming.value = false
  void act(() => orch.stop(props.run.id))
}
onBeforeUnmount(() => clearTimeout(confirmTimer))

function newRun() {
  if (props.run.status === 'running') return
  orch.archive(props.run.id)
  orch.newRun(props.run.projectPath)
}
</script>

<template>
  <div class="ctl">
    <template v-if="run.status === 'running'">
      <UiButton v-if="pausing" size="sm" disabled loading>{{ t('orchestrator.overview.pausing') }}</UiButton>
      <UiButton v-else size="sm" :aria-label="t('orchestrator.overview.pause')" :title="t('orchestrator.overview.pauseHint')" @click="act(() => orch.pause(run.id))"><Pause /><span class="control-label">{{ t('orchestrator.overview.pause') }}</span></UiButton>
      <UiButton size="sm" :variant="confirming ? 'danger' : 'ghost'" :title="t('orchestrator.overview.stopHint')" :aria-label="confirming ? t('orchestrator.overview.stopConfirm') : t('orchestrator.overview.stop')" @click="stop">
        <Square /><span :class="confirming ? undefined : 'action-label'">{{ confirming ? t('orchestrator.overview.stopConfirm') : t('orchestrator.overview.stop') }}</span>
      </UiButton>
    </template>
    <template v-else-if="run.status === 'paused' || run.status === 'failed'">
      <UiButton size="sm" :aria-label="t('orchestrator.setup.settings')" :title="t('orchestrator.setup.settings')" variant="ghost" :aria-expanded="!!settingsOpen" @click="emit('settings')"><Settings2 /><span class="secondary-label">{{ t('orchestrator.setup.settings') }}</span></UiButton>
      <UiButton size="sm" :aria-label="t('orchestrator.overview.resume')" :title="resumeHint" variant="primary" :disabled="!canResume" :loading="busy" @click="act(() => orch.resume(run.id))"><Play /><span class="control-label">{{ t('orchestrator.overview.resume') }}</span></UiButton>
      <UiButton size="sm" :aria-label="t('orchestrator.overview.newRun')" :title="t('orchestrator.overview.newRunHint')" @click="newRun"><Plus /><span class="secondary-label">{{ t('orchestrator.overview.newRun') }}</span></UiButton>
      <UiButton size="sm" :aria-label="t('orchestrator.overview.archive')" :title="t('orchestrator.overview.archive')" variant="ghost" @click="orch.archive(run.id)"><Archive /><span class="secondary-label">{{ t('orchestrator.overview.archive') }}</span></UiButton>
    </template>
    <template v-else-if="run.status === 'done'">
      <UiButton size="sm" :aria-label="t('orchestrator.overview.newRun')" variant="primary" :title="t('orchestrator.overview.newRunHint')" @click="newRun"><Plus /><span class="control-label">{{ t('orchestrator.overview.newRun') }}</span></UiButton>
      <UiButton size="sm" :aria-label="t('orchestrator.overview.archive')" :title="t('orchestrator.overview.archive')" variant="ghost" @click="orch.archive(run.id)"><Archive /><span class="secondary-label">{{ t('orchestrator.overview.archive') }}</span></UiButton>
    </template>
  </div>
</template>

<style scoped>
.ctl { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: var(--space-1); }
</style>
