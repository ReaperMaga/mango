<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next'
import { AGENTS, EFFORT_LABELS, type AgentId, type PermissionMode } from '~/types/chat'
import type { McpServerConfig, ProjectInfo } from '~/types/ipc'
import { useWorkspace, type ProjectPrefs } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useModels } from '~/stores/models'
import { useMcp } from '~/stores/mcp'
import { useProviders } from '~/stores/providers'
import { baseName } from '~/utils/paths'
import { isEnvPath, parseEnvPath } from '~/utils/envPath'
import { THRESHOLDS, thresholdOf } from '~/utils/idleCompaction'
import { formatTokens } from '~/agents/context'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsSegmented from './SettingsSegmented.vue'
import SettingsSelect from './SettingsSelect.vue'
import SettingsSwitch from './SettingsSwitch.vue'
import ProjectEnv from './ProjectEnv.vue'
import McpServerList from './McpServerList.vue'
import McpServerForm from './McpServerForm.vue'
import ApprovalRules from './ApprovalRules.vue'

/**
 * Settings > Projects: the projects (open ones, then recent ones), each with its own page
 * (`ws.settingsPage` = its path): its name and icon, what new chats there start with, its .env
 * files, its own MCP servers (each on a page of its own, `<path>#mcp:<name>`), archiving and removing.
 * Anything left alone follows the defaults for all projects.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const providers = useProviders()
const models = useModels()
const mcp = useMcp()

/** Open projects first, then the recent ones that are closed (archived ones too: this is where they come back). */
const openOnes = computed(() => ws.openProjects)
const recentOnes = computed(() => ws.recent.filter(r => !ws.openProjects.some(o => o.path === r.path)))
const projects = computed(() => [...openOnes.value, ...recentOnes.value])

/* ---------- which page ---------- */

/** A server page of a project: `<path>#mcp:<name>`, or `<path>#mcp:+new` while adding one. */
const MCP_MARK = '#mcp:'
const NEW_SERVER = '+new'
const route = computed(() => {
  const p = ws.settingsPage
  if (!p) return null
  const i = p.lastIndexOf(MCP_MARK)
  return i >= 0 ? { path: p.slice(0, i), server: p.slice(i + MCP_MARK.length) } : { path: p, server: null }
})
const project = computed(() => (route.value ? projects.value.find(p => p.path === route.value!.path) ?? null : null))
const path = computed(() => project.value?.path ?? null)
const prefs = computed<ProjectPrefs>(() => (path.value ? ws.projectPrefs[path.value] : undefined) ?? {})

function openProject(p: string | null) {
  ws.settingsPage = p
}
function openServer(name: string | null) {
  if (path.value) ws.settingsPage = `${path.value}${MCP_MARK}${name ?? NEW_SERVER}`
}

/* A server page: the server, or a blank one to add. */
const serverName = computed(() => (project.value ? route.value?.server ?? null : null))
const addingServer = computed(() => serverName.value === NEW_SERVER)
const server = computed<McpServerConfig | null>(() => {
  if (!path.value || !serverName.value) return null
  if (addingServer.value) {
    return {
      id: '', name: '', project: path.value, enabled: true, agents: ['claude', 'codex', 'opencode'],
      transport: 'stdio', command: '', args: [], env: [], url: '', headers: [],
    }
  }
  return mcp.ofProject(path.value).find(s => s.name === serverName.value) ?? null
})
onMounted(() => { void mcp.load() })
/* A server that is not there (removed, renamed, a stale link): back to its project. */
watchEffect(() => {
  if (serverName.value && !addingServer.value && mcp.loaded && !server.value && path.value) ws.settingsPage = path.value
})

