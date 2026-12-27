import { Files, FileDiff, GitPullRequest, Layers, Laptop, Network } from 'lucide-vue-next'
import type { Component } from 'vue'
import { useWorkspace, isForgeTool, type ToolView } from '~/stores/workspace'
import { useForgeTools, type ForgeMark } from '~/composables/useForgeTools'
import { useGit, refreshGit } from '~/stores/git'
import { useThreads } from '~/stores/threads'
import { useOrchestrator } from '~/stores/orchestrator'
import { useWorktreeEnd } from '~/composables/useWorktreeEnd'
import { pluginToolWindow, read, shown } from '~/plugin-host/registry'
import { iconComponent } from '~/plugin-host/icons'
import { isPluginRef } from '~/plugin-host/ids'

/** One tool window as its tab (AppToolPanel) or its button (AppToolButtons) shows it. */
export interface ToolWindow {
  key: string
  label: string
  icon: Component
  /** Its name with its shortcut, for the tooltip. */
  title: string
  /** Its name with its count and mark in words. */
  aria: string
  count: number
  /** Something building or running (the forge's releases and runs), or failed. */
  mark: ForgeMark | null
  active: boolean
  /** One of the project's own (files, changes, its forge, its environment): it keeps a button while the tool window is closed. */
  pinned: boolean
  /** Not a tool but where the project runs: its tab stands after a separator, with its icon. */
  apart: boolean
  open: () => void
}

/**
 * The tool windows on offer, in the order of their tabs: the project's files, its changes and its forge, then
 * the Orchestrator run when the project has one and the plugin's window that is open, then, apart from them, the
 * environment it runs in.
 */
export function useToolWindows() {
  const { t } = useI18n()
  const ws = useWorkspace()
  const git = useGit()
  const threads = useThreads()
  const runs = useOrchestrator()
  const forge = useForgeTools()

  const workdir = computed(() => threads.workdir ?? ws.activeProjectPath)
  const changes = computed(() => git.status(workdir.value)?.files.length ?? 0)

  function tool(view: ToolView, label: string, icon: Component, more: Partial<ToolWindow> = {}): ToolWindow {
    return {
      key: view,
      label,
      icon,
      title: label,
      aria: label,
      count: 0,
      mark: null,
      active: ws.toolPanel === view,
      pinned: false,
      apart: false,
      open: () => ws.openTool(view),
      ...more,
    }
  }

  const forgeTool = computed<ToolWindow | null>(() => {
    const tabs = forge.tabs.value
    if (!tabs.length) return null
    // A Unity VCS workspace has code reviews only.
    const label = ws.activeProject?.vcs === 'plastic' ? tabs[0]!.label : forge.title.value
    const words = tabs.filter(x => x.mark).map(x => x.markWords).join(', ')
    const count = tabs.some(x => x.id === 'links') ? forge.linkCount.value : 0
    const keys = tabs.map(x => `${x.label}${x.keys ? ` (${x.keys})` : ''}`).join(', ')
    return tool('links', label, GitPullRequest, {
      key: 'forge',
      title: `${label}: ${keys}${words ? ` · ${words}` : ''}`,
      aria: [count ? t('shell.tools.linkedItems', { label }, count) : label, words].filter(Boolean).join(', '),
      mark: forge.mark.value,
      active: isForgeTool(ws.toolPanel),
      pinned: true,
      open: () => { if (!isForgeTool(ws.toolPanel)) forge.toggle() },
    })
  })

  /** The run shown beside the chats: while the project has one (a draft is set up in its own tab). */
  const run = computed(() => (ws.activeProjectPath ? runs.current(ws.activeProjectPath) : null))
  const place = computed(() => remotePlace(ws.activeProjectPath))
  const plugin = computed(() => {
    const ref = isPluginRef(ws.toolPanel) ? ws.toolPanel : ws.lastPluginTool
    const win = pluginToolWindow(ref)
    return win && (shown(win) || ws.toolPanel === ref) ? win : null
  })

  const tools = computed<ToolWindow[]>(() => {
    const out = [
      tool('files', t('shell.tools.files'), Files, { title: ws.withKey(t('shell.tools.files'), 'files'), pinned: true }),
      tool('changes', t('shell.tools.changes'), FileDiff, {
        title: ws.withKey(t('shell.tools.changes'), 'changes'),
        aria: changes.value ? t('shell.tools.changedFiles', { label: t('shell.tools.changes') }, changes.value) : t('shell.tools.changes'),
        count: changes.value,
        pinned: true,
      }),
    ]
    if (forgeTool.value) out.push(forgeTool.value)
    if ((run.value && run.value.status !== 'draft') || ws.toolPanel === 'run') out.push(tool('run', t('shell.tools.run'), Network))
    if (plugin.value) {
      const w = plugin.value
      const badge = read(w.badge, w.pluginId, null, 'badge')
      const count = typeof badge === 'number' && badge > 0 ? Math.floor(badge) : 0
      out.push(tool(w.fullId as ToolView, w.title, iconComponent(w.icon)!, { count, aria: count ? t('shell.tools.items', { label: w.title }, count) : w.title }))
    }
    if (place.value || ws.toolPanel === 'env') {
      const label = place.value?.label ?? t('shell.tools.thisComputer')
      const name = t('shell.tools.place', { place: label })
      out.push(tool('env', label, place.value ? Layers : Laptop, { title: ws.withKey(name, 'env'), aria: name, pinned: true, apart: true }))
    }
    return out
  })
  return { tools }
}

/**
 * What the tools' counts and marks need while no tool window is open: git's changed files, the environment's
 * state, the forge's releases and runs, and the offer to remove a merged worktree. Run once, by the workspace.
 */
export function useToolWatches() {
  const ws = useWorkspace()
  const threads = useThreads()
  const workdir = computed(() => threads.workdir ?? ws.activeProjectPath)
  watch(workdir, (path) => { if (path) refreshGit(path).catch(() => {}) }, { immediate: true })
  function onWindowFocus() { if (workdir.value) refreshGit(workdir.value).catch(() => {}) }
  onMounted(() => window.addEventListener('focus', onWindowFocus))
  onBeforeUnmount(() => window.removeEventListener('focus', onWindowFocus))
  // Checked when a remote project comes to the front (at most once a minute), never polled.
  watch(() => remotePlace(ws.activeProjectPath)?.hostId, (id) => { if (id) void refreshEnv(id) }, { immediate: true })
  useReleaseWatch()
  useActionsWatch()
  useWorktreeEnd()
}
