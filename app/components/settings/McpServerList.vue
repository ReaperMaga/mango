<script setup lang="ts">
import { Plug } from 'lucide-vue-next'
import type { McpServerConfig } from '~/types/ipc'
import { AGENTS } from '~/types/chat'
import { useMcp } from '~/stores/mcp'
import { useWorkspace } from '~/stores/workspace'
import { isEnvPath } from '~/utils/envPath'
import { joinCommandLine } from '~/utils/mcpServers'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsRow from './SettingsRow.vue'

/**
 * The MCP servers of one scope as a group of rows: every project on this computer (`project` null), or
 * one project's own, followed by the servers for all projects and whether it gets each one. A row opens
 * the server's own page (`open` with its name; `null` to add one), its switch turns it on or off in place.
 */
const props = defineProps<{ project: string | null }>()
const emit = defineEmits<{ open: [name: string | null] }>()
const { t } = useI18n()
const mcp = useMcp()
const ws = useWorkspace()

onMounted(() => { void mcp.load() })

const remote = computed(() => !!props.project && isEnvPath(props.project))
const own = computed(() => (props.project === null ? mcp.global : mcp.ofProject(props.project)))
/** For a project: the global servers, and whether it gets each one. */
const inherited = computed(() => (props.project === null ? [] : mcp.inEffect(props.project).filter(e => e.scope === 'global')))

const error = ref<string | null>(null)
async function toggle(s: McpServerConfig, on: boolean) {
  error.value = null
  try {
    await mcp.setEnabled(s.id, on)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

/* ---------- how a row reads ---------- */

const transportLabel = (s: McpServerConfig) => (s.transport === 'stdio' ? t('settings.mcpForm.command') : 'HTTP')
const agentsLabel = (s: McpServerConfig) =>
  s.agents.length > 2 ? t('settings.mcp.allAgents') : s.agents.length > 1 ? s.agents.map(a => AGENTS[a].name).join(', ') : t('settings.mcp.onlyAgent', { agent: AGENTS[s.agents[0]!].name })
const target = (s: McpServerConfig) => (s.transport === 'stdio' ? joinCommandLine(s.command, s.args) : s.url)
/** How many secrets it holds; their values are never shown in the list. */
function secrets(s: McpServerConfig) {
  const n = s.transport === 'stdio' ? s.env.length : s.headers.length
  if (!n) return ''
  return s.transport === 'stdio' ? t('settings.mcp.variables', n) : t('settings.mcp.headers', n)
}
const words = (s: McpServerConfig) => [transportLabel(s), agentsLabel(s), target(s)].join(' ')

function inheritedState(e: { server: McpServerConfig; skipped?: 'replaced' | 'remote' }) {
  if (e.skipped === 'replaced') return t('settings.mcp.replaced')
  if (e.skipped === 'remote') return t('settings.mcp.notRemote')
  return e.server.enabled ? t('settings.mcp.used') : t('settings.mcp.off')
}
</script>

<template>
  <SettingsGroup
    :title="project !== null ? t('settings.nav.mcp') : undefined"
    :aside="project === null ? undefined : remote ? t('settings.mcp.asideRemote') : t('settings.mcp.asideProject')"
  >
    <template v-if="project !== null" #actions>
      <UiButton size="sm" variant="ghost" @click="emit('open', null)">{{ t('settings.mcp.addShort') }}</UiButton>
    </template>

    <SettingsRow v-if="mcp.loadError" :label="t('settings.mcp.loadError')"><template #hint><span class="bad selectable" role="alert">{{ mcp.loadError }}</span></template></SettingsRow>

    <SettingsItem
      v-for="s in own"
      :key="s.id"
      :name="s.name"
      :dim="!s.enabled"
      :keywords="words(s)"
      to
      @open="emit('open', s.name)"
    >
      <template #icon><Plug /></template>
      <template #meta>
        {{ [transportLabel(s), agentsLabel(s), secrets(s)].filter(Boolean).join(' · ') }}
        <span class="target m-mono selectable">{{ target(s) }}</span>
      </template>
      <UiSwitch
        :model-value="s.enabled"
        :aria-label="s.name"
        :title="s.enabled ? t('settings.mcp.turnOff', { name: s.name }) : t('settings.mcp.turnOn', { name: s.name })"
        @update:model-value="v => toggle(s, v)"
      />
    </SettingsItem>

    <!-- A project's view of the servers for all projects: managed on their own page -->
    <SettingsItem
      v-for="e in inherited"
      :key="e.server.id"
      :name="e.server.name"
      :dim="!!e.skipped || !e.server.enabled"
      :keywords="words(e.server)"
    >
      <template #icon><Plug /></template>
      <template #name>{{ e.server.name }} <span class="m-second">{{ t('settings.mcp.forAll') }}</span></template>
      <template #meta>{{ transportLabel(e.server) }} · {{ inheritedState(e) }}</template>
      <UiButton variant="ghost" @click="ws.openSettings('mcp', e.server.name)">{{ t('settings.mcp.manage') }}</UiButton>
    </SettingsItem>

    <SettingsRow
      v-if="mcp.loaded && !own.length && !inherited.length"
      :label="t('settings.mcp.none')"
      :hint="project === null ? t('settings.mcp.emptyGlobal') : remote ? t('settings.mcp.emptyRemote') : t('settings.mcp.emptyProject')"
    />

    <SettingsRow v-if="error" :label="error"><template #label><span class="bad selectable" role="alert">{{ error }}</span></template></SettingsRow>

    <template v-if="$slots.note" #note><slot name="note" /></template>
  </SettingsGroup>
</template>

<style scoped>
.target { display: block; font-size: var(--text-xs); overflow-wrap: anywhere; }
.bad { color: var(--ripe-error-fg); }
</style>