/* A new page starts at the top, or at the block it was opened for (the palette's "Environment variables", "Project MCP servers"). */
async function place() {
  await nextTick()
  const anchor = ws.settingsAnchor
  if (anchor === 'project-env' || anchor === 'project-mcp' || anchor === 'project-rules') {
    if (!project.value || serverName.value) return
    ws.settingsAnchor = null
    const reveal = () => {
      const group = document.querySelector(`[data-anchor="${anchor}"]`)
      const rule = group?.querySelector('.rules__row.is-lit')
      if (rule) rule.scrollIntoView({ block: 'center' })
      else group?.scrollIntoView({ block: 'start' })
    }
    requestAnimationFrame(reveal)
    // Again once the blocks above have read their files and taken their height.
    setTimeout(reveal, 400)
    return
  }
  document.querySelector('.settings__scroll')?.scrollTo({ top: 0 })
}
watch(() => ws.settingsPage, place)
const ANCHORS = ['project-env', 'project-mcp', 'project-rules']
watch(() => ws.settingsAnchor, (a) => { if (a && ANCHORS.includes(a)) void place() })
onMounted(() => { if (ws.settingsAnchor && ANCHORS.includes(ws.settingsAnchor)) void place() })

/* ---------- the list ---------- */

const folderName = (p: string) => {
  const loc = parseEnvPath(p)
  return loc ? (loc.dir === '/' ? loc.instance : baseName(loc.dir)) : baseName(p)
}
function notes(p: ProjectInfo) {
  const pp = ws.projectPrefs[p.path]
  return [
    pp?.pinned ? t('settings.projects.pinned') : null,
    isEnvPath(p.path) ? t('settings.projects.inEnv') : null,
    pp?.archived ? t('settings.projects.archived') : null,
  ].filter((n): n is string => !!n)
}

/* ---------- name ---------- */

const set = (patch: Partial<Record<keyof ProjectPrefs, ProjectPrefs[keyof ProjectPrefs] | null>>) => {
  if (path.value) ws.setProjectPref(path.value, patch)
}
const nameDraft = ref('')
watch(project, p => { nameDraft.value = p?.name ?? '' }, { immediate: true })
function commitName() {
  if (!path.value) return
  const v = nameDraft.value.trim()
  // Empty, or the folder's own name: back to automatic.
  set({ name: !v || v === folderName(path.value) ? null : v })
  nameDraft.value = project.value?.name ?? ''
}

/* ---------- icon ---------- */

const hues = [25, 60, 100, 150, 195, 255, 295, 340]

/* ---------- new chats ---------- */

type Choice<T extends string> = T | 'default'
const agents = computed<Array<{ value: Choice<AgentId>; label: string }>>(() => [
  { value: 'default', label: t('settings.projects.default') },
  // Providers that are set up, and only for a project on this computer (they never run in an environment).
  ...providers.offered(path.value, prefs.value.agent).map(id => ({ value: id, label: AGENTS[id].name })),
])
const modeLabel = (m: PermissionMode) => t(`general.modes.${m}.label`)
const modes = computed<Array<{ value: Choice<PermissionMode>; label: string }>>(() => [
  { value: 'default', label: t('settings.projects.defaultIs', { value: modeLabel(ws.defaultMode) }) },
  ...(['plan', 'ask', 'edits', 'auto'] as const).map(m => ({ value: m, label: modeLabel(m) })),
])
/** The agent new chats here start with: the project's own, else the global default. */
const agent = computed<AgentId>(() => prefs.value.agent ?? threads.defaultAgent)
const modelOptions = computed(() => [
  { value: '', label: t('settings.projects.default') },
  ...models.list(agent.value, path.value).filter(m => m.id !== 'default').map(m => ({ value: m.id, label: m.label })),
])
/** The model the effort levels come from: the project's, else the agent's first. */
const model = computed(() => prefs.value.model || models.list(agent.value, path.value)[0]?.id || AGENTS[agent.value].models[0]!.id)
const effortLabel = (level: string) => (EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level)
const effortOptions = computed(() => [
  { value: '', label: t('settings.projects.default') },
  ...models.efforts(agent.value, model.value, path.value).map(level => ({ value: level, label: effortLabel(level) })),
])
function setAgent(v: string) {
  // The model belongs to an agent: a different agent starts from its own default.
  set({ agent: v === 'default' ? null : v as AgentId, model: null, effort: null })
}
function setModel(v: string) {
  // An effort belongs to a model: another model starts from the agent's own level.
  set({ model: v || null, effort: null })
}

