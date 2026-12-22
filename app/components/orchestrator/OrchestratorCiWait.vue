<script setup lang="ts">
import { CircleCheck, CircleMinus, CircleX, Clock3 } from 'lucide-vue-next'
import type { PhaseDelivery } from '~/types/orchestration'
import { ciWaitView } from '~/utils/orchestratorView'
import { formatDuration, useNow } from '~/utils/time'

/**
 * A phase's bounded wait for GitHub checks (`PhaseDelivery.ci`, written by the drivers): its state, the time waited
 * against its limit, the commit it is for and the checks that failed. Shown in the results and the graph inspector.
 * Progress only: a passed wait is not the delivery audit, which the record's `ciPassedHead` stands for.
 */
const props = defineProps<{ delivery: PhaseDelivery | undefined }>()
const { t } = useI18n()
const now = useNow(10_000)
const view = computed(() => ciWaitView(props.delivery, now.value))
const icon = computed(() => {
  const s = view.value?.state
  return s === 'passed' ? CircleCheck : s === 'pending' ? Clock3 : s === 'failed' || s === 'timeout' ? CircleX : CircleMinus
})
const tone = computed(() => {
  const s = view.value?.state
  if (!view.value?.current) return ''
  return s === 'passed' ? 'run-ok' : s === 'failed' || s === 'timeout' ? 'run-error' : s === 'pending' ? '' : 'run-warning'
})
</script>

<template>
  <div v-if="view" class="ciw" role="group" :aria-label="t(`runUI.ci_${view.state}`)">
    <span class="ciw__head">
      <component :is="icon" :size="15" :class="tone" aria-hidden="true" />
      <strong :class="tone">{{ t(`runUI.ci_${view.state}`) }}</strong>
      <span class="run-muted tabular">{{ t('runUI.ciElapsed', { time: formatDuration(view.elapsedMs), limit: formatDuration(view.limitMs) }) }}</span>
    </span>
    <span class="run-muted">
      <code>{{ view.head }}</code>
      <template v-if="!view.current"> · {{ t('runUI.ciOlder') }}</template>
      <template v-if="view.state === 'pending' && view.pending !== null && view.total !== null"> · {{ t('runUI.ciPendingCount', { pending: view.pending, total: view.total }) }}</template>
    </span>
    <div v-if="view.failed.length" class="ciw__failed">
      <span class="run-muted">{{ t('runUI.ciFailedChecks') }}</span>
      <ul class="selectable">
        <li v-for="name in view.failed" :key="name">{{ name }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.ciw { display: grid; gap: var(--space-1); min-width: 0; font-size: var(--text-sm); color: var(--fg-muted); }
.ciw__head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-2); }
.ciw__head svg { flex: none; }
.ciw__head strong { color: var(--fg); font-weight: 560; }
.ciw__head strong.run-ok { color: var(--ripe-done-fg); }
.ciw__head strong.run-error { color: var(--ripe-error-fg); }
.ciw__head strong.run-warning { color: var(--ripe-waiting-fg); }
.ciw__failed ul { margin: var(--space-1) 0 0; padding-left: var(--space-4); }
code { font-size: var(--text-xs); }
</style>
