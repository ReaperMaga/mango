<script setup lang="ts">
import { importChat, lastRequest } from '~/composables/orchestratorImport'
import { AppWindow, Archive, ArrowDownToLine, ArrowRightToLine, CircleCheck, Columns2, Copy, Ellipsis, ExternalLink, FileCode, FileDiff, GitCommitHorizontal, GitMerge, Globe, List, ListX, Maximize2, MessageSquare, Minimize2, Network, Pin, Play, Plus, RotateCw, Route, Server, SquareTerminal, X, XCircle } from 'lucide-vue-next'
import { useWorkspace, type TerminalTab } from '~/stores/workspace'
import { vcsTerms } from '~/utils/vcs'
import { useThreads } from '~/stores/threads'
import { modLabel } from '~/composables/useShortcuts'
import { useGit } from '~/stores/git'
import { isDiffTab, parseDiffTab } from '~/utils/diffTabs'
import { isMergeTab, parseMergeTab } from '~/utils/mergeTabs'
import { isCommitDiffTab, parseCommitDiffTab } from '~/utils/commitDiffTabs'
import { isFileTab, parseFileTab } from '~/utils/fileTabs'
import { isDecompiledTab, parseDecompiledTab, shortSymbol } from '~/utils/decompiledTabs'
import { decompiledSource } from '~/lsp/decompiled'
import { fileLook } from '~/plugin-host/fileHooks'
import { tabProject } from '~/utils/fileTabs'
import { parseEnvPath } from '~/utils/envPath'
import { nameOf } from '~/utils/fileOps'
import { useFiles } from '~/stores/files'
import { browserTitle, useBrowser, type Browser } from '~/stores/browser'
import { isBrowserTab, isBlank } from '~/utils/browserTabs'
import { isTerminalTab, parseTerminalTab } from '~/utils/terminalTabs'
import { isOrchestratorTab, parseOrchestratorTab } from '~/utils/orchestratorTabs'
import { titleOf } from '~/utils/orchestration'
import { redactCredentials } from '~/utils/runRedaction'
import { runHeader, runState } from '~/utils/orchestratorView'
import { useOrchestrator } from '~/stores/orchestrator'
import { useOrchestratorWords } from '~/composables/orchestratorWords'
import { dragJustEnded, pressChatTab, pressOtherTab, pressPanelTab, pressTerminalTab, tabDrag, type TabLook } from '~/composables/useTabDrag'
import { useWindows } from '~/stores/windows'
import { isEnvPath } from '~/utils/envPath'
import { openExternal } from '~/composables/useBackend'
import { holdOverlay } from '~/composables/useOverlay'
import { hasUnreadResult, type Thread } from '~/types/chat'
import { isBusy } from '~/stores/threads'
import { copyToClipboard } from '~/utils/agentCli'
import { sepOf, withTrailingSep } from '~/utils/paths'
import type { MenuItem } from '~/types/ui'
import { isPanelEditorTab, isPluginTab, parsePanelEditorTab, parsePluginTab } from '~/plugin-host/ids'
import { pluginNames, pluginTabView, pluginTabs } from '~/plugin-host/registry'
import { findPanelTab, panelTabPlugin } from '~/composables/panelTabs'
import type { PluginIcon as PluginIconValue } from '~/plugin-host/types'
import PluginIcon from '~/plugin-host/ui/PluginIcon.vue'
import PluginTabPane from '~/plugin-host/ui/PluginTabPane.vue'
import PanelTabPane from '~/plugin-host/ui/PanelTabPane.vue'

const { t } = useI18n()
const ws = useWorkspace()
const threads = useThreads()
const files = useFiles()
const browsers = useBrowser()
const win = useWindows()
const orch = useOrchestrator()
const { stateText: orchState } = useOrchestratorWords()
const mod = ref('Ctrl')
onMounted(() => (mod.value = modLabel()))

type Tab =
  | { id: string; kind: 'chat'; title: string; thread: Thread }
  | { id: string; kind: 'diff'; title: string; file: string; staged: boolean }
  /** A conflicted file in the merge editor. */
  | { id: string; kind: 'merge'; title: string; file: string }
  | { id: string; kind: 'commit'; title: string; file: string; short: string }
  | { id: string; kind: 'file'; title: string; file: string }
  /** A library's source a language server decompiled (go to definition into a compiled assembly). */
  | { id: string; kind: 'decompiled'; title: string; symbol: string; assembly: string }
  | { id: string; kind: 'browser'; title: string; browser: Browser }
  | { id: string; kind: 'terminal'; title: string; term: TerminalTab }
  | { id: string; kind: 'plugin'; title: string; icon: PluginIconValue | null; plugin: string }
  /** A panel tab moved out of the bottom panel (`plugin`: whose it is, null for Mango's own). */
  | { id: string; kind: 'panel'; title: string; icon: PluginIconValue | null; plugin: string | null; ref: string }
  /** The project's Orchestrator (one per project). */
  | { id: string; kind: 'orchestrator'; title: string; projectPath: string }