/* ---------- long breaks ---------- */

const thresholds = computed(() => [
  { value: '', label: t('settings.projects.defaultIs', { value: formatTokens(ws.idleTokens) }) },
  ...THRESHOLDS.map(n => ({ value: String(n), label: formatTokens(n) })),
])
const threshold = computed(() => String(thresholdOf(prefs.value.idleTokens) ?? ''))

/* ---------- archive and remove ---------- */

function toggleArchive() {
  if (!path.value) return
  const archive = !prefs.value.archived
  set({ archived: archive })
  if (archive) ws.closeProject(path.value)
}

/** Deletes the project's entry and its chats. Its folder is not touched. */
function askRemove() {
  const p = project.value
  if (!p) return
  ws.confirm = {
    title: t('settings.projects.removeTitle', { name: p.name }),
    body: t('settings.projects.removeBody', { name: p.name }),
    label: t('settings.projects.remove'),
    danger: true,
    run: async () => {
      for (const thread of threads.threads.filter(x => x.projectPath === p.path && !x.parentId)) threads.remove(thread.id)
      ws.closeProject(p.path)
      await ws.forgetProject(p.path)
      ws.setProjectPref(p.path, { name: null, pinned: null, agent: null, mode: null, model: null, effort: null, idleTokens: null, color: null, archived: null, excluded: null, languageServers: null, approvalRules: null })
      ws.forgetEnvExtraFiles(p.path)
      await useMcp().forgetProject(p.path).catch(() => {})
      if (ws.settingsPage === p.path || ws.settingsPage?.startsWith(p.path + MCP_MARK)) ws.settingsPage = null
    },
  }
}
</script>

