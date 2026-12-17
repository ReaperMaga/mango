<script setup lang="ts">
import PluginStatusItems from '~/plugin-host/ui/PluginStatusItems.vue'
import { pluginMenuItems } from '~/plugin-host/menus'
import { AppWindow, ArrowDown, ArrowUp, ChevronDown, Copy, Undo2, FolderCog, FolderGit2, FolderOpen, FolderPlus, FolderTree, GitBranch, GitFork, Github, Gitlab, MapPin, Minus, PanelLeftOpen, PencilLine, Search, Server, Square, X } from 'lucide-vue-next'
import { useWorkspace } from '~/stores/workspace'
import { useEnvironments } from '~/stores/environments'
import { useThreads } from '~/stores/threads'
import { useUsage } from '~/stores/usage'
import { useGit } from '~/stores/git'
import { useWindows } from '~/stores/windows'
import { appWindow, isTauri, openExternal } from '~/composables/useBackend'
import { openFolderFlow } from '~/composables/useShortcuts'
import type { MenuItem } from '~/types/ui'
import type { ProjectInfo } from '~/types/ipc'
import { useForge } from '~/stores/forge'
import { siteName } from '~/utils/forge'
import { isEnvPath } from '~/utils/envPath'
import { vcsTerms } from '~/utils/vcs'
import { useLore } from '~/stores/lore'
import { sameFolder, useWorktrees } from '~/composables/useWorktrees'
import { worktreeName } from '~/utils/worktrees'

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
const ownBusy = computed(() => win.spec.kind === 'chat' && threads.isBusyChat(win.spec.threadId))

/** The active project when it is a folder inside a remote environment. */
const remote = computed(() => remotePlace(ws.activeProjectPath))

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
const treeLabel = computed(() => {
  if (inTree.value) return treeFolder.value ?? (wts.compares.value ? t('worktrees.widget.worktree') : t('worktrees.widget.workspace'))
  return treeCount.value ? t('worktrees.widget.project') : (wts.compares.value ? t('worktrees.title') : t('worktrees.titleUnity'))
})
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
 * comes into view and when the window comes back, so a remote added meanwhile shows up. The forge store
 * keeps it for the tool windows' words too.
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
const repoLink = computed(() => {
  const link = ws.activeProject?.isGit && ws.activeProjectPath ? forge.links[ws.activeProjectPath] : null
  if (!link) return null
  const name = `${link.owner}/${link.repo}`
  return { url: `https://${link.host}/${name}`, label: t('shell.titlebar.openOn', { name, site: siteName(link.provider, link.host) }), gitlab: link.provider === 'gitlab' }
})

/* Where Open folder, New project and Clone put a project: chosen from its own menu, opened from the project menu. */
const envs = useEnvironments()
const where = computed(() => projectWhere())
const whereMenu = ref<{ show: () => void } | null>(null)
const whereMenuItems = computed(() => whereItems(where.value, w => ws.setWhere(w), () => envs.openView()))
// The saved servers name the places in the project menu (reading them is local and quick).
onMounted(() => { if (!envs.loaded) envs.load().catch(() => {}) })
function chooseWhere() {
  whereMenu.value?.show()
  void refreshEnvs()
}

/*
 * One list of projects: those open in this window first, in their own order (a dot marks them, the check
 * the one in view), then recent ones by last use, so every window can reach them (a window opened on one
 * project otherwise lists only that one). One open in another window brings that window forward.
 */
