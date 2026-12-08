<script setup lang="ts">
import { Plus } from 'lucide-vue-next'
import type { McpServerConfig } from '~/types/ipc'
import { useMcp } from '~/stores/mcp'
import { useWorkspace } from '~/stores/workspace'
import { OPEN_PAGE, useSettingsQuery } from '~/composables/settingsSearch'
import SettingsSection from './SettingsSection.vue'
import SettingsGroup from './SettingsGroup.vue'
import McpServerList from './McpServerList.vue'
import McpServerForm from './McpServerForm.vue'

/**
 * Settings > MCP servers: the tool servers every chat on this computer is offered, each on a page of its
 * own (`ws.settingsPage` = its name, `+new` while adding one). A project's own are on its page under
 * Projects. The agents' own settings (Claude Code's ~/.claude.json and .mcp.json, Codex's config.toml)
 * keep working beside these.
 */
const { t } = useI18n()
const ws = useWorkspace()
const mcp = useMcp()
const query = useSettingsQuery()
/** In a settings search: going to this page first (the results are another copy of it). */
const openPage = inject(OPEN_PAGE, null)

const NEW_SERVER = '+new'
/** The server page showing; a search always shows the list. */
const page = computed(() => (query.value ? null : ws.settingsPage))
const adding = computed(() => page.value === NEW_SERVER)
const server = computed<McpServerConfig | null>(() => {
  if (!page.value) return null
  if (adding.value) {
    return {
      id: '', name: '', project: null, enabled: true, agents: ['claude', 'codex', 'opencode'],
      transport: 'stdio', command: '', args: [], env: [], url: '', headers: [],
    }
  }
  return mcp.global.find(s => s.name === page.value) ?? null
})

onMounted(() => { void mcp.load() })
/* A server that is not there (removed, renamed, a stale link): back to the list. */
watchEffect(() => {
  if (page.value && !adding.value && mcp.loaded && !server.value) ws.settingsPage = null
})
watch(page, async () => {
  await nextTick()
  document.querySelector('.settings__scroll')?.scrollTo({ top: 0 })
})

function open(name: string | null) {
  openPage?.()
  ws.settingsPage = name ?? NEW_SERVER
}
</script>

<template>
  <SettingsSection
    v-if="page"
    :title="adding ? t('settings.mcp.newServer') : page"
    :crumbs="[{ label: t('settings.nav.mcp'), onClick: () => { ws.settingsPage = null } }]"
  >
    <template v-if="!adding" #description>
      <i18n-t keypath="settings.mcp.toolsAs" scope="global">
        <template #tool><code>mcp__{{ page }}__tool</code></template>
      </i18n-t>
    </template>
    <McpServerForm v-if="server" :key="page" :server="server" :project="null" @done="ws.settingsPage = null" />
    <SettingsGroup v-else-if="mcp.loadError">
      <p class="mcp__msg selectable" role="alert">{{ t('settings.mcp.loadError') }} {{ mcp.loadError }}</p>
    </SettingsGroup>
  </SettingsSection>

  <SettingsSection v-else :title="t('settings.nav.mcp')" :description="t('settings.mcp.description')">
    <template #actions>
      <UiButton size="sm" @click="open(null)"><Plus aria-hidden="true" />{{ t('settings.mcp.add') }}</UiButton>
    </template>
    <McpServerList :project="null" @open="open">
      <template #note>
        <i18n-t keypath="settings.mcp.foot" scope="global">
          <template #claudeJson><code>~/.claude.json</code></template>
          <template #mcpJson><code>.mcp.json</code></template>
          <template #configToml><code>config.toml</code></template>
          <template #projects><button type="button" class="mcp__link" @click="ws.openSettings('projects', ws.activeProjectPath ?? undefined)">{{ t('settings.nav.projects') }}</button></template>
        </i18n-t>
      </template>
    </McpServerList>
  </SettingsSection>
</template>

<style scoped>
.mcp__msg { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); color: var(--ripe-error-fg); }
.mcp__link { font: inherit; color: var(--accent-ink); border-radius: var(--radius-xs); }
.mcp__link:hover { text-decoration: underline; text-underline-offset: 3px; }
:deep(.sgroup__note code) { font-size: 11px; color: var(--fg-muted); }
</style>
