<script setup lang="ts">
import type { Phase } from '~/types/orchestration'
import { chatImage } from '~/utils/chatImages'
import { openImage } from '~/utils/imageViewer'
import { findingsOf } from '~/utils/orchestration'
import { withFindingTitles } from '~/utils/orchestratorView'
import { fullDateTime } from '~/utils/time'

const props = defineProps<{ label: string; phase: Phase; base: string }>()
const { t } = useI18n()
const findings = computed(() => findingsOf(props.phase))
const deferred = computed(() => findings.value.filter(f => f.status === 'deferred'))
const fixes = computed(() => props.phase.rounds.flatMap((round, i) => round.fixed
  ? [{ n: i + 1, text: withFindingTitles(round.fixed, findings.value) }] : []))
const shot = computed(() => props.phase.screenshot)
const image = computed(() => shot.value?.file && chatImage(shot.value.file.path, props.base))
const caption = computed(() => shot.value?.caption || props.phase.title)
const broken = ref(false)

function enlarge() {
  const file = shot.value?.file
  if (file && image.value?.status === 'ready') {
    openImage([{ ...file, name: caption.value, mime: image.value.mime, thumb: image.value.url }])
  }
}
</script>

<template>
  <section class="results" :aria-label="label">
    <header>
      <h4>{{ label }}</h4>
      <span v-if="phase.endedAt" class="tabular">{{ fullDateTime(phase.endedAt) }}</span>
    </header>
    <ChatMarkdown v-if="phase.summary" :text="phase.summary" :base="base" />
    <figure v-if="shot">
      <button v-if="!broken && image?.status === 'ready'" type="button" :aria-label="t('chat.markdown.openPicture', { name: caption })" @click="enlarge">
        <img :src="image.url" :alt="caption" @error="broken = true">
      </button>
      <figcaption v-if="image?.status === 'loading'" role="status">{{ t('orchestrator.overview.loadingShot') }}</figcaption>
      <figcaption v-else-if="broken || image?.status !== 'ready'">{{ t('orchestrator.overview.missingShot') }}</figcaption>
      <figcaption v-else class="selectable">
        {{ caption }}
        <span v-if="fixes.some(f => f.n > shot!.round)"> · {{ t('orchestrator.overview.beforeFixes') }}</span>
      </figcaption>
    </figure>
    <template v-for="fix in fixes" :key="fix.n">
      <h5>{{ t('orchestrator.overview.reviewFixes', { n: fix.n }) }}</h5>
      <ChatMarkdown :text="fix.text" :base="base" />
    </template>
    <template v-if="deferred.length">
      <h5>{{ t('orchestrator.overview.findingState.deferred') }}</h5>
      <ul class="selectable">
        <li v-for="finding in deferred" :key="finding.id">{{ finding.title }}</li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.results { font-size: var(--text-sm); overflow-wrap: anywhere; }
header { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-1) var(--space-3); }
h4, h5 { margin: 0; font-size: var(--text-sm); font-weight: 600; }
h5 { margin-top: var(--space-2); font-size: var(--text-xs); color: var(--fg-muted); }
header span, figcaption { font-size: var(--text-xs); color: var(--fg-subtle); }
.results :deep(.md), ul { max-width: 75ch; }
.results :deep(p) { margin: 0 0 var(--space-1); }
figure { margin: var(--space-1) 0; }
button { display: block; max-width: 100%; border-radius: var(--radius-md); cursor: zoom-in; overflow: hidden; }
button:hover { outline: 1px solid var(--line-strong); }
img { display: block; max-width: 100%; max-height: 32vh; object-fit: contain; }
figcaption { padding-top: var(--space-1); }
ul { margin: 0; padding-left: var(--space-4); color: var(--fg-muted); }
</style>
