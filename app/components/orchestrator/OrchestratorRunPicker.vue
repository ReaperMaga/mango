<script setup lang="ts">
import { AGENTS, EFFORT_LABELS, cliOf, isProvider, type AgentId } from '~/types/chat'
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

const agentItems = computed(() => agentIds.value.map(value => ({
  value, label: AGENTS[value].name,
  aside: isProvider(value) ? AGENTS.claude.name : undefined,
  hint: missing(value) ? t('orchestrator.picker.notInstalled') : undefined,
})))
const modelItems = computed(() => models.list(props.agent, props.projectPath).map(m => ({
  value: m.id,
  label: m.id === 'default' ? t('orchestrator.picker.defaultModel') : modelText(props.agent, m.id, props.projectPath),
  hint: m.hint ?? (m.id === 'default' ? t('chat.run.agentsChoice', { agent: AGENTS[props.agent].name }) : undefined),
})))
const effortItems = computed(() => [
  { value: '', label: t('orchestrator.picker.defaultEffort'), hint: t('chat.effort.configured', { agent: AGENTS[props.agent].name }) },
  ...efforts.value.map(value => ({ value, label: levelName(value) })),
])
</script>

<template>
  <div class="picks">
    <OrchestratorSelect size="chip" :label="t('orchestrator.picker.agent')" :model-value="agent" :options="agentItems"
      :disabled="disabled" @update:model-value="pickAgent">
      <UiAgentIcon :agent="agent" class="picks__agent" />
    </OrchestratorSelect>
    <OrchestratorSelect size="chip" :label="t('orchestrator.picker.model')" :model-value="model" :options="modelItems"
      :placeholder="modelText(agent, model, projectPath)" :disabled="disabled" @update:model-value="pickModel" />
    <OrchestratorSelect v-if="efforts.length" size="chip" :label="t('orchestrator.picker.effort')" :model-value="effort ?? ''"
      :options="effortItems" :placeholder="effort ? levelName(effort) : undefined" :disabled="disabled"
      @update:model-value="value => emit('change', { agent, model, effort: value || null })" />
  </div>
</template>

<style scoped>
.picks { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); min-width: 0; }
.picks__agent { width: 13px; height: 13px; flex: none; }
</style>
