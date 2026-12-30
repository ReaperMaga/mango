<script setup lang="ts">
import { AGENTS, type AgentId } from '~/types/chat'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'
import { envPath, placeKey } from '~/utils/envPath'
import { resolveChatDefaults, type ChatDefaultsPrefs } from '~/utils/chatDefaults'
import { effortName } from '~/utils/effort'
import EnvFact from './EnvFact.vue'

/**
 * What new chats in one environment start with, instead of this computer's defaults in Settings > Chats: the last
 * row among its agents. The models (and the effort levels each takes) are the ones the agent's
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
const resolve = (environment: ChatDefaultsPrefs) => resolveChatDefaults({
  environment,
  defaultAgent: threads.defaultAgent,
  own: ws.chatDefaults,
  remote: true,
  models: agent => models.list(agent, place.value),
})
const agent = computed<AgentId>(() => resolve({ ...prefs.value, agent: ownAgent.value }).agent)
const agents = computed(() => providers.offered(place.value, ownAgent.value))

/** The environment's own model; without one the agent's own choice there, not this computer's default for it. */
const model = computed(() => prefs.value.model || models.list(agent.value, place.value)[0]?.id || AGENTS[agent.value].models[0]!.id)
/** Nothing of its own: new chats there start as this computer's do. */
const follow = computed(() => {
  const d = resolve({})
  return {
    on: !ownAgent.value && !prefs.value.model && !prefs.value.effort,
    now: [AGENTS[d.agent].name, models.name(d.agent, d.model, place.value), d.effort && effortName(d.effort)].filter(Boolean).join(' · '),
  }
})
function pick(id: AgentId, m: string) {
  // An effort belongs to one model: another starts from its own.
  ws.setEnvPref(key.value, { agent: id, model: m === 'default' ? null : m, effort: null })
}
const setEffort = (effort: string | null) => ws.setEnvPref(key.value, { agent: agent.value, model: model.value === 'default' ? null : model.value, effort })

/** The models and their effort levels come from the CLI inside the environment. */
function refresh(id: AgentId = agent.value, opened = false) {
  return props.running ? models.refresh(id, place.value, opened) : undefined
}
onMounted(() => {
  void providers.load()
  void refresh()
})
watch(agent, () => void refresh())
watch(() => props.running, (running) => { if (running) void refresh() })
</script>

<template>
  <EnvFact :label="t('envs.kit.startWith')">
    <span />
    <template #end>
      <ModelField
        class="sd"
        :where="place"
        :agents="agents"
        :agent="agent"
        :model="model"
        :effort="prefs.effort"
        :follow="follow"
        :refresh="id => refresh(id, true)"
        :label="t('envs.kit.startWith')"
        @pick="pick"
        @effort="setEffort"
        @follow="ws.setEnvPref(key, { agent: null, model: null, effort: null })"
      />
    </template>
  </EnvFact>
</template>

<style scoped>
/* What the row's name leaves in the smallest window. */
.sd { width: 392px; }
</style>
