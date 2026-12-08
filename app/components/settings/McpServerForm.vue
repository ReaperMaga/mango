<script setup lang="ts">
import type { McpServerConfig } from '~/types/ipc'
import { AGENTS } from '~/types/chat'
import { MCP_NAME_MAX, mcpNameProblem } from '~/agents/mcp'
import { useMcp } from '~/stores/mcp'
import { isEnvPath } from '~/utils/envPath'
import { joinCommandLine, splitCommandLine } from '~/utils/mcpServers'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSegmented from './SettingsSegmented.vue'
import McpPairs from './McpPairs.vue'

/**
 * The page of one MCP server (or of a new one, `server.id` empty): its settings as rows, its variables or
 * headers, then Cancel and Save, and Remove server (asked first) when it exists. Saves and removes through
 * the MCP store, then emits `done` to go back to the list. Enter in a one-line field saves, Escape cancels.
 */
const { t } = useI18n()
const props = defineProps<{
  server: McpServerConfig
  /** The project it belongs to; null for every project. */
  project: string | null
}>()
const emit = defineEmits<{ done: [] }>()
const mcp = useMcp()

const isNew = !props.server.id
/** The project is in a remote environment: the command runs there. */
const remote = computed(() => !!props.project && isEnvPath(props.project))
const name = ref(props.server.name)
const transport = ref<McpServerConfig['transport']>(props.server.transport)
const commandLine = ref(joinCommandLine(props.server.command, props.server.args))
const url = ref(props.server.url)
const env = ref(props.server.env.map(p => ({ ...p })))
const headers = ref(props.server.headers.map(p => ({ ...p })))
type AgentsChoice = 'all' | 'claude' | 'codex' | 'opencode'
const agents = ref<AgentsChoice>(props.server.agents.length === 1 ? props.server.agents[0]! : 'all')
const badPairs = ref(0)
/** Shown once Save was pressed (or a field left), not while the name is first typed. */
const touched = reactive({ name: false, command: false, url: false })

const ids = { name: useId(), command: useId(), url: useId() }

/** Names already used in this scope (lower case), the server's own excluded. */
const taken = computed(() => mcp.servers
  .filter(s => s.project === props.project && s.id !== props.server.id)
  .map(s => s.name.toLowerCase()))

/** What `mcpNameProblem` objects to, in the interface language. */
function nameProblem(n: string): string {
  if (!n) return t('settings.mcpForm.nameMissing')
  if (n.length > MCP_NAME_MAX) return t('settings.mcpForm.nameLong', { max: MCP_NAME_MAX + 1 })
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(n)) return t('settings.mcpForm.nameChars')
  if (n.includes('__')) return t('settings.mcpForm.nameUnderscores')
  return t('settings.mcpForm.nameReserved')
}
const nameError = computed(() => {
  const n = name.value.trim()
  if (mcpNameProblem(n)) return nameProblem(n)
  return taken.value.includes(n.toLowerCase()) ? t('settings.mcpForm.nameTaken', { name: n }) : null
})
const commandError = computed(() => (splitCommandLine(commandLine.value).length ? null : t('settings.mcpForm.commandMissing')))
const urlError = computed(() => (/^https?:\/\/[^/\s]\S*$/i.test(url.value.trim()) ? null : t('settings.mcpForm.urlBad')))

const transports = computed(() => [
  { value: 'stdio' as const, label: t('settings.mcpForm.command') },
  { value: 'http' as const, label: 'HTTP' },
])
const agentChoices = computed<Array<{ value: AgentsChoice; label: string }>>(() => [
  { value: 'all', label: t('settings.mcpForm.all') },
  { value: 'claude', label: AGENTS.claude.name },
  { value: 'codex', label: AGENTS.codex.name },
  { value: 'opencode', label: AGENTS.opencode.name },
])

const form = ref<HTMLFormElement | null>(null)
onMounted(() => {
  if (isNew) form.value?.querySelector<HTMLInputElement>(`#${CSS.escape(ids.name)}`)?.focus()
})

