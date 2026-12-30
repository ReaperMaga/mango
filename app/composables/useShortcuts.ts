import { mergeResultTab } from '~/utils/mergeTabs'
import { t } from '~/i18n'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import { useFiles } from '~/stores/files'
import { isFileTab } from '~/utils/fileTabs'
import { parseOrchestratorTab } from '~/utils/orchestratorTabs'
import { isMarkdownFile } from '~/utils/markdownPreview'
import { useBrowser } from '~/stores/browser'
import { useGitLog } from '~/stores/gitLog'
import { useRunConfigs } from '~/stores/run'
import { useForge } from '~/stores/forge'
import { useWindows } from '~/stores/windows'
import { pickFolder } from '~/composables/useBackend'
import { SHORTCUTS, eventCombo, ownsKey } from '~/utils/shortcuts'
import { reg as pluginReg, report as reportPlugin } from '~/plugin-host/registry'
import { vcsTerms } from '~/utils/vcs'
import { toggleWorktreesPopup, worktreesOffered } from '~/composables/useWorktrees'
import { openOrchestrator } from '~/composables/orchestratorWords'
import { composers, type ComposerMenu } from '~/composables/composerMenus'

/** True when the platform's primary modifier is held (Cmd on macOS, Ctrl elsewhere). */
export const isMod = (e: KeyboardEvent | MouseEvent) =>
  /Mac|iPhone|iPad/.test(navigator.platform) ? e.metaKey : e.ctrlKey

export const modLabel = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl')

/**
 * Open folder: the system's folder picker, then open what was picked. Always this computer; a folder in an
 * environment is an entry of its own (`ws.askProject('open-env')`), as the system's picker can't see inside one.
 */
export async function openFolderFlow() {
  const ws = useWorkspace()
  const path = await pickFolder(t('shell.shortcuts.labels.open-folder'))
  if (path) await ws.openProjectAsking(path)
}

/** The keys an editor claims for itself while the focus is in it (`data-own-keys`). */
function keyClaims(target: EventTarget | null): string[] {
  const claims: string[] = []
  for (let el = target instanceof Element ? target.closest('[data-own-keys]') : null; el; el = el.parentElement?.closest('[data-own-keys]') ?? null) {
    claims.push(el.getAttribute('data-own-keys') ?? '')
  }
  return claims
}

/**
 * Global keyboard shortcuts. The keys are `utils/shortcuts.ts`'s defaults unless the user
 * rebound them in Settings > Shortcuts (`ws.bindings`). Besides those: Mod+1..9 switch tab, and
 * Mod+J still toggles the terminal when nothing else has taken it.
 */
