<script setup lang="ts">
import { ExternalLink, RefreshCw, TriangleAlert } from 'lucide-vue-next'
import type { LspServer, LspServerId } from '~/types/ipc'
import { useLanguageServers } from '~/lsp/store'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { call, openExternal } from '~/composables/useBackend'
import { isEnvPath } from '~/utils/envPath'
import { baseName } from '~/utils/paths'
import LoginTerminal from './LoginTerminal.vue'
import SettingsGroup from './SettingsGroup.vue'
import SettingsItem from './SettingsItem.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsStatus from './SettingsStatus.vue'
import SettingsSwitch from './SettingsSwitch.vue'

/**
 * Settings > Editor, code intelligence: language servers on or off, whether the folder in view lets them run
 * (they can run its code), which are installed, and installing one with its own installer in a terminal the
 * user watches.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const store = useLanguageServers()

const LANGUAGES = computed<Record<LspServerId, string>>(() => ({
  typescript: t('agents.languageServers.typescript'),
  rust: 'Rust',
  python: 'Python',
  go: 'Go',
  clangd: t('agents.languageServers.clangd'),
  csharp: 'C#',
  java: 'Java',
  vue: 'Vue',
}))

const project = computed(() => ws.activeProject)
/** The folder in view: a chat's worktree, or the project. */
const folder = computed(() => threads.workdir ?? project.value?.path)
const remote = computed(() => isEnvPath(folder.value))
/** Whose answer that folder goes by (`setConsent`): its project's, or its own. Not known until looked at. */
const answers = computed(() => (folder.value ? store.folders[folder.value]?.project : undefined))
/** That folder answers for itself alone. */
const alone = computed(() => !!answers.value && answers.value !== project.value?.path)
const consentName = computed(() => (alone.value ? baseName(answers.value!) : project.value?.name ?? ''))
const allowed = computed(() => !!folder.value && store.consentOf(folder.value) === true)
const consentHint = computed(() => {
  if (remote.value) return t('agents.languageServers.remoteHint')
  const parts: string[] = []
  if (alone.value) parts.push(t('agents.languageServers.folderHint'))
  else if (answers.value && project.value?.isGit && (project.value.vcs ?? 'git') === 'git') parts.push(t('agents.languageServers.worktreesHint'))
  if (!ws.editorLanguageServers) parts.push(t('agents.languageServers.offHint'))
  return parts.join(' ') || undefined
})
function allow(on: boolean) {
  if (folder.value) store.setConsent(folder.value, on)
}

interface Job {
  server: LspServer
  phase: 'running' | 'checking' | 'failed'
  note: string
  attempt: number
}
const job = ref<Job | null>(null)

function install(server: LspServer) {
  job.value = { server, phase: 'running', note: '', attempt: (job.value?.attempt ?? 0) + 1 }
}
const startInstall = (server: LspServerId) => (cols: number, rows: number) => call('lsp_install', { server, cols, rows, roots: store.openRoots() })

async function onExit(code: number | null) {
  const j = job.value
  if (!j || j.phase !== 'running') return
  j.phase = 'checking'
  await store.load(true)
  if (job.value !== j) return
  if (store.servers?.find(s => s.id === j.server.id)?.installed) {
    job.value = null
    return
  }
  j.phase = 'failed'
  j.note = code === 0
    ? t('agents.cli.installedNotFound', { name: j.server.name })
    : code === null
      ? t('agents.cli.installerStopped')
      : t('agents.cli.installerExited', { code })
}
async function closeJob() {
  const id = job.value?.server.id
  job.value = null
  await nextTick()
  // The button that had the keyboard is gone, and Install is back.
  document.querySelector<HTMLElement>(`[data-install="${id}"]`)?.focus()
}
function onFailed(message: string) {
  if (!job.value) return
  job.value.phase = 'failed'
  job.value.note = t('agents.languageServers.cantStart', { message: message.replace(/\.$/, '') })
}

function help(server: LspServer) {
  void openExternal(server.helpUrl).catch(() => {})
}

onMounted(() => void store.load(true))
</script>

