<script lang="ts">
import { reactive } from 'vue'
import type { AuthEntry } from './SettingsAgentRow.vue'

/**
 * Last known sign-in state per agent. Kept for the life of the window so
 * reopening Settings shows what we knew while the fresh answer comes in.
 */
const auth = reactive<Record<string, AuthEntry>>({})
const checkSeq = new Map<string, number>()
</script>

<script setup lang="ts">
import { KeyRound } from 'lucide-vue-next'
import type { AuthStatus, ProviderInfo } from '~/types/ipc'
import { AGENTS, cliOf, type AgentId, type ProviderId } from '~/types/chat'
import { call } from '~/composables/useBackend'
import { useWorkspace } from '~/stores/workspace'
import { useProviders } from '~/stores/providers'
import { useUsage } from '~/stores/usage'
import { AGENT_CLI, shortVersion } from '~/utils/agentCli'
import { balanceText, CLI_AGENT_IDS, providerReady } from '~/utils/providers'
import { summarize } from '~/utils/usageSummary'
import { useNow } from '~/utils/time'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsAgentRow, { authView } from './SettingsAgentRow.vue'
import SettingsProviderRow from './SettingsProviderRow.vue'

/**
 * Settings > Agents: the agent CLIs and the other providers (Claude Code against another vendor's endpoint),
 * one row each, every row opening its own page (`ws.settingsPage` = the agent's id): sign-in, plan and usage
 * for an agent, the key and endpoint for a provider.
 *
 * `active`: this section is the one on screen. It stays mounted while Settings is open, and so do the agents'
 * pages, so a sign-in in progress survives a look at another page.
 */
