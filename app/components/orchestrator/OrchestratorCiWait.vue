<script setup lang="ts">
import type { PhaseDelivery } from '~/types/orchestration'
import { ciWaitView } from '~/utils/orchestratorView'
import { formatDuration, useNow } from '~/utils/time'

/**
 * A phase's bounded wait for GitHub checks (`PhaseDelivery.ci`, written by the drivers): its state, the time waited
 * against its limit, the commit it is for and the checks that failed.
 * Progress only: a passed wait is not the delivery audit, which the record's `ciPassedHead` stands for.
 */
const props = defineProps<{ delivery: PhaseDelivery | undefined }>()
const { t } = useI18n()
const now = useNow(10_000)
const view = computed(() => ciWaitView(props.delivery, now.value))
const dot = computed(() => {
  const s = view.value?.state
  if (!view.value?.current) return 'idle'
  return s === 'passed' ? 'done' : s === 'pending' ? 'running' : s === 'failed' || s === 'timeout' ? 'error' : 'waiting'
})
const tone = computed(() => ({ running: 'is-run', error: 'is-fail', waiting: 'is-wait' } as Record<string, string>)[dot.value])
</script>

<template>
  <div v-if="view" role="group" :aria-label="t(`runUI.ci_${view.state}`)">
    <div class="m-row m-row--end0 is-two">
      <UiRipenessDot :status="dot" />
      <span class="m-row__m"><span class="ci__t" :class="tone">{{ t(`runUI.ci_${view.state}`) }}</span><span class="m-row__s tabular">{{ [
        t('runUI.ciElapsed', { time: formatDuration(view.elapsedMs), limit: formatDuration(view.limitMs) }), view.head, view.current ? '' : t('runUI.ciOlder'),
        view.state === 'pending' && view.pending !== null && view.total !== null ? t('runUI.ciPendingCount', { pending: view.pending, total: view.total }) : '',
      ].filter(Boolean).join(' · ') }}</span></span>
    </div>
    <template v-if="view.failed.length">
      <p class="m-note m-small m-quiet">{{ t('runUI.ciFailedChecks') }}</p>
      <div v-for="name in view.failed" :key="name" class="m-row m-row--flat m-row--end0"><span class="m-cut selectable" :title="name">{{ name }}</span></div>
    </template>
  </div>
</template>

<style scoped>
.ci__t { display: block; }
</style>
