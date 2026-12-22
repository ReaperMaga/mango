<script setup lang="ts">
import { FolderGit2, GitBranch, Play } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import { AGENTS, type Attachment } from '~/types/chat'
import { useOrchestrator } from '~/stores/orchestrator'
import { useGit } from '~/stores/git'
import { useAgentCalls } from '~/stores/agentCalls'
import { useWorkspace } from '~/stores/workspace'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { isMod, modLabel } from '~/composables/useShortcuts'
import { baseName } from '~/utils/paths'
import { enforcesReadOnly } from '~/utils/runCapabilities'

const props = defineProps<{ run: Orchestration }>()
const orch = useOrchestrator()
const git = useGit()
const agents = useAgentCalls()
const ws = useWorkspace()
const { t, personaName } = useOrchestratorWords()
const id = useId()
const branch = computed(() => git.status(props.run.projectPath)?.branch)
const generating = ref(false)
const starting = ref(false)
const busy = ref(false)
const attempted = ref(false)
const goalInput = ref<{ focus: () => void }>()
const team = ref<HTMLElement | null>(null)
const settings = ref<HTMLElement | null>(null)
const goal = computed({ get: () => props.run.goal, set: value => orch.update(props.run.id, { goal: value }) })
const attachments = computed<Attachment[]>({
  get: () => props.run.goalAttachments ?? [],
  set: goalAttachments => orch.update(props.run.id, { goalAttachments }),
})
const problems = computed(() => orch.problemsOf(props.run.id))
const listed = computed(() => problems.value.filter(p => p.code !== 'no-goal').map(p => {
  const text = t(`orchestrator.problems.${p.code}`)
  const persona = props.run.personas.find(x => x.id === p.persona)
  return { ...p, text: persona ? t('orchestrator.problems.persona', { name: personaName(persona), problem: text }) : text }
}))
const codex = computed(() => props.run.settings.planFirst && props.run.personas.some(p => p.role === 'lead' && !enforcesReadOnly(p))
  ? 'setupUI.planCodex' : props.run.workflow?.readOnly && props.run.personas.some(p => !enforcesReadOnly(p)) ? 'setupUI.onlyCodex' : null)
const unavailable = computed(() => {
  const offered = agents.callable(props.run.projectPath)
  return [...new Set(props.run.personas.map(p => p.agent))].filter(id => !offered.some(a => a.id === id))
})
const blocked = computed(() => !!listed.value.length || !!codex.value || !!unavailable.value.length || !props.run.format ||
  starting.value || generating.value || busy.value || !!orch.generating[props.run.id])
function reveal(persona?: string) {
  const el = persona
    ? team.value?.querySelector<HTMLElement>(`[data-persona-row="${CSS.escape(persona)}"]`) ?? team.value
    : settings.value
  el?.scrollIntoView({ block: 'center' })
  el?.focus()
}
async function start() {
  if (blocked.value || document.querySelector('[role="dialog"]')) return
  if (!goal.value.trim()) {
    attempted.value = true
    goalInput.value?.focus()
    return
  }
  starting.value = true
  try { await orch.start(props.run.id) } finally { starting.value = false }
}
function key(event: KeyboardEvent) {
  if (!event.isComposing && !event.repeat && isMod(event) && event.key === 'Enter') {
    event.preventDefault()
    void start()
  }
}
onMounted(() => {
  void git.refresh(props.run.projectPath)
  void agents.refresh()
})
watch(() => ws.settings, open => { if (!open) void agents.refresh(true) })
</script>

