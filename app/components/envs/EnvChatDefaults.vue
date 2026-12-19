<script setup lang="ts">
import { AGENTS, EFFORT_LABELS, type AgentId } from '~/types/chat'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useModels } from '~/stores/models'
import { useProviders } from '~/stores/providers'
import { envPath, placeKey } from '~/utils/envPath'
import { resolveChatDefaults } from '~/utils/chatDefaults'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsRow from '~/components/settings/SettingsRow.vue'
import SettingsSegmented from '~/components/settings/SettingsSegmented.vue'
import SettingsSelect from '~/components/settings/SettingsSelect.vue'

/**
 * Settings > Environments: what new chats in one environment start with, instead of this computer's
 * defaults in Settings > Chats. The models (and the effort levels each takes) are the ones the agent's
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
  models: agent => models.list(agent, place.value),
}))
const agent = computed<AgentId>(() => now.value.agent)

const agentOptions = computed(() => [
  { value: 'default', label: t('settings.projects.default') },
  ...providers.offered(place.value).map(id => ({ value: id, label: AGENTS[id].name })),
])
const modelOptions = computed(() => [
  { value: '', label: t('settings.projects.default') },
  ...models.list(agent.value, place.value).filter(m => m.id !== 'default').map(m => ({ value: m.id, label: m.label })),
])
/** The model the effort levels come from: the environment's own, else the agent's first. */
const model = computed(() => prefs.value.model || models.list(agent.value, place.value)[0]?.id || AGENTS[agent.value].models[0]!.id)
const effortLabel = (level: string) => (EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level)
const efforts = computed(() => models.efforts(agent.value, model.value, place.value))
const effortOptions = computed(() => [
  { value: '', label: t('settings.projects.default') },
  ...efforts.value.map(level => ({ value: level, label: effortLabel(level) })),
])

function setAgent(v: string) {
  // A model and an effort belong to one agent: a different agent starts from its own.
  ws.setEnvPref(key.value, { agent: v === 'default' ? null : v as AgentId, model: null, effort: null })
}
function setModel(v: string) {
  // Pin the agent with the model, so the model stays theirs if the local default agent changes.
  ws.setEnvPref(key.value, { agent: ownAgent.value ?? agent.value, model: v || null, effort: null })
}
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
  <SettingsGroup :title="t('envs.instance.defaults.title')">
    <SettingsRow :label="t('settings.projects.agent')">
      <template #default="{ labelId }">
        <SettingsSegmented v-if="agentOptions.length <= 3" :model-value="ownAgent ?? 'default'" :options="agentOptions" :labelledby="labelId" @update:model-value="setAgent" />
        <SettingsSelect v-else :model-value="ownAgent ?? 'default'" :options="agentOptions" :labelledby="labelId" :label="t('settings.projects.agent')" @update:model-value="setAgent" />
      </template>
    </SettingsRow>
    <SettingsRow :label="t('settings.projects.model')">
      <template #default="{ labelId }">
        <SettingsSelect :model-value="prefs.model ?? ''" :options="modelOptions" :labelledby="labelId" :label="t('settings.projects.model')" @update:model-value="setModel" />
      </template>
    </SettingsRow>
    <SettingsRow :label="t('settings.projects.effort')" :hint="efforts.length ? undefined : (running ? t('envs.instance.defaults.effortHint') : t('envs.instance.defaults.readStart'))" :disabled="!efforts.length">
      <template #default="{ labelId }">
        <SettingsSelect :model-value="prefs.effort ?? ''" :options="effortOptions" :labelledby="labelId" :label="t('settings.projects.effort')" @update:model-value="setEffort" />
      </template>
    </SettingsRow>
    <template #note>
      <i18n-t keypath="envs.instance.defaults.note" scope="global">
        <template #chats><button type="button" class="ecd__link" @click="ws.openSettings('behavior')">{{ t('settings.nav.behavior') }}</button></template>
      </i18n-t>
    </template>
  </SettingsGroup>
</template>

<style scoped>
.ecd__link { padding: 0; border: 0; background: none; color: var(--accent-ink); font: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.ecd__link:hover { text-decoration-thickness: 2px; }
</style>
