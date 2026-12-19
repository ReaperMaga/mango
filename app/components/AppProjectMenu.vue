<script setup lang="ts">
import { AppWindow, FolderCog, FolderGit2, FolderOpen, FolderPlus, GitFork, MapPin, Network, Server } from 'lucide-vue-next'
import { openOrchestrator } from '~/composables/orchestratorWords'
import { pluginMenuItems } from '~/plugin-host/menus'
import { useWorkspace } from '~/stores/workspace'
import { useEnvironments } from '~/stores/environments'
import { useWindows } from '~/stores/windows'
import { openFolderFlow } from '~/composables/useShortcuts'
import type { MenuItem } from '~/types/ui'
import type { ProjectInfo } from '~/types/ipc'
import { isEnvPath } from '~/utils/envPath'
import { useLore } from '~/stores/lore'

const { t } = useI18n()
const ws = useWorkspace()
const win = useWindows()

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
        { foot: true, label: t('orchestrator.name'), icon: Network, kbd: ws.keyLabel('orchestrator'), onSelect: () => openOrchestrator(ws.activeProject?.path, { enable: true }) },
        { foot: true, label: t('shell.titlebar.projectSettings'), icon: FolderCog, onSelect: () => ws.openSettings('projects', ws.activeProject?.path) },
        ...(!isEnvPath(ws.activeProject.path) && ws.activeProject.vcs !== 'lore'
          ? [{ foot: true, label: t('shell.titlebar.loreInit'), icon: FolderGit2, onSelect: () => { const p = ws.activeProject; if (p) useLore().initFor = { path: p.path, name: p.name } } }]
          : []),
        ...pluginMenuItems('project', { projectPath: ws.activeProject.path }).map(it => ({ ...it, foot: true })),
      ]
    : []),
])
</script>

<template>
  <UiMenu :items="projectItems" :width="340" :max-width="440" :search="t('shell.titlebar.findProject')" :label="t('shell.titlebar.projects')">
    <template #default="{ toggle, open }">
      <UiMenu ref="whereMenu" :items="whereMenuItems" :width="300" :label="t('shell.titlebar.goTo')">
        <slot :toggle="() => toggleProjects(toggle, open)" :open="open" />
      </UiMenu>
    </template>
  </UiMenu>
</template>
