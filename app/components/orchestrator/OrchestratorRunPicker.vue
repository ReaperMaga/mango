<script setup lang="ts">
import { AGENTS, EFFORT_LABELS, cliOf, isProvider, type AgentId } from '~/types/chat'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'
import { useWorkspace } from '~/stores/workspace'
import { isEnvPath } from '~/utils/envPath'
import { listedModels, manyModels } from '~/utils/modelGroups'
import { useOrchestratorWords } from '~/composables/orchestratorWords'

/**
 * What a member of the team (or the agent that suggests one) runs on: agent, model and effort, listing what the chat's
 * run menu lists for this project: the CLIs, and the providers that are set up, each agent's models, and the efforts
 * the model accepts. `columns`: side by side where there is room.
 */
const props = defineProps<{ projectPath: string; agent: AgentId; model: string; effort: string | null | undefined; disabled?: boolean; columns?: boolean }>()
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

/** The project's agents; the member's own stays listed, so a provider picked earlier still shows (as a problem). */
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
  value, label: AGENTS[value].name, aside: isProvider(value) ? AGENTS.claude.name : undefined,
  hint: missing(value) ? t('orchestrator.picker.notInstalled') : undefined,
})))
const modelItems = computed(() => listedModels(props.agent, models.list(props.agent, props.projectPath)).map(({ model: m, name, provider, head }) => ({
  value: m.id,
  label: m.id === 'default' ? t('orchestrator.picker.defaultModel') : provider ? name : modelText(props.agent, m.id, props.projectPath),
  group: head,
  find: provider && `${m.id} ${provider}`,
  hint: m.hint ?? (m.id === 'default' ? t('chat.run.agentsChoice', { agent: AGENTS[props.agent].name }) : undefined),
})))
const effortItems = computed(() => [
  { value: '', label: t('orchestrator.picker.defaultEffort'), hint: t('chat.effort.configured', { agent: AGENTS[props.agent].name }) },
  ...efforts.value.map(value => ({ value, label: levelName(value) })),
])
</script>

<template>
  <div class="picks" :class="{ 'is-columns': columns }">
    <UiField :label="t('orchestrator.picker.agent')">
      <UiSelect :label="t('orchestrator.picker.agent')" :model-value="agent" :options="agentItems" :disabled="disabled" @update:model-value="pickAgent"><template #lead><UiAgentIcon :agent="agent" /></template></UiSelect>
    </UiField>
    <UiField :label="t('orchestrator.picker.model')">
      <UiSelect :label="t('orchestrator.picker.model')" :model-value="model" :options="modelItems" :text="modelText(agent, model, projectPath)" :search="manyModels(modelItems.length) && t('chat.run.search')" :disabled="disabled" @update:model-value="pickModel" />
    </UiField>
    <UiField v-if="efforts.length" :label="t('orchestrator.picker.effort')">
      <UiSelect :label="t('orchestrator.picker.effort')" :model-value="effort ?? ''" :options="effortItems" :placeholder="effort ? levelName(effort) : undefined" :disabled="disabled" @update:model-value="value => emit('change', { agent, model, effort: value || null })" />
    </UiField>
  </div>
</template>

<style scoped>
.picks { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.picks.is-columns { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 16px; }
</style>