<template>
  <SettingsGroup :title="t('settings.editor.intelligence')">
    <SettingsRow :label="t('settings.editor.servers')" :hint="t('settings.editor.serversHint')">
      <template #default="{ labelId }">
        <SettingsSwitch :model-value="ws.editorLanguageServers" :labelledby="labelId" @update:model-value="v => ws.setEditor({ editorLanguageServers: v })" />
      </template>
    </SettingsRow>
    <SettingsRow v-if="project" sub :label="t('agents.languageServers.allowIn', { name: consentName })" :hint="consentHint">
      <template v-if="!remote && answers" #default="{ labelId }">
        <SettingsSwitch :model-value="allowed" :labelledby="labelId" @update:model-value="allow" />
      </template>
    </SettingsRow>
  </SettingsGroup>

  <SettingsGroup :title="t('agents.languageServers.servers')">
    <template #actions>
      <UiButton size="sm" variant="ghost" :loading="store.loading" @click="store.load(true)">
        <RefreshCw v-if="!store.loading" />{{ t('agents.languageServers.lookAgain') }}
      </UiButton>
    </template>

    <p v-if="store.error" class="ls-note is-error selectable" role="alert">{{ t('agents.languageServers.failed', { error: store.error }) }}</p>
    <p v-else-if="!store.servers" class="ls-note" role="status">{{ t('agents.languageServers.looking') }}</p>

    <template v-if="store.servers">
      <SettingsItem
        v-for="s in store.servers"
        :key="s.id"
        :name="`${LANGUAGES[s.id]} ${s.name}`"
        :meta-mono="!!(s.installed ? s.path : s.install)"
        :keywords="(s.installed ? s.path : s.install) ?? undefined"
      >
        <template #name>{{ LANGUAGES[s.id] }}<span class="ls-server">{{ s.name }}</span></template>
        <template #meta>
          <bdi v-if="s.installed && s.path" class="selectable">{{ s.path }}</bdi>
          <span v-else-if="!s.installed && s.install" class="selectable">{{ s.install }}</span>
          <span v-else-if="!s.installed">{{ t('agents.languageServers.noInstaller') }}</span>
        </template>

        <SettingsStatus v-if="s.installed" tone="good">{{ t('agents.cli.installed') }}</SettingsStatus>
        <template v-else-if="s.install">
          <UiButton
            v-if="job?.server.id !== s.id"
            size="sm"
            :data-install="s.id"
            :disabled="!!job && job.phase !== 'failed'"
            :aria-label="t('agents.cli.installNamed', { name: s.name })"
            @click="install(s)"
          >{{ t('common.actions.install') }}</UiButton>
        </template>
        <UiButton v-else size="sm" variant="ghost" :aria-label="t('agents.cli.howToInstallNamed', { name: s.name })" @click="help(s)"><ExternalLink />{{ t('agents.cli.howToInstall') }}</UiButton>

        <template v-if="job?.server.id === s.id" #below>
          <!-- The installer, running in place -->
          <section class="job" :aria-label="t('agents.cli.installNamed', { name: s.name })">
            <header class="job__head">
              <span class="job__status" role="status">
                <TriangleAlert v-if="job.phase === 'failed'" class="job__warn" aria-hidden="true" />
                <span v-else class="ring" :class="{ 'ring--work': job.phase === 'running' }" aria-hidden="true" />
                <span class="job__title">
                  {{ job.phase === 'running' ? t('agents.cli.installing', { name: s.name }) : job.phase === 'checking' ? t('agents.languageServers.checking', { name: s.name }) : t('agents.languageServers.missing', { name: s.name }) }}
                </span>
              </span>
              <span v-if="job.phase !== 'checking'" class="job__actions">
                <template v-if="job.phase === 'failed'">
                  <UiButton size="sm" @click="install(s)">{{ t('common.actions.retry') }}</UiButton>
                  <UiButton size="sm" variant="ghost" @click="help(s)"><ExternalLink />{{ t('agents.cli.howToInstall') }}</UiButton>
                </template>
                <UiButton size="sm" variant="ghost" @click="closeJob">{{ job.phase === 'running' ? t('common.actions.cancel') : t('common.actions.close') }}</UiButton>
              </span>
            </header>

            <p v-if="job.phase === 'failed'" class="job__note selectable" role="alert">{{ job.note }} {{ t('agents.cli.outputKept') }}</p>

            <div class="job__term">
              <LoginTerminal
                :key="job.attempt"
                :start="startInstall(s.id)"
                :label="t('agents.cli.installer', { name: s.name })"
                :rows="10"
                @exit="onExit"
                @failed="onFailed"
              />
            </div>
            <p v-if="job.phase === 'running'" class="job__hint">{{ t('agents.cli.answerInstaller') }}</p>
          </section>
        </template>
      </SettingsItem>
    </template>
  </SettingsGroup>
</template>

<style scoped>
.ls-server {
  font-family: var(--font-mono);
  font-variant-ligatures: none;
  font-size: 11px;
  font-weight: 400;
  color: var(--fg-faint);
}
.ls-note { margin: 0; padding: var(--space-3) var(--space-4); font-size: var(--text-sm); color: var(--fg-subtle); text-wrap: pretty; }
.ls-note.is-error { color: var(--ripe-error-fg); }

/* The installer: a terminal under the server's row. */
.job {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-canvas);
  overflow: hidden;
}
.job__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-height: 38px;
  padding: var(--space-1) var(--space-2) var(--space-1) var(--space-3);
}
.job__status { flex: 1 1 200px; min-width: 0; display: flex; align-items: center; gap: var(--space-2); }
.job__title { min-width: 0; font-size: var(--text-sm); font-weight: 560; overflow-wrap: anywhere; }
.job__actions { flex: none; display: inline-flex; align-items: center; gap: var(--space-1); }
.job__warn { flex: none; width: 14px; height: 14px; stroke-width: 1.85; color: var(--ripe-error); }
.job__note {
  margin: 0;
  padding: 0 var(--space-3) var(--space-2);
  font-size: var(--text-xs);
  color: var(--ripe-error-fg);
  text-wrap: pretty;
}
.job__term { border-top: 1px solid var(--line-soft); background: var(--term-bg); }
.job__hint {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border-top: 1px solid var(--line-soft);
  font-size: var(--text-xs);
  color: var(--fg-subtle);
  text-wrap: pretty;
}
.ring {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1.75px solid var(--fg-subtle);
  border-right-color: transparent;
  animation: ls-turn 0.7s linear infinite;
}
.ring--work { border-color: var(--ripe-running); border-right-color: transparent; }
@keyframes ls-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ring { animation-duration: 2s; } }
</style>
