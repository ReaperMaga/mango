<script setup lang="ts">
import PluginStatusItems from '~/plugin-host/ui/PluginStatusItems.vue'
import { ChevronDown, Copy, FolderGit2, GitBranch, Minus, PanelLeft, Square, SquareTerminal, Undo2, X } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useUsage } from '~/stores/usage'
import { useGit } from '~/stores/git'
import { useWindows } from '~/stores/windows'
import { appWindow, isTauri } from '~/composables/useBackend'
import { useForge } from '~/stores/forge'
import { isEnvPath } from '~/utils/envPath'
import { vcsTerms } from '~/utils/vcs'
import { sameFolder, useWorktrees } from '~/composables/useWorktrees'
import { worktreeName } from '~/utils/worktrees'

/**
 * The title bar, on the window's ground: over the sidebar its button and Mango's mark, over the sheet the project and
 * its branch, at the right what needs you, the run configuration, the terminal and the window's own buttons.
 */
const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const usage = useUsage()
const win = useWindows()
const native = ref(false)
/* macOS draws its own traffic lights over the left of the titlebar (tauri.macos.conf.json). */
const mac = ref(false)

/* Limits are read now and then in the background (it spends no quota), so an early reset is noticed
   while you work, not only when you open Usage. */
const USAGE_POLL_MS = 15 * 60_000
let usageTimer: ReturnType<typeof setInterval> | undefined
let usageFirst: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  native.value = isTauri()
  mac.value = native.value && /Mac/.test(navigator.platform)
  usageFirst = setTimeout(() => void usage.refreshReadable(), 4000)
  usageTimer = setInterval(() => void usage.refreshReadable(true), USAGE_POLL_MS)
})
onBeforeUnmount(() => { clearTimeout(usageFirst); clearInterval(usageTimer) })
/* A project in another place (this computer, or an environment) has other agents' accounts: read theirs. */
watch(() => usage.place, (now, before) => { if (before !== undefined && now !== before) void usage.refreshReadable() })

/* The maximize button shows Restore while the window is maximized. */
const maximized = ref(false)
let stopWatch: (() => void) | undefined
onMounted(async () => { stopWatch = await appWindow.watchMaximized(m => { maximized.value = m }) })
onBeforeUnmount(() => stopWatch?.())

/** A window on one chat (stores/windows.ts): no project menu, a way back to the main window instead. */
const chatWindow = computed(() => win.spec.kind === 'chat')
/** The sidebar is open under the bar's left part: the project then starts where the sheet does. */
const beside = computed(() => !!ws.settings || !chatWindow.value && ws.hasProject && ws.sidebarOpen && !ws.focusMode && (ws.layoutDraft ?? ws.placement).sidebar === 'left')
const ownBusy = computed(() => win.spec.kind === 'chat' && threads.isBusyChat(win.spec.threadId))

/* A folder on this computer brings its branch when it opens; a remote one's comes from git in the
   environment: read it when the project becomes active and when the window comes back. */
const git = useGit()
function readRemoteBranch() {
  const path = ws.activeProjectPath
  if (isEnvPath(path) && document.visibilityState === 'visible') git.poll(path!)
}
watch(() => ws.activeProjectPath, readRemoteBranch, { immediate: true })
onMounted(() => window.addEventListener('focus', readRemoteBranch))
onBeforeUnmount(() => window.removeEventListener('focus', readRemoteBranch))

/*
 * The working copy in view: the active chat's worktree, or the project folder. The branch shown
 * (and switched) is that one's, so a chat working in its own worktree shows its own branch.
 */
const workdir = computed(() => threads.workdir ?? ws.activeProjectPath)
const branch = computed(() => {
  const at = workdir.value
  if (at && at !== ws.activeProjectPath) return git.status(at)?.branch ?? threads.activeThread?.branch ?? null
  return ws.activeProject?.branch ?? null
})
/* A worktree's status is read when it comes into view, so its branch is right from the start. */
watch(workdir, (at) => { if (at && at !== ws.activeProjectPath && !git.status(at)) git.poll(at) }, { immediate: true })

/*
 * The Worktrees widget beside the branch (Workspaces for Unity VCS; never for Lore): where the working copy
 * in view is, without the branch that already stands beside it, and how many linked worktrees there are.
 * It follows the chat in view through `threads.workdir`, popup open or not.
 */
const wts = useWorktrees()
// The count needs the project's list: read once per project (the popup reads it again as it opens).
watch(() => [ws.activeProjectPath, wts.supported.value] as const, ([path, on]) => {
  if (path && on && !git.repo(path)?.worktrees) void git.loadWorktrees(path)
}, { immediate: true })
const inTree = computed(() => !!workdir.value && !!ws.activeProjectPath && !sameFolder(workdir.value, ws.activeProjectPath))
const treeCount = computed(() => wts.linked.value.length)
/** The worktree's folder, when it says something its branch doesn't. */
const treeFolder = computed(() => {
  if (!inTree.value || !workdir.value) return null
  const leaf = worktreeName(workdir.value)
  return leaf === (branch.value ?? '').replace(/[\\/]/g, '-') ? null : leaf
})
/** In a worktree its name, otherwise how many there are. Without any the button stays away (the branch's popup makes the first). */
const treeLabel = computed(() => (inTree.value
  ? treeFolder.value ?? (wts.compares.value ? t('worktrees.widget.worktree') : t('worktrees.widget.workspace'))
  : t(wts.compares.value ? 'worktrees.widget.count' : 'worktrees.widget.countUnity', treeCount.value)))