/** Tabs belonging to the active project (chats, diffs, files); other projects' tabs stay open but hidden. */
const tabs = computed<Tab[]>(() => {
  const out: Tab[] = []
  for (const id of threads.visibleTabs) {
    const diff = parseDiffTab(id)
    if (diff) { out.push({ id, kind: 'diff', title: diff.name, file: diff.file, staged: diff.staged }); continue }
    const merge = parseMergeTab(id)
    if (merge) { out.push({ id, kind: 'merge', title: merge.name, file: merge.file }); continue }
    const commit = parseCommitDiffTab(id)
    if (commit) { out.push({ id, kind: 'commit', title: `${commit.name} @ ${commit.short}`, file: commit.file, short: commit.short }); continue }
    const file = parseFileTab(id)
    if (file) { out.push({ id, kind: 'file', title: file.name, file: file.file }); continue }
    const lib = parseDecompiledTab(id)
    if (lib) {
      const source = decompiledSource(id)
      out.push({ id, kind: 'decompiled', title: source ? shortSymbol(source.symbol) : lib.name, symbol: source?.symbol ?? lib.name, assembly: source?.assembly ?? '' })
      continue
    }
    if (isBrowserTab(id)) {
      const b = browsers.forTab(id)
      if (b) out.push({ id, kind: 'browser', title: browserTitle(b), browser: b })
      continue
    }
    const panel = parsePanelEditorTab(id)
    if (panel) {
      const pt = findPanelTab(panel.ref)
      if (pt) out.push({ id, kind: 'panel', title: pt.title, icon: pt.icon, plugin: panelTabPlugin(pt), ref: panel.ref })
      continue
    }
    const plugin = parsePluginTab(id)
    if (plugin) {
      // Shown while its plugin is away too (the pane says so); it closes when the plugin is turned off.
      out.push({ id, kind: 'plugin', title: pluginTabs[id]?.title ?? plugin.viewId, icon: pluginTabView(plugin.pluginId, plugin.viewId)?.icon ?? pluginTabs[id]?.icon ?? null, plugin: pluginNames[plugin.pluginId] ?? plugin.pluginId })
      continue
    }
    const term = parseTerminalTab(id)
    if (term) {
      const tab = ws.terminalTabs.find(x => x.id === term.terminalId)
      if (tab) out.push({ id, kind: 'terminal', title: tab.title, term: tab })
      continue
    }
    const orchestrator = parseOrchestratorTab(id)
    if (orchestrator) { out.push({ id, kind: 'orchestrator', title: runName(orchestrator.projectPath), projectPath: orchestrator.projectPath }); continue }
    const chat = threads.byId(id)
    if (chat) out.push({ id, kind: 'chat', title: chatTitle(chat.title), thread: chat })
  }
  return out
})

/* A diff tab whose file is no longer changed (committed, discarded, staged away) has nothing to show: close it. */
const git = useGit()
watchEffect(() => {
  for (const id of [...threads.tabs]) {
    const diff = parseDiffTab(id)
    if (!diff) continue
    const repo = git.repos[diff.projectPath]
    if (repo?.status && !repo.expanded.includes(diff.key)) threads.closeTab(id)
  }
})

/** One tab strip per pane: each pane's own tabs, in order. */
const strips = computed(() => threads.panes.map(pane => ({ pane, tabs: tabs.value.filter(t => threads.groupOf(t.id) === pane.id) })))
const stripOf = (id: string) => strips.value.find(s => s.tabs.some(t => t.id === id))

/** A new chat in this pane (its strip's + button). */
function newChat(paneId: string) {
  if (!ws.activeProjectPath) return
  threads.focusPane(paneId)
  threads.create(ws.activeProjectPath)
}

/** "worktree", or "workspace" for a Unity VCS project. */
const wtTerm = (projectPath: string) => vcsTerms(ws.openProjects.find(p => p.path === projectPath)?.vcs).worktree

/** A status in words takes its colour. */
const STATUS_INK: Partial<Record<Thread['status'], string>> = { running: 'is-run', waiting: 'is-wait', error: 'is-fail', done: 'is-done' }

/** An Orchestrator tab is named after its run; "Orchestrator" until there is one with a name. */
function runName(projectPath: string) {
  const run = orch.current(projectPath)
  return (run && redactCredentials(runHeader(run).title)) || t('orchestrator.name')
}

/** A project's Orchestrator in words ("Phase 2 of 5: reviewing"), or '' with no run. */
function orchStateOf(projectPath: string) {
  const run = orch.current(projectPath)
  return run ? orchState(runState(run, orch.statsOf(run.id), !!orch.pausing[run.id])) : ''
}