const RECENT_IN_MENU = 8
function projectItem(p: ProjectInfo, here: boolean): MenuItem {
  const place = remotePlace(p.path)
  const elsewhere = !here && !!win.projectElsewhere(p.path)
  // Moving a project with a chat at work (or its terminals open here) would cut them off: say why it waits instead.
  const blocked = here ? win.moveBlocker(p.path) : null
  // A window of its own is pointless for a window's only project, unless this is the main window.
  const ownWindow = !elsewhere && (!here || win.isMain || ws.openProjects.length > 1)
  return {
    label: p.name,
    // Beside the name: the branch, or for a remote project where it runs.
    aside: elsewhere ? t('shell.titlebar.elsewhere') : place?.where ?? (p.branch || undefined),
    asideIcon: elsewhere ? AppWindow : place ? Server : undefined,
    asideMono: !elsewhere && !place && !!p.branch,
    asideNear: true,
    icon: projectIcon(p.name, p.path, ws.projectPrefs[p.path]?.color),
    checked: here && p.path === ws.activeProjectPath,
    open: here,
    onSelect: here
      ? () => ws.setActiveProject(p.path)
      : () => void ws.openProjectAsking(p.path).catch((e: unknown) =>
          ws.notice(t('shell.titlebar.openFailed'), e instanceof Error ? e.message : String(e))),
    // Open here: close it. A recent one: take it off the list (one open in another window is that window's to close).
    remove: here
      ? { label: t('shell.titlebar.closeProject', { name: p.name }), onSelect: () => ws.closeProject(p.path) }
      : elsewhere ? undefined : { label: t('shell.titlebar.forget', { name: p.name }), onSelect: () => void ws.forgetProject(p.path) },
    action: ownWindow
      ? { label: t('shell.titlebar.openInNewWindow'), icon: AppWindow, disabled: !!blocked, reason: blocked?.hint, onSelect: () => win.openInNewWindow(p.path) }
      : undefined,
  }
}
const listedProjects = computed<MenuItem[]>(() => [
  ...ws.openProjects.map((p, i) => ({ ...projectItem(p, true), group: i === 0 ? t('shell.titlebar.openHere') : undefined })),
  ...ws.listedRecent
    .filter(p => !ws.openProjects.some(o => o.path === p.path))
    .slice(0, RECENT_IN_MENU)
    .map((p, i) => ({ ...projectItem(p, false), group: i === 0 ? t('shell.titlebar.recent') : undefined })),
])
/* Another window may have opened a project since this one read the list. */
function toggleProjects(toggle: () => void, open: boolean) {
  if (!open) void ws.refreshRecent()
  toggle()
}

/* The projects, then (in the menu's foot, one per row) what acts on projects: open, make, where they go, this one's settings. */
const projectItems = computed<MenuItem[]>(() => [
  ...listedProjects.value,
  { foot: true, label: t('shell.project.openFolder'), icon: FolderOpen, kbd: ws.keyLabel('open-folder'), onSelect: openFolderFlow },
  { foot: true, label: t('shell.project.newWindow'), icon: AppWindow, kbd: ws.keyLabel('new-window'), onSelect: () => win.openInNewWindow(null) },
  { foot: true, label: t('shell.project.new'), icon: FolderPlus, onSelect: () => (ws.dialog = 'new') },
  { foot: true, label: t('shell.project.clone'), icon: GitFork, onSelect: () => (ws.dialog = 'clone') },
  ...(envs.hosts.length
    ? [{ foot: true, label: t('shell.titlebar.goToItem'), aside: where.value ? envLabels(where.value.hostId, where.value.instance).where : t('shell.titlebar.thisComputer'), icon: MapPin, onSelect: chooseWhere }]
    : []),
  ...(ws.activeProject
    ? [
        { foot: true, label: t('shell.titlebar.projectSettings'), icon: FolderCog, onSelect: () => ws.openSettings('projects', ws.activeProject?.path) },
        ...(!isEnvPath(ws.activeProject.path) && ws.activeProject.vcs !== 'lore'
          ? [{ foot: true, label: t('shell.titlebar.loreInit'), icon: FolderGit2, onSelect: () => { const p = ws.activeProject; if (p) useLore().initFor = { path: p.path, name: p.name } } }]
          : []),
        ...pluginMenuItems('project', { projectPath: ws.activeProject.path }).map(it => ({ ...it, foot: true })),
      ]
    : []),
])

