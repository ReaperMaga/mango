<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import type { Attachment } from '~/types/chat'
import { captureGroups, type Capture } from '~/utils/runWorkspace'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { MAX_ATTACHMENTS } from '~/utils/attachments'

const props = defineProps<{ run: Orchestration; shots: Capture[]; compact?: boolean; inPhase?: boolean }>()
const selected = defineModel<Capture[]>({ default: () => [] })
const ui = useRunWorkspace()
const { t, personaName } = useOrchestratorWords()
const groups = computed(() => captureGroups(props.shots))
const size = computed(() => props.compact ? 3 : 6)
const picked = ref('')
const sides = reactive(new Map<string, string>())
function side(group: Capture[]) {
  const key = group[0]!.group
  const chosen = selected.value.find(s => s.group === key)?.id ?? sides.get(key)
  return group.find(s => s.id === chosen) ?? group.at(-1)!
}
// Keep the preview, counter and strip together even when new evidence changes the order.
const index = computed(() => Math.max(0, groups.value.findIndex(g => g[0]?.group === picked.value)))
const group = computed(() => groups.value[index.value] ?? [])
const page = computed(() => Math.floor(index.value / size.value) * size.value)
const visible = computed(() => groups.value.slice(page.value, page.value + size.value))
function move(by: number) {
  const next = groups.value[index.value + by]
  if (next) choose(side(next))
}
const shot = computed(() => group.value.length ? side(group.value) : null)
const phase = (s: Capture) => props.run.phases.find(p => p.id === s.phase)
const actor = (s: Capture) => props.run.personas.find(p => p.id === s.actor)
const checked = (s: Capture) => selected.value.some(x => x.group === s.group)
const compare = ref(false)
const pair = computed(() => selected.value.length > 1 ? selected.value : group.value.slice(-2))
function choose(s: Capture) {
  picked.value = s.group
  sides.set(s.group, s.id)
  if (checked(s)) selected.value = selected.value.map(x => x.group === s.group ? s : x)
}
function toggle(s: Capture) {
  selected.value = checked(s) ? selected.value.filter(x => x.group !== s.group) : [...selected.value, s]
}
function label(s: Capture, includePhase = true) {
  const versions = groups.value.find(g => g[0]?.group === s.group) ?? []
  return [
    includePhase ? phase(s)?.title : '', s.title, actor(s) ? personaName(actor(s)) : '',
    versions.length > 1 ? t(versions.at(-1)?.id === s.id ? 'runUI.after' : 'runUI.before') : '',
    s.revision != null ? t('runUI.revision', { n: s.revision }) : '',
    s.round != null ? t('orchestrator.overview.round', { n: s.round }) : '',
    s.stale ? t('runUI.outdated') : '',
  ].filter(Boolean).join(' · ')
}
function attachment(s: Capture): Attachment {
  const name = label(s).replace(/[\x00-\x1f/\\]/g, ' ').slice(-255).trim()
  return { ...s.file!, name: name || s.file!.name }
}
function annotate(s: Capture) {
  const p = phase(s)
  ui.feedback({ phase: s.phase, task: s.task, evidence: p?.evidence?.find(e => e.id === s.id)?.id,
    side: group.value.length > 1 && group.value.at(-1)?.id !== s.id ? 'before' : 'after',
    attachments: s.file ? [attachment(s)] : [], revision: s.revision?.toString() })
}
defineExpose({ attachment })
</script>