const props = defineProps<{ active: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()
const access = computed(() => (['off', 'ask', 'auto'] as const).map(value => ({ value, label: t(`agents.orch.${value}`) })))
const providers = useProviders()
const usage = useUsage()
const now = useNow(60_000)
const root = ref<HTMLElement | null>(null)

// The agent CLIs get a row each; providers (Claude Code against another endpoint) have their own group below.
const ids: AgentId[] = [...CLI_AGENT_IDS]

function entry(agent: AgentId): AuthEntry {
  return (auth[agent] ??= { status: null, loading: false, error: null })
}
for (const id of ids) entry(id)

/** A provider is Claude Code: its install is Claude Code's. */
const infoOf = (agent: AgentId) => ws.agents.find(a => a.id === cliOf(agent)) ?? null
const claudeInstalled = computed(() => infoOf('claude')?.installed ?? null)

async function check(agent: AgentId): Promise<AuthStatus | null> {
  const e = entry(agent)
  const n = (checkSeq.get(agent) ?? 0) + 1
  checkSeq.set(agent, n)
  const latest = () => checkSeq.get(agent) === n
  e.loading = true
  try {
    const status = await call('agent_auth_status', { agent })
    if (latest()) {
      e.status = status
      e.error = null
    }
    return status
  } catch (err) {
    if (latest()) {
      e.status = null
      e.error = err instanceof Error ? err.message : String(err)
    }
    return null
  } finally {
    if (latest()) e.loading = false
  }
}

async function refresh(agent: AgentId, opts?: { detect?: boolean }) {
  if (opts?.detect) {
    entry(agent).loading = true
    await ws.refreshAgents()
  }
  return check(agent)
}

/* ---------- providers' balances (those billed per token) ---------- */

const balances = reactive<Partial<Record<ProviderId, { text: string; low: boolean } | null>>>({})
const balanceAt = new Map<ProviderId, number>()

async function readBalance(p: ProviderInfo, force = false) {
  if (p.billing !== 'tokens' || !p.keySet || p.id === 'custom') {
    balances[p.id] = null
    return
  }
  if (!force && Date.now() - (balanceAt.get(p.id) ?? 0) < 60_000) return
  balanceAt.set(p.id, Date.now())
  try {
    const b = await providers.balance(p.id)
    const text = balanceText(b)
    balances[p.id] = text ? { text, low: b?.available === false } : null
  } catch {
    balances[p.id] = null // no balance shown: the provider did not answer
  }
}

function checkAll() {
  for (const id of ids) check(id)
  void usage.refreshReadable()
  void providers.load(true).then(() => { for (const p of providers.list) void readBalance(p) })
}

onMounted(() => { if (props.active) checkAll() })
watch(() => props.active, (on) => { if (on) checkAll() })
// A key saved or removed here changes what its provider's balance says.
watch(() => providers.list.map(p => `${p.id}:${p.keySet}`).join(), () => {
  if (props.active) for (const p of providers.list) void readBalance(p, true)
})

/* ---------- pages ---------- */

const agentPage = computed(() => ids.find(id => id === ws.settingsPage) ?? null)
const providerPage = computed(() => providers.list.find(p => p.id === ws.settingsPage) ?? null)
const onList = computed(() => !agentPage.value && !providerPage.value)

function open(id: AgentId) {
  ws.settingsPage = id
}
watch(() => ws.settingsPage, async () => {
  if (!props.active) return
  await nextTick()
  root.value?.closest('.settings__scroll')?.scrollTo({ top: 0 })
})

/* ---------- the list ---------- */

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const agentRows = computed(() => ids.map((id) => {
  const info = infoOf(id)
  const e = entry(id)
  const view = authView(info?.installed ?? e.status?.installed ?? null, e)
  if (view === 'missing') return { id, view, meta: [t('agents.page.notFoundHere')] }
  // This computer's usage only: the row's sign-in is this computer's too.
  const read = usage.place === 'local' ? usage.entries[id].usage : null
  const plan = e.status?.loggedIn ? (e.status.plan ? cap(e.status.plan) : null) : null
  const planName = plan ?? read?.plan ?? null
  const summary = summarize(read?.windows ?? [], now.value)
  return {
    id,
    view,
    meta: [
      planName && t('agents.subscription.plan', { plan: planName }),
      summary?.text,
      shortVersion(info?.version ?? null),
    ],
  }
}))

const providerRows = computed(() => providers.list.map((p) => {
  const isCustom = p.id === 'custom'
  const view = claudeInstalled.value === false ? 'missing' : isCustom && !p.custom ? 'unset' : p.keySet ? 'ready' : 'nokey'
  return {
    info: p,
    name: (isCustom && p.custom?.name) || p.name,
    view,
    incomplete: view === 'ready' && !providerReady(p),
    billing: isCustom ? null : t(`agents.providers.billing.${p.billing}`),
    balance: balances[p.id] ?? null,
  }
}))
</script>

<template>
  <div ref="root" class="agents">
    <SettingsSection v-show="onList" :title="t('settings.nav.agents')" :description="t('agents.page.description')">
      <SettingsGroup :title="t('agents.page.here')">
        <SettingsItem
          v-for="row in agentRows"
          :key="row.id"
          :name="AGENTS[row.id].name"
          :meta="row.meta"
          to
          @open="open(row.id)"
        >
          <template #icon><UiAgentIcon :agent="row.id" /></template>
          <UiButton v-if="row.view === 'missing'" @click="ws.openSetup()">{{ t('agents.cli.installMore') }}</UiButton>
          <UiStatus v-else-if="row.view === 'in'" tone="good">{{ AGENT_CLI[row.id]?.optionalSignIn ? t('start.setup.ready') : t('agents.cli.signedIn') }}</UiStatus>
          <UiStatus v-else-if="row.view === 'out'" tone="warn">{{ t('agents.cli.notSignedIn') }}</UiStatus>
          <UiStatus v-else-if="row.view === 'error'" tone="bad">{{ t('agents.cli.checkFailed') }}</UiStatus>
          <UiStatus v-else tone="busy">{{ t('agents.page.checking') }}</UiStatus>
        </SettingsItem>
      </SettingsGroup>

      <SettingsGroup v-if="providers.list.length" :title="t('agents.providers.title')">
        <SettingsItem
          v-for="row in providerRows"
          :key="row.info.id"
          :name="row.name"
          :dim="row.view === 'missing'"
          to
          @open="open(row.info.id)"
        >
          <template #icon><KeyRound /></template>
          <template #meta>
            <template v-if="row.info.id === 'custom'">{{ row.info.custom?.baseUrl || t('agents.providers.custom.note') }}</template>
            <template v-else>{{ row.billing }}</template>
            <template v-if="row.balance"> · <span class="tabular" :class="{ bad: row.balance.low }">{{ row.balance.text }}</span></template>
          </template>
          <UiStatus v-if="row.view === 'missing'" tone="warn">{{ t('agents.providers.needsClaude') }}</UiStatus>
          <span v-else-if="row.view === 'unset'" class="quiet">{{ t('agents.providers.notSetUp') }}</span>
          <UiStatus v-else-if="row.view === 'ready'" :tone="row.incomplete ? 'warn' : 'good'">{{ t('agents.providers.keySaved') }}</UiStatus>
          <span v-else class="quiet">{{ t('agents.providers.noKey') }}</span>
        </SettingsItem>
      </SettingsGroup>
      <SettingsGroup v-else-if="providers.loadError" :title="t('agents.providers.title')">
        <SettingsRow :label="providers.loadError"><template #label><span class="bad selectable" role="alert">{{ providers.loadError }}</span></template></SettingsRow>
      </SettingsGroup>

      <!-- The `mango-agents` tools: off until chosen, since calls spend the other agent's quota. -->
      <SettingsGroup :title="t('agents.calls.title')">
        <SettingsRow :label="t('agents.calls.label')" :hint="t('agents.calls.hint')" keywords="mcp ask_agent mango-agents">
          <template #default="{ labelId }">
            <UiSwitch :model-value="ws.agentCalls" :labelledby="labelId" @update:model-value="v => ws.setAgentCalls(v)" />
          </template>
        </SettingsRow>
        <SettingsRow :label="t('agents.orch.label')" :hint="t('agents.orch.hint')" keywords="mcp orchestrator">
          <template #default="{ labelId }">
            <UiSelect :model-value="ws.chatOrchestrator" :options="access" :labelledby="labelId" @update:model-value="v => { ws.chatOrchestrator = v; ws.persist() }" />
          </template>
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>

    <!-- Each agent's page stays mounted, so its sign-in terminal survives a look at the list. -->
    <SettingsAgentRow
      v-for="id in ids"
      v-show="agentPage === id"
      :key="id"
      :agent="id"
      :name="AGENTS[id].name"
      :info="infoOf(id)"
      :auth="entry(id)"
      :refresh="(opts?: { detect?: boolean }) => refresh(id, opts)"
    />

    <!-- A provider's page goes when left: a key typed and not saved goes with it. -->
    <SettingsProviderRow
      v-if="providerPage"
      :key="providerPage.id"
      :info="providerPage"
      :claude-installed="claudeInstalled"
      :balance="balances[providerPage.id] ?? null"
    />
  </div>
</template>

<style scoped>
.bad { color: var(--ripe-error-fg); }
.quiet { font-size: var(--text-xs); color: var(--fg-subtle); }
</style>