/** A tab's tooltip: what it shows, who opened it, and its shortcut. */
function tabTitle(tab: Tab, i: number) {
  const keys = i < 9 ? ` (${mod.value}+${i + 1})` : ''
  if (tab.kind === 'diff') return `${t('shell.tabs.changesIn', { file: tab.file })}${keys}`
  if (tab.kind === 'merge') return `${t('shell.tabs.mergeOf', { file: tab.file })}${keys}`
  if (tab.kind === 'file') return `${tab.file}${keys}`
  if (tab.kind === 'commit') return `${t('shell.tabs.changesAt', { file: tab.file, commit: tab.short })}${keys}`
  if (tab.kind === 'decompiled') return `${tab.symbol}${keys}
${tab.assembly ? t('shell.tabs.decompiledFrom', { assembly: tab.assembly }) : t('shell.tabs.decompiledReadOnly')}`
  if (tab.kind === 'orchestrator') {
    const run = orch.current(tab.projectPath)
    return `${t('orchestrator.name')}${run ? `: ${redactCredentials(titleOf(run)) || t('orchestrator.untitled')}\n${orchStateOf(tab.projectPath)}` : ''}${keys}`
  }
  if (tab.kind === 'plugin' || tab.kind === 'panel') return `${tab.title}${tab.plugin ? `\n${t('shell.tabs.from', { plugin: tab.plugin })}` : ''}${keys}`
  if (tab.kind === 'terminal') {
    const where = [tab.term.shell, tab.term.cwd].filter(Boolean).join(' — ')
    return `${t('shell.tools.terminal')}${where ? ` — ${where}` : ''}${tab.term.exited ? ` ${t('shell.tabs.exited')}` : ''}${keys}`
  }
  if (tab.kind === 'browser') {
    const owner = threads.byId(tab.browser.threadId)
    const where = isBlank(tab.browser.url) ? t('shell.tabs.newTab') : tab.browser.url
    return `${where}${owner ? `\n${t('shell.tabs.openedBy', { title: owner.title })}` : ''}${keys}`
  }
  const wt = tab.kind === 'chat' ? tab.thread.worktree : null
  const term = tab.kind === 'chat' ? wtTerm(tab.thread.projectPath) : ''
  return `${tab.title}${keys}${wt ? `\n${term[0]!.toUpperCase()}${term.slice(1)}: ${wt}${tab.thread.branch ? ` (${tab.thread.branch})` : ''}` : ''}`
}

/*
 * A pane shows the active project's tabs, or a chat of another project put there on purpose
 * ("Open to the side"; it runs in its own project's folder). A diff, file, browser or terminal
 * of another project would have no tab to belong to: checked when the project changes and
 * whenever a pane gets something new.
 */
watch([() => ws.activeProjectPath, () => threads.panes.map(p => p.threadId).join('\n')], ([path]) => {
  if (!path) return
  let moved = false
  const emptied: string[] = []
  const free = (ids: string[]) => ids.find(x => !threads.panes.some(p => p.threadId === x)) ?? null
  for (const pane of threads.panes) {
    const owner = threads.projectOf(pane.threadId)
    // A chat of another project may stay: that is a split of two repos. Its tab sits in its pane's strip.
    // One with nothing said yet gives way when it is alone: what is written next is meant for this project.
    const chat = threads.byId(pane.threadId)
    const stays = chat && (threads.panes.length > 1 || !!chat.messages.length || chat.title !== 'New chat')
    if (owner && owner !== path && !stays) {
      pane.threadId = null
      // Its own strip first (a project's tabs remember their pane), else any tab no pane shows.
      const next = free(threads.groupTabs(pane.id)) ?? free(threads.visibleTabs)
      if (next) { pane.threadId = next; threads._setGroup(next, pane.id) } else emptied.push(pane.id)
      moved = true
    }
  }
  // A split pane with nothing of this project to show closes.
  for (const id of emptied) if (threads.panes.length > 1) threads.closePane(id)
  if (threads.panes.length > 1 && threads.panes.every(p => !p.threadId)) threads.closePane('pane-b')
  // An empty area while the project has tabs (what it showed moved to another window): show one.
  const first = threads.panes[0]!
  if (!first.threadId && threads.panes.length === 1) {
    const next = tabs.value[0]?.id
    if (next) { first.threadId = next; moved = true }
  }
  if (moved) threads.persistLayout()
}, { immediate: true })

/*
 * Tabs grow in, collapse out and slide over when one is opened, closed or moved. Not on the first
 * render, and not on a project switch, which swaps the whole strip: that is a new set, not a change.
 */
const tabMotion = ref(false)
onMounted(() => requestAnimationFrame(() => (tabMotion.value = true)))
watch(() => ws.activeProjectPath, () => {
  tabMotion.value = false
  nextTick(() => requestAnimationFrame(() => (tabMotion.value = true)))
}, { flush: 'pre' })