export function useShortcuts() {
  const ws = useWorkspace()
  const threads = useThreads()

  /** A chat window holds its one chat: new chats are made in a project's window. */
  const inChatWindow = () => useWindows().spec.kind === 'chat'

  /** The active pane's tab, when it is a Markdown file shown as text. */
  const markdownTab = () => {
    const id = threads.activePane.threadId
    const f = isFileTab(id) ? useFiles().file(id) : null
    return f && isMarkdownFile(f.file) && f.disk !== null && !f.binary ? id : null
  }

  const composerMenus: Record<string, ComposerMenu> = { 'choose-model': 'model', 'choose-effort': 'effort', 'choose-permissions': 'mode' }
  /** The message box in the active pane; a dialog over it keeps the keys. */
  const composer = () => (document.querySelector('[aria-modal="true"]') ? undefined : composers.get(threads.activePaneId))

  /** What each action does; `scope` (in utils/shortcuts) decides where it may run. */
  const actions: Record<string, () => void> = {
    palette: () => { ws.paletteOpen = !ws.paletteOpen },
    terminal: () => { if (!ws.settings) ws.toggleTerminal() },
    usage: () => { ws.dialog === 'usage' ? (ws.dialog = null) : ws.openUsage() },
    settings: () => { ws.settings ? (ws.settings = null) : ws.openSettings() },
    'new-window': () => { void useWindows().openInNewWindow(null) },
    // A chat whose worktree is made from its first message.
    'new-chat-worktree': () => { if (!inChatWindow() && ws.activeProjectPath) threads.createAwaitingWorktree(ws.activeProjectPath) },
    'new-chat': () => {
      if (inChatWindow()) return
      ws.activeProjectPath ? threads.create(ws.activeProjectPath) : ws.askProject('new')
    },
    'open-folder': () => { void openFolderFlow() },
    // The configuration chosen in the titlebar's picker, in the working copy in view (a chat's worktree, or
    // the project); Stop ends the run in view, else that configuration's.
    run: () => {
      if (inChatWindow() || ws.settings) return
      const folder = threads.workdir
      if (!folder) return
      const runs = useRunConfigs()
      const config = runs.selectedFor(folder)
      if (config) runs.run(folder, config.id)
      else runs.openDialog(folder)
    },
    'run-stop': () => {
      const runs = useRunConfigs()
      const shown = ws.terminalOpen && !ws.activePanelTab ? ws.panelTerminals.find(x => x.id === ws.activeTerminalId && x.run && !x.exited) : null
      const folder = threads.workdir
      const config = folder ? runs.selectedFor(folder) : null
      if (shown) runs.stop(shown.id)
      else if (config && folder) runs.stopConfig(folder, config.id)
    },
    'new-browser': () => { void useBrowser().openNew() },
    sidebar: () => ws.toggleSidebar(),
    'tool-panel': () => { if (ws.hasProject) ws.toggleToolPanel() },
    split: () => { threads.isSplit ? threads.closePane(threads.activePaneId) : threads.split() },
    changes: () => { if (ws.hasProject) ws.toggleGit() },
    files: () => { if (ws.hasProject) ws.toggleFiles() },
    worktrees: () => { if (ws.hasProject && worktreesOffered()) toggleWorktreesPopup() },
    links: () => { if (ws.hasProject && vcsTerms(ws.activeProject?.vcs).forge) ws.toggleLinks() },
    releases: () => { if (ws.hasProject && vcsTerms(ws.activeProject?.vcs).forge && useForge().connected(ws.activeProjectPath)) ws.toggleReleases() },
    actions: () => { if (ws.hasProject && vcsTerms(ws.activeProject?.vcs).forge && useForge().connected(ws.activeProjectPath)) ws.toggleActions() },
    'git-log': () => { if (ws.hasProject) useGitLog().open() },
    env: () => { if (ws.hasProject) ws.toggleEnv() },
    // Leaving it is this key again, or showing any part it put away (never Escape, which belongs to everything else).
    'focus-mode': () => { if (ws.hasProject) ws.toggleFocusMode() },
    // The project's Orchestrator tab (it opens a draft when there is no run).
    orchestrator: () => { if (ws.hasProject && !inChatWindow()) openOrchestrator() },
    // Never the browser's "save page"; only a file tab has something to save.
    'save-file': () => {
      const id = threads.activePane.threadId
      // The merge editor saves its Result, which is the file's own open copy.
      const target = isFileTab(id) ? id : mergeResultTab(id)
      if (target && useFiles().file(target)) void useFiles().save(target)
    },
    'markdown-preview': () => {
      const id = markdownTab()
      const f = id ? useFiles().file(id) : null
      if (id && f) useFiles().setMarkdownView(id, (f.markdown ?? 'code') === 'code' ? 'split' : 'code')
    },
    'find-chat': () => { findRequest.value++ },
    ...Object.fromEntries(Object.entries(composerMenus).map(([id, menu]) => [id, () => composer()?.openMenu(menu)])),
    'new-terminal': () => ws.newTerminal(),
    'close-tab': () => {
      const id = threads.activePane.threadId
      if (id) threads.closeTab(id)
    },
  }
  const scopeOf = new Map(SHORTCUTS.map(s => [s.id, s.scope]))

  function handler(e: KeyboardEvent) {
    if (ws.layoutDraft || !isMod(e) || ws.recordingShortcut) return
    const combo = eventCombo(e)
    if (!combo) return
    if (ownsKey(keyClaims(e.target), combo)) return
    const inTerminal = (e.target as HTMLElement | null)?.closest?.('.xterm')

    const builtin = SHORTCUTS.find(s => ws.bindings[s.id] === combo)?.id
      // Mod+J has always toggled the terminal too; unless the user gave it away.
      ?? (combo === 'Mod+J' ? 'terminal' : undefined)
    // A plugin's shortcut (`plugin:<pluginId>.<id>`): bindings never give it a key a built-in has.
    const plugin = builtin ? undefined : pluginReg.shortcuts.find(s => ws.bindings[s.fullId] === combo)
    const id = builtin ?? plugin?.fullId
    const scope = builtin ? scopeOf.get(builtin) : plugin ? plugin.scope ?? 'workspace' : undefined
    if (plugin) {
      const run = () => {
        try { plugin.run() } catch (err) { reportPlugin(plugin.pluginId, err, `shortcut ${plugin.id}`) }
      }
      if (scope === 'always') { e.preventDefault(); e.stopPropagation(); run(); return }
      if (inTerminal) return
      if (scope === 'workspace' && ws.settings) return
      e.preventDefault()
      run()
      return
    }

    // 'always' works everywhere, including inside the terminal (xterm stops key events from
    // bubbling, hence the capture-phase listener below).
    if (id && scope === 'always') { e.preventDefault(); e.stopPropagation(); actions[id]?.(); return }
    if (inTerminal) return // let the shell have everything else (Ctrl+C, Ctrl+W, …)
    if (id && scope === 'app') { e.preventDefault(); actions[id]?.(); return }
    // Settings covers the workspace: its shortcuts must not act on what is hidden underneath.
    if (ws.settings) return

    if (id) {
      // Close tab only claims the key when there is a tab to close.
      if (id === 'close-tab' && !threads.activePane.threadId) return
      // The Markdown preview only claims the key in front of a Markdown file.
      if (id === 'markdown-preview' && !markdownTab()) return
      // Find only claims the key in front of a chat or a team's run: an editor, or a view with a search of its own, keeps its find.
      if (id === 'find-chat' && (!(threads.byId(threads.activePane.threadId) || parseOrchestratorTab(threads.activePane.threadId)) || (e.target as HTMLElement | null)?.closest?.('[data-own-find]'))) return
      // The composer's menus only claim their keys where there is a composer.
      if (id in composerMenus && !composer()) return
      e.preventDefault()
      actions[id]?.()
      return
    }
    if (/^Mod\+[1-9]$/.test(combo)) {
      // Numbered as the active pane's tab strip shows them: the active project's tabs in that pane only.
      const tab = threads.groupTabs(threads.activePaneId)[Number(combo.slice(-1)) - 1]
      if (tab) { e.preventDefault(); threads.show(tab) }
    }
  }

  onMounted(() => window.addEventListener('keydown', handler, true))
  onBeforeUnmount(() => window.removeEventListener('keydown', handler, true))
}
