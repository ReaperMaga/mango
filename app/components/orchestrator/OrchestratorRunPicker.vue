<script setup lang="ts">
import { AGENTS, type AgentId } from '~/types/chat'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'

/**
 * What a member of the team (or the agent that suggests one) runs on: agent, model and effort in one field, offering what
 * the chat's model picker offers for this project.
 */
const props = defineProps<{ projectPath: string; agent: AgentId; model: string; effort: string | null | undefined; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: { agent: AgentId; model: string; effort: string | null }]; leave: [] }>()

const { t } = useI18n()
const models = useModels()
const providers = useProviders()
onMounted(() => {
  void providers.load()
  void models.refresh(props.agent, props.projectPath)
})

/** The project's agents; the member's own stays listed, so a provider picked earlier still shows (as a problem). */
const agents = computed(() => providers.offered(props.projectPath, props.agent))
function pick(agent: AgentId, model: string) {
  const keep = agent === props.agent && props.effort && models.efforts(agent, model, props.projectPath).includes(props.effort) ? props.effort : null
  emit('change', { agent, model, effort: keep })
}
const label = computed(() => t('settings.projects.agentAndModel'))
</script>

<template>
  <UiField :label="label">
    <ModelField
      class="rp"
      :where="projectPath"
      :agents="agents"
      :agent="agent"
      :model="model"
      :effort="effort"
      :disabled="disabled"
      :label="label"
      @pick="pick"
      @effort="e => emit('change', { agent, model, effort: e })"
      @leave="emit('leave')"
    />
  </UiField>
</template>

<style scoped>
.rp { width: 100%; }
</style>
