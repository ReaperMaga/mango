<script setup lang="ts">
import { ChevronDown, ChevronUp, Search, X } from 'lucide-vue-next'
import type { RunData } from '~/composables/runWorkspace'
import type { GraphNode } from '~/types/runGraph'
import { useStepWords } from '~/composables/runStepWords'
import { findRequest } from '~/utils/chatFind'
import { findSteps } from '~/utils/runFind'
import { graphTitle } from '~/utils/runGraph'
import { parseNodeId } from '~/utils/runGraphInspector'
import { redactCredentials } from '~/utils/runRedaction'
import { useWorkspace } from '~/stores/workspace'

/**
 * Find in a run, as a chat has it: steps, phases, people, findings and questions, in the words the views show (so nothing
 * masked can be found). A hit opens its phase, comes into view and is marked.
 */
const props = defineProps<{ data: RunData; paneId: string; active: boolean }>()
const ws = useWorkspace()
const ui = runView(props.data.run)
const { t, title, fullTitle, who, doer, says, phaseName, phaseSays } = useStepWords(() => props.data)
const shown = ref(false)
const query = ref('')
const now = ref<string | null>(null)
const field = ref<{ focus: () => void; select: () => void } | null>(null)

function textOf(n: GraphNode): string {
  const { steps, run } = props.data
  const id = parseNodeId(n.id)
  const words = [n.title, t('graphUI.kind.' + n.kind)]
  if (n.kind === 'phase') {
    const p = steps.phases.find(x => x.id === n.phaseId)
    if (p) words.push(phaseName(p), phaseSays(p).text)
  } else if (n.kind === 'decision') {
    const d = run.decisions?.find(x => x.id === id?.entity)
    if (d) words.push(redactCredentials(d.question), redactCredentials(d.answer ?? ''), who(d.persona ?? null))
  } else if (n.kind === 'finding') {
    const raised = run.phases.find(p => p.id === n.phaseId)?.rounds.flatMap(r => r.reviews).find(v => v.findings.some(f => f.id === id?.entity))
    const f = raised?.findings.find(x => x.id === id?.entity)
    if (f) words.push(graphTitle(f.title), t('orchestrator.overview.severity.' + f.severity), t('orchestrator.overview.findingState.' + f.status), who(raised!.persona))
  } else {
    const s = steps.all.get(steps.of.get(n.id) ?? '')
    if (s) words.push(title(s), fullTitle(s), who(doer(s)), ...says(s).map(x => x.text))
  }
  return words.filter(Boolean).join(' ')
}
const hits = computed(() => (shown.value && query.value.trim() ? findSteps(props.data.projection.graph, props.data.steps, query.value, textOf) : []))
const at = computed(() => Math.max(0, hits.value.indexOf(now.value ?? '')))

function show(id: string | undefined) {
  now.value = id ?? null
  if (id) revealStep(props.data.run, id)
}
/* New words go to the first hit; a run that goes on meanwhile leaves the view where it is. */
watch(query, () => show(hits.value[0]))
function step(by: number) {
  const n = hits.value.length
  if (n) show(hits.value[(at.value + by + n) % n])
}
async function open() {
  shown.value = true
  await nextTick()
  field.value?.focus()
  field.value?.select()
}
function close() {
  if (!shown.value) return
  shown.value = false
  ui.focus++
}
function keys(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
  else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); step(e.shiftKey ? -1 : 1) }
}
watch(findRequest, () => { if (props.active) void open() })
</script>

<template>
  <Teleport defer :to="`#ca-pane-tools-${paneId}`">
    <UiIconButton :label="t('teamUI.find')" :shortcut="ws.keyLabel('find-chat')" :active="shown" @click="shown ? close() : open()"><Search /></UiIconButton>
  </Teleport>
  <div v-if="shown" class="pop rfind" role="search">
    <UiInput ref="field" v-model="query" row :icon="Search" :placeholder="t('teamUI.find')" :aria-label="t('teamUI.find')" autocomplete="off" spellcheck="false" @keydown="keys">
      <template #trail><span class="m-small m-quiet tabular" aria-live="polite">{{ query.trim() ? (hits.length ? t('chat.pane.matchOf', { at: at + 1, total: hits.length }) : t('chat.pane.noMatches')) : '' }}</span></template>
    </UiInput>
    <UiIconButton :label="t('chat.pane.prevMatch')" @click="step(-1)"><ChevronUp /></UiIconButton>
    <UiIconButton :label="t('chat.pane.nextMatch')" @click="step(1)"><ChevronDown /></UiIconButton>
    <UiIconButton :label="t('chat.pane.closeFind')" @click="close"><X /></UiIconButton>
  </div>
</template>

<style scoped>
.rfind { position: absolute; z-index: 5; top: 8px; right: 8px; display: flex; align-items: center; gap: 2px; width: min(400px, calc(100% - 16px)); }
.rfind > .m-box { flex: 1; margin-right: 4px; }
</style>
