<script setup lang="ts">
import type { Evidence, Orchestration, Phase } from '~/types/orchestration'
import { evidenceView, type EvidenceKind } from '~/utils/runEvidenceView'
import { formatDuration, fullDateTime } from '~/utils/time'

/**
 * One saved evidence row in a phase's results: where it came from, whether it still counts, the run's exit and
 * measured duration, and the earlier run a reused result was taken from. Text is redacted (`runEvidenceView.ts`);
 * only a current observed or reused exit 0 reads as a pass.
 */
const props = defineProps<{ run: Orchestration; phase: Phase; evidence: Evidence }>()
const { t } = useI18n()
const ui = useRunWorkspace()

const view = computed(() => evidenceView(props.run, props.phase, props.evidence))
const tone: Record<EvidenceKind, string> = {
  observed: 'run-ok', reused: 'run-ok', failed: 'run-error', stale: 'run-warning', interrupted: 'run-warning', unavailable: 'run-warning',
  reported: '', manual: '',
}
const sourcePhase = computed(() => view.value.source ? props.run.phases.find(p => p.id === view.value.source!.phase) : undefined)
const facts = computed(() => [
  view.value.exit !== null ? t('runUI.exit', { n: view.value.exit }) : '',
  view.value.durationMs !== null ? formatDuration(view.value.durationMs) : '',
].filter(Boolean).join(' · '))

/** The source row, in this phase's results or another's. */
function openSource() {
  const source = view.value.source
  if (!source) return
  const reveal = () => {
    const el = document.getElementById('evidence-' + source.evidence)
    el?.scrollIntoView({ block: 'center' })
    el?.focus({ preventScroll: true })
  }
  if (source.phase === props.phase.id) return reveal()
  ui.go({ view: 'results', phase: source.phase })
  void nextTick(() => nextTick(reveal))
}
</script>

<template>
  <div :id="'evidence-' + evidence.id" class="evidence run-stack selectable" tabindex="-1">
    <span class="evidence__head">
      <strong :class="tone[view.kind]">{{ t(`runUI.ev_${view.kind}`) }}</strong>
      <span class="run-muted">{{ t('runUI.' + view.by) }} · {{ fullDateTime(view.at) }} · {{ t('runUI.revision', { n: view.revision }) }}</span>
    </span>
    <code v-if="view.command">{{ view.command }}<template v-if="facts"> · {{ facts }}</template></code>
    <span v-else-if="facts" class="run-muted tabular">{{ facts }}</span>
    <p v-if="view.summary" class="run-note">{{ view.summary }}</p>
    <button v-if="view.source" type="button" class="run-link evidence__source" @click="openSource">
      {{ t('runUI.reusedFrom', { phase: sourcePhase?.title ?? '' }) }}
    </button>
    <span v-else-if="evidence.observation?.reusedFrom" class="run-muted">{{ t('runUI.reusedGone') }}</span>
    <ChatAttachmentList v-if="evidence.file" :attachments="[evidence.file]" />
  </div>
</template>

<style scoped>
.evidence { gap: var(--space-1); scroll-margin: var(--space-4); }
.evidence:focus { outline: none; }
.evidence:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--radius-xs); }
.evidence__head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-1) var(--space-2); font-size: var(--text-sm); }
.evidence__head strong { font-weight: 560; }
.evidence__source { align-self: flex-start; }
code { overflow-wrap: anywhere; }
</style>
