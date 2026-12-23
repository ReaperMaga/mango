<script setup lang="ts">
import type { RunData } from '~/composables/runWorkspace'
import { useRunAsk } from '~/composables/runAsk'
import { redactCredentials } from '~/utils/runRedaction'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { useOrchestrator } from '~/stores/orchestrator'

/** What Mango answered about the run: only the person sees it, until they pass it on to the lead themselves. */
const props = defineProps<{ data: RunData }>()
const { t, phaseName } = useOrchestratorWords()
const orch = useOrchestrator()
const run = computed(() => props.data.run)
const ui = runView(run.value)
const { answeredBy, usage } = useRunAsk(() => props.data)
const last = computed(() => ui.transcript.at(-1))
const canTell = computed(() => orch.canMessage(run.value.id))
const phase = (id?: string) => run.value.phases.find(p => p.id === id)
const shots = (ids: string[]) => props.data.shots.filter(s => ids.includes(s.id)).slice(-6)
const files = computed(() => shots(last.value?.ids ?? []).flatMap(s => (s.file ? [s.file] : [])))

function tell() {
  const r = last.value!
  const name = phase(r.phase)?.title
  writeTo(run.value, { to: '', text: r.screens && !files.value.length ? t('runUI.requestText', { name: name ?? run.value.title }) : name && !r.task ? `${name}\n` : '', files: files.value, about: r.task ?? '' })
  showRun(run.value)
}
function note() { feedback(run.value, { phase: last.value!.phase, task: last.value!.task, attachments: files.value }) }
function goal() {
  ui.goal = { text: last.value!.text, files: [...run.value.goalAttachments ?? [], ...files.value] }
  ui.dialog = 'goal'
}
</script>

<template>
  <div class="m-head"><h3>{{ t('teamUI.side.private') }}</h3><span class="m-head__e"><UiButton v-if="ui.transcript.length" variant="ghost" size="sm" class="an__clear" :disabled="!!ui.asking" @click="ui.transcript = []">{{ t('runUI.clear') }}</UiButton></span></div>
  <div aria-live="polite">
    <article v-for="(r, i) in ui.transcript" :key="i" class="an">
      <p class="m-note m-second selectable">{{ r.question }}</p>
      <ChatAttachmentList v-if="r.files.length" class="an__files" :attachments="r.files" />
      <div class="m-note an__a selectable"><ChatMarkdown :text="redactCredentials(r.text)" :base="run.projectPath" /></div>
      <div v-if="r.ids.length" class="an__pics"><OrchestratorThumb v-for="s in shots(r.ids)" :key="s.id" :run="run" :shot="s" @open="ui.shot = s.id" /></div>
      <p class="m-note m-small m-quiet">{{ answeredBy(r) }}</p>
      <button v-if="phase(r.phase)" type="button" class="m-row m-row--flat m-row--end0" @click="r.task ? selectTask(run, data.steps, r.task) : selectPhase(run, r.phase!)"><span class="m-cut">{{ phaseName(phase(r.phase)) }}</span></button>
    </article>
    <article v-if="ui.asking" class="an">
      <p class="m-note m-second selectable">{{ ui.asking }}</p>
      <p class="m-note is-run" role="status">{{ t('teamUI.side.asking') }}</p>
    </article>
  </div>
  <div v-if="last && canTell" class="an__acts">
    <UiButton size="sm" @click="tell">{{ t('runUI.share') }}</UiButton>
    <UiButton v-if="run.format === 2" size="sm" variant="ghost" @click="note">{{ t('runUI.toReview') }}</UiButton>
    <UiButton size="sm" variant="ghost" @click="goal">{{ t('teamUI.side.asGoal') }}</UiButton>
  </div>
  <p v-if="usage" class="m-note m-small m-quiet">{{ usage }}</p>
  <div class="m-gap" />
</template>

<style scoped>
.an + .an { margin-top: 8px; }
.an__a { color: var(--fg); }
.an__a :deep(.md) { font-size: var(--text-sm); line-height: var(--lh-sm); }
.an__files { padding: 4px 8px; }
.an__pics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding: 4px 8px; }
.an__acts { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px 8px; }
.an__clear { margin-right: -8px; }
</style>
