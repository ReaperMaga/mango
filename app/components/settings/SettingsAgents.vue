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
import type { AuthStatus } from '~/types/ipc'
import type { AgentsTab } from '~/stores/workspace'
import { AGENTS, cliOf, isProvider, type AgentId } from '~/types/chat'
import { call } from '~/composables/useBackend'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useProviders } from '~/stores/providers'
import { CLI_AGENT_IDS } from '~/utils/providers'
import SettingsSection from './SettingsSection.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSegmented from './SettingsSegmented.vue'
import SettingsAgentRow from './SettingsAgentRow.vue'
import SettingsProviderRow from './SettingsProviderRow.vue'
import SettingsSelect from './SettingsSelect.vue'
import SettingsSubscription from './SettingsSubscription.vue'
import SettingsUsage from './SettingsUsage.vue'
import AgentIcon from '~/components/ui/AgentIcon.vue'

/** `active`: this section is the one on screen (it stays mounted while Settings is open). */
const props = defineProps<{ active: boolean }>()

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()

const providers = useProviders()

// The agent CLIs get a row each; providers (Claude Code against another endpoint) have their own list below.
const ids: AgentId[] = [...CLI_AGENT_IDS]
/** Every agent the tabs show: the CLIs, and the providers that are set up. */
const shownIds = computed(() => providers.offered(null))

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

function checkAll() {
  for (const id of shownIds.value) check(id)
  void providers.load(true).then(() => { for (const id of providers.readyIds) check(id) })
}

onMounted(() => { if (props.active) checkAll() })
watch(() => props.active, (on) => { if (on) checkAll() })
// A key saved or removed here changes what its provider says.
watch(() => providers.list.map(p => `${p.id}:${p.keySet}`).join(), () => {
  if (props.active) for (const p of providers.list) check(p.id)
})

/* ---------- default agent ---------- */

const agentOptions = computed(() => providers.offered(null, threads.defaultAgent)
  .map(id => ({ value: id, label: AGENTS[id].name, icon: () => h(AgentIcon, { agent: id }) })))

function setDefault(agent: AgentId) {
  threads.defaultAgent = agent
  threads.persistLayout()
}

/** Say so when the chosen default can't answer yet. */
const defaultProblem = computed(() => {
  const id = threads.defaultAgent
  const name = AGENTS[id]?.name ?? id
  const info = infoOf(id)
  const status = auth[id]?.status
  if (info ? !info.installed : status?.installed === false) return t('agents.page.defaultMissing', { name: AGENTS[cliOf(id)].name })
  if (isProvider(id) && !providers.ready(id)) return t('agents.page.defaultNoKey', { name })
  if (status && !status.loggedIn) return t('agents.page.defaultSignedOut', { name })
  return ''
})

/** The heading follows the tab. */
const HEADINGS = computed<Record<AgentsTab, { title: string; description: string }>>(() => ({
  agents: {
    title: t('settings.nav.agents'),
    description: t('agents.page.description'),
  },
  subscription: {
    title: t('agents.page.subscription'),
    description: t('agents.page.subscriptionDescription'),
  },
  usage: {
    title: t('agents.page.usage'),
    description: t('agents.page.usageDescription'),
  },
}))
const heading = computed(() => HEADINGS.value[ws.agentsTab])
</script>

<template>
  <SettingsSection
    :title="heading.title"
    :description="heading.description"
  >
    <SettingsSegmented
      v-model="ws.agentsTab"
      class="tabs"
      :label="t('agents.page.tabs')"
      :options="[{ value: 'agents', label: t('settings.nav.agents') }, { value: 'subscription', label: t('agents.page.subscription') }, { value: 'usage', label: t('agents.page.usage') }]"
    />

    <SettingsSubscription v-if="ws.agentsTab === 'subscription'" :ids="shownIds.filter(id => id !== 'custom')" :auth="auth" :info-of="infoOf" />
    <SettingsUsage v-else-if="ws.agentsTab === 'usage'" />

    <ul v-show="ws.agentsTab === 'agents'" class="agents" :aria-label="t('settings.nav.agents')">
      <SettingsAgentRow
        v-for="id in ids"
        :key="id"
        :agent="id"
        :name="AGENTS[id].name"
        :info="infoOf(id)"
        :auth="entry(id)"
        :refresh="(opts?: { detect?: boolean }) => refresh(id, opts)"
      />
    </ul>

    <section v-if="ws.agentsTab === 'agents' && providers.list.length" class="providers" :aria-labelledby="'providers-title'">
      <h3 id="providers-title" class="providers__title">{{ t('agents.providers.title') }}</h3>
      <p class="providers__lede">{{ t('agents.providers.lede') }}</p>
      <ul class="agents agents--providers" :aria-label="t('agents.providers.title')">
        <SettingsProviderRow v-for="p in providers.list" :key="p.id" :info="p" :claude-installed="claudeInstalled" />
      </ul>
    </section>
    <p v-else-if="ws.agentsTab === 'agents' && providers.loadError" class="providers__error" role="alert">{{ providers.loadError }}</p>

    <SettingsRow v-if="ws.agentsTab === 'agents' && agentOptions.length > 1" :label="t('agents.page.default')">
      <template #hint>
        <span v-if="defaultProblem" class="warn" role="status">{{ defaultProblem }}</span>
        <template v-else>{{ t('agents.page.defaultHint') }}</template>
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
          :label="t('agents.page.default')"
          @update:model-value="setDefault"
        />
      </template>
    </SettingsRow>

    <p v-if="ws.agentsTab === 'agents'" class="later">{{ t('agents.page.later') }}</p>
  </SettingsSection>
</template>

<style scoped>
.tabs { margin-bottom: var(--space-4); }
.agents {
  margin: 0 0 var(--space-3);
  padding: 0;
  list-style: none;
}
.warn { color: var(--ripe-waiting-fg); }
.providers { margin: var(--space-6) 0 var(--space-3); }
.providers__title {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--fg);
}
.providers__lede {
  max-width: 62ch;
  margin: var(--space-1) 0 var(--space-2);
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  text-wrap: pretty;
}
.agents--providers { margin: 0; }
.providers__error { margin: var(--space-3) 0; font-size: var(--text-xs); color: var(--ripe-error-fg); }
.later {
  margin: var(--space-4) 0 0;
  font-size: var(--text-xs);
  color: var(--fg-faint);
}
</style>
