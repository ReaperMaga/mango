<script setup lang="ts">
import type { RunData } from '~/composables/runWorkspace'
import type { OutcomeItem } from '~/utils/orchestratorView'
import { recoveryAdvice, runOutcomeView } from '~/utils/orchestratorView'
import { graphNote } from '~/utils/runGraph'
import { canRecheck, leadOf } from '~/utils/orchestration'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { useOrchestrator } from '~/stores/orchestrator'

/** Why a resting run is not simply done: the reasons, what is left, what was accepted and what is not proven, each apart, and the one thing that helps. */
const props = defineProps<{ data: RunData }>()
const { t, personaName, phaseName } = useOrchestratorWords()
const orch = useOrchestrator()
const run = computed(() => props.data.run)
const job = computed(() => orch.statsOf(run.value.id)?.job ?? null)
const outcome = computed(() => runOutcomeView(run.value, job.value))
const mine = computed(() => !run.value.archived && !orch.drivenElsewhere(run.value.id))
const recheck = computed(() => mine.value && canRecheck(run.value))
/** One piece of advice from the saved record, and Resume is never advised while it would hold. */
const advice = computed(() => {
  if (!mine.value) return ''
  switch (recoveryAdvice(run.value, job.value, outcome.value)) {
    case 'followUp': return t(recheck.value ? 'runUI.recheckHint' : 'runUI.reviseHint')
    case 'queuedHeld': return t('runUI.queuedHeld')
    case 'queued': return t('runUI.followUpQueued')
    case 'mandatoryCap': return t('runUI.mandatoryCap')
    case 'reviewCap': return t('runUI.reviewCap')
    case 'reviewLimit': return t('runUI.reviewLimitHint')
    case 'check': return t('runUI.checkQuota', { lead: personaName(leadOf(run.value)) })
    case 'resume': return t('runUI.resumeHint')
    case 'ended': return t('runUI.endedHint')
    default: return ''
  }
})
function itemText(item: OutcomeItem): string {
  switch (item.kind) {
    case 'phase': return t('orchestrator.overview.phaseState.' + item.state)
    case 'tasks': return t('runUI.itemTasks', { n: item.n ?? 0 })
    case 'integration': return item.n ? t('runUI.itemIntegration', { n: item.n }) : t('runUI.itemIntegrating')
    case 'skipped': return t('runUI.itemSkipped')
    case 'accepted': return graphNote(item.text) ?? t('runUI.exception')
    case 'criterion': return `${t('runUI.' + item.state)}: ${graphNote(item.text) ?? ''}`
    case 'finding': return t('runUI.itemFindings', { n: item.n ?? 0 })
    case 'review': return t('runUI.itemReviews', { n: item.n ?? 0 })
  }
}
const lists = computed(() => {
  const v = outcome.value
  if (!v) return []
  return [
    { id: 'outstanding', title: t('runUI.outstandingTitle'), items: v.outstanding, more: v.more.outstanding },
    { id: 'exceptions', title: t('runUI.exceptionsTitle'), items: v.exceptions, more: v.more.exceptions },
    { id: 'unverified', title: t('runUI.unverifiedTitle'), items: v.unverified, more: v.more.unverified },
  ].filter(l => l.items.length)
})
const checking = ref(false)
async function again() {
  checking.value = true
  try { await orch.resume(run.value.id, true) } finally { checking.value = false }
}
</script>

<template>
  <template v-if="outcome">
    <template v-if="outcome.reasons.length || outcome.detail">
      <div class="m-gap" />
      <div class="m-head"><h3>{{ t('teamUI.side.why') }}</h3></div>
      <p v-for="r in outcome.reasons" :key="r" class="m-note">{{ t(`runUI.why_${r}`) }}</p>
      <p v-if="outcome.detail" class="m-note selectable">{{ graphNote(outcome.detail) }}</p>
    </template>
    <template v-for="l in lists" :key="l.id">
      <div class="m-gap" />
      <div class="m-head"><h3>{{ l.title }}</h3><span class="tabular">{{ l.items.length + l.more }}</span></div>
      <button v-for="(item, i) in l.items" :key="item.phase + item.kind + i" type="button" class="m-row m-row--flat m-row--end0 is-two" :title="itemText(item)" @click="selectPhase(run, item.phase)">
        <span class="m-row__m"><span class="ou__t m-cut">{{ phaseName(run.phases.find(p => p.id === item.phase)) }}</span><span class="ou__s">{{ itemText(item) }}</span></span>
      </button>
      <p v-if="l.more" class="m-note m-small m-quiet">{{ t('runUI.moreItems', { n: l.more }) }}</p>
    </template>
    <template v-if="advice">
      <div class="m-gap" />
      <div class="m-head"><h3>{{ t('teamUI.side.next') }}</h3></div>
      <p class="m-note" role="note">{{ advice }}</p>
      <div v-if="recheck" class="ou__go"><UiButton size="sm" :loading="checking" @click="again">{{ t('teamUI.checkAgain') }}</UiButton></div>
    </template>
  </template>
</template>

<style scoped>
.ou__t { display: block; color: var(--fg); }
.ou__s { display: block; overflow-wrap: anywhere; font-size: var(--text-xs); line-height: var(--lh-xs); color: var(--fg-subtle); }
.ou__go { padding: 4px 8px; }
</style>
