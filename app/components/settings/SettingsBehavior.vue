<script setup lang="ts">
import type { AuthStatus } from '~/types/ipc'
import { AGENTS, cliOf, isProvider, type AgentId, type PermissionMode } from '~/types/chat'
import { call } from '~/composables/useBackend'
import { useWorkspace, type SendKey, type ToolCalls } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useProviders } from '~/stores/providers'
import { useModels } from '~/stores/models'
import { isEnvPath } from '~/utils/envPath'
import { THRESHOLDS, type IdleCompaction } from '~/utils/idleCompaction'
import { formatTokens } from '~/agents/context'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import ApprovalRules from './ApprovalRules.vue'

/**
 * Settings > Chats: what new chats start with (agent, its model and effort, permissions), how the composer sends, what happens to
 * messages written mid-run, what a chat shows, and what Mango does with a large chat after a long break.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const providers = useProviders()
const models = useModels()
const mod = modLabel()

/* ---------- new chats ---------- */

const agents = computed(() => providers.offered(null, threads.defaultAgent))

/** The default agent's model and effort, kept per agent. The lists are this computer's: environments choose on their own page. */
const own = computed(() => ws.chatDefaults[threads.defaultAgent] ?? {})
/** No model of its own: the agent's first, which is "Default" for a CLI. */
const model = computed(() => own.value.model ?? models.list(threads.defaultAgent, null)[0]?.id ?? 'default')

function pick(agent: AgentId, id: string) {
  const kept = ws.chatDefaults[agent]
  if (agent !== threads.defaultAgent) {
    threads.defaultAgent = agent
    threads.persistLayout()
  }
  const next = id === 'default' ? '' : id
  // An effort belongs to a model: another model starts from its own level.
  if (next !== (kept?.model ?? '')) ws.setChatDefaults(agent, next, '')
}
const setEffort = (effort: string | null) => ws.setChatDefaults(threads.defaultAgent, own.value.model ?? '', effort ?? '')

/** The list as a project's CLI has it, and what "Default" runs where no project says otherwise. */
async function refreshModels(agent: AgentId = threads.defaultAgent, opened = false) {
  const at = ws.activeProjectPath
  if (at && !isEnvPath(at)) await models.refresh(agent, at, opened)
  await models.refreshHere(agent, opened)
}

/** The default agent's sign-in, to say so when it can't answer yet. Asked again when the default changes. */
const auth = ref<AuthStatus | null>(null)
let authSeq = 0
async function checkDefault() {
  const n = ++authSeq
  const id = threads.defaultAgent
  auth.value = null
  const status = await call('agent_auth_status', { agent: id }).catch(() => null)
  if (n === authSeq) auth.value = status
}
onMounted(() => {
  void providers.load()
  void checkDefault()
  void refreshModels()
})
watch(() => threads.defaultAgent, () => {
  void checkDefault()
  void refreshModels()
})

/** A provider is Claude Code: its install is Claude Code's. */
const infoOf = (agent: AgentId) => ws.agents.find(a => a.id === cliOf(agent)) ?? null

/** Why the chosen default can't answer yet (the key of the message), or null. */
const defaultProblem = computed<{ key: 'missing' | 'signedOut' | 'noKey'; name: string } | null>(() => {
  const id = threads.defaultAgent
  const name = AGENTS[id]?.name ?? id
  const info = infoOf(id)
  const status = auth.value
  if (info ? !info.installed : status?.installed === false) return { key: 'missing', name: AGENTS[cliOf(id)].name }
  if (isProvider(id) && !providers.ready(id)) return { key: 'noKey', name }
  if (status && !status.loggedIn) return { key: 'signedOut', name }
  return null
})

/** Least to most independent. */
const modes = computed<Array<{ value: PermissionMode; label: string }>>(() => (['plan', 'ask', 'edits', 'auto'] as const)
  .map(value => ({ value, label: t(`general.modes.${value}.label`) })))
const modeWords = computed(() => modes.value.map(m => m.label).join(' '))

function setMode(mode: PermissionMode) {
  ws.defaultMode = mode
  ws.persist()
}

function openSection(section: 'agents' | 'projects') {
  ws.openSettings(section)
  document.querySelector('.settings__scroll')?.scrollTo({ top: 0 })
}

/* ---------- composer, activity, breaks ---------- */

