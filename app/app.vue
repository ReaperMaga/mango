<script setup lang="ts">
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'
import { useUpdater } from '~/stores/updater'
import { useEnvironments } from '~/stores/environments'
import { useBrowser } from '~/stores/browser'
import { useWindows } from '~/stores/windows'
import { useConnectivity } from '~/stores/connectivity'
import { on, appWindow } from '~/composables/useBackend'
import { usePluginRuntime } from '~/plugin-host/runtime'
import { hooksStartWith } from '~/plugin-host/fileHooks'
import PluginLayers from '~/plugin-host/ui/PluginLayers.vue'

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const updater = useUpdater()
const win = useWindows()
/** The window shows its projects and open chats. */
const ready = ref(false)
/** Every saved chat is here too. */
const loaded = ref(false)
const nuxtApp = useNuxtApp()
const buildVersion = useBuildInfo().version
// Remote projects' chats, kept in their environments: looked at once the chats and projects are loaded.
useRemoteChatSync(loaded)
// Which environments' servers are reachable; what a dropped connection broke picks up when one is back.
const connectivity = useConnectivity()
onMounted(() => { void connectivity.start() })
onBeforeUnmount(() => connectivity.stop())

onMounted(async () => {
  // First what the other windows hold: this window loads only the chats it owns (stores/windows.ts).
  await win.start()
  await threads.load()
  // The Orchestrator's runs, after the chats their teams work in.
  await Promise.all([useOrchestrator().load(), useSlices().load()])
  await ws.init()
  // Claim the open projects (a new window takes its project over from the window that had it).
  win.follow()
  ready.value = true
  // Updates are the main window's business: one prompt, not one per window.
  if (win.isMain) updater.start()
  // Drops the webviews a reloaded UI left behind, then listens for pages and agents.
  void useBrowser().init()
  // The rest needs every chat, not only the open ones (`threads.whenLoaded`). Plugins too: they may look at any chat.
  const all = threads.whenLoaded()
  hooksStartWith(all.then(() => usePluginRuntime().start({ app: nuxtApp.vueApp, version: buildVersion })))
  await all
  loaded.value = true
  useOrchestrator().reopen()
  useSlices().reopen()
})

useShortcuts()
useAutoSave()
useIdleCompaction()
useServerSync(ready)

/* The window's title is the project it shows (the taskbar, Alt+Tab and window previews read it). */
watch(() => ws.activeProject?.name, (name) => {
  void appWindow.setTitle(name || 'Mango').catch(() => {})
}, { immediate: true })

/* Something this window could not take over (a chat still running in another window). */
watch(() => win.refused, (reason) => {
  if (!reason) return
  ws.notice(t('shell.windows.openedElsewhere'), reason)
  win.refused = null
})

/* An agent run probably changed files: let the changes panel catch up. */
function onFilesChanged(e: Event) {
  const path = (e as CustomEvent<{ path?: string }>).detail?.path
  import('~/stores/git').then(m => m.refreshGit(path)).catch(() => {})
}
onMounted(() => window.addEventListener('mango:files-changed', onFilesChanged))
onBeforeUnmount(() => window.removeEventListener('mango:files-changed', onFilesChanged))

/* A `mango://join/…` link was opened: Settings > Environments, with the join dialog filled in. */
let unlistenJoin: (() => void) | undefined
onMounted(async () => {
  // The backend repeats a link that started the app (the page may not have listened yet): act on each link once.
  const seen = new Map<string, number>()
  // The main window shows the join dialog (the backend brings it to the front).
  if (!win.isMain) return
  unlistenJoin = await on('envs://join', ({ link }) => {
    const now = Date.now()
    if (now - (seen.get(link) ?? -Infinity) < 15_000) return
    seen.set(link, now)
    useEnvironments().openJoin(link)
  })
})
onBeforeUnmount(() => unlistenJoin?.())
</script>

<template>
  <div class="app" :class="{ 'is-ready': ready }" :style="{ '--side-w': `${ws.sidebarWidth}px` }">
    <AppTitlebar :inert="!!ws.layoutDraft" />
    <main class="app__body">
      <template v-if="ready">
        <WelcomeHub v-if="!ws.hasProject" />
        <template v-else>
          <AppLayoutBuilder v-if="ws.layoutDraft" />
          <AppWorkspace />
          <AppStatusBar v-if="ws.placement.widgets.length" :inert="!!ws.layoutDraft" />
        </template>
      </template>
    </main>
    <OrchestratorImportDialog />
    <ProjectNewProjectDialog />
    <ProjectCloneDialog />
    <ProjectLoreInitDialog />
    <ProjectOpenEnvFolderDialog />
    <SetupGettingStarted />
    <UsageDialog />
    <RunConfigsDialog />
    <ConfirmDialog />
    <WorktreesRemoveDialog />
    <OpenWhereDialog />
    <SettingsView />
    <CommandPalette />
    <UiImageViewer />
    <PluginLayers />
  </div>
</template>

<style scoped>
.app {
  --side: var(--side-w);
  display: grid;
  grid-template-rows: var(--titlebar-h) 1fr;
  height: 100vh;
  background: var(--paint-ground);
}
.app__body {
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  display: flex;
}
/* A small window keeps more of itself for the chat. */
@media (max-width: 1100px) { .app { --side: min(var(--side-w), 256px); } }
</style>