<template>
  <div class="setup" @keydown="key">
    <header class="island setup__header">
      <h2>{{ t('orchestrator.overview.newRun') }}</h2>
      <div class="destination">
        <span :title="run.projectPath"><FolderGit2 :size="14" /><span>{{ baseName(run.projectPath) }}</span></span>
        <span v-if="branch" :title="branch"><GitBranch :size="14" /><code>{{ branch }}</code></span>
      </div>
      <slot />
      <UiButton variant="primary" :loading="starting" :disabled="blocked" :kbd="modLabel() + ' ↵'" @click="start">
        <Play /> {{ t(run.settings.planFirst ? 'setupUI.create' : 'setupUI.start') }}
      </UiButton>
    </header>
    <div class="island setup__main" :inert="starting">
      <div class="line">
        <UiField :for="id + '-name'" :label="t('setupUI.name')" :note="t('setupUI.optional')">
          <input :id="id + '-name'" class="input" maxlength="200" autocomplete="off" :value="run.title" :placeholder="t('orchestrator.untitled')"
            @input="orch.update(run.id, { title: ($event.target as HTMLInputElement).value })">
        </UiField>
        <OrchestratorWorkflow :run="run" />
      </div>
      <OrchestratorSource v-if="run.source" :key="run.source.id" :source="run.source" removable @remove="orch.update(run.id, { source: null })" />
      <p v-if="run.source?.branch && run.source.branch !== branch" class="hint">{{ t('setupUI.mismatch', { from: run.source.branch, to: branch || '—' }) }}</p>
      <OrchestratorComposer ref="goalInput" :id="id + '-goal'" v-model="goal" v-model:attachments="attachments"
        v-model:busy="busy" :run="run" :heading="t('orchestrator.setup.goal')" :rows="4" :maxlength="20000"
        :validation="attempted && !goal.trim() ? t('orchestrator.problems.no-goal') : undefined"
        :placeholder="t('orchestrator.setup.goalPlaceholder')" @submit="start" />
      <div class="plan">
        <SettingsSwitch :model-value="!!run.settings.planFirst" :labelledby="id + '-plan'" @update:model-value="planFirst => orch.update(run.id, { settings: { planFirst } })" />
        <strong :id="id + '-plan'">{{ t('setupUI.plan') }}</strong>
        <span class="hint">{{ t('setupUI.planHint') }}</span>
      </div>
      <div ref="team" tabindex="-1">
        <OrchestratorTeam :run="run" :problems="problems" :attaching="busy" @generate="generating = true" />
      </div>
    </div>
    <aside ref="settings" class="island setup__side" tabindex="-1" :inert="starting">
      <p v-if="orch.startErrors[run.id]" role="alert">{{ orch.startErrors[run.id] }}</p>
      <button v-if="codex" class="problem" @click="team?.focus()">{{ t(codex) }}</button>
      <button v-for="agent in unavailable" :key="agent" class="problem" @click="ws.openSettings('agents')">{{ t('setupUI.signIn', { agent: AGENTS[agent].name }) }}</button>
      <button v-for="p in listed" :key="p.code + p.persona" class="problem" @click="reveal(p.persona)">{{ p.text }}</button>
      <OrchestratorSettings :run="run" />
    </aside>
    <OrchestratorGenerateDialog :open="generating" :run="run" @close="generating = false" />
  </div>
</template>

<style scoped>
.setup {
  display: grid;
  height: 100%;
  grid-template-columns: minmax(0, 1fr) clamp(278px, 31%, 440px);
  grid-template-rows: auto minmax(0, 1fr);
  gap: var(--island-gap);
}
.setup__header, .plan, .line, .destination { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); }
.setup__header { grid-column: 1 / -1; padding: var(--space-3) var(--orc-pad); gap: var(--space-3); }
h2 { margin: 0; font-size: var(--text-xl); font-weight: 620; }
.destination { flex: 1 1 0; min-width: 0; flex-wrap: nowrap; gap: var(--space-3); color: var(--fg-subtle); }
.destination > span { display: flex; align-items: center; gap: var(--space-1); min-width: 0; }
.destination > span > :last-child { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.destination svg { flex: none; }
.setup__main, .setup__side { display: grid; align-content: start; grid-template-columns: minmax(0, 1fr); gap: var(--space-4); overflow: auto; padding: var(--orc-pad); }
.setup__main { grid-auto-rows: max-content; padding-inline: clamp(var(--space-3), 3cqw, 40px); }
.setup :deep(.field) { grid-template-columns: minmax(0, 1fr); }
.setup :deep(.field + .field) { margin-top: 0; }
.line :deep(.field__control) {
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
}
.line :deep(.field__control .input) { font-size: var(--text-lg); }
.line { align-items: end; gap: var(--space-4); }
.line > :first-child { flex: 2 1 200px; min-width: 0; }
.line > :last-child { flex: 1 1 180px; min-width: 0; }
.plan { margin-bottom: var(--space-2); }
.hint { color: var(--fg-subtle); font-size: var(--text-xs); margin: 0; }
.problem, p[role="alert"] { color: var(--ripe-error-fg); text-align: left; font-size: var(--text-sm); margin: 0; overflow-wrap: anywhere; }
.problem:hover { text-decoration: underline; }
@container orc (max-width: 800px) {
  .setup__header { padding: var(--space-2) var(--space-3); gap: var(--space-2); }
  .setup__header :deep(.secondary-label) { display: none; }
  .setup__main, .setup__side { padding: var(--space-3); gap: var(--space-3); }
  .line { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); }
  .plan { margin-bottom: 0; }
}
@container orc (max-width: 530px) {
  .setup__header h2 { font-size: var(--text-lg); margin-right: auto; }
  .setup__header :deep(.btn__keys) { display: none; }
  .destination { order: 1; flex-basis: calc(100% - 44px); font-size: var(--text-xs); }
  .setup__header :deep(.hist) { order: 2; }
  .setup__header :deep(.hist .btn) { padding-inline: var(--space-1); }
}
@container orc (max-width: 390px) or (609px <= width <= 705px) {
  .line { grid-template-columns: minmax(0, 1fr); }
}
@container orc (max-width: 608px) {
  .setup { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto; height: auto; }
  .setup__header { position: sticky; top: 0; z-index: 1; }
  .setup__main, .setup__side { padding: var(--space-3); }
}
</style>