<template>
  <div v-if="shot" class="run-stack captures">
    <div v-if="!inPhase || group.length > 1" class="run-row">
      <strong class="run-grow">{{ shot.title }}</strong>
      <template v-if="group.length > 1">
        <UiButton v-for="(s,i) in group" :key="s.id" size="sm" :variant="shot.id === s.id ? 'secondary' : 'ghost'" :aria-pressed="shot.id === s.id" @click="choose(s)">
          {{ group.length === 2 ? t(i ? 'runUI.after' : 'runUI.before') : t('runUI.revision', { n: s.revision ?? i + 1 }) }}
        </UiButton>
      </template>
    </div>
    <Transition name="run-swap">
      <OrchestratorScreenshot :key="shot.id" :shot="{ file: shot.file, caption: label(shot, !inPhase) }" :base="run.projectPath" :title="shot.title" />
    </Transition>
    <div v-if="groups.length > 1" class="strip">
      <div v-for="g in visible" :key="g[0]!.group" class="thumb" :class="{ 'thumb--text': !compact && !side(g).file?.thumb?.startsWith('data:image/') }">
        <button type="button" class="picture" :title="label(side(g))" :aria-pressed="shot.group === g[0]!.group" @click="choose(side(g))">
          <img v-if="side(g).file?.thumb?.startsWith('data:image/')" :src="side(g).file?.thumb" :alt="side(g).title">
          <span v-else>{{ side(g).title }}</span>
        </button>
        <label :title="label(side(g))">
          <input type="checkbox" :aria-label="side(g).title" :checked="checked(side(g))" :disabled="!side(g).file || (!checked(side(g)) && selected.length >= MAX_ATTACHMENTS)" @change="toggle(side(g))">
          <span>{{ side(g).title }}</span>
        </label>
      </div>
    </div>
    <div class="run-row">
      <label v-if="groups.length === 1 && shot.file"><input type="checkbox" :checked="checked(shot)" @change="toggle(shot)">{{ shot.title }}</label>
      <div v-if="groups.length > 1" class="paging">
        <UiIconButton :label="t('runUI.back')" :disabled="!index" @click="move(-1)"><ChevronLeft /></UiIconButton>
        <span class="run-muted tabular" aria-live="polite">{{ index + 1 }} / {{ groups.length }}</span>
        <UiIconButton :label="t('runUI.next')" :disabled="index === groups.length - 1" @click="move(1)"><ChevronRight /></UiIconButton>
      </div>
      <button v-if="selected.length" type="button" class="run-link" @click="selected = []">{{ t('runUI.clear') }} · {{ t('runUI.selected', { n: selected.length }) }}</button>
      <UiButton v-if="pair.length > 1" size="sm" @click="compare = true">{{ t('runUI.compare') }}</UiButton>
      <UiButton v-if="!compact && shot.file && ui.canFeedback" size="sm" @click="annotate(shot)">{{ t('runUI.add') }}</UiButton>
      <button v-if="!inPhase || shot.task" type="button" class="run-link" @click="ui.ask = false; ui.go({ phase: shot.phase, task: shot.task, view: shot.task ? 'tasks' : 'results' })">
        <template v-if="inPhase">{{ t('runUI.openTask') }}</template>
        <template v-else>{{ phase(shot)?.title }} · {{ t(shot.task ? 'runUI.task' : 'orchestrator.overview.results') }}</template>
      </button>
    </div>
    <UiDialog :open="compare" :title="t('runUI.compare')" :width="1060" @close="compare = false">
      <div class="compare">
        <OrchestratorScreenshot v-for="s in pair" :key="s.id" :shot="{ file: s.file, caption: label(s) }" :base="run.projectPath" :title="s.title" />
      </div>
    </UiDialog>
  </div>
</template>

<style scoped>
.captures { gap: var(--space-2); }
.strip { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: var(--space-2); }
.paging { display: inline-flex; align-items: center; gap: var(--space-1); }
.thumb { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-1); }
.picture { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; background: var(--bg-inset); width: 100%; aspect-ratio: 1.65; border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; font-size: var(--text-xs); }
.picture span { max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-inline: var(--space-1); }
.picture:hover { border-color: var(--line-strong); }
.picture[aria-pressed=true] { border-color: var(--accent-ink); }
.picture img { width: 100%; height: 100%; object-fit: contain; min-height: 0; }
.thumb label { font-size: var(--text-xs); color: var(--fg-muted); }
.thumb label span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.thumb--text { display: flex; flex-direction: row-reverse; align-items: center; }
.thumb--text .picture { aspect-ratio: auto; min-width: 0; height: 32px; }
.thumb--text label span { display: none; }
.compare { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px),1fr)); gap: var(--space-4); overflow-wrap: anywhere; }
</style>