/* split resize */
const split = ref(0.5)
const panesEl = ref<HTMLElement | null>(null)
/** The splitter is held: it keeps its line while the pointer wanders off it. */
const resizing = ref(false)
/* A browser's page would swallow the pointer once it crosses it: the browsers hide during the drag. */
let release = () => {}
function onDown(e: PointerEvent) { resizing.value = true; release = holdOverlay(); (e.target as HTMLElement).setPointerCapture(e.pointerId) }
function onMove(e: PointerEvent) {
  if (!resizing.value || !panesEl.value) return
  const r = panesEl.value.getBoundingClientRect()
  split.value = Math.min(0.75, Math.max(0.25, (e.clientX - r.left) / r.width))
}
function onUp() {
  if (!resizing.value) return
  resizing.value = false
  release()
}
/** A pane's width while split: its share. */
const paneBasis = (i: number) => threads.isSplit ? { flexBasis: `${(i === 0 ? split.value : 1 - split.value) * 100}%` } : undefined

/* ---------- the pane's own menu: what its bar does not show ---------- */

const chatPanes: Record<string, { toggleList: () => void } | null> = {}
const setChatPane = (id: string, el: unknown) => { chatPanes[id] = el as { toggleList: () => void } | null }
function paneItems(pane: { id: string; threadId: string | null }): MenuItem[] {
  const chat = threads.byId(pane.threadId)
  const items: MenuItem[] = []
  if (chat?.messages.length) items.push({ label: t('chat.pane.messages'), icon: List, onSelect: () => chatPanes[pane.id]?.toggleList() })
  items.push({ label: t('shell.tabs.newBrowser'), icon: Globe, kbd: ws.keyLabel('new-browser'), divider: items.length > 0, onSelect: () => { threads.focusPane(pane.id); browsers.openNew() } })
  if (win.spec.kind !== 'chat') {
    items.push({ label: ws.focusMode ? t('shell.palette.leaveFocus') : t('shell.palette.focusMode'), icon: ws.focusMode ? Minimize2 : Maximize2, kbd: ws.keyLabel('focus-mode'), onSelect: () => (ws.focusMode ? ws.leaveFocus() : ws.toggleFocusMode(true)) })
  }
  return items
}

/* A strip too narrow for its tabs scrolls: keep the tab each pane shows in view. */
watch(() => threads.panes.map(p => p.threadId).join('|'), () => nextTick(() => {
  for (const el of panesEl.value?.querySelectorAll<HTMLElement>('.ca__tab[aria-selected="true"]') ?? []) el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}))

function onTabClick(id: string) {
  if (dragJustEnded()) return // the click that ends a drag is not a click
  threads.show(id)
}

/**
 * A terminal's tab can be dragged within the strip, into a pane, or back to the panel; a chat's within
 * the strip, into a pane, or out of the window into a window of its own; any other within the strip or into a pane.
 */
function onTabPress(e: PointerEvent, t: Tab) {
  if (t.kind === 'terminal') pressTerminalTab(e, t.term.id, 'editor')
  else if (t.kind === 'panel') pressPanelTab(e, t.ref, 'editor')
  else if (t.kind === 'chat') pressChatTab(e, t.id)
  else pressOtherTab(e, t.id, t.title, dragLook(t))
}
const isDragged = (t: Tab) => !!tabDrag.item && tabDrag.item.id === (t.kind === 'terminal' ? t.term.id : t.kind === 'panel' ? t.ref : t.id)

/** The icon a tab shows, for the tab that follows the pointer while it is dragged. */
function dragLook(t: Exclude<Tab, { kind: 'chat' | 'terminal' | 'panel' }>): TabLook {
  switch (t.kind) {
    case 'diff': return { icon: markRaw(FileDiff), tint: lookOf(t).tint }
    case 'merge': return { icon: markRaw(GitMerge) }
    case 'commit': return { icon: markRaw(GitCommitHorizontal) }
    case 'decompiled': return { icon: markRaw(FileCode) }
    case 'browser': return { icon: markRaw(Globe) }
    case 'orchestrator': return { icon: markRaw(Network) }
    // A plugin's icon may be a component: kept out of the drag state's reactivity, like the others.
    case 'plugin': return { plugin: t.icon && typeof t.icon === 'object' ? markRaw(t.icon) : t.icon }
    case 'file': {
      const look = lookOf(t)
      return { icon: look.icon ? markRaw(look.icon) : null, tint: look.tint }
    }
  }
}

function onTabAux(e: MouseEvent, id: string) {
  if (e.button === 1) { e.preventDefault(); threads.closeTab(id) }
}

/* ---------- right-click on a tab: the app's own menu instead of the webview's (Back, Refresh, Save as) ---------- */

const tabMenu = ref<{ showAt: (x: number, y: number) => void } | null>(null)
const menuTabId = ref<string | null>(null)

async function onTabContext(e: MouseEvent, id: string) {
  menuTabId.value = id
  await nextTick()
  tabMenu.value?.showAt(e.clientX, e.clientY)
}

/**
 * Closing several at once never stacks "save?" questions: with autosave each file closes once it has
 * saved and one that cannot save stays open; without, files with unsaved edits stay open.
 */