const treeTitle = computed(() => [
  inTree.value
    ? t(wts.compares.value ? 'worktrees.widget.inWorktree' : 'worktrees.widget.inWorkspace', { name: worktreeName(workdir.value ?? '') })
    : t('worktrees.widget.inProject'),
  workdir.value,
  treeCount.value
    ? t(wts.compares.value ? 'worktrees.widget.linked' : 'worktrees.widget.linkedUnity', treeCount.value)
    : t(wts.compares.value ? 'worktrees.widget.none' : 'worktrees.widget.noneUnity'),
].filter(Boolean).join('\n'))
const treeAria = computed(() => ws.withKey(treeTitle.value.split('\n').filter((_, i) => i !== 1).join(', '), 'worktrees'))

/*
 * The project's repository on GitHub or GitLab, read from its git remotes (no network) when the project
 * comes into view and when the window comes back, so a remote added meanwhile shows up in the tool window.
 */
const forge = useForge()
function readRepoLink() {
  const path = ws.activeProjectPath
  if (!path || !ws.activeProject?.isGit || document.visibilityState !== 'visible') return
  void forge.read(path)
}
watch(() => [ws.activeProjectPath, ws.activeProject?.isGit], readRepoLink, { immediate: true })
onMounted(() => window.addEventListener('focus', readRepoLink))
onBeforeUnmount(() => window.removeEventListener('focus', readRepoLink))
/* After the branch's name: what is waiting to be fetched, or to be pushed. Changed files are the Changes tab's count. */
const gitStatus = computed(() => git.status(workdir.value))
const ahead = computed(() => gitStatus.value?.ahead ?? 0)
const behind = computed(() => gitStatus.value?.behind ?? 0)
const changed = computed(() => gitStatus.value?.files.length ?? 0)
const sync = computed(() => (behind.value ? t('shell.titlebar.pull', { n: behind.value }) : ahead.value ? t('shell.titlebar.push', { n: ahead.value }) : ''))
/* Which version control the working copy in view is under, for the tooltip; nothing until it is known. */
const vcs = computed(() => (gitStatus.value?.isRepo
  ? gitStatus.value.vcs
  : workdir.value === ws.activeProjectPath ? ws.activeProject?.vcs ?? null : null))
const branchTitle = computed(() => {
  const bits = [
    ahead.value ? t('shell.titlebar.toPush', ahead.value) : '',
    behind.value ? t('shell.titlebar.toPull', behind.value) : '',
    changed.value ? t('shell.titlebar.changed', changed.value) : '',
  ].filter(Boolean)
  const name = branch.value ? t('shell.sidebar.branch', { branch: branch.value }) : t('shell.titlebar.branches')
  const line = bits.length ? `${name} (${bits.join(', ')})` : name
  return vcs.value ? `${line}\n${t('git.panel.vcs', { name: vcsTerms(vcs.value).name })}` : line
})
</script>