<template>
  <!-- A project's MCP server -->
  <SettingsSection
    v-if="project && serverName"
    :title="addingServer ? t('settings.mcp.newServer') : serverName"
    :crumbs="[{ label: t('settings.nav.projects'), onClick: () => openProject(null) }, { label: project.name, onClick: () => openProject(project!.path) }]"
  >
    <template #description>
      <i18n-t v-if="!addingServer" keypath="settings.mcp.toolsAs" scope="global">
        <template #tool><code>mcp__{{ serverName }}__tool</code></template>
      </i18n-t>
      <template v-else>{{ t('settings.projects.serverFor', { name: project.name }) }}</template>
    </template>
    <McpServerForm
      v-if="server"
      :key="ws.settingsPage ?? ''"
      :server="server"
      :project="project.path"
      @done="openProject(project.path)"
    />
    <SettingsGroup v-else-if="mcp.loadError">
      <p class="pp__msg is-error selectable" role="alert">{{ t('settings.mcp.loadError') }} {{ mcp.loadError }}</p>
    </SettingsGroup>
  </SettingsSection>

  <!-- A project -->
  <SettingsSection
    v-else-if="project"
    :title="project.name"
    :crumbs="[{ label: t('settings.nav.projects'), onClick: () => openProject(null) }]"
  >
    <template #description><span class="pp__path selectable">{{ project.path }}</span></template>

    <SettingsGroup>
      <SettingsRow :label="t('settings.projects.name')" :hint="t('settings.projects.nameHint')">
        <template #default="{ labelId }">
          <input
            v-model="nameDraft"
            class="pp__field"
            type="text"
            :placeholder="folderName(project.path)"
            :aria-labelledby="labelId"
            spellcheck="false"
            @change="commitName"
            @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
          >
        </template>
      </SettingsRow>
      <SettingsRow :label="t('settings.projects.icon')">
        <template #default="{ labelId }">
          <div class="pp__hues" role="group" :aria-labelledby="labelId">
            <button
              v-for="h in hues"
              :key="h"
              type="button"
              class="pp__hue"
              :class="{ 'is-on': prefs.color === h }"
              :style="{ '--badge-hue': h }"
              :aria-label="t('settings.projects.color', { hue: h })"
              :aria-pressed="prefs.color === h"
              @click="set({ color: h })"
            />
            <UiButton size="sm" variant="ghost" :aria-pressed="prefs.color === undefined" @click="set({ color: null })">{{ t('settings.projects.automatic') }}</UiButton>
          </div>
        </template>
      </SettingsRow>
      <SettingsRow :label="t('settings.projects.pin')" :hint="t('settings.projects.pinHint')">
        <template #default="{ labelId }">
          <SettingsSwitch :model-value="!!prefs.pinned" :labelledby="labelId" @update:model-value="v => set({ pinned: v })" />
        </template>
      </SettingsRow>
    </SettingsGroup>

    <SettingsGroup :title="t('settings.projects.newChats')">
      <SettingsRow :label="t('settings.projects.agent')">
        <template #default="{ labelId }">
          <SettingsSegmented v-if="agents.length <= 3" :model-value="prefs.agent ?? 'default'" :options="agents" :labelledby="labelId" @update:model-value="setAgent" />
          <SettingsSelect v-else :model-value="prefs.agent ?? 'default'" :options="agents" :labelledby="labelId" :label="t('settings.projects.agent')" @update:model-value="setAgent" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('settings.projects.model')">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="prefs.model ?? ''" :options="modelOptions" :labelledby="labelId" :label="t('settings.projects.model')" @update:model-value="setModel" />
        </template>
      </SettingsRow>
      <SettingsRow v-if="effortOptions.length > 1" :label="t('settings.projects.effort')">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="prefs.effort ?? ''" :options="effortOptions" :labelledby="labelId" :label="t('settings.projects.effort')" @update:model-value="v => set({ effort: v || null })" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('settings.projects.permissions')">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="prefs.mode ?? 'default'" :options="modes" :labelledby="labelId" :label="t('settings.projects.permissions')" @update:model-value="v => set({ mode: v === 'default' ? null : v as PermissionMode })" />
        </template>
      </SettingsRow>
      <SettingsRow :label="t('settings.projects.breaks')" :hint="ws.idleCompaction === 'off' ? t('settings.projects.breaksOff') : t('settings.projects.breaksHint')">
        <template #default="{ labelId }">
          <SettingsSelect :model-value="threshold" :options="thresholds" :labelledby="labelId" :label="t('settings.projects.breaks')" @update:model-value="v => set({ idleTokens: v ? Number(v) : null })" />
        </template>
      </SettingsRow>
      <template #note>
        <i18n-t keypath="settings.projects.defaultsNote" scope="global">
          <template #chats><button type="button" class="pp__link" @click="ws.openSettings('behavior')">{{ t('settings.nav.behavior') }}</button></template>
        </i18n-t>
      </template>
    </SettingsGroup>

    <ProjectEnv :key="project.path" :root="project.path" :name="project.name" class="pp__anchor" data-anchor="project-env" />

    <McpServerList :key="project.path" :project="project.path" class="pp__anchor" data-anchor="project-mcp" @open="openServer" />

    <ApprovalRules :key="project.path" :project="project.path" class="pp__anchor" />

    <SettingsGroup :title="t('settings.projects.removeGroup')">
      <SettingsRow :label="prefs.archived ? t('settings.projects.unarchive') : t('settings.projects.archive')" :hint="prefs.archived ? t('settings.projects.unarchiveHint') : t('settings.projects.archiveHint')">
        <UiButton size="sm" @click="toggleArchive">{{ prefs.archived ? t('settings.projects.unarchive') : t('settings.projects.archive') }}</UiButton>
      </SettingsRow>
      <SettingsRow :label="t('settings.projects.remove')" :hint="t('settings.projects.removeHint')">
        <UiButton size="sm" variant="danger" @click="askRemove"><Trash2 aria-hidden="true" />{{ t('settings.projects.removeShort') }}</UiButton>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>

  <!-- The list -->
  <SettingsSection v-else class="pp-list" :title="t('settings.nav.projects')" :description="t('settings.projects.description')">
    <SettingsGroup v-if="!projects.length">
      <p class="pp__msg">{{ t('settings.projects.empty') }}</p>
    </SettingsGroup>
    <SettingsGroup v-if="openOnes.length" :title="t('settings.projects.open')">
      <SettingsItem v-for="p in openOnes" :key="p.path" :name="p.name" :keywords="p.path" to @open="openProject(p.path)">
        <template #icon><UiProjectBadge class="pp__badge" :name="p.name" :path="p.path" :hue="ws.projectPrefs[p.path]?.color" /></template>
        <template #meta>
          <span class="pp__mono">{{ p.path }}</span>
          <span v-for="n in notes(p)" :key="n">{{ n }}</span>
        </template>
      </SettingsItem>
    </SettingsGroup>
    <SettingsGroup v-if="recentOnes.length" :title="t('settings.projects.recent')">
      <SettingsItem v-for="p in recentOnes" :key="p.path" :name="p.name" :keywords="p.path" to @open="openProject(p.path)">
        <template #icon><UiProjectBadge class="pp__badge" :name="p.name" :path="p.path" :hue="ws.projectPrefs[p.path]?.color" /></template>
        <template #meta>
          <span class="pp__mono">{{ p.path }}</span>
          <span v-for="n in notes(p)" :key="n">{{ n }}</span>
        </template>
      </SettingsItem>
    </SettingsGroup>
  </SettingsSection>