function closeMany(ids: string[]) {
  for (const id of ids) {
    if (isFileTab(id) && files.isUnsaved(id)) {
      if (ws.editorAutoSave) void files.closeWhenSaved(id, false)
    } else {
      threads.closeTab(id)
    }
  }
}

/** A file's path on disk, in the style of the project's own path. */
function absolutePath(projectPath: string, file: string) {
  const sep = sepOf(projectPath)
  return withTrailingSep(projectPath) + (sep === '\\' ? file.replace(/\//g, '\\') : file)
}

const tabMenuItems = computed<MenuItem[]>(() => {
  const id = menuTabId.value
  // Close others, to the right, all: within the tab's own strip, as each pane's tabs are its own.
  const strip = id ? stripOf(id) : undefined
  const at = strip?.tabs.findIndex(t => t.id === id) ?? -1
  const tab = strip?.tabs[at]
  if (!strip || !tab) return []
  const ids = strip.tabs.map(t => t.id)
  const items: MenuItem[] = [
    { label: t('common.actions.close'), icon: X, kbd: ws.keyLabel('close-tab'), onSelect: () => threads.closeTab(tab.id) },
    { label: t('shell.tabs.closeOthers'), icon: XCircle, disabled: ids.length < 2, onSelect: () => closeMany(ids.filter(x => x !== tab.id)) },
    { label: t('shell.tabs.closeRight'), icon: ArrowRightToLine, disabled: at >= ids.length - 1, onSelect: () => closeMany(ids.slice(at + 1)) },
    { label: t('shell.tabs.closeAll'), icon: ListX, onSelect: () => closeMany(ids) },
  ]

  // Split: the tab moves into a new right pane, so something has to stay on the left.
  const other = threads.panes.find(p => p.id !== strip.pane.id)
  const splitItem: MenuItem = {
    label: other ? (other.id === 'pane-b' ? t('shell.tabs.toRight') : t('shell.tabs.toLeft')) : t('shell.tabs.splitRight'),
    icon: Columns2,
    divider: true,
    disabled: !other && ids.length < 2,
    onSelect: () => threads.showOnly(tab.id, other?.id ?? 'split'),
  }

  if (tab.kind === 'chat') {
    const busy = isBusy(tab.thread)
    items.push(
      splitItem,
      { ...win.moveChatAction(tab.id), icon: AppWindow },
      { label: t('setupUI.open'), hint: t('setupUI.chatHint'), icon: Network, disabled: !lastRequest(tab.thread), onSelect: () => importChat(tab.thread) },
      { label: t('shell.chat.markSettled'), icon: CircleCheck, divider: true, disabled: busy || tab.thread.status === 'done', onSelect: () => threads.setStatus(tab.id, 'done') },
      { label: t('shell.chat.archive'), icon: Archive, disabled: busy, hint: busy ? t('shell.chat.stillWorking') : undefined, onSelect: () => ws.confirmThen('archive', { title: t('shell.chat.archiveTitle'), body: t('shell.chat.archiveBody', { title: tab.thread.title }), label: t('shell.chat.archiveLabel'), subject: tab.id }, () => threads.archive(tab.id)) },
    )
    return items
  }

  if (tab.kind === 'terminal') {
    items.push(
      splitItem,
      { label: t('shell.tabs.toPanel'), icon: ArrowDownToLine, divider: true, onSelect: () => ws.moveTerminalToPanel(tab.term.id) },
    )
    return items
  }

  if (tab.kind === 'decompiled') {
    items.push(
      splitItem,
      { label: t('shell.tabs.copyType'), icon: Copy, divider: true, onSelect: () => void copyToClipboard(tab.symbol) },
    )
    return items
  }

  if (tab.kind === 'plugin' || tab.kind === 'orchestrator') {
    items.push(splitItem)
    return items
  }

  if (tab.kind === 'commit' || tab.kind === 'merge') {
    items.push(
      splitItem,
      { label: t('shell.tabs.copyRelative'), icon: Route, divider: true, onSelect: () => void copyToClipboard(tab.file) },
    )
    return items
  }

  if (tab.kind === 'panel') {
    items.push(
      splitItem,
      { label: t('shell.tabs.toPanel'), icon: ArrowDownToLine, divider: true, onSelect: () => ws.movePanelTabToPanel(tab.ref) },
    )
    return items
  }

  if (tab.kind === 'browser') {
    const b = tab.browser
    const blank = isBlank(b.url)
    items.push(
      splitItem,
      { label: t('shell.tabs.reload'), icon: RotateCw, divider: true, disabled: blank, onSelect: () => void browsers.go(b.id, 'reload') },
      { label: t('shell.tabs.copyUrl'), icon: Copy, disabled: blank, onSelect: () => void copyToClipboard(b.url) },
      { label: t('shell.tabs.systemBrowser'), icon: ExternalLink, disabled: blank, onSelect: () => void openExternal(b.url).catch(() => {}) },
    )
    return items
  }

  const project = tab.kind === 'file' ? parseFileTab(tab.id)?.projectPath : parseDiffTab(tab.id)?.projectPath
  items.push(splitItem)
  if (tab.kind === 'file' && files.isPreview(tab.id)) {
    items.push({ label: t('shell.tabs.keepOpen'), icon: Pin, divider: true, onSelect: () => files.pin(tab.id) })
  }
  items.push(
    { label: t('shell.tabs.copyPath'), icon: Copy, divider: !(tab.kind === 'file' && files.isPreview(tab.id)), disabled: !project, onSelect: () => project && void copyToClipboard(absolutePath(project, tab.file)) },
    { label: t('shell.tabs.copyRelative'), icon: Route, onSelect: () => void copyToClipboard(tab.file) },
  )
  return items
})

/** A diff tab's file is relative to the repository, which the project may be a folder of. */
function inProjectPath(project: string, file: string) {
  const root = git.status(project)?.root
  if (!root) return file
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
  const [top, at] = [norm(root), norm(parseEnvPath(project)?.dir ?? project)]
  const prefix = at.startsWith(top + '/') ? at.slice(top.length + 1) + '/' : ''
  return prefix && file.startsWith(prefix) ? file.slice(prefix.length) : file
}

/** A file or diff tab's icon and tint: what the Files view gives that file. */
function lookOf(tab: { id: string, kind: string, file: string }) {
  const projectPath = tabProject(tab.id) ?? ''
  const path = tab.kind === 'diff' ? inProjectPath(projectPath, tab.file) : tab.file
  return fileLook({ projectPath, path, name: nameOf(path), isDir: false, open: false })
}
</script>

<template>
  <!-- The panes, side by side on the sheet with a hairline between them; each has its tabs in a bar of its own. -->
  <section class="ca">
    <UiMenu ref="tabMenu" class="ca__ctx" :items="tabMenuItems" :width="230" :label="t('shell.tabs.actions')" />

    <div ref="panesEl" class="ca__panes">
      <template v-for="(strip, si) in strips" :key="strip.pane.id">
        <div
          v-if="si > 0"
          class="ca__divider"
          :class="{ 'is-dragging': resizing }"
          role="separator"
          aria-orientation="vertical"
          :aria-label="t('shell.tabs.resizePanes')"
          @pointerdown="onDown"
          @pointermove="onMove"
          @pointerup="onUp"
          @pointercancel="onUp"
          @dblclick="split = 0.5"
        />
        <div class="ca__pane" :class="{ 'is-browser': isBrowserTab(strip.pane.threadId) }" :style="paneBasis(si)">
          <!-- The whole bar takes a dragged tab, not only the part with tabs in it. -->
          <div class="m-bar" :data-tab-drop="ws.focusMode ? undefined : 'strip'" :data-pane-id="strip.pane.id">
            <!-- Focus mode: no tabs, the pane names what it shows (a chat with its status); the rail of dots switches. -->
            <template v-if="ws.focusMode">
              <div v-for="tab in strip.tabs.filter(x => x.id === strip.pane.threadId)" :key="tab.id" class="ca__title">
                <UiRipenessDot v-if="tab.kind === 'chat'" :status="tab.thread.status" />
                <Network v-else-if="tab.kind === 'orchestrator'" aria-hidden="true" />
                <span class="m-cut m-name" :title="tab.title">{{ tab.title }}</span>
                <span v-if="tab.kind === 'chat'" class="m-small" :class="STATUS_INK[tab.thread.status] ?? 'm-quiet'">{{ t(`shell.status.${tab.thread.status}`) }}</span>
                <span v-else-if="tab.kind === 'orchestrator' && orchStateOf(tab.projectPath)" class="m-small m-quiet m-cut">{{ orchStateOf(tab.projectPath) }}</span>
              </div>
            </template>
            <template v-else>
              <TransitionGroup
                tag="div"
                class="m-tabs ca__tabs"
                :name="tabMotion ? 'ca-tab' : 'ca-tab-still'"
                role="tablist"
                :aria-label="!threads.isSplit ? t('shell.tabs.open') : si === 0 ? t('shell.tabs.left') : t('shell.tabs.right')"
              >
                <div
                  v-for="(tab, i) in strip.tabs"
                  :key="tab.id"
                  class="m-tab ca__tab"
                  :class="{ 'is-dragged': isDragged(tab) }"
                  role="tab"
                  tabindex="0"
                  :data-tab-id="tab.id"
                  :aria-selected="strip.pane.threadId === tab.id"
                  :title="tabTitle(tab, i)"
                  @click="onTabClick(tab.id)"
                  @pointerdown="onTabPress($event, tab)"
                  @keydown.enter.prevent="threads.show(tab.id)"
                  @auxclick="onTabAux($event, tab.id)"
                  @contextmenu.prevent="onTabContext($event, tab.id)"
                  @dblclick="tab.kind === 'file' && files.pin(tab.id)"
                >
                  <template v-if="tab.kind === 'chat'">
                    <MessageSquare v-if="!tab.thread.messages.length && !isBusy(tab.thread)" aria-hidden="true" />
                    <UiRipenessDot v-else :status="tab.thread.archived ? 'archived' : tab.thread.status" :unseen="hasUnreadResult(tab.thread) || (!tab.thread.archived && !tab.thread.seen && tab.thread.status === 'waiting')" />
                  </template>
                  <FileDiff v-else-if="tab.kind === 'diff'" :style="{ color: lookOf(tab).tint ?? undefined }" aria-hidden="true" />
                  <GitMerge v-else-if="tab.kind === 'merge'" aria-hidden="true" />
                  <GitCommitHorizontal v-else-if="tab.kind === 'commit'" aria-hidden="true" />
                  <FileCode v-else-if="tab.kind === 'decompiled'" aria-hidden="true" />
                  <component :is="tab.term.run ? Play : isEnvPath(tab.term.cwd) ? Server : SquareTerminal" v-else-if="tab.kind === 'terminal'" aria-hidden="true" />
                  <Network v-else-if="tab.kind === 'orchestrator'" aria-hidden="true" />
                  <PluginIcon v-else-if="tab.kind === 'plugin' || tab.kind === 'panel'" :icon="tab.icon" class="ca__plugin" />
                  <template v-else-if="tab.kind === 'browser'">
                    <span v-if="tab.browser.loading" class="ca__spin" aria-hidden="true" />
                    <Globe v-else aria-hidden="true" />
                  </template>
                  <component :is="lookOf(tab).icon" v-else :style="{ color: lookOf(tab).tint ?? undefined }" aria-hidden="true" />
                  <span class="m-cut" :class="{ 'is-preview': tab.kind === 'file' && files.isPreview(tab.id), 'm-quiet': tab.kind === 'terminal' && tab.term.exited }">{{ tab.title }}</span>
                  <span v-if="tab.kind === 'diff' && tab.staged" class="m-n">{{ t('shell.tabs.staged') }}</span>
                  <button
                    type="button"
                    class="m-tab__x"
                    :class="{ 'is-dirty': files.showsUnsaved(tab.id) }"
                    :aria-label="files.showsUnsaved(tab.id) ? t('shell.tabs.closeUnsaved', { title: tab.title }) : t('shell.tabs.closeTab', { title: tab.title })"
                    @click.stop="threads.closeTab(tab.id)"
                  ><X /><span v-if="files.showsUnsaved(tab.id)" class="ca__dot" aria-hidden="true" /></button>
                </div>
              </TransitionGroup>
              <UiIconButton v-if="win.spec.kind !== 'chat'" :label="t('shell.chat.new')" :shortcut="ws.keyLabel('new-chat')" @click="newChat(strip.pane.id)"><Plus /></UiIconButton>
            </template>
            <div class="m-bar__e ca__end">
              <!-- What the pane's content offers here (a chat: whose it is, find); filled by the pane through a Teleport. -->
              <div :id="`ca-pane-tools-${strip.pane.id}`" class="ca__pane-tools" />
              <UiIconButton
                :label="threads.isSplit ? t('shell.tabs.closeSplit') : t('shell.tabs.splitRight')"
                :shortcut="ws.keyLabel('split')"
                :active="threads.isSplit && si === strips.length - 1"
                @click="threads.isSplit ? threads.closePane('pane-b') : threads.split()"
              >
                <Columns2 />
              </UiIconButton>
              <UiMenu v-slot="{ toggle }" :items="paneItems(strip.pane)" placement="bottom-end" :width="240" :label="t('chat.pane.more')">
                <UiIconButton :label="t('chat.pane.more')" @click="toggle"><Ellipsis /></UiIconButton>
              </UiMenu>
              <UiIconButton v-if="ws.focusMode && si === strips.length - 1" :label="t('shell.palette.leaveFocus')" :shortcut="ws.keyLabel('focus-mode')" @click="ws.leaveFocus()"><Minimize2 /></UiIconButton>
              <AppToolButtons v-if="si === strips.length - 1" />
            </div>
          </div>
          <GitMergePane
            v-if="isMergeTab(strip.pane.threadId)"
            :key="strip.pane.threadId"
            :tab-id="strip.pane.threadId"
            :pane-id="strip.pane.id"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
          <GitDiffPane
            v-else-if="isDiffTab(strip.pane.threadId)"
            :tab-id="strip.pane.threadId"
            :pane-id="strip.pane.id"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
          <GitCommitDiffPane
            v-else-if="isCommitDiffTab(strip.pane.threadId)"
            :tab-id="strip.pane.threadId"
            :pane-id="strip.pane.id"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
          <TerminalPane
            v-else-if="isTerminalTab(strip.pane.threadId)"
            :tab-id="strip.pane.threadId"
            :pane-id="strip.pane.id"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
          <BrowserPane
            v-else-if="isBrowserTab(strip.pane.threadId)"
            :tab-id="strip.pane.threadId"
            :pane-id="strip.pane.id"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
          <PanelTabPane
            v-else-if="isPanelEditorTab(strip.pane.threadId)"
            :tab-id="strip.pane.threadId"
            :pane-id="strip.pane.id"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
          <PluginTabPane
            v-else-if="isPluginTab(strip.pane.threadId)"
            :tab-id="strip.pane.threadId"
            :pane-id="strip.pane.id"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
          <FilesDecompiledPane
            v-else-if="isDecompiledTab(strip.pane.threadId)"
            :tab-id="strip.pane.threadId"
            :pane-id="strip.pane.id"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
          <OrchestratorPane
            v-else-if="isOrchestratorTab(strip.pane.threadId)"
            :tab-id="strip.pane.threadId"
            :pane-id="strip.pane.id"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
          <FilesEditorPane
            v-else-if="isFileTab(strip.pane.threadId)"
            :tab-id="strip.pane.threadId"
            :pane-id="strip.pane.id"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
          <ChatPane
            v-else
            :ref="el => setChatPane(strip.pane.id, el)"
            :pane="strip.pane"
            :split="threads.isSplit"
            :active="threads.activePaneId === strip.pane.id"
            data-tab-drop="pane"
            :data-pane-id="strip.pane.id"
            @mousedown="threads.focusPane(strip.pane.id)"
            @focusin="threads.focusPane(strip.pane.id)"
          />
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.ca { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.ca__panes { flex: 1; min-height: 0; display: flex; }

/* One pane: its tabs over whatever it shows (chat, file, diff, browser, terminal). What it shows adapts to its width. */
.ca__pane { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; container: pane / inline-size; }
.ca__divider + .ca__pane { border-left: 1px solid var(--line-soft); }
/*
 * A browser's page is a native view laid over its placeholder's rectangle, square cornered and drawn over
 * every HTML layer. Inset by the part of the corner the sheet's rounding cuts away, so the page never
 * pokes out past the curve.
 */
.ca__pane.is-browser { padding: 0 calc(var(--radius-lg) * 0.3) calc(var(--radius-lg) * 0.3); }
.ca__pane.is-browser > .m-bar { margin: 0 calc(var(--radius-lg) * -0.3); }

/* The tabs take the room they need and no more, so "+" follows the last one. */
.ca__tabs { flex: 0 1 auto; overflow-x: auto; scrollbar-width: none; }
.ca__tabs::-webkit-scrollbar { display: none; }
/* Sizes of the pane, never in percent of the strip: those count as nothing when the strip measures its tabs, and a name is cut beside free room. */
.ca__tab { max-width: min(320px, 100cqw); }
.ca__tab[aria-selected='true'] { min-width: min(120px, 40cqw); }
.ca-tab-move { transition: transform var(--dur-med) var(--ease-out); }
/* A tab while it is dragged: it stays put, faded, until it is dropped. */
.ca__tab.is-dragged { opacity: 0.45; }
/* A file opened with a single click: the next one replaces it until it is edited or double-clicked. */
.is-preview { font-style: italic; }
.ca__plugin { width: 16px; height: 16px; flex: none; }
/* The open tab has its close button at its end; on the others it lies over the end of the name, so no tab changes its width under the pointer. */
.ca__tab:not([aria-selected='true']) .m-tab__x:not(.is-dirty) { position: absolute; right: 6px; opacity: 0; background: var(--bg-raised); }
.ca__tab:hover .m-tab__x, .m-tab__x:focus-visible { opacity: 1 !important; }
/* Unsaved edits: a dot in place of the close button, which comes back on hover. */
.m-tab__x.is-dirty svg, .m-tab__x.is-dirty:hover .ca__dot, .m-tab__x.is-dirty:focus-visible .ca__dot { display: none; }
.m-tab__x.is-dirty:hover svg, .m-tab__x.is-dirty:focus-visible svg { display: block; }
.ca__dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
/* A browser tab while its page loads. */
.ca__spin { flex: none; width: 12px; height: 12px; margin: 2px; border-radius: 50%; border: 1.5px solid var(--line-strong); border-top-color: var(--fg-muted); animation: spin 0.9s linear infinite; }

/* Focus mode: the pane's name in place of its tabs. */
.ca__title { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 0 8px; }
.ca__title > svg { width: 16px; height: 16px; stroke-width: 1.75; color: var(--fg-subtle); }
.ca__title > .m-small { flex: none; }
.ca__end { padding-left: 8px; }
.ca__pane-tools { display: flex; align-items: center; min-width: 0; }

/* The hairline between two panes is dragged by a wider, invisible grip over it. */
.ca__divider { position: relative; z-index: 6; flex: none; width: 7px; margin: 0 -4px 0 -3px; cursor: col-resize; touch-action: none; }
.ca__divider::after { content: ''; position: absolute; inset: 0 3px; transition: background var(--dur-fast) var(--ease-out); }
.ca__divider:hover::after, .ca__divider.is-dragging::after { background: var(--line-strong); }
</style>