/* The quiet sync part of the branch widget: commits to push / pull and changed files of the working copy in view. */
const gitStatus = computed(() => git.status(workdir.value))
const ahead = computed(() => gitStatus.value?.ahead ?? 0)
const behind = computed(() => gitStatus.value?.behind ?? 0)
const changed = computed(() => gitStatus.value?.files.length ?? 0)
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
  <header class="tb" :class="{ 'tb--mac': mac, 'tb--workspace': ws.hasProject }" data-tauri-drag-region @dblclick.self="appWindow.toggleMaximize()">
    <div class="tb__left" data-tauri-drag-region>
      <UiMangoMark :size="18" class="tb__mark" />
      <!-- The sidebar hides from its own top row; while it is away, it comes back from here. -->
      <UiIconButton
        v-if="!chatWindow && ws.hasProject && !ws.sidebarOpen"
        class="tb__show-sb"
        :label="t('shell.sidebar.show')"
        :shortcut="ws.keyLabel('sidebar')"
        @click="ws.toggleSidebar()"
      >
        <PanelLeftOpen />
      </UiIconButton>

      <!-- A chat window: its project, as a plain label, and the way back. -->
      <template v-if="chatWindow">
        <span class="tb__widget tb__project tb__project--still" :title="ws.activeProject?.path">
          <UiProjectBadge v-if="ws.activeProject" size="sm" :name="ws.activeProject.name" :path="ws.activeProject.path" :hue="ws.projectPrefs[ws.activeProject.path]?.color" />
          <span class="tb__project-name">{{ ws.activeProject?.name ?? t('shell.titlebar.noProject') }}</span>
        </span>
      </template>
      <UiMenu v-else :items="projectItems" :width="340" :max-width="440" :search="t('shell.titlebar.findProject')" :label="t('shell.titlebar.projects')">
        <template #default="{ toggle, open }">
          <!-- The Where list opens from the project menu and hangs from the same button. -->
          <UiMenu ref="whereMenu" :items="whereMenuItems" :width="300" :label="t('shell.titlebar.goTo')">
            <template #default>
              <button type="button" class="tb__widget tb__project" :class="{ 'is-open': open }" aria-haspopup="menu" :aria-expanded="open" @click="toggleProjects(toggle, open)">
                <UiProjectBadge v-if="ws.activeProject" size="sm" :name="ws.activeProject.name" :path="ws.activeProject.path" :hue="ws.projectPrefs[ws.activeProject.path]?.color" />
                <span class="tb__project-name">{{ ws.activeProject?.name ?? t('shell.titlebar.noProject') }}</span>
                <ChevronDown class="tb__chev" />
              </button>
            </template>
          </UiMenu>
        </template>
      </UiMenu>

      <!-- A remote project: where it runs. Next to a branch it is just the server mark (the place is in
           its tooltip and the Environment tool window); a folder without git shows the place itself. -->
      <button
        v-if="remote"
        type="button"
        class="tb__widget tb__remote"
        :class="{ 'is-open': ws.toolPanel === 'env', 'is-compact': ws.activeProject?.isGit }"
        :title="t('shell.titlebar.remoteFolder', { where: remote.where, dir: remote.dir })"
        :aria-label="t('shell.titlebar.remote', { where: remote.where })"
        @click="ws.toggleEnv()"
      >
        <Server aria-hidden="true" />
        <span v-if="!ws.activeProject?.isGit" class="tb__remote-where">{{ remote.where }}</span>
      </button>
      <GitBranchPopup v-if="ws.activeProject?.isGit" :path="workdir">
        <template #default="{ toggle, open }">
          <button
            type="button"
            class="tb__widget tb__branch"
            :class="{ 'is-open': open }"
            aria-haspopup="dialog"
            :aria-expanded="open"
            :aria-label="branchTitle"
            :title="open ? undefined : branchTitle"
            @click="toggle"
          >
            <GitBranch class="tb__branch-icon" />
            <!-- Unity VCS branches are paths: when space runs out, keep the end (…/feature/x) in view. -->
            <span class="tb__branch-name" :class="{ 'tb__branch-path': branch?.startsWith('/') }"><bdi>{{ branch ?? t('shell.titlebar.detached') }}</bdi></span>
            <span v-if="ahead || behind || changed" class="tb__sync tabular">
              <span v-if="ahead" class="tb__sync-pill" :title="t('shell.titlebar.toPush', ahead)">
                <ArrowUp aria-hidden="true" />{{ ahead }}
              </span>
              <span v-if="behind" class="tb__sync-pill tb__sync-pill--behind" :title="t('shell.titlebar.toPull', behind)">
                <ArrowDown aria-hidden="true" />{{ behind }}
              </span>
              <span v-if="changed" class="tb__sync-pill" :title="t('shell.titlebar.changed', changed)">
                <PencilLine aria-hidden="true" />{{ changed }}
              </span>
            </span>
            <ChevronDown class="tb__chev" />
          </button>
        </template>
      </GitBranchPopup>
      <!-- Where the working copy in view is (the project folder or a worktree) and how many worktrees there are. -->
      <WorktreesPopup v-if="ws.activeProject?.isGit && wts.supported.value">
        <template #default="{ toggle, open }">
          <button
            type="button"
            class="tb__widget tb__trees"
            :class="{ 'is-open': open, 'is-in': inTree }"
            aria-haspopup="dialog"
            :aria-expanded="open"
            :aria-label="treeAria"
            :title="open ? undefined : treeTitle"
            @click="toggle"
          >
            <FolderGit2 v-if="inTree" class="tb__trees-icon" aria-hidden="true" />
            <FolderTree v-else class="tb__trees-icon" aria-hidden="true" />
            <span class="tb__trees-name" :class="{ 'is-mono': !!treeFolder }">{{ treeLabel }}</span>
            <!-- The count carries its noun ("4 worktrees"), so it never reads as part of the place; short of room, only the number. -->
            <span v-if="treeCount" class="tb__sync-pill tb__trees-n tabular"><span class="tb__trees-n-full">{{ t(wts.compares.value ? 'worktrees.widget.count' : 'worktrees.widget.countUnity', treeCount) }}</span><span class="tb__trees-n-num" aria-hidden="true">{{ treeCount }}</span></span>
            <ChevronDown class="tb__chev" />
          </button>
        </template>
      </WorktreesPopup>
      <!-- The project's repository on GitHub or GitLab, when one of its remotes is there. -->
      <button
        v-if="repoLink"
        type="button"
        class="tb__widget tb__repo"
        :title="repoLink.label"
        :aria-label="repoLink.label"
        @click="openExternal(repoLink.url).catch(() => {})"
      >
        <Gitlab v-if="repoLink.gitlab" aria-hidden="true" />
        <Github v-else aria-hidden="true" />
      </button>
      <PluginStatusItems location="project" />
    </div>

    <div class="tb__center" data-tauri-drag-region>
      <button type="button" class="tb__search" :aria-label="t('shell.titlebar.search')" @click="ws.paletteOpen = true">
        <Search />
        <span class="tb__ph">{{ t('shell.titlebar.search') }}</span>
        <span class="tb__keys"><kbd v-for="k in ws.keyParts('palette')" :key="k">{{ k }}</kbd></span>
      </button>
    </div>

    <div class="tb__right" data-tauri-drag-region>
      <button
        v-if="chatWindow"
        type="button"
        class="tb__widget tb__return"
        :disabled="ownBusy"
        :aria-label="t('shell.windows.return')"
        :title="ownBusy ? t('shell.titlebar.returnBusy') : t('shell.titlebar.returnTitle')"
        @click="win.returnChat()"
      >
        <Undo2 aria-hidden="true" /><span class="tb__return-label">{{ t('shell.windows.return') }}</span>
      </button>
      <!-- The project's run configurations, like an IDE's: picker, Run, Run proxied (remote), Stop. -->
      <RunWidget v-if="!chatWindow && ws.hasProject" class="tb__grp" />
      <PluginStatusItems location="titlebar" class="tb__grp" />
      <div class="tb__grp"><AppActivity /></div>
      <div class="tb__grp"><UpdateIndicator /></div>

      <div v-if="native && !mac" class="tb__win">
        <button type="button" class="tb__win-btn" :aria-label="t('shell.titlebar.minimize')" @click="appWindow.minimize()"><Minus /></button>
        <button type="button" class="tb__win-btn" :aria-label="maximized ? t('shell.titlebar.restore') : t('shell.titlebar.maximize')" @click="appWindow.toggleMaximize()"><Copy v-if="maximized" class="tb__sq" /><Square v-else class="tb__sq" /></button>
        <button type="button" class="tb__win-btn tb__win-btn--close" :aria-label="t('common.actions.close')" @click="appWindow.close()"><X /></button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.tb {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  height: var(--titlebar-h);
  padding-left: var(--space-3);
  /* The window's ground (and any gradient a scheme paints on it) shows through from .app. */
  background: transparent;
  position: relative;
  z-index: 20;
}
.tb:not(:has(.tb__win)) { padding-right: var(--space-3); }
.tb--workspace:not(:has(.tb__win)) { padding-right: calc(var(--tool-strip-w) + var(--island-gap)); }
.tb__right > .tb__grp:empty { display: none; }
/* Room for the native traffic lights (three 12px buttons from x 14). */
.tb--mac { padding-left: 76px; }
.tb__left, .tb__grp { display: flex; align-items: center; gap: var(--space-1); min-width: 0; }
.tb__left { flex: 0 1 auto; }
.tb__right { display: flex; align-items: center; gap: var(--space-4); flex: none; align-self: stretch; }
.tb__center { flex: 1; display: flex; justify-content: center; min-width: 0; }
.tb__mark { margin: 0 var(--space-2) 0 var(--space-1); flex: none; }
.tb__show-sb { margin-right: var(--space-1); }
/* The project keeps its width; a long branch (Unity VCS paths such as /main/feature/x) is what gets cut short. */
.tb__left > :deep(.menu) { flex: none; }