</template>

<style scoped>
.pp__path { font-family: var(--font-mono); font-size: var(--text-xs); overflow-wrap: anywhere; }
.pp__mono { font-family: var(--font-mono); font-size: 11px; }
.pp-list .pp__badge { width: 28px; height: 28px; border-radius: var(--radius-sm); }
.pp__anchor { scroll-margin-top: var(--space-5); }

.pp__msg { margin: 0; padding: var(--space-4); font-size: var(--text-sm); color: var(--fg-subtle); text-wrap: pretty; }
.pp__msg.is-error { color: var(--ripe-error-fg); }

.pp__link { font: inherit; color: var(--accent-ink); border-radius: var(--radius-xs); }
.pp__link:hover { text-decoration: underline; text-underline-offset: 3px; }

.pp__field {
  width: 220px;
  max-width: 100%;
  height: 28px;
  padding: 0 10px;
  font: inherit;
  font-size: var(--text-sm);
  color: var(--fg);
  background: var(--bg-inset);
  border: 0;
  border-radius: var(--radius-sm);
  box-shadow: inset 0 0 0 1px var(--line);
  transition: box-shadow var(--dur-fast) var(--ease-out);
}
.pp__field:hover:not(:focus) { box-shadow: inset 0 0 0 1px var(--line-strong); }
.pp__field:focus-visible { outline: none; }
.pp__field:focus { box-shadow: inset 0 0 0 1px var(--accent-line), 0 0 0 3px var(--accent-soft); }
.pp__field::placeholder { color: var(--fg-faint); }

.pp__hues { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--space-2); }
.pp__hue {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: oklch(0.72 0.13 var(--badge-hue));
  outline: 2px solid transparent;
  outline-offset: 2px;
  transition: outline-color var(--dur-fast) var(--ease-out);
}
.pp__hue:hover { outline-color: var(--line-strong); }
.pp__hue.is-on { outline-color: var(--fg); }
.pp__hue:focus-visible { outline-color: var(--focus-ring); }
.pp__hues :deep(.btn[aria-pressed='true']) { color: var(--fg); }
</style>
