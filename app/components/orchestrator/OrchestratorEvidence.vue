<script setup lang="ts">
import type { Evidence, Orchestration, Phase } from '~/types/orchestration'
import { findingsOf } from '~/utils/orchestration'
import { withFindingTitles } from '~/utils/orchestratorView'
import { evidenceView } from '~/utils/runEvidenceView'
import { redactCredentials } from '~/utils/runRedaction'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { closeId } from '~/utils/runSteps'
import { formatDuration, fullDateTime } from '~/utils/time'

/**
 * One saved piece of evidence: where it came from, whether it still counts, the run's exit and measured duration, and
 * the earlier run a reused result was taken from. Text is redacted (`runEvidenceView.ts`); only a current observed or
 * reused exit 0 reads as a pass.
 */
const props = defineProps<{ run: Orchestration; phase: Phase; evidence: Evidence }>()
const { t, phaseName } = useOrchestratorWords()
const view = computed(() => evidenceView(props.run, props.phase, props.evidence))
const tone = computed(() => ({ failed: 'is-fail', stale: 'is-wait', interrupted: 'is-wait', unavailable: 'is-wait' } as Record<string, string>)[view.value.kind])
const source = computed(() => view.value.source ? props.run.phases.find(p => p.id === view.value.source!.phase) : undefined)
const meta = computed(() => [
  view.value.exit !== null ? t('runUI.exit', { n: view.value.exit }) : '', view.value.durationMs !== null ? formatDuration(view.value.durationMs) : '',
  t('runUI.' + view.value.by), t('runUI.revision', { n: view.value.revision }),
].filter(Boolean).join(' · '))
</script>

<template>
  <div class="ev selectable">
    <code v-if="view.command" class="m-code m-code--in">{{ view.command }}</code>
    <p v-if="view.summary" class="ev__s">{{ redactCredentials(withFindingTitles(view.summary, findingsOf(phase))) }}</p>
    <ChatAttachmentList v-if="evidence.file" :attachments="[evidence.file]" />
    <p class="m-small m-quiet tabular" :title="fullDateTime(view.at)"><span :class="tone">{{ t(`runUI.ev_${view.kind}`) }}</span> · {{ meta }}</p>
    <UiButton v-if="view.source" variant="ghost" size="sm" class="ev__from" @click="selectStep(run, closeId(view.source.phase), { reveal: true })">{{ t('runUI.reusedFrom', { phase: phaseName(source) }) }}</UiButton>
    <p v-else-if="evidence.observation?.reusedFrom" class="m-small m-quiet">{{ t('runUI.reusedGone') }}</p>
  </div>
</template>

<style scoped>
.ev { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; min-width: 0; }
.ev p { margin: 0; overflow-wrap: anywhere; }
.ev__s { color: var(--fg-muted); white-space: pre-wrap; }
.ev__from { justify-self: start; margin-left: -8px; }
</style>