/* Project, remote and branch share one widget: 28px tall, quiet until hovered. */
.tb__widget {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  min-width: 0;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  color: var(--fg);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.tb__widget:hover { background: var(--bg-hover); }
/* Its menu or popup is open: marked like every opener (base.css). */
.tb__widget.is-open { background: var(--bg-active); color: var(--fg); }
.tb__chev { width: 12px; height: 12px; color: var(--fg-faint); flex: none; }

.tb__project { font-weight: 600; max-width: 240px; }
.tb__project--still { cursor: default; }
.tb__project--still:hover { background: none; }
.tb__return { color: var(--fg-muted); font-size: var(--text-xs); }
.tb__return:hover:not(:disabled) { color: var(--fg); }
.tb__return:disabled { opacity: 0.5; cursor: default; }
.tb__return svg { width: 14px; height: 14px; flex: none; stroke-width: 1.85; }
.tb__project-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.tb__remote { font-size: var(--text-xs); color: var(--fg-subtle); }
.tb__remote:hover, .tb__remote.is-open { color: var(--fg); }
.tb__remote svg { width: 14px; height: 14px; flex: none; stroke-width: 1.85; }
.tb__remote.is-compact { padding: 0 var(--space-2); }
.tb__remote-where { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.tb__branch { min-width: 72px; font-size: var(--text-xs); }
.tb__branch-icon { width: 14px; height: 14px; flex: none; color: var(--fg-muted); }
.tb__branch-name {
  font-family: var(--font-mono);
  min-width: 0;
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tb__branch .tb__branch-path { direction: rtl; text-align: left; }
/* Worktrees: where the working copy in view is, in a word, and how many there are. Quieter than the branch. */
.tb__trees { flex: none; font-size: var(--text-xs); color: var(--fg-muted); }
.tb__trees:hover, .tb__trees.is-open, .tb__trees.is-in { color: var(--fg); }
.tb__trees-icon { width: 14px; height: 14px; flex: none; stroke-width: 1.85; color: var(--fg-muted); }
.tb__trees-name { white-space: nowrap; }
.tb__trees-name.is-mono { font-family: var(--font-mono); }
/* The count is a quiet pill, like the branch's: a number on its own would read as part of the name. */
.tb__trees .tb__trees-n { padding: 0 6px; }
.tb__trees-n-num { display: none; }
.tb__repo { width: 28px; padding: 0; justify-content: center; flex: none; color: var(--fg-subtle); }
.tb__repo:hover { color: var(--fg); }
.tb__repo svg { width: 14px; height: 14px; stroke-width: 1.85; }
.tb__sync { display: flex; align-items: center; gap: 3px; flex: none; white-space: nowrap; }
/* Each count is a small tag: its mark and number on one pill. Push and changed files stay quiet; a branch
   that is behind takes the accent's wash, because that is the one with something waiting to be fetched. */
.tb__sync-pill {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 18px;
  padding: 0 6px 0 5px;
  border-radius: var(--radius-pill);
  background: var(--bg-island);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  color: var(--fg-subtle);
  font-size: var(--text-2xs);
  font-weight: 560;
  line-height: 1;
}
.tb__sync-pill svg { width: 10px; height: 10px; flex: none; stroke-width: 2.1; }
.tb__sync-pill--behind {
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 1px var(--accent-line);
  color: var(--accent-ink);
}

/* The search: a small chip of island on the ground (light: with the island's hairline edge). */
.tb__search {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  max-width: 460px;
  min-width: 0;
  height: 28px;
  padding: 0 6px 0 10px;
  border-radius: var(--radius-md);
  background: var(--paint-island);
  box-shadow: var(--island-edge);
  color: var(--fg-faint);
  font-size: var(--text-sm);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.tb__search:hover { background: var(--bg-panel); color: var(--fg-subtle); }
.tb__keys kbd { border-color: transparent; }
/* Classic: the ground is the app's own, so the chip keeps a hairline to stand on. */
:root[data-layout='classic'] .tb__search { box-shadow: inset 0 0 0 1px var(--line-soft); }
.tb__search svg { width: 14px; height: 14px; flex: none; }
.tb__ph { flex: 1; text-align: left; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tb__keys { display: flex; align-items: center; gap: 2px; flex: none; }

.tb__win { display: flex; align-self: stretch; margin-left: var(--space-1); }
.tb__win-btn {
  width: 44px;
  display: grid;
  place-items: center;
  color: var(--fg-muted);
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.tb__win-btn svg { width: 15px; height: 15px; stroke-width: 1.5; }
.tb__win-btn .tb__sq { width: 12px; height: 12px; }
.tb__win-btn:hover { background: var(--bg-hover); color: var(--fg); }
.tb__win-btn--close:hover { background: var(--ripe-error); color: white; }

@media (max-width: 1180px) {
  .tb__branch-name { max-width: 130px; }
  .tb__right, .tb { gap: var(--space-3); }
}
@media (max-width: 1000px) {
  .tb__sync { display: none; }
  /* The branch takes the room the search box gives up: it is the one name worth reading here. */
  .tb__branch-name { max-width: 160px; }
  /* The titlebar runs out of room: the worktrees widget keeps its icon and the bare count (its tooltip says the rest). */
  .tb__trees .tb__trees-name, .tb__trees .tb__trees-n-full { display: none; }
  .tb__trees .tb__trees-n-num { display: inline; }
  .tb__ph { display: none; }
  .tb__keys { margin-left: auto; }
  .tb__search { max-width: 140px; }
}
/* A chat window may be as small as 640px: the search and the way back keep only their icons. */
@media (max-width: 820px) {
  .tb__keys, .tb__return-label { display: none; }
  .tb__search { width: 28px; flex: none; justify-content: center; padding: 0; }
  .tb__return { width: 28px; justify-content: center; padding: 0; }
  .tb__branch-name { max-width: 72px; }
}
</style>
