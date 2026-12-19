<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import { AGENTS, EFFORT_LABELS, cliOf, isProvider, type AgentId } from '~/types/chat'
import type { MenuItem } from '~/types/ui'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'
import { useWorkspace } from '~/stores/workspace'
import { isEnvPath } from '~/utils/envPath'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * What a persona (or the agent that writes a team) runs on: three picker chips, agent, model and effort,
 * listing what the chat's run menu lists for this project: the CLIs, and the providers that are set up
 * (never in a remote project), each agent's models, and the efforts the model accepts.
 */
const props = defineProps<{ projectPath: string; agent: AgentId; model: string; effort: string | null | undefined; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: { agent: AgentId; model: string; effort: string | null }] }>()

const { t } = useI18n()
const { modelText } = useOrchestratorWords()
const ws = useWorkspace()
const models = useModels()
const providers = useProviders()
onMounted(() => {
  void providers.load()
  void models.refresh(props.agent, props.projectPath)
})

/** The project's agents; the persona's own stays listed, so a provider picked earlier still shows (as a problem). */
const agentIds = computed(() => providers.offered(props.projectPath, props.agent))
function missing(id: AgentId) {
  const info = ws.agents.find(a => a.id === cliOf(id))
  return !!info && !info.installed && !isEnvPath(props.projectPath)
}

const efforts = computed(() => models.efforts(props.agent, props.model, props.projectPath))
const levelName = (level: string) => (EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level)

function pickAgent(id: AgentId) {
  if (id === props.agent) return
  void models.refresh(id, props.projectPath)
  emit('change', { agent: id, model: models.list(id, props.projectPath)[0]?.id ?? AGENTS[id].models[0]!.id, effort: null })
}
function pickModel(id: string) {
  const keep = props.effort && models.efforts(props.agent, id, props.projectPath).includes(props.effort) ? props.effort : null
  emit('change', { agent: props.agent, model: id, effort: keep })
}

const agentItems = computed<MenuItem[]>(() => agentIds.value.map(id => ({
  label: AGENTS[id].name,
  aside: isProvider(id) ? AGENTS.claude.name : undefined,
  hint: missing(id) ? t('orchestrator.picker.notInstalled') : undefined,
  check: 'radio',
  checked: id === props.agent,
  onSelect: () => pickAgent(id),
})))
const modelItems = computed<MenuItem[]>(() => models.list(props.agent, props.projectPath).map(m => ({
  label: modelText(props.agent, m.id, props.projectPath),
  hint: m.hint ?? (m.id === 'default' ? t('chat.run.agentsChoice', { agent: AGENTS[props.agent].name }) : undefined),
  check: 'radio',
  checked: m.id === props.model,
  onSelect: () => pickModel(m.id),
})))
const effortItems = computed<MenuItem[]>(() => [
  { label: t('chat.effort.default'), hint: t('chat.effort.configured', { agent: AGENTS[props.agent].name }), check: 'radio', checked: !props.effort, onSelect: () => emit('change', { agent: props.agent, model: props.model, effort: null }) },
  ...efforts.value.map((level): MenuItem => ({ label: levelName(level), check: 'radio', checked: props.effort === level, onSelect: () => emit('change', { agent: props.agent, model: props.model, effort: level }) })),
])
</script>

<template>
  <div class="picks">
    <UiMenu :items="agentItems" :width="240" :max-width="360" :label="t('orchestrator.picker.agent')">
      <template #default="{ toggle, open }">
        <button type="button" class="picks__chip" :class="{ 'is-open': open }" :disabled="disabled" aria-haspopup="menu" :aria-expanded="open" :title="t('orchestrator.picker.agent')" @click="toggle">
          <UiAgentIcon :agent="agent" class="picks__agent" />
          <span class="picks__text">{{ AGENTS[agent].name }}</span>
          <ChevronDown class="picks__caret" aria-hidden="true" />
        </button>
      </template>
    </UiMenu>
    <UiMenu :items="modelItems" :width="260" :max-width="420" :max-height="360" :search="modelItems.length > 8" :label="t('orchestrator.picker.model')">
      <template #default="{ toggle, open }">
        <button type="button" class="picks__chip" :class="{ 'is-open': open }" :disabled="disabled" aria-haspopup="menu" :aria-expanded="open" :title="t('orchestrator.picker.model')" @click="toggle">
          <span class="picks__text">{{ model === 'default' ? t('orchestrator.picker.defaultModel') : modelText(agent, model, projectPath) }}</span>
          <ChevronDown class="picks__caret" aria-hidden="true" />
        </button>
      </template>
    </UiMenu>
    <UiMenu v-if="efforts.length" :items="effortItems" :width="220" :max-width="340" :label="t('orchestrator.picker.effort')">
      <template #default="{ toggle, open }">
        <button type="button" class="picks__chip" :class="{ 'is-open': open }" :disabled="disabled" aria-haspopup="menu" :aria-expanded="open" :title="t('orchestrator.picker.effort')" @click="toggle">
          <span class="picks__text">{{ effort ? t('orchestrator.picker.effortLevel', { level: levelName(effort) }) : t('orchestrator.picker.defaultEffort') }}</span>
          <ChevronDown class="picks__caret" aria-hidden="true" />
        </button>
      </template>
    </UiMenu>
  </div>
</template>

<style scoped>
.picks { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); min-width: 0; }
/* The composer's picker chips, on an outline so they read as fields in a form. */
.picks__chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 220px;
  height: 28px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line);
  font-size: var(--text-sm);
  font-weight: 540;
  color: var(--fg-muted);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.picks__chip:hover:not(:disabled), .picks__chip.is-open { background: var(--bg-hover); color: var(--fg); box-shadow: inset 0 0 0 1px var(--line-strong); }
.picks__chip:disabled { opacity: 0.55; cursor: default; }
.picks__chip:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.picks__agent { width: 13px; height: 13px; flex: none; }
.picks__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.picks__caret { width: 12px; height: 12px; flex: none; color: var(--fg-subtle); }
</style>