/* ---------- saving and removing ---------- */

const busy = ref(false)
const error = ref<string | null>(null)
async function run(job: () => Promise<unknown>) {
  busy.value = true
  error.value = null
  try {
    await job()
    return true
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    return false
  } finally {
    busy.value = false
  }
}

async function submit() {
  touched.name = touched.command = touched.url = true
  const bad = nameError.value || badPairs.value || (transport.value === 'stdio' ? commandError.value : urlError.value)
  if (bad) {
    void nextTick(() => form.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
    return
  }
  const [command = '', ...args] = splitCommandLine(commandLine.value)
  const stdio = transport.value === 'stdio'
  const next: McpServerConfig = {
    ...props.server,
    name: name.value.trim(),
    transport: transport.value,
    agents: agents.value === 'all' ? ['claude', 'codex', 'opencode'] : [agents.value],
    command: stdio ? command : '',
    args: stdio ? args : [],
    env: stdio ? env.value.filter(p => p.name.trim()) : [],
    url: stdio ? '' : url.value.trim(),
    headers: stdio ? [] : headers.value.filter(p => p.name.trim()),
  }
  if (await run(() => mcp.put(next))) emit('done')
}

/* Removing: the question takes the place of the buttons, its safe answer first and focused. */
const asking = ref(false)
const barEl = ref<HTMLElement | null>(null)
function askRemove() {
  asking.value = true
  error.value = null
  void nextTick(() => barEl.value?.querySelector<HTMLElement>('[data-autofocus]')?.focus())
}
function keep() {
  asking.value = false
  void nextTick(() => barEl.value?.querySelector<HTMLElement>('[data-remove]')?.focus())
}
async function remove() {
  if (await run(() => mcp.remove(props.server.id))) emit('done')
}

function onEscape() {
  if (asking.value) keep()
  else emit('done')
}
</script>

<template>
  <form
    ref="form"
    class="mf"
    :aria-label="isNew ? t('settings.mcpForm.new') : t('settings.mcp.edit', { name: server.name })"
    novalidate
    @submit.prevent="submit"
    @keydown.esc.stop.prevent="onEscape"
  >
    <SettingsGroup>
      <SettingsRow :label="t('settings.mcpForm.name')">
        <template #hint>
          <span v-if="touched.name && nameError" :id="`${ids.name}-msg`" class="mf__err">{{ nameError }}</span>
          <template v-else>{{ t('settings.mcpForm.nameHint') }}</template>
        </template>
        <template #default="{ labelId }">
          <input
            :id="ids.name"
            v-model="name"
            class="mf__in"
            type="text"
            placeholder="github"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :aria-labelledby="labelId"
            :aria-invalid="(touched.name && !!nameError) || undefined"
            :aria-describedby="touched.name && nameError ? `${ids.name}-msg` : undefined"
            @blur="touched.name = !!name"
          >
        </template>
      </SettingsRow>
      <SettingsRow :label="t('settings.nav.agents')">
        <template #default="{ labelId }">
          <SettingsSegmented v-model="agents" :options="agentChoices" :labelledby="labelId" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('settings.mcpForm.transport')">
        <template #default="{ labelId }">
          <SettingsSegmented v-model="transport" :options="transports" :labelledby="labelId" />
        </template>
      </SettingsRow>
      <SettingsRow v-if="transport === 'stdio'" :label="t('settings.mcpForm.command')">
        <template #hint>
          <span v-if="touched.command && commandError" :id="`${ids.command}-msg`" class="mf__err">{{ commandError }}</span>
          <template v-else>{{ remote ? t('settings.mcpForm.commandHintRemote') : t('settings.mcpForm.commandHint') }}</template>
        </template>
        <template #default="{ labelId }">
          <input
            :id="ids.command"
            v-model="commandLine"
            class="mf__in"
            type="text"
            placeholder="npx -y @modelcontextprotocol/server-everything"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :aria-labelledby="labelId"
            :aria-invalid="(touched.command && !!commandError) || undefined"
            :aria-describedby="touched.command && commandError ? `${ids.command}-msg` : undefined"
            @blur="touched.command = !!commandLine"
          >
        </template>
      </SettingsRow>
      <SettingsRow v-else label="URL">
        <template #hint>
          <span v-if="touched.url && urlError" :id="`${ids.url}-msg`" class="mf__err">{{ urlError }}</span>
          <template v-else>{{ remote ? t('settings.mcpForm.urlHintRemote') : t('settings.mcpForm.urlHint') }}</template>
        </template>
        <template #default="{ labelId }">
          <input
            :id="ids.url"
            v-model="url"
            class="mf__in"
            type="url"
            placeholder="https://example.com/mcp"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :aria-labelledby="labelId"
            :aria-invalid="(touched.url && !!urlError) || undefined"
            :aria-describedby="touched.url && urlError ? `${ids.url}-msg` : undefined"
            @blur="touched.url = !!url"
          >
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="transport === 'stdio' ? t('settings.mcpPairs.variables') : t('settings.mcpPairs.headers')">
      <McpPairs v-if="transport === 'stdio'" v-model="env" kind="variable" @invalid="badPairs = $event" />
      <McpPairs v-else v-model="headers" kind="header" @invalid="badPairs = $event" />
      <template #note>
        {{ t('settings.mcpForm.note') }}
        {{ remote ? t('settings.mcpForm.noteRemote') : t('settings.mcpForm.noteLocal') }}
      </template>
    </SettingsGroup>

    <p v-if="error" class="mf__error selectable" role="alert">{{ error }}</p>

    <div ref="barEl" class="mf__bar">
      <template v-if="asking">
        <i18n-t
          keypath="settings.mcp.removeAsk"
          tag="p"
          scope="global"
          class="mf__ask"
          role="alertdialog"
          :aria-label="t('settings.mcp.removeServer')"
        >
          <template #name><strong>{{ server.name }}</strong></template>
        </i18n-t>
        <UiButton size="sm" variant="ghost" data-autofocus @click="keep">{{ t('settings.mcp.keep') }}</UiButton>
        <UiButton size="sm" variant="danger" :loading="busy" @click="remove">{{ t('settings.mcp.removeServer') }}</UiButton>
      </template>
      <template v-else>
        <UiButton v-if="!isNew" size="sm" variant="danger" data-remove @click="askRemove">{{ t('settings.mcp.removeServer') }}</UiButton>
        <span class="mf__grow" />
        <UiButton size="sm" variant="ghost" @click="emit('done')">{{ t('common.actions.cancel') }}</UiButton>
        <UiButton size="sm" variant="primary" type="submit" :loading="busy">{{ isNew ? t('settings.mcp.add') : t('common.actions.save') }}</UiButton>
      </template>
    </div>
  </form>
</template>

<style scoped>
.mf__in {
  width: 300px;
  max-width: 100%;
  height: 28px;
  padding: 0 10px;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--fg);
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.mf__in::placeholder { color: var(--fg-faint); }
.mf__in:hover:not(:focus) { box-shadow: inset 0 0 0 1px var(--line-strong); }
.mf__in:focus-visible { outline: none; }
.mf__in:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.mf__in[aria-invalid='true'] { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ripe-error) 60%, transparent); }
.mf__err { color: var(--ripe-error-fg); }

.mf__error { margin: var(--space-4) 2px 0; font-size: var(--text-sm); color: var(--ripe-error-fg); text-wrap: pretty; }

.mf__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-6);
}
.mf__grow { flex: 1; }
.mf__ask { flex: 1 1 32ch; margin: 0; font-size: var(--text-sm); color: var(--fg-muted); text-wrap: pretty; }
.mf__ask strong { font-weight: 600; color: var(--fg); }
.mf__bar :deep(.btn svg) { width: 14px; height: 14px; }
</style>
