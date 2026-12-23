<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import type { Orchestration } from '~/types/orchestration'
import type { MenuItem } from '~/types/ui'
import { AGENTS, type Attachment, type PermissionMode } from '~/types/chat'
import { useOrchestrator } from '~/stores/orchestrator'
import { useGit } from '~/stores/git'
import { useAgentCalls } from '~/stores/agentCalls'
import { useWorkspace } from '~/stores/workspace'
import { openOrchestrator, useOrchestratorWords } from '~/composables/orchestratorWords'
import { isMod, modLabel } from '~/composables/useShortcuts'
import { baseName } from '~/utils/paths'
import { enforcesReadOnly } from '~/utils/runCapabilities'

/** A run before it starts: the goal, the team as the graph every phase will follow, and how it goes about it. */
const props = defineProps<{ run: Orchestration }>()
const emit = defineEmits<{ history: [] }>()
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
const goal = computed({ get: () => props.run.goal, set: value => { orch.update(props.run.id, { goal: value }) } })
const attachments = computed<Attachment[]>({
  get: () => props.run.goalAttachments ?? [],
  set: goalAttachments => { orch.update(props.run.id, { goalAttachments }) },
})

/* ---------- what stops a start ---------- */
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
const stops = computed(() => [
  ...(orch.startErrors[props.run.id] ? [{ key: 'start', text: orch.startErrors[props.run.id]!, go: undefined }] : []),
  ...(codex.value ? [{ key: 'codex', text: t(codex.value), go: () => reveal(props.run.personas.find(p => p.role === 'lead')?.id) }] : []),
  ...unavailable.value.map(agent => ({ key: agent as string, text: t('setupUI.signIn', { agent: AGENTS[agent].name }), go: () => ws.openSettings('agents') })),
  ...listed.value.map(p => ({ key: p.code + p.persona, text: p.text, go: () => reveal(p.persona) })),
])
function reveal(persona?: string) {
  const el = persona ? team.value?.querySelector<HTMLElement>(`[data-persona-row="${CSS.escape(persona)}"]`) ?? team.value : settings.value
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

/* ---------- menus ---------- */
const projects = computed<MenuItem[]>(() => ws.openProjects.map(p => ({ label: baseName(p.path), hint: p.path, check: 'radio', checked: p.path === props.run.projectPath, onSelect: () => { if (p.path !== props.run.projectPath) openOrchestrator(p.path, { enable: true }) } })))
const auto = ref(false)
const modes = computed<MenuItem[]>(() => (['plan', 'ask', 'edits', 'auto'] as const).map(value => ({
  label: t(`general.modes.${value}.label`), hint: t(`chat.run.modes.${value}`), check: 'radio', checked: props.run.settings.mode === value, onSelect: () => mode(value),
})))
function mode(value: PermissionMode) {
  if (value === 'auto' && props.run.settings.mode !== 'auto') auto.value = true
  else orch.update(props.run.id, { settings: { mode: value } })
}
const naming = ref(false)
const name = ref('')
function rename() { orch.update(props.run.id, { title: name.value.trim() }); naming.value = false }
const earlier = computed(() => orch.archivedFor(props.run.projectPath).length)
const menu = computed<MenuItem[]>(() => [
  { label: t('teamUI.set.name'), aside: props.run.title || undefined, onSelect: () => { name.value = props.run.title; naming.value = true } },
  { label: t('teamUI.set.import'), hint: t('teamUI.set.importHint'), onSelect: () => ws.openTool('links') },
  { label: t('teamUI.menu.earlier'), aside: earlier.value ? String(earlier.value) : undefined, disabled: !earlier.value, divider: true, onSelect: () => emit('history') },
])
</script>

<template>
  <div class="su" @keydown="key">
    <div class="m-col su__c" :inert="starting">
      <div class="su__h">
        <h1 class="m-h1"><i18n-t keypath="teamUI.set.ask" scope="global"><template #project><UiMenu class="su__p" :items="projects" :width="304" :label="t('setupUI.target')"><template #default="{ toggle, open }"><button type="button" aria-haspopup="menu" :aria-expanded="open" :title="run.projectPath" @click="toggle">{{ baseName(run.projectPath) }}<ChevronDown aria-hidden="true" /></button></template></UiMenu></template></i18n-t></h1>
        <OrchestratorMore :items="menu" :label="t('teamUI.more')" />
      </div>
      <OrchestratorComposer :id="id + 'g'" ref="goalInput" v-model="goal" v-model:attachments="attachments" v-model:busy="busy" tall :run="run" :label="t('orchestrator.setup.goal')" :maxlength="20000"
        :validation="attempted && !goal.trim() ? t('orchestrator.problems.no-goal') : undefined" :placeholder="t('teamUI.set.goal')" @submit="start">
        <template v-if="run.source" #files><OrchestratorSource :key="run.source.id" class="su__src" :source="run.source" removable @remove="orch.update(run.id, { source: null })" /></template>
        <template #left>
          <OrchestratorWorkflow :run="run" />
          <UiMenu v-if="!run.workflow?.readOnly" :items="modes" :width="304" :label="t('orchestrator.setup.mode')"><template #default="{ toggle, open }"><UiButton variant="ghost" size="sm" :title="t('orchestrator.setup.mode')" aria-haspopup="menu" :aria-expanded="open" @click="toggle">{{ t(`general.modes.${run.settings.mode}.label`) }}<ChevronDown class="btn__chev" aria-hidden="true" /></UiButton></template></UiMenu>
        </template>
        <template #send><UiButton class="su__go" variant="primary" size="sm" :loading="starting" :disabled="blocked" :title="`${t(run.settings.planFirst ? 'setupUI.create' : 'setupUI.start')} (${modLabel()}+Enter)`" @click="start">{{ t('orchestrator.setup.start') }}</UiButton></template>
      </OrchestratorComposer>
      <details v-if="run.chatContext" class="su__n">
        <summary>{{ t('agents.orch.context') }}</summary>
        <p class="selectable su__context">{{ run.chatContext }}</p>
      </details>
      <p v-if="run.source?.branch && run.source.branch !== branch" class="su__n is-wait">{{ t('setupUI.mismatch', { from: run.source.branch, to: branch || '—' }) }}</p>
      <div v-if="stops.length" class="su__stops" role="alert">
        <component :is="s.go ? 'button' : 'p'" v-for="s in stops" :key="s.key" :type="s.go ? 'button' : undefined" class="su__n is-fail" @click="s.go?.()">{{ s.text }}</component>
      </div>
      <h2 class="m-h2">{{ t('teamUI.set.each') }}</h2>
      <div ref="team" class="su__t" tabindex="-1"><OrchestratorTeam :run="run" :problems="problems" :attaching="busy" @generate="generating = true" /></div>
      <h2 class="m-h2">{{ t('teamUI.set.how') }}</h2>
      <div ref="settings" class="su__t" tabindex="-1"><OrchestratorSettings :run="run" /></div>
    </div>
    <OrchestratorGenerateDialog :open="generating" :run="run" @close="generating = false" />
    <UiDialog :open="naming" :title="t('teamUI.set.name').replace('…', '')" :width="440" @close="naming = false">
      <form :id="id + 'f'" @submit.prevent="rename"><UiField :label="t('setupUI.name')" :for="id + 'n'"><UiInput :id="id + 'n'" v-model="name" maxlength="200" autocomplete="off" :placeholder="t('orchestrator.untitled')" /></UiField></form>
      <template #footer><UiButton variant="ghost" @click="naming = false">{{ t('common.actions.cancel') }}</UiButton><UiButton variant="primary" type="submit" :form="id + 'f'">{{ t('runUI.save') }}</UiButton></template>
    </UiDialog>
    <UiDialog :open="auto" :title="t('general.modes.auto.label')" @close="auto = false">
      <p>{{ t('setupUI.auto') }}</p>
      <template #footer><UiButton variant="ghost" @click="auto = false">{{ t('common.actions.cancel') }}</UiButton><UiButton variant="primary" @click="orch.update(run.id, { settings: { mode: 'auto' } }); auto = false">{{ t('orchestrator.where.check.toAuto') }}</UiButton></template>
    </UiDialog>
  </div>
</template>

<style scoped>
.su__context { white-space: pre-wrap; overflow-wrap: anywhere; }
.su { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable both-edges; }
.su__c { padding: max(32px, 7vh) 0 48px; }
.su__h { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; padding: 0 10px 0 24px; }
.su__p { display: inline-block; }
.su__p button { display: inline-flex; align-items: center; gap: 4px; }
.su__p button:hover { text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 4px; }
.su__p svg { width: 16px; height: 16px; color: var(--fg-subtle); }
.su__src { padding: 8px 11px 0 23px; }
.su__go { margin-left: 6px; }
.su__n { display: block; margin: 0; padding: 4px 24px; text-align: left; overflow-wrap: anywhere; }
button.su__n:hover { text-decoration: underline; text-underline-offset: 3px; }
.su__stops { margin-top: 8px; }
.su__t { outline: 0; }
</style>