const sendKeys: Array<{ value: SendKey; label: string }> = [
  { value: 'enter', label: 'Enter' },
  { value: 'mod-enter', label: `${mod} Enter` },
]
const toolCalls = computed<Array<{ value: ToolCalls; label: string }>>(() => [
  { value: 'all', label: t('behavior.toolCalls.all') },
  { value: 'hide-ok', label: t('behavior.toolCalls.hide-ok') },
  { value: 'hide', label: t('behavior.toolCalls.hide') },
  { value: 'zen', label: t('behavior.toolCalls.zen') },
])
const breaks = computed<Array<{ value: IdleCompaction; label: string }>>(() => [
  { value: 'ask', label: t('behavior.breaks.ask') },
  { value: 'auto', label: t('behavior.breaks.auto') },
  { value: 'off', label: t('behavior.breaks.off') },
])
const thresholds = computed(() => THRESHOLDS.map(n => ({ value: String(n), label: t('behavior.breaks.tokens', { n: formatTokens(n) }) })))

function persist<K extends 'sendKey' | 'toolCalls' | 'idleCompaction' | 'idleTokens'>(key: K, value: (typeof ws)[K]) {
  ws[key] = value
  ws.persist()
}
</script>

<template>
  <SettingsSection :title="t('settings.nav.behavior')" :description="t('behavior.description')">
    <SettingsGroup :title="t('behavior.newChats')">
      <SettingsRow :label="t('settings.projects.agentAndModel')" :hint="t('behavior.agent.each')" :keywords="[t('settings.projects.agent'), t('settings.projects.model'), t('settings.projects.effort')].join(' ')">
        <template v-if="defaultProblem" #hint>
          <i18n-t :keypath="`behavior.agent.${defaultProblem.key}`" scope="global" tag="span" class="warn" role="status">
            <template #name>{{ defaultProblem.name }}</template>
            <template #agents><button type="button" class="link" @click="openSection('agents')">{{ t('settings.nav.agents') }}</button></template>
          </i18n-t>
        </template>
        <template #default="{ labelId }">
          <ModelField
            :where="null"
            :agents="agents"
            :agent="threads.defaultAgent"
            :model="model"
            :effort="own.effort"
            :kept="id => ws.chatDefaults[id]?.model"
            :refresh="id => refreshModels(id, true)"
            :labelledby="labelId"
            @pick="pick"
            @effort="setEffort"
          />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('behavior.permissions.label')" :hint="t(`general.modes.${ws.defaultMode}.hint`)" :keywords="modeWords">
        <template #default="{ labelId }">
          <UiSelect :model-value="ws.defaultMode" :options="modes" :labelledby="labelId" :label="t('behavior.permissions.label')" @update:model-value="setMode" />
        </template>
      </SettingsRow>
      <template #note>
        <i18n-t keypath="behavior.permissions.note" scope="global">
          <template #projects><button type="button" class="link" @click="openSection('projects')">{{ t('settings.nav.projects') }}</button></template>
        </i18n-t>
      </template>
    </SettingsGroup>

    <ApprovalRules :project="null" />

    <SettingsGroup :title="t('behavior.composer')">
      <SettingsRow :label="t('behavior.sendKey.label')" :hint="t('behavior.sendKey.hint')">
        <template #default="{ labelId }">
          <UiSegmented :model-value="ws.sendKey" :options="sendKeys" :labelledby="labelId" @update:model-value="v => persist('sendKey', v)" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('behavior.activity')">
      <SettingsRow :label="t('behavior.toolCalls.label')" :hint="t('behavior.toolCalls.hint')">
        <template #default="{ labelId }">
          <UiSelect :model-value="ws.toolCalls" :options="toolCalls" :labelledby="labelId" @update:model-value="v => persist('toolCalls', v)" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('behavior.breaks.title')">
      <SettingsRow :label="t('behavior.breaks.label')" :hint="t('behavior.breaks.hint')">
        <template #default="{ labelId }">
          <UiSelect :model-value="ws.idleCompaction" :options="breaks" :labelledby="labelId" @update:model-value="v => persist('idleCompaction', v)" />
        </template>
      </SettingsRow>
      <SettingsRow
        sub
        :disabled="ws.idleCompaction === 'off'"
        :inert="ws.idleCompaction === 'off' || undefined"
        :label="t('behavior.breaks.above')"
        :hint="t('behavior.breaks.aboveHint')"
      >
        <template #default="{ labelId }">
          <UiSelect :model-value="String(ws.idleTokens)" :options="thresholds" :labelledby="labelId" :label="t('behavior.breaks.above')" @update:model-value="v => persist('idleTokens', Number(v))" />
        </template>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.warn { color: var(--ripe-waiting-fg); }
.link { font: inherit; color: var(--fg); border-radius: var(--radius-xs); text-decoration: underline; text-underline-offset: 3px; }
</style>