<template>
  <header class="tb" :class="{ 'is-mac': mac, 'has-side': beside }" data-tauri-drag-region @dblclick.self="appWindow.toggleMaximize()">
    <div class="tb__l" data-tauri-drag-region>
      <UiIconButton
        v-if="!chatWindow && ws.hasProject"
        :label="ws.settings ? t('settings.backToChats') : ws.sidebarOpen && !ws.focusMode ? t('shell.sidebar.hide') : t('shell.sidebar.show')"
        :shortcut="ws.settings ? 'Esc' : ws.keyLabel('sidebar')"
        @click="ws.settings ? ws.settings = null : ws.toggleSidebar()"
      >
        <PanelLeft />
      </UiIconButton>
      <span class="tb__logo" data-tauri-drag-region><UiMangoMark :size="16" /><span class="m-name">Mango</span></span>
    </div>

    <div class="tb__c" data-tauri-drag-region>
      <template v-if="ws.hasProject">
        <!-- A chat window: its project, as a plain label. -->
        <span v-if="chatWindow" class="tb__still" :title="ws.activeProject?.path"><UiProjectBadge /><span class="m-name m-cut">{{ ws.activeProject?.name }}</span></span>
        <AppProjectMenu v-else v-slot="{ toggle, open }" kind="switch">
          <UiButton variant="ghost" size="sm" class="tb__project" aria-haspopup="menu" :aria-expanded="open" :title="open ? undefined : ws.activeProject?.path" @click="toggle()">
            <UiProjectBadge /><span class="m-name m-cut">{{ ws.activeProject?.name ?? t('shell.titlebar.noProject') }}</span><ChevronDown class="btn__chev" />
          </UiButton>
        </AppProjectMenu>
        <GitBranchPopup v-if="ws.activeProject?.isGit" :path="workdir">
          <template #default="{ toggle, open }">
            <UiButton variant="ghost" size="sm" class="tb__branch" aria-haspopup="dialog" :aria-expanded="open" :aria-label="branchTitle" :title="open ? undefined : branchTitle" @click="toggle">
              <GitBranch />
              <!-- Unity VCS branches are paths: when space runs out, keep the end (…/feature/x) in view. -->
              <span class="m-cut" :class="{ 'is-path': branch?.startsWith('/') }"><bdi>{{ branch ?? t('shell.titlebar.detached') }}</bdi></span>
              <span v-if="sync" class="m-quiet tb__more">{{ sync }}</span>
              <ChevronDown class="btn__chev" />
            </UiButton>
          </template>
        </GitBranchPopup>
        <!-- The worktree in view, or how many the project has. -->
        <WorktreesPopup v-if="ws.activeProject?.isGit && wts.supported.value">
          <template #default="{ toggle, open }">
            <UiButton v-show="treeCount || inTree || open" variant="ghost" size="sm" class="tb__trees" aria-haspopup="dialog" :aria-expanded="open" :aria-label="treeAria" :title="open ? undefined : treeTitle" @click="toggle">
              <FolderGit2 /><span class="m-cut tb__more">{{ treeLabel }}</span><ChevronDown class="btn__chev" />
            </UiButton>
          </template>
        </WorktreesPopup>
        <PluginStatusItems location="project" />
      </template>
    </div>

    <div class="tb__r" data-tauri-drag-region>
      <UiButton v-if="chatWindow" variant="ghost" size="sm" :disabled="ownBusy" :title="ownBusy ? t('shell.titlebar.returnBusy') : t('shell.titlebar.returnTitle')" @click="win.returnChat()">
        <Undo2 />{{ t('shell.windows.return') }}
      </UiButton>
      <PluginStatusItems location="titlebar" />
      <UpdateIndicator />
      <AppActivity />
      <OrchestratorInbox v-if="!chatWindow" />
      <template v-if="ws.hasProject">
        <RunWidget v-if="!chatWindow" />
        <UiIconButton :label="t('shell.tools.terminal')" :shortcut="ws.keyLabel('terminal')" :active="ws.terminalOpen" @click="ws.toggleTerminal()"><SquareTerminal /></UiIconButton>
      </template>
      <!-- The main window alone looks at the server (useServerSync). -->
      <AppServer v-if="win.isMain" />

      <div v-if="native && !mac" class="tb__win">
        <button type="button" :aria-label="t('shell.titlebar.minimize')" @click="appWindow.minimize()"><Minus /></button>
        <button type="button" :aria-label="maximized ? t('shell.titlebar.restore') : t('shell.titlebar.maximize')" @click="appWindow.toggleMaximize()"><Copy v-if="maximized" /><Square v-else /></button>
        <button type="button" class="is-close" :aria-label="t('common.actions.close')" @click="appWindow.close()"><X /></button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.tb { position: relative; z-index: 20; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; height: var(--titlebar-h); }
.tb.has-side { grid-template-columns: var(--side) minmax(0, 1fr) auto; }
/* The sidebar's button stands on the icon edge (16) and stays there when the sidebar goes. */
.tb__l { display: flex; align-items: center; gap: 4px; min-width: 0; padding-left: 10px; }
.tb__logo { display: flex; align-items: center; gap: 8px; padding: 0 8px 0 6px; }
.icon-btn + .tb__logo { padding-left: 2px; }
/* Room for the native traffic lights (three 12px buttons from x 14). */
.is-mac .tb__l { padding-left: 76px; }
.tb__c { container: top / inline-size; display: flex; align-items: center; gap: 4px; min-width: 0; padding-left: 9px; }
.tb__c :deep(> .menu), .tb__c > * { min-width: 0; }
.tb__c > :first-child { flex: none; max-width: 60%; }
.tb__project { max-width: 100%; color: var(--fg); }
.tb__still { display: flex; align-items: center; gap: 8px; height: var(--h-row); padding: 0 8px; }
.tb__c .btn { min-width: 0; max-width: 100%; }
.tb__c .btn .m-cut { min-width: 0; }
.tb__branch .is-path { direction: rtl; text-align: left; }
.tb__more { flex: none; }
.tb__trees .tb__more { flex: 0 1 auto; }
@container top (max-width: 460px) { .tb__branch .tb__more, .tb__trees .tb__more { display: none; } }
.tb__r { display: flex; align-items: center; gap: 2px; min-width: 0; padding-right: 8px; }
.tb__r:has(.tb__win) { padding-right: 0; }
.tb__win { display: flex; margin-left: 8px; }
.tb__win button { display: grid; place-items: center; width: 44px; height: var(--titlebar-h); color: var(--fg-muted); }
.tb__win svg { width: 14px; height: 14px; stroke-width: 1.5; }
.tb__win svg:is(.lucide-square, .lucide-copy) { width: 12px; height: 12px; }
.tb__win button:hover { background: var(--bg-hover); color: var(--fg); }
.tb__win .is-close:hover { background: var(--win-close); color: var(--win-close-fg); }
.tb__win button:focus-visible { outline-offset: -2px; }
</style>
