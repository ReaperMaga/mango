<script setup lang="ts">
import { AGENTS, EFFORT_LABELS, type AgentId } from '~/types/chat'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'
import { envPath, placeKey } from '~/utils/envPath'
import { resolveChatDefaults } from '~/utils/chatDefaults'
import { manyModels } from '~/utils/modelGroups'
import EnvFact from './EnvFact.vue'

/**
 * What new chats in one environment start with, instead of this computer's defaults in Settings > Chats: the last
 * rows among its agents. The models (and the effort levels each takes) are the ones the agent's
 * CLI inside the environment reports, read when the page opens and when the agent changes.
 */
const props = defineProps<{ hostId: string; instance: string; running: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const models = useModels()
const providers = useProviders()

/** Where its agents run: the environment itself, whatever project a chat is in. */
const place = computed(() => envPath({ hostId: props.hostId, instance: props.instance, dir: '/' }))
const key = computed(() => placeKey(place.value))
const prefs = computed(() => ws.envPrefs[key.value] ?? {})
/** A provider runs in an environment only when it is allowed there ("Use in remote environments"); one that is not is no choice here. */
const ownAgent = computed(() => (prefs.value.agent && providers.canRunIn(prefs.value.agent, place.value) ? prefs.value.agent : undefined))

/** What a new chat here starts with now: the environment's choices, else the local defaults. */
const now = computed(() => resolveChatDefaults({
  environment: { ...prefs.value, agent: ownAgent.value },
  defaultAgent: threads.defaultAgent,
  own: ws.chatDefaults,
  remote: true,
  models: agent => models.list(agent, place.value),
}))
const agent = computed<AgentId>(() => now.value.agent)

/** Agent and model are one choice: a model belongs to its agent. The first leaves both to this computer's defaults. */
const START = ''
const startOptions = computed(() => [
  { value: START, label: t('envs.kit.asHere', { agent: AGENTS[threads.defaultAgent].name }) },
  ...providers.offered(place.value).flatMap((id, i) => [
    { value: `${id}|`, label: t('envs.kit.itsDefault', { agent: AGENTS[id].name }), group: AGENTS[id].name, divider: i === 0 },
    ...models.list(id, place.value).filter(m => m.id !== 'default').map(m => ({ value: `${id}|${m.id}`, label: `${AGENTS[id].name}, ${m.label}` })),
  ]),
])
const start = computed(() => (ownAgent.value || prefs.value.model ? `${agent.value}|${prefs.value.model ?? ''}` : START))
function setStart(v: string) {
  const [id, model] = v.split('|')
  // An effort belongs to one model: another starts from its own.
  ws.setEnvPref(key.value, { agent: (id || null) as AgentId | null, model: model || null, effort: null })
}
/** The model the effort levels come from: the environment's own, else the agent's first. */
const model = computed(() => prefs.value.model || models.list(agent.value, place.value)[0]?.id || AGENTS[agent.value].models[0]!.id)
const effortLabel = (level: string) => (EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level)
const efforts = computed(() => models.efforts(agent.value, model.value, place.value))
const effortOptions = computed(() => [
  { value: '', label: t('settings.projects.default') },
  ...efforts.value.map(level => ({ value: level, label: effortLabel(level) })),
])

function setEffort(v: string) {
  ws.setEnvPref(key.value, { agent: ownAgent.value ?? agent.value, model: prefs.value.model ?? model.value, effort: v || null })
}

/** The models and their effort levels come from the CLI inside the environment. */
function refresh(force = false) {
  if (!props.running) return
  void models.refresh(agent.value, place.value, force)
}
onMounted(() => {
  void providers.load()
  refresh()
})
watch(agent, () => refresh())
watch(() => props.running, (running) => { if (running) refresh() })
</script>

<template>
  <EnvFact :label="t('envs.kit.startWith')">
    <span />
    <template #end>
      <UiSelect class="ecd" :model-value="start" :options="startOptions" :search="manyModels(startOptions.length) && t('chat.run.search')" :label="t('envs.kit.startWith')" placement="bottom-end" @update:model-value="setStart" />
    </template>
  </EnvFact>
  <EnvFact v-if="ownAgent && efforts.length" :label="t('envs.kit.withEffort')">
    <span />
    <template #end>
      <UiSelect class="ecd" :model-value="prefs.effort ?? ''" :options="effortOptions" :label="t('settings.projects.effort')" placement="bottom-end" @update:model-value="setEffort" />
    </template>
  </EnvFact>
</template>

<style scoped>
.ecd { width: 264px; }
</style>
