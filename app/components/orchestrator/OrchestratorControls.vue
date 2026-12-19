<script setup lang="ts">
import { Archive, Pause, Play, Plus, Settings2, Square } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import { useOrchestrator } from '~/stores/orchestrator'

/**
 * What a run offers now: Pause (turns under way finish first) and Stop (they end now, asked twice) while it
 * runs; Resume, New run and Archive once it is paused or failed; New run and Archive when it is done.
 * New run puts this one away under Earlier runs first, so a project shows one run at a time.
 */
const props = defineProps<{ run: Orchestration; settingsOpen?: boolean }>()
/** A paused or failed run's settings, shown in place by the pane. */
const emit = defineEmits<{ settings: [] }>()

const orch = useOrchestrator()
const { t } = useI18n()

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
      <UiButton v-else size="sm" :title="t('orchestrator.overview.pauseHint')" @click="act(() => orch.pause(run.id))"><Pause /> {{ t('orchestrator.overview.pause') }}</UiButton>
      <UiButton size="sm" :variant="confirming ? 'danger' : 'ghost'" :title="t('orchestrator.overview.stopHint')" @click="stop">
        <Square /> {{ confirming ? t('orchestrator.overview.stopConfirm') : t('orchestrator.overview.stop') }}
      </UiButton>
    </template>
    <template v-else-if="run.status === 'paused' || run.status === 'failed'">
      <UiButton size="sm" variant="ghost" :aria-expanded="!!settingsOpen" @click="emit('settings')"><Settings2 /> {{ t('orchestrator.setup.settings') }}</UiButton>
      <UiButton size="sm" variant="primary" :loading="busy" @click="act(() => orch.resume(run.id))"><Play /> {{ t('orchestrator.overview.resume') }}</UiButton>
      <UiButton size="sm" :title="t('orchestrator.overview.newRunHint')" @click="newRun"><Plus /> {{ t('orchestrator.overview.newRun') }}</UiButton>
      <UiButton size="sm" variant="ghost" @click="orch.archive(run.id)"><Archive /> {{ t('orchestrator.overview.archive') }}</UiButton>
    </template>
    <template v-else-if="run.status === 'done'">
      <UiButton size="sm" variant="primary" :title="t('orchestrator.overview.newRunHint')" @click="newRun"><Plus /> {{ t('orchestrator.overview.newRun') }}</UiButton>
      <UiButton size="sm" variant="ghost" @click="orch.archive(run.id)"><Archive /> {{ t('orchestrator.overview.archive') }}</UiButton>
    </template>
  </div>
</template>

<style scoped>
.ctl { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: var(--space-1); }
</style>
