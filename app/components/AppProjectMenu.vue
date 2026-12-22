<script setup lang="ts">
import { AppWindow, ExternalLink, FolderCog, FolderGit2, FolderOpen, FolderPlus, Focus, GitFork, Laptop, Layers, MapPin } from 'lucide-vue-next'
import { activityWord, projectActivity } from '~/composables/projectActivity'
import { pluginMenuItems } from '~/plugin-host/menus'
import { useWorkspace } from '~/stores/workspace'
import { useEnvironments } from '~/stores/environments'
import { useWindows } from '~/stores/windows'
import { openFolderFlow } from '~/composables/useShortcuts'
import type { MenuItem } from '~/types/ui'
import type { ProjectInfo } from '~/types/ipc'
import { isEnvPath } from '~/utils/envPath'
import { useLore } from '~/stores/lore'
import { useForge } from '~/stores/forge'
import { siteName } from '~/utils/forge'

/**
 * `switch` (the title bar): the projects open in this window, then what acts on the one in view. `add` (the
 * sidebar's +): open, create or clone one, and the recent ones.
 */
const props = defineProps<{ kind: 'switch' | 'add' }>()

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

/* Recent projects are reachable from every window; one open in another window brings that window forward. */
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
    // Beside the name: where a remote project runs. At the end: what goes on in it.
    aside: elsewhere ? t('shell.titlebar.elsewhere') : place?.label ?? (here ? activityWord(projectActivity([p.path]))?.text : undefined),
    asideIcon: elsewhere ? AppWindow : place ? Layers : undefined,
    asideNear: !elsewhere && !!place,
    icon: projectIcon(p.name, p.path, ws.projectPrefs[p.path]?.color),
    checked: here && p.path === ws.activeProjectPath,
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
const recent = computed<MenuItem[]>(() => ws.listedRecent
  .filter(p => !ws.openProjects.some(o => o.path === p.path))
  .slice(0, RECENT_IN_MENU)
  .map((p, i) => ({ ...projectItem(p, false), group: i === 0 ? t('shell.titlebar.recent') : undefined })))
/* Another window may have opened a project since this one read the list. */
function toggleProjects(toggle: () => void, open: boolean) {
  if (!open && props.kind === 'add') void ws.refreshRecent()
  toggle()
}

const adding = computed<MenuItem[]>(() => [
  { label: t('shell.project.openFolder'), icon: FolderOpen, kbd: ws.keyLabel('open-folder'), onSelect: openFolderFlow },
  { label: t('shell.project.new'), icon: FolderPlus, onSelect: () => (ws.dialog = 'new') },
  { label: t('shell.project.clone'), icon: GitFork, onSelect: () => (ws.dialog = 'clone') },
  { label: t('shell.project.newWindow'), icon: AppWindow, kbd: ws.keyLabel('new-window'), onSelect: () => win.openInNewWindow(null) },
  ...(envs.hosts.length
    ? [{ label: t('shell.titlebar.goToItem'), aside: where.value ? envLabels(where.value.hostId, where.value.instance).label : t('shell.titlebar.thisComputer'), icon: MapPin, onSelect: chooseWhere }]
    : []),
  ...recent.value,
])

/** The project's repository on GitHub or GitLab, when one of its git remotes is there (the title bar keeps it read). */
const forge = useForge()
const repoItem = computed<MenuItem | null>(() => {
  const link = ws.activeProject?.isGit && ws.activeProjectPath ? forge.links[ws.activeProjectPath] : null
  if (!link) return null
  const name = `${link.owner}/${link.repo}`
  return { label: t('links.openOn', { site: siteName(link.provider, link.host) }), aside: name, icon: ExternalLink, onSelect: () => void openExternal(`https://${link.host}/${name}`).catch(() => {}) }
})

/** The projects open here, then what acts on the one in view. */
const switching = computed<MenuItem[]>(() => {
  const p = ws.activeProject
  const only = !!ws.sidebarOnly
  const place = p ? remotePlace(p.path) : null
  return [
    ...ws.openProjects.map(o => projectItem(o, true)),
    ...(p
      ? [
          ...(ws.openProjects.length > 1 ? [{ label: only ? t('shell.sidebar.showAll') : t('shell.sidebar.showOnly', { name: p.name }), icon: Focus, divider: true, onSelect: () => ws.showOnly(only ? null : p.path) }] : []),
          { label: t('shell.tools.env'), icon: place ? Layers : Laptop, aside: place?.where ?? t('shell.titlebar.thisComputer'), divider: ws.openProjects.length < 2, onSelect: () => ws.toggleTool('env', true) },
          ...(repoItem.value ? [repoItem.value] : []),
          { label: t('shell.titlebar.projectSettings'), icon: FolderCog, onSelect: () => ws.openSettings('projects', p.path) },
          ...(!isEnvPath(p.path) && !p.isGit
            ? [{ label: t('shell.titlebar.loreInit'), icon: FolderGit2, onSelect: () => { useLore().initFor = { path: p.path, name: p.name } } }]
            : []),
          ...pluginMenuItems('project', { projectPath: p.path }),
        ]
      : []),
    { label: t('shell.sidebar.openAnother'), icon: FolderOpen, divider: true, onSelect: () => { void ws.refreshRecent(); addMenu.value?.show() } },
  ]
})
const addMenu = ref<{ show: () => void } | null>(null)
</script>

<template>
  <UiMenu ref="whereMenu" :items="whereMenuItems" :width="288" :label="t('shell.titlebar.goTo')">
    <UiMenu v-if="kind === 'add'" v-slot="{ toggle, open }" :items="adding" placement="bottom-end" :width="264" :max-width="400" :label="t('shell.titlebar.projects')">
      <slot :toggle="() => toggleProjects(toggle, open)" :open="open" />
    </UiMenu>
    <UiMenu v-else ref="addMenu" :items="adding" :width="264" :max-width="400" :label="t('shell.titlebar.projects')">
      <UiMenu v-slot="{ toggle, open }" :items="switching" :width="288" :max-width="440" :search="ws.openProjects.length > 9 ? t('shell.titlebar.findProject') : false" :label="t('shell.titlebar.projects')">
        <slot :toggle="() => toggleProjects(toggle, open)" :open="open" />
      </UiMenu>
    </UiMenu>
  </UiMenu>
</template>
