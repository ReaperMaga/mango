<script setup lang="ts">
import type { AuthStatus } from '~/types/ipc'
import { AGENTS, cliOf, isProvider, type AgentId, type PermissionMode } from '~/types/chat'
import { call } from '~/composables/useBackend'
import { FOLLOW_UPS, otherFollowUp, useWorkspace, type FollowUp, type SendKey, type ToolCalls } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useProviders } from '~/stores/providers'
import { THRESHOLDS, type IdleCompaction } from '~/utils/idleCompaction'
import { formatTokens } from '~/agents/context'
import AgentIcon from '~/components/ui/AgentIcon.vue'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSegmented from './SettingsSegmented.vue'
import SettingsSelect from './SettingsSelect.vue'
import ApprovalRules from './ApprovalRules.vue'

/**
 * Settings > Chats: what new chats start with (agent, permissions), how the composer sends, what happens to
 * messages written mid-run, what a chat shows, and what Mango does with a large chat after a long break.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const providers = useProviders()
const mod = modLabel()

/* ---------- new chats ---------- */

const agentOptions = computed(() => providers.offered(null, threads.defaultAgent)
  .map(id => ({ value: id, label: AGENTS[id].name, icon: () => h(AgentIcon, { agent: id }) })))

function setDefault(agent: AgentId) {
  threads.defaultAgent = agent
  threads.persistLayout()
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
})
watch(() => threads.defaultAgent, () => void checkDefault())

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
  { value: 'mod-enter', label: `${mod} + Enter` },
]
const followUps = computed<Array<{ value: FollowUp; label: string }>>(() => FOLLOW_UPS.map(f => ({ value: f, label: t(`behavior.followUp.${f}`) })))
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
const opposite = computed(() => (ws.sendKey === 'enter' ? `${mod} + Enter` : `${mod} + Shift + Enter`))

function persist<K extends 'sendKey' | 'followUp' | 'toolCalls' | 'idleCompaction' | 'idleTokens'>(key: K, value: (typeof ws)[K]) {
  ws[key] = value
  ws.persist()
}
</script>

<template>
  <SettingsSection :title="t('settings.nav.behavior')" :description="t('behavior.description')">
    <SettingsGroup :title="t('behavior.newChats')">
      <SettingsRow v-if="agentOptions.length > 1" :label="t('behavior.agent.label')" :hint="t('behavior.agent.hint')">
        <template v-if="defaultProblem" #hint>
          <i18n-t :keypath="`behavior.agent.${defaultProblem.key}`" scope="global" tag="span" class="warn" role="status">
            <template #name>{{ defaultProblem.name }}</template>
            <template #agents><button type="button" class="link" @click="openSection('agents')">{{ t('settings.nav.agents') }}</button></template>
          </i18n-t>
        </template>
        <template #default="{ labelId }">
          <SettingsSegmented
            v-if="agentOptions.length <= 3"
            :model-value="threads.defaultAgent"
            :options="agentOptions"
            :labelledby="labelId"
            @update:model-value="setDefault"
          />
          <SettingsSelect
            v-else
            :model-value="threads.defaultAgent"
            :options="agentOptions"
            :labelledby="labelId"
            :label="t('behavior.agent.label')"
            @update:model-value="setDefault"
          />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('behavior.permissions.label')" :hint="t(`general.modes.${ws.defaultMode}.hint`)" :keywords="modeWords">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="ws.defaultMode" :options="modes" :labelledby="labelId" :label="t('behavior.permissions.label')" @update:model-value="setMode" />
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
          <SettingsSegmented :model-value="ws.sendKey" :options="sendKeys" :labelledby="labelId" @update:model-value="v => persist('sendKey', v)" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('behavior.followUp.label')" :hint="t('behavior.followUp.hint', { shortcut: opposite, other: t(`behavior.followUp.${otherFollowUp(ws.followUp)}`) })">
        <template #default="{ labelId }">
          <SettingsSegmented :model-value="ws.followUp" :options="followUps" :labelledby="labelId" @update:model-value="v => persist('followUp', v)" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('behavior.activity')">
      <SettingsRow :label="t('behavior.toolCalls.label')" :hint="t('behavior.toolCalls.hint')">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="ws.toolCalls" :options="toolCalls" :labelledby="labelId" @update:model-value="v => persist('toolCalls', v)" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('behavior.breaks.title')">
      <SettingsRow :label="t('behavior.breaks.label')" :hint="t('behavior.breaks.hint')">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="ws.idleCompaction" :options="breaks" :labelledby="labelId" @update:model-value="v => persist('idleCompaction', v)" />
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
          <SettingsSelect :model-value="String(ws.idleTokens)" :options="thresholds" :labelledby="labelId" :label="t('behavior.breaks.above')" @update:model-value="v => persist('idleTokens', Number(v))" />
        </template>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.warn { color: var(--ripe-waiting-fg); }
.link { font: inherit; color: var(--accent-ink); border-radius: var(--radius-xs); }
.link:hover { text-decoration: underline; text-underline-offset: 2px; }
</style>
