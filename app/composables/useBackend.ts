import type { Commands, Events, ProjectInfo, AgentInfo, AttachmentInfo, LspServer, LspServerId, RunManifest, SetupTool, SetupToolId, VoiceModel, VoiceModelId } from '~/types/ipc'
import { t } from '~/i18n'
import { attachmentKind, mimeFromName } from '~/utils/attachments'
import { demoImage } from '~/utils/demoScreens'
import { baseName } from '~/utils/paths'
import { mockGit, mockLoreInit, mockLoreInitInfo } from '~/composables/mockGit'
import { mockBaseFile, mockChatImage, mockFiles, mockRuleIdeas } from '~/composables/mockFiles'
import { previewRepo } from '~/utils/mockWorkflow'
import { mockGhIssue, mockGhItem, mockGhJob, mockGhMerge, mockGhOpenItems, mockGhPrCreate, mockGhRepoLink, mockGithubConsole } from '~/composables/mockGithub'
import { mockGhReleases, mockGhRun, mockGhRunAction, mockGhRuns, mockGhTagRun } from '~/composables/mockReleases'
import { mockPlasticReviewCreate, mockPlasticReviews } from '~/composables/mockReviews'
import { createMockServer } from '~/composables/mockServer'
import { mockAssets, mockOutside } from '~/composables/mockAssets'
import { createMockEnvs } from '~/composables/mockEnvs'
import { mockMcpSave, mockMcpServers } from '~/composables/mockMcp'
import { mockProviderAuth, mockProviderBalance, mockProviderCustomSave, mockProviderKeyClear, mockProviderKeySave, mockProviderRemoteSet, mockProvidersList } from '~/composables/mockProviders'
import { mockGitlabHosts, mockGitlabHostsSave, mockHostingInstall, mockHostingLogin, mockHostingLogout, mockHostingStatus } from '~/composables/mockHosting'
import { mockLoreCheck, mockLoreCli, mockLoreCloneLines, mockLoreCreate, mockLoreInstall, mockLoreLogin, mockLoreLogout, mockLoreRemove, mockLoreServers, mockLoreUpsert } from '~/composables/mockLore'
import { mockPluginQuestion } from '~/composables/mockPluginQuestion'
import { mockPlugins } from '~/composables/mockPlugins'
import { followMockPluginData, mockPluginData } from '~/composables/mockPluginData'
import { dialogFolder, isEnvPath } from '~/utils/envPath'
import { isProvider } from '~/types/chat'
import { invoke } from '@tauri-apps/api/core'

/**
 * Typed bridge to the Rust backend. Inside Tauri it calls real commands;
 * in a plain browser (`pnpm dev` without Tauri) it falls back to an in-memory
 * mock so the UI can be developed and screenshotted on its own.
 */

/** This webview's label as Tauri gives it (undefined outside Tauri). */
const tauriLabel = (): string | undefined =>
  (window as { __TAURI_INTERNALS__?: { metadata?: { currentWebview?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata?.currentWebview?.label

/**
 * Running as one of Mango's own windows (`main`, or `w-<n>`, see `utils/windows.ts`). Tauri injects its
 * internals into every webview, browser tabs included (`browser-<id>`, which get no IPC): a page there,
 * such as the dev server opened by an agent, is a plain browser and uses the mock.
 */
export const isTauri = (): boolean => {
  if (typeof window === 'undefined') return false
  if (!(window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__) return false
  const label = tauriLabel()
  return label === undefined || label === 'main' || /^w-\d+$/.test(label)
}

/** This window's label in the app (`main`, `w-<n>`); null in the browser preview. */
export const windowLabel = (): string | null => (isTauri() ? tauriLabel() ?? 'main' : null)

/**
 * Messages between Mango's windows (`stores/windows.ts` is the only user): Tauri events inside the
 * app, a BroadcastChannel in the browser preview (where each window is a browser tab). Every window
 * gets every message, its own included.
 */
const WINDOWS_EVENT = 'mango://windows'
let channel: BroadcastChannel | null = null
const previewChannel = () => (channel ??= new BroadcastChannel('mango.windows'))

export async function postWindows(raw: unknown): Promise<void> {
  // Plain data only: a store's reactive proxies cannot be cloned into another window.
  const message: unknown = JSON.parse(JSON.stringify(raw))
  if (isTauri()) {
    const { emit } = await import('@tauri-apps/api/event')
    await emit(WINDOWS_EVENT, message)
  } else if (typeof BroadcastChannel !== 'undefined') {
    // A BroadcastChannel does not deliver to its own sender: hand it to this window too.
    previewChannel().postMessage(message)
    window.dispatchEvent(new CustomEvent(WINDOWS_EVENT, { detail: message }))
  }
}

export async function onWindows(handler: (message: unknown) => void): Promise<Unlisten> {
  if (isTauri()) {
    const { listen } = await import('@tauri-apps/api/event')
    return listen<unknown>(WINDOWS_EVENT, e => handler(e.payload))
  }
  if (typeof BroadcastChannel === 'undefined') return () => {}
  const fromOthers = (e: MessageEvent) => handler(e.data)
  const fromSelf = (e: Event) => handler((e as CustomEvent).detail)
  previewChannel().addEventListener('message', fromOthers)
  window.addEventListener(WINDOWS_EVENT, fromSelf)
  return () => {
    previewChannel().removeEventListener('message', fromOthers)
    window.removeEventListener(WINDOWS_EVENT, fromSelf)
  }
}

type Args<K extends keyof Commands> = Commands[K][0]
type Result<K extends keyof Commands> = Commands[K][1]
type Unlisten = () => void

/**
 * Commands that read or change this computer's disk (or run in a local folder). A remote
 * project's path (`env://…`, see utils/envPath.ts) is not a folder here: they refuse it
 * before it reaches the backend. Callers check `isEnvPath` first; this is the safety net.
 * The `git_*`, `fs_*` and `gh_*` commands are not among them: the backend runs git, reads
 * files and finds the GitHub repository inside the environment.
 */
const LOCAL_ONLY = /^(open_project|forget_project|pty_spawn)$/

function refuseRemote(cmd: string, args: unknown): Error | null {
  if (!LOCAL_ONLY.test(cmd) || !args || typeof args !== 'object') return null
  const a = args as Record<string, unknown>
  return [a.path, a.root, a.cwd].some(v => typeof v === 'string' && isEnvPath(v))
    ? new Error(t('shell.backend.remote'))
    : null
}

export async function call<K extends keyof Commands>(cmd: K, args?: Args<K>): Promise<Result<K>> {
  const refused = refuseRemote(cmd, args)
  if (refused) throw refused
  if (isTauri()) {
    // Sent before the caller's task ends, so no dynamic import: the page may hang right after (`tellUnsaved`).
    return invoke<Result<K>>(cmd, (args ?? {}) as Record<string, unknown>)
  }
  return mock.call(cmd, args ?? ({} as Args<K>))
}

export async function on<E extends keyof Events>(event: E, handler: (payload: Events[E]) => void): Promise<Unlisten> {
  if (isTauri()) {
    const { listen } = await import('@tauri-apps/api/event')
    // Language servers and a window's close talk only to their own window, and Tauri gives a listener
    // without a target every event.
    const target = event.startsWith('lsp://') || event === 'window://close' ? tauriLabel() : undefined
    return listen<Events[E]>(event, e => handler(e.payload), target ? { target } : undefined)
  }
  return mock.on(event, handler)
}

/** Native folder picker. Returns null when cancelled. */
export async function pickFolder(title = t('shell.shortcuts.labels.open-folder'), defaultPath?: string): Promise<string | null> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const res = await open({ directory: true, multiple: false, title, defaultPath: dialogFolder(defaultPath) })
    return typeof res === 'string' ? res : null
  }
  const p = window.prompt(`${title} (browser preview: type a path)`, defaultPath ?? '/home/you/Projects/')
  return p?.trim() || null
}

/** Native file picker (several files). Inside the app only; returns [] when cancelled or in the browser. */
export async function pickFiles(title = t('shell.backend.attach')): Promise<string[]> {
  if (!isTauri()) return []
  const { open } = await import('@tauri-apps/plugin-dialog')
  const res = await open({ multiple: true, directory: false, title })
  return Array.isArray(res) ? res : typeof res === 'string' ? [res] : []
}

/** Files anywhere on this computer, or one folder: their paths, empty when cancelled. The preview's paths are made up (`mockAssets.ts`). */
export async function pickPaths(opts: { folder?: boolean; title?: string; from?: string } = {}): Promise<string[]> {
  if (!isTauri()) return mockOutside.pick(!!opts.folder)
  const { open } = await import('@tauri-apps/plugin-dialog')
  const res: string | string[] | null = await open({ directory: !!opts.folder, multiple: !opts.folder, title: opts.title, defaultPath: dialogFolder(opts.from) })
  return Array.isArray(res) ? res : res ? [res] : []
}

export async function openExternal(url: string) {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-shell')
    await open(url)
  } else {
    window.open(url, '_blank', 'noopener')
  }
}

/** Window controls for the custom titlebar. No-ops in the browser. */
export const appWindow = {
  async minimize() {
    if (!isTauri()) return
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    await getCurrentWindow().minimize()
  },
  async toggleMaximize() {
    if (!isTauri()) return
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    await getCurrentWindow().toggleMaximize()
  },
  /** Calls back with whether the window is maximized now and after every resize; returns a stop function. */
  async watchMaximized(cb: (maximized: boolean) => void): Promise<() => void> {
    if (!isTauri()) return () => {}
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const w = getCurrentWindow()
    const read = () => { w.isMaximized().then(cb).catch(() => {}) }
    read()
    const off = await w.onResized(read)
    return off
  },
  /** The window's title: what the taskbar, Alt+Tab and window previews show. */
  async setTitle(title: string) {
    if (!isTauri()) {
      document.title = title
      return
    }
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    await getCurrentWindow().setTitle(title)
  },
  async close() {
    if (!isTauri()) {
      // The browser preview: a window Mango opened (window.open) can close itself.
      if (window.opener) window.close()
      return
    }
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    await getCurrentWindow().close()
  },
}

/* ------------------------------------------------------------------ */
/* Browser mock                                                        */
/* ------------------------------------------------------------------ */

const MOCK_CHATS = 'mango.preview.chats'
const MOCK_RUNS = 'mango.preview.orchestrations'
/** The chats environments keep (`chats_remote_*`): `{ "<hostId>/<instance>": { id: { at, data } | { gone } } }`. */
const MOCK_ENV_CHATS = 'mango.preview.envChats'
/** The Orchestrator runs environments keep (`runs_remote_*`), the same way. */
const MOCK_ENV_RUNS = 'mango.preview.envRuns'
type MockEnvChat = { at: number; data: string } | { gone: true }
function mockEnvChats(args: { hostId: string; instance: string }, change?: (chats: Record<string, MockEnvChat>) => void, store = MOCK_ENV_CHATS): Record<string, MockEnvChat> {
  const all: Record<string, Record<string, MockEnvChat>> = JSON.parse(localStorage.getItem(store) || 'null') ?? {}
  const key = `${args.hostId}/${args.instance}`
  const chats = all[key] ??= {}
  if (change) { change(chats); localStorage.setItem(store, JSON.stringify(all)) }
  return chats
}

const mock = (() => {
  const listeners = new Map<string, Set<(p: unknown) => void>>()
  const emit = (event: string, payload: unknown) => listeners.get(event)?.forEach(fn => fn(payload))
  const now = Date.now()
  const home = '/home/you'

  let recent: ProjectInfo[] = [
    { path: `${home}/Projects/mango`, name: 'mango', isGit: true, vcs: 'git', branch: 'main', lastOpened: now - 1000 * 60 * 4 },
    { path: `${home}/Projects/orchard-api`, name: 'orchard-api', isGit: true, vcs: 'git', branch: 'feat/rate-limits', lastOpened: now - 1000 * 60 * 60 * 5 },
    { path: `${home}/Projects/pulp-ui`, name: 'pulp-ui', isGit: true, vcs: 'git', branch: 'main', lastOpened: now - 1000 * 60 * 60 * 26 },
    { path: `${home}/Projects/fruit-stand`, name: 'fruit-stand', isGit: true, vcs: 'plastic', branch: '/main/feature/inventory', lastOpened: now - 1000 * 60 * 60 * 30 },
    { path: `${home}/Projects/notes`, name: 'notes', isGit: false, branch: null, lastOpened: now - 1000 * 60 * 60 * 24 * 6 },
    // ~20,000 pending changes (mockGit.ts `bigRepo`), for checking that long change lists stay quick.
    { path: `${home}/Projects/big-level`, name: 'big-level', isGit: true, vcs: 'git', branch: 'main', lastOpened: now - 1000 * 60 * 60 * 24 * 9 },
  ]

  const remember = (p: ProjectInfo) => {
    recent = [p, ...recent.filter(r => r.path !== p.path)].slice(0, 30)
    return p
  }
  const basename = (p: string) => p.replace(/\/+$/, '').split('/').pop() || p

  /* A tiny fake shell so the terminal panel has something to talk to. */
  interface FakePty {
    cwd: string
    line: string
    /** A shell inside a remote environment: its prompt's `user@instance`. */
    remote?: string
  }
  const ptys = new Map<string, FakePty>()
  const newPtyId = () => `pty-${Math.random().toString(36).slice(2, 8)}`
  const prompt = (p: FakePty) => (p.remote
    ? `\x1b[32m${p.remote}\x1b[0m:\x1b[34m${p.cwd.replace(/^\/home\/agent(?=\/|$)/, '~')}\x1b[0m$ `
    : `\x1b[32m${basename(p.cwd)}\x1b[0m \x1b[33m❯\x1b[0m `)
  const runLine = (id: string, p: FakePty, line: string) => {
    const out = (s: string) => emit('pty://data', { id, data: s })
    const [cmd, ...rest] = line.trim().split(/\s+/)
    switch (cmd) {
      case undefined:
      case '':
        break
      case 'pwd': out(`${p.cwd}\r\n`); break
      case 'ls': out('\x1b[1;34mapp\x1b[0m  \x1b[1;34msrc-tauri\x1b[0m  nuxt.config.ts  package.json  PRODUCT.md  README.md\r\n'); break
      case 'echo': out(`${rest.join(' ')}\r\n`); break
      case 'clear': out('\x1b[2J\x1b[H'); break
      case 'git': out('On branch main\r\nnothing to commit, working tree clean\r\n'); break
      case 'exit': emit('pty://exit', { id, code: 0 }); ptys.delete(id); return
      default: out(p.remote
        ? `\x1b[2msimulated: \x1b[0m${cmd}\x1b[2m runs inside the instance in the Mango app\x1b[0m\r\n`
        : `\x1b[2mbrowser preview: \x1b[0m${cmd}\x1b[2m runs for real inside the Mango app\x1b[0m\r\n`)
    }
    out(prompt(p))
  }

  /*
   * Run configurations: a small monorepo's files (a Nuxt app at the root, a Vite frontend and a Rust backend
   * beside it), and runs that print what a dev server prints, then wait to be stopped. Simulated: nothing runs.
   */
  function mockRunManifests(): RunManifest[] {
    const json = (o: unknown) => JSON.stringify(o, null, 2)
    return [
      { path: 'package.json', content: json({ name: 'demo', scripts: { dev: 'nuxt dev', build: 'nuxt build', test: 'node --test', lint: 'eslint .' } }) },
      { path: 'pnpm-lock.yaml', content: null },
      { path: 'pnpm-workspace.yaml', content: 'packages:\n  - frontend\n' },
      { path: 'frontend/package.json', content: json({ name: 'frontend', scripts: { dev: 'vite --port 5173', build: 'vite build', preview: 'vite preview' } }) },
      { path: 'backend/Cargo.toml', content: '[package]\nname = "api"\nversion = "0.1.0"\n\n[dependencies]\naxum = "0.8"\n' },
      { path: 'backend/src/main.rs', content: null },
      { path: 'Makefile', content: 'up:\n\tdocker compose up\n\nclean:\n\trm -rf dist\n' },
    ]
  }
  const runPtys = new Map<string, ReturnType<typeof setTimeout>[]>()
  /** The ports simulated runs serve on, by pty id: a run asking for one of them gets the next free one. */
  const runPorts = new Map<string, number>()
  function mockRunStart(command: string, cwd: string, asked: number | null, vars: string[]): { id: string; port: number | null } {
    const id = newPtyId()
    const say = (at: number, line: string) => setTimeout(() => emit('pty://data', { id, data: `${line}\r\n` }), at)
    let given: number | null = null
    if (asked != null) {
      const held = new Set(runPorts.values())
      given = asked
      while (held.has(given) && given < 65535) given++
    }
    const port = (given != null && vars.length ? String(given) : null)
      ?? /--port[= ](\d+)/.exec(command)?.[1] ?? (/vite/.test(command) ? '5173' : /cargo/.test(command) ? '8080' : '3000')
    runPorts.set(id, Number(port))
    const serves = /\b(dev|start|serve|preview|run)\b/.test(command) && !/\b(build|test|lint)\b/.test(command)
    const note = `\x1b[2msimulated in the browser preview: ${command} runs for real in the Mango app (${cwd})\x1b[0m`
    const timers = serves
      ? [
          say(120, note),
          say(700, ''),
          say(900, `  \x1b[32m➜\x1b[0m  \x1b[1mLocal\x1b[0m:   \x1b[36mhttp://localhost:\x1b[1m${port}\x1b[22m/\x1b[0m`),
          say(1000, '  \x1b[2m➜  Network: use --host to expose\x1b[0m'),
        ]
      : [say(120, note), say(600, '\x1b[32m✓\x1b[0m done'), setTimeout(() => endRun(id, 0), 900)]
    runPtys.set(id, timers)
    return { id, port: given }
  }
  function endRun(id: string, code: number | null, line?: string) {
    const timers = runPtys.get(id)
    if (!timers) return
    timers.forEach(clearTimeout)
    runPtys.delete(id)
    runPorts.delete(id)
    if (line) emit('pty://data', { id, data: `${line}\r\n` })
    setTimeout(() => emit('pty://exit', { id, code }), 60)
  }

  /* Setup: Codex and OpenCode start out missing so the dialog has something to install. */
  const setupTools: SetupTool[] = [
    { id: 'git', name: 'Git', installed: true, version: 'git version 2.47.1', path: '/usr/bin/git', install: { command: 'sudo apt-get install -y git', via: 'apt' }, helpUrl: 'https://git-scm.com/downloads' },
    { id: 'claude', name: 'Claude Code', installed: true, version: '2.4.1 (Claude Code)', path: `${home}/.local/bin/claude`, install: { command: 'curl -fsSL https://claude.ai/install.sh | bash', via: "Anthropic's installer" }, helpUrl: 'https://code.claude.com/docs/en/setup' },
    { id: 'codex', name: 'Codex', installed: false, version: null, path: null, install: { command: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh', via: "OpenAI's installer" }, helpUrl: 'https://github.com/openai/codex' },
    { id: 'opencode', name: 'OpenCode', installed: false, version: null, path: null, install: { command: 'curl -fsSL https://opencode.ai/v2/install | bash', via: "OpenCode's installer" }, helpUrl: 'https://opencode.ai/docs/' },
  ]
  /** Play a fake installer into a fake terminal, then mark the tool installed. */
  function fakeInstall(id: string, tool: SetupToolId) {
    const found = setupTools.find(x => x.id === tool)!
    const lines = [
      `\x1b[2m$ ${found.install?.command}\x1b[0m`,
      `Downloading ${found.name}…`,
      'Verifying checksum… ok',
      `Installing to ${home}/.local/bin`,
      `\x1b[32m✓\x1b[0m ${found.name} installed \x1b[2m(simulated: the browser preview installs nothing)\x1b[0m`,
    ]
    lines.forEach((line, i) => setTimeout(() => emit('pty://data', { id, data: `${line}\r\n` }), 250 + i * 420))
    setTimeout(() => {
      Object.assign(found, { installed: true, version: tool === 'codex' ? 'codex-cli 0.98.0' : tool === 'opencode' ? '1.14.0' : '1.0.0', path: `${home}/.local/bin/${tool}` })
      emit('pty://exit', { id, code: 0 })
    }, 250 + lines.length * 420)
  }

  /* Language servers: none runs or installs here, so the editor shows what it shows without one. */
  const lspServers: LspServer[] = ([
    ['typescript', 'typescript-language-server', ['typescript', 'typescriptreact', 'javascript', 'javascriptreact'], 'npm install -g typescript-language-server typescript@6', 'npm install -g typescript-language-server typescript@6', 'https://github.com/typescript-language-server/typescript-language-server#installing'],
    ['rust', 'rust-analyzer', ['rust'], 'rustup component add rust-analyzer', 'rustup update', 'https://rust-analyzer.github.io/book/installation.html'],
    ['python', 'pyright', ['python'], 'npm install -g pyright', 'npm install -g pyright', 'https://microsoft.github.io/pyright/#/installation'],
    ['go', 'gopls', ['go'], 'go install golang.org/x/tools/gopls@latest', 'go install golang.org/x/tools/gopls@latest', 'https://go.dev/gopls/#installation'],
    ['clangd', 'clangd', ['c', 'cpp'], null, null, 'https://clangd.llvm.org/installation'],
    ['csharp', 'csharp-ls', ['csharp'], 'dotnet tool install --global csharp-ls', 'dotnet tool update --global csharp-ls', 'https://github.com/razzmatazz/csharp-language-server'],
    ['java', 'java_lsp', ['java'], 'cargo install --locked --git https://github.com/emilycares/java_lsp java_lsp', 'cargo install --locked --git https://github.com/emilycares/java_lsp java_lsp --force', 'https://github.com/emilycares/java_lsp'],
    ['vue', 'vue-language-server', ['vue'], 'npm install -g @vue/language-server typescript-language-server typescript@6', 'npm install -g @vue/language-server typescript-language-server typescript@6', 'https://github.com/vuejs/language-tools/tree/master/packages/language-server'],
  ] satisfies [LspServerId, string, string[], string | null, string | null, string][])
    .map(([id, name, languages, install, update, helpUrl]) => ({ id, name, languages, installed: false, path: null, install, update, helpUrl }))
  function fakeLspInstall(id: string, server: LspServerId) {
    const lines = [
      `\x1b[2m$ ${lspServers.find(s => s.id === server)?.install}\x1b[0m`,
      'Simulated: the browser preview installs nothing. In the Mango app this runs the installer.',
    ]
    lines.forEach((line, i) => setTimeout(() => emit('pty://data', { id, data: `${line}\r\n` }), 250 + i * 420))
    setTimeout(() => emit('pty://exit', { id, code: 1 }), 250 + lines.length * 420)
  }

  /* Voice: models "download" in a few seconds; transcription answers with a labelled stand-in. */
  const voiceModels: VoiceModel[] = [
    { id: 'parakeet', name: 'Parakeet', sizeBytes: 660_162_990, downloaded: false, downloading: false },
    { id: 'tiny', name: 'Whisper Tiny', sizeBytes: 153_544_121, downloaded: false, downloading: false },
    { id: 'base', name: 'Whisper Base', sizeBytes: 292_886_385, downloaded: false, downloading: false },
    { id: 'small', name: 'Whisper Small', sizeBytes: 969_477_513, downloaded: false, downloading: false },
  ]
  const voiceCancel = new Set<VoiceModelId>()
  const transcribing = new Map<string, () => void>()
  async function fakeVoiceDownload(id: VoiceModelId) {
    const m = voiceModels.find(x => x.id === id)
    if (!m) throw new Error(`There is no speech model called "${id}".`)
    if (m.downloaded) return
    m.downloading = true
    voiceCancel.delete(id)
    try {
      const steps = 40
      for (let i = 0; i <= steps; i++) {
        if (voiceCancel.has(id)) throw new Error('Download cancelled.')
        emit('voice://progress', { model: id, downloaded: Math.round(m.sizeBytes * i / steps), total: m.sizeBytes })
        await new Promise(r => setTimeout(r, 90))
      }
      m.downloaded = true
    } finally {
      m.downloading = false
    }
  }

  /* Attachments: kept in memory, under made-up paths. */
  const attachments = new Map<string, string>()
  function fakeAttachment(name: string, data: string): AttachmentInfo {
    const size = Math.floor(data.length * 3 / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
    if (size > 25 * 1024 * 1024) throw new Error(`That file is ${(size / 1024 / 1024).toFixed(1)} MB; attachments can be at most 25 MB.`)
    const id = Math.random().toString(36).slice(2, 14)
    const clean = baseName(name).trim() || 'attachment'
    const path = `${home}/.local/share/dev.mango.app/attachments/${id}/${clean}`
    attachments.set(path, data)
    const mime = mimeFromName(clean)
    return { id, name: clean, path, mime, size, kind: attachmentKind(mime) }
  }

  /* Remote environments: made-up servers and instances (mockEnvs.ts); their shells are fake ptys too. */
  const envs = createMockEnvs({
    emit,
    newPty: newPtyId,
    openShell({ cwd, label, banner }) {
      const id = newPtyId()
      const p: FakePty = { cwd, line: '', remote: label }
      ptys.set(id, p)
      setTimeout(() => emit('pty://data', { id, data: `${banner}\r\n${prompt(p)}` }), 30)
      return id
    },
  })

  const server = createMockServer({ emit, call: (cmd, args) => call(cmd, args) })

  async function call(cmd: string, args: any): Promise<any> {
    if (cmd.startsWith('assets_') || cmd === 'mango_cloud_asset_save') return mockAssets(cmd, args, emit)
    if (cmd.startsWith('mango_cloud_')) return server(cmd, args)
    // Saved at once, before the pretend latency: a window closing must not lose its last save.
    if (cmd === 'chats_save') {
      const raw = JSON.parse(localStorage.getItem(MOCK_CHATS) || 'null') ?? {}
      const threads: Record<string, string> = raw.threads ?? {}
      for (const r of args.upsert) threads[r.id] = r.data
      for (const id of args.remove) delete threads[id]
      localStorage.setItem(MOCK_CHATS, JSON.stringify({ threads, ui: args.ui ?? raw.ui ?? null }))
    }
    // Orchestrator runs: the same, under a key of their own.
    if (cmd === 'orchestrations_save') {
      const runs: Record<string, string> = JSON.parse(localStorage.getItem(MOCK_RUNS) || 'null') ?? {}
      for (const r of args.upsert) runs[r.id] = r.data
      for (const id of args.remove) delete runs[id]
      localStorage.setItem(MOCK_RUNS, JSON.stringify(runs))
      return
    }
    if (cmd === 'plugin_data_write') return mockPluginData(cmd, args, emit)
    await new Promise(r => setTimeout(r, 60))
    switch (cmd) {
      case 'recent_projects': return [...recent]
      // The preview keeps chats in localStorage, under a key of its own (the app's is the old one it migrates from).
      case 'chats_index': {
        const raw = JSON.parse(localStorage.getItem(MOCK_CHATS) || 'null') ?? {}
        const threads: Record<string, string> = raw.threads ?? {}
        return { chats: Object.entries(threads).map(([id, json]) => ({ id, size: new Blob([json]).size })), ui: raw.ui ?? null }
      }
      case 'chats_read': {
        const threads: Record<string, string> = (JSON.parse(localStorage.getItem(MOCK_CHATS) || 'null') ?? {}).threads ?? {}
        return (args.ids as string[]).filter(id => id in threads).map(id => threads[id]!)
      }
      case 'chats_save': return
      case 'orchestrations_load': return Object.values(JSON.parse(localStorage.getItem(MOCK_RUNS) || 'null') ?? {})
      // Windows are browser windows here: the same page with the same query, opened by window.open.
      case 'window_open': {
        const id = `w-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
        const q = new URLSearchParams({ window: args.kind, ...(args.threadId ? { thread: args.threadId } : {}), ...(args.path ? { path: args.path } : {}), id })
        const size = `width=${Math.round(args.width ?? 1440)},height=${Math.round(args.height ?? 900)}`
        const at = Number.isFinite(args.x) && Number.isFinite(args.y) ? `,left=${Math.round(args.x)},top=${Math.round(args.y)}` : ''
        if (!window.open(`${location.pathname}?${q}`, id, size + at)) throw new Error('The browser blocked the new window. Allow pop-ups for this page.')
        return id
      }
      case 'window_focus': return
      case 'window_list': return []
      // Browser windows cannot see each other's place on the screen.
      case 'window_at': return null
      case 'window_alone': return true
      // The browser asks nobody before a tab closes (composables/windowClose.ts).
      case 'window_close_heard': return true
      case 'window_close_answer': case 'window_unsaved': return
      // Runs (`runs_remote_*`) are kept like chats, under a key of their own.
      case 'chats_remote_list': case 'runs_remote_list': {
        const kept = mockEnvChats(args, undefined, cmd === 'runs_remote_list' ? MOCK_ENV_RUNS : MOCK_ENV_CHATS)
        const preview = cmd === 'runs_remote_list' ? await import('~/coordinator/preview') : null
        return Object.entries(kept).map(([id, c]) => ({
          id, rev: 'gone' in c ? null : c.at,
          ...(preview && 'at' in c && Date.now() - c.at >= 90_000 && !preview.previewCoordinatorAlive({ runId: id }) ? { coordinatorGone: true } : {}),
        }))
      }
      case 'chats_remote_fetch': case 'runs_remote_fetch': {
        const chats = mockEnvChats(args, undefined, cmd === 'runs_remote_fetch' ? MOCK_ENV_RUNS : MOCK_ENV_CHATS)
        return (args.ids as string[]).flatMap(id => { const c = chats[id]; return c && !('gone' in c) ? [c.data] : [] })
      }
      case 'chats_remote_put': case 'runs_remote_put': {
        let answer: 'ok' | 'stale' | 'gone' = 'ok'
        mockEnvChats(args, (chats) => {
          const c = chats[args.id]
          if (c && 'gone' in c) answer = 'gone'
          else if (c && c.at > args.base) answer = 'stale'
          else chats[args.id] = { at: args.rev, data: args.data }
        }, cmd === 'runs_remote_put' ? MOCK_ENV_RUNS : MOCK_ENV_CHATS)
        return answer
      }
      case 'chats_remote_remove':
        mockEnvChats(args, (chats) => { for (const id of args.ids) chats[id] = { gone: true } })
        return
      case 'runs_remote_remove': {
        const { previewCoordinatorAlive } = await import('~/coordinator/preview')
        const stay = (args.ids as string[]).filter(runId => previewCoordinatorAlive({ runId }))
        mockEnvChats(args, (runs) => { for (const id of args.ids) if (!stay.includes(id)) runs[id] = { gone: true } }, MOCK_ENV_RUNS)
        return stay
      }
      case 'open_project': {
        const existing = recent.find(r => r.path === args.path)
        return remember({ ...(existing ?? { path: args.path, name: basename(args.path), isGit: true, branch: 'main' }), lastOpened: Date.now() })
      }
      case 'forget_project': recent = recent.filter(r => r.path !== args.path); return
      case 'create_project':
        if (args.lore) await mockLoreCreate(args.lore.server, args.lore.repository)
        return remember({ path: `${args.parent.replace(/\/+$/, '')}/${args.name}`, name: args.name, isGit: !!args.gitInit, branch: args.gitInit ? 'main' : null, lastOpened: Date.now() })
      case 'lore_init_info':
        if (isEnvPath(args.path)) throw new Error('Lore repositories in environments are made with New project there.')
        return mockLoreInitInfo(args.path)
      case 'lore_init': {
        const info = mockLoreInitInfo(args.path)
        if (info.vcs === 'lore') throw new Error('This folder is already a Lore repository.')
        await mockLoreCreate(args.lore.server, args.lore.repository)
        mockLoreInit(args.path, args.lore.repository, args.ignore)
        const p = recent.find(r => r.path === args.path)
        if (p && !info.gitHere) Object.assign(p, { isGit: true, vcs: 'lore', branch: 'main' })
        return
      }
      case 'git_clone': {
        const name = args.name || basename(String(args.url)).replace(/\.git$/, '')
        const lines = /^lore:\/\//i.test(String(args.url)) ? mockLoreCloneLines(String(args.url)) : [`Cloning into '${name}'...`, 'remote: Enumerating objects: 1284, done.', 'remote: Counting objects: 100% (1284/1284), done.', 'Receiving objects:  48% (617/1284)', 'Receiving objects: 100% (1284/1284), 2.31 MiB | 9.8 MiB/s, done.', 'Resolving deltas: 100% (702/702), done.']
        for (const line of lines) {
          await new Promise(r => setTimeout(r, 380))
          emit('clone://progress', { jobId: args.jobId, line })
        }
        return remember({ path: `${args.parent.replace(/\/+$/, '')}/${name}`, name, isGit: true, branch: 'main', lastOpened: Date.now() })
      }
      case 'default_projects_dir': return `${home}/Projects`
      case 'detect_agents': return setupTools.filter(t => t.id !== 'git').map(t => ({
        id: t.id as AgentInfo['id'], name: t.name, installed: t.installed, version: t.version, path: t.path,
      })) satisfies AgentInfo[]
      case 'pty_spawn': {
        const id = newPtyId()
        const p: FakePty = { cwd: args.cwd || home, line: '' }
        ptys.set(id, p)
        setTimeout(() => emit('pty://data', { id, data: `\x1b[2mMango browser preview — a real login shell runs here inside the desktop app.\x1b[0m\r\n${prompt(p)}` }), 30)
        return id
      }
      case 'run_manifests': return mockRunManifests()
      case 'run_start': return mockRunStart(args.command, args.cwd, args.port, args.portVars)
      case 'run_forward': {
        // The same number unless a fake "something here" holds 3000 already, to show the other case.
        const local = args.port === 3000 ? 3001 : args.port
        return { project: args.project, port: args.port, local }
      }
      case 'run_unforward': return
      case 'pty_write': {
        if (runPtys.has(args.id)) {
          if (String(args.data).includes('\x03')) endRun(args.id, 130, '^C')
          return
        }
        const p = ptys.get(args.id)
        if (!p) return envs.ptyInput(args.id, String(args.data))
        for (const ch of String(args.data)) {
          if (ch === '\r') { emit('pty://data', { id: args.id, data: '\r\n' }); runLine(args.id, p, p.line); p.line = '' }
          else if (ch === '\x7f') { if (p.line) { p.line = p.line.slice(0, -1); emit('pty://data', { id: args.id, data: '\b \b' }) } }
          else if (ch === '\x03') { p.line = ''; emit('pty://data', { id: args.id, data: `^C\r\n${prompt(p)}` }) }
          else if (ch >= ' ') { p.line += ch; emit('pty://data', { id: args.id, data: ch }) }
        }
        return
      }
      case 'terminal_profiles': return [
        { id: 'zsh', name: 'Zsh', path: '/usr/bin/zsh', args: ['-l'], isDefault: true },
        { id: 'bash', name: 'Bash', path: '/usr/bin/bash', args: ['-l'], isDefault: false },
        { id: 'fish', name: 'fish', path: '/usr/bin/fish', args: ['-l'], isDefault: false },
        { id: 'sh', name: 'sh', path: '/bin/sh', args: ['-l'], isDefault: false },
      ]
      case 'pty_resize': return
      case 'pty_kill': ptys.delete(args.id); envs.ptyKill(args.id); endRun(args.id, null); return
      case 'agent_auth_status': if (isProvider(args.agent)) return mockProviderAuth(args.agent, !!setupTools.find(t => t.id === 'claude')?.installed)
        return {
        agent: args.agent, installed: !!setupTools.find(t => t.id === args.agent)?.installed, loggedIn: args.agent === 'claude' || args.agent === 'opencode',
        account: args.agent === 'claude' ? 'you@example.com' : args.agent === 'opencode' ? 'Free models only' : null, plan: args.agent === 'claude' ? 'pro' : null, organization: null,
        method: args.agent === 'claude' ? 'claude.ai' : args.agent === 'opencode' ? 'opencode' : null, opencodeGo: false, detail: args.agent === 'claude' || args.agent === 'opencode' ? null : 'Not logged in',
      }
      case 'agent_logout': if (isProvider(args.agent)) await mockProviderKeyClear(args.agent)
        return
      case 'providers_list': return mockProvidersList()
      case 'provider_key_save': return mockProviderKeySave(args.provider, args.key)
      case 'provider_key_clear': return mockProviderKeyClear(args.provider)
      case 'provider_remote_set': return mockProviderRemoteSet(args.provider, args.allowed)
      // A coordinator in the environment (`coordinator.rs`): the preview's environments have Node 22 and every CLI, and nothing runs.
      case 'coordinator_check': return { node: 'v22.11.0', nodeOk: true, clis: { claude: true, codex: true, opencode: true }, gh: 'ready' }
      // The coordinator runs in the page (`app/coordinator/preview.ts`): the same logic, against these mock environments, with the simulated team.
      case 'coordinator_start': return (await import('~/coordinator/preview')).previewCoordinatorStart(args)
      case 'coordinator_control': return (await import('~/coordinator/preview')).previewCoordinatorControl(args)
      case 'coordinator_alive': return (await import('~/coordinator/preview')).previewCoordinatorAlive(args)
      case 'coordinator_message': return (await import('~/coordinator/preview')).previewCoordinatorMessage(args)
      // A local run's disk is simulated with its agents (`slices/simulated.ts`): only looks and clean-ups come here.
      case 'slice_op': {
        const { request } = args
        if (request.op === 'tidy') return { closed: [] }
        if (request.op !== 'look') return {}
        const { simulatedLook } = await import('~/slices/simulated')
        const status = await mockGit('git_status', { path: args.path }).catch(() => null)
        const look = simulatedLook(args.path)
        if (!status?.isRepo) return look
        const branch = status.branch ?? 'main'
        return look.problem ? { branch, commit: 'a'.repeat(40), dirty: 0 } : { ...look, branch }
      }
      case 'slice_op_cancel': return
      case 'run_workspace': return (await import('~/utils/workerWorktrees')).previewWorkspace(args.path, args.request)
      case 'desktop_audio_start': return 'preview'
      case 'desktop_audio_read': return ''
      case 'plugin_question_cancel': return
      case 'plugin_question': return await mockRuleIdeas(args.prompt) ?? mockPluginQuestion(args.prompt)
      case 'run_question': return { text: '**Simulated.** No model was contacted. You asked: ' + args.prompt.split('\nQuestion\n').at(-1), usage: 0 }
      case 'provider_custom_save': return mockProviderCustomSave(args.custom)
      case 'provider_balance': return mockProviderBalance(args.provider)
      case 'setup_check': {
        // Lore's row is the same CLI Settings > Version control > Lore shows (`__mangoLoreMissing()` for the missing state).
        const lore = mockLoreCli()
        return [...setupTools.map(t => ({ ...t })), {
          id: 'lore' as const, name: 'Lore', installed: lore.installed, version: lore.installed ? `lore ${lore.version}+2389` : null,
          path: lore.installed ? lore.path : null, install: lore.install, helpUrl: lore.helpUrl,
        }]
      }
      case 'setup_install': {
        const id = newPtyId()
        if (args.tool === 'gh' || args.tool === 'glab') mockHostingInstall(emit, id, args.tool)
        else if (args.tool === 'lore') mockLoreInstall(emit, id)
        else fakeInstall(id, args.tool)
        return id
      }
      case 'hosting_status': await new Promise(r => setTimeout(r, 400)); return mockHostingStatus()
      case 'hosting_login': {
        const id = newPtyId()
        mockHostingLogin(emit, id, args.tool, args.host)
        return id
      }
      case 'hosting_logout': await new Promise(r => setTimeout(r, 300)); return mockHostingLogout(args.tool, args.host, args.user)
      case 'lore_cli': await new Promise(r => setTimeout(r, 200)); return mockLoreCli()
      case 'lore_servers': return mockLoreServers()
      case 'lore_server_upsert': return mockLoreUpsert(args.server)
      case 'lore_server_remove': return mockLoreRemove(args.id)
      case 'lore_server_check': return mockLoreCheck(args.url)
      case 'lore_login': {
        const id = newPtyId()
        mockLoreLogin(emit, id, args.url)
        return id
      }
      case 'lore_logout': await new Promise(r => setTimeout(r, 300)); return mockLoreLogout(args.url)
      case 'gitlab_hosts': return mockGitlabHosts()
      case 'gitlab_hosts_save': return mockGitlabHostsSave(args.hosts)
      case 'lsp_servers': return lspServers.map(s => ({ ...s }))
      case 'lsp_folder': return isEnvPath(args.project) ? null : `preview:${args.project}`
      case 'lsp_install': {
        const id = newPtyId()
        fakeLspInstall(id, args.server)
        return id
      }
      case 'lsp_start': throw new Error('Language servers run only inside the Mango desktop app; the browser preview has none.')
      case 'lsp_send': case 'lsp_stop': return
      // Local or in a remote environment (`remote`), the preview has no CLI: runAgentTurn simulates instead.
      case 'agent_spawn': throw new Error('Agents run only inside the Mango desktop app; the browser preview simulates replies.')
      case 'agent_write': case 'agent_close_stdin': case 'agent_kill': case 'agent_reconnect_now': return
      case 'agent_transcript': return null
      // Chats are simulated here: nothing runs in an environment.
      case 'chat_run_start': return { id: null, unavailable: 'preview' }
      case 'chat_run_attach': return { state: 'gone', id: null }
      case 'chat_run_holder': return null
      case 'chat_run_leave': case 'chat_run_stop': return
      case 'update_check': return {
        version: '0.2.0',
        currentVersion: '0.1.0',
        notes: 'Simulated update: the browser preview has no releases to install.',
        dateMs: now - 1000 * 60 * 60 * 3,
      }
      case 'update_download': {
        const total = 18_400_000
        for (let downloaded = 0; downloaded < total; downloaded += 1_150_000) {
          await new Promise(r => setTimeout(r, 120))
          emit('update://progress', { downloaded, total })
        }
        return
      }
      case 'update_install': {
        throw new Error('Simulated: the browser preview cannot install updates. Inside the Mango app this restarts into the new version.')
      }
      case 'attachment_save': return fakeAttachment(args.name, args.data)
      case 'attachment_import': throw new Error('The browser preview cannot read files from disk; paste or pick them instead.')
      case 'attachment_read': {
        const data = attachments.get(args.path) ?? (await demoImage(args.path))?.data
        if (data === undefined) throw new Error('The attachment is gone from disk.')
        return data
      }
      case 'attachment_put_remote': {
        if (!attachments.has(args.path) && !await demoImage(args.path)) throw new Error('The attachment is gone from disk.')
        const [id, name] = args.path.split('/').slice(-2)
        return `/home/agent/.local/share/mango/attachments/${id}/${name}`
      }
      case 'chat_image': {
        const demo = await demoImage(args.path)
        if (demo) return demo
        // A simulated phase saves the seed project's picture under a fresh attachment id.
        if (/\/attachments\/[\w-]+\/phase\.png$/.test(args.path)) return mockChatImage('public/changes-panel.png', args.base)
        return mockChatImage(args.path, args.base)
      }
      case 'notify': {
        // No system service in the browser preview: the page's own notifications stand in.
        if (typeof Notification === 'undefined') throw new Error('This browser cannot show notifications.')
        if (Notification.permission === 'default') await Notification.requestPermission()
        if (Notification.permission !== 'granted') throw new Error('Notifications are blocked for this page. Allow them in the site settings of your browser.')
        new Notification(args.title, { body: args.body, silent: !args.sound })
        return
      }
      case 'gh_item': await new Promise(r => setTimeout(r, 450)); return mockGhItem(args.path, args.reference)
      case 'gh_open_items': await new Promise(r => setTimeout(r, 600)); return mockGhOpenItems(args.path)
      // As the backend: no repository behind a folder that is not a git repository.
      case 'gh_repo_link': await new Promise(r => setTimeout(r, 150)); return (await mockGit('git_status', { path: args.path })).isRepo ? mockGhRepoLink(args.path) : null
      case 'gh_issue_create': case 'gh_issue_comment': case 'gh_issue_close': case 'gh_issue_edit': case 'gh_issue_read': case 'gh_issue_find':
        // The console plays the project's people on these issues (see `mockGithubConsole`).
        ;(window as unknown as { mangoGithub?: unknown }).mangoGithub ??= mockGithubConsole
        await new Promise(r => setTimeout(r, 250))
        return mockGhIssue(cmd, args)
      case 'gh_run_workflow': return previewRepo(args.path).run(args.repo, args.action)
      case 'gh_repo_push': await mockGit('git_push', { path: args.path }); return
      case 'gh_merge': await new Promise(r => setTimeout(r, 900)); return mockGhMerge(args.path, args.reference, args.method, args.headSha)
      case 'gh_job': await new Promise(r => setTimeout(r, 350)); return mockGhJob(args.url)
      case 'gh_releases': await new Promise(r => setTimeout(r, 650)); return mockGhReleases(args.path, args.count)
      case 'gh_runs': await new Promise(r => setTimeout(r, 500)); return mockGhRuns(args.path, args.branch, args.count)
      case 'gh_tag_run': await new Promise(r => setTimeout(r, 400)); return mockGhTagRun(args.path, args.tag)
      case 'gh_run': await new Promise(r => setTimeout(r, 400)); return mockGhRun(args.path, args.id)
      case 'gh_run_action': await new Promise(r => setTimeout(r, 700)); return mockGhRunAction(args.path, args.id, args.action)
      case 'gh_pr_create': await new Promise(r => setTimeout(r, 1100)); return mockGhPrCreate(args.path, args.base, await mockGit('git_status', { path: args.path }))
      case 'plastic_reviews': await new Promise(r => setTimeout(r, 500)); return mockPlasticReviews(args.path)
      case 'plastic_review_create': await new Promise(r => setTimeout(r, 900)); return mockPlasticReviewCreate(args.path, args.title, args.reviewers)
      /* Browser: no native webview here (BrowserPane shows an iframe); pages "load" at once. */
      case 'browser_open': case 'browser_navigate': {
        const { id, url } = args as { id: string; url: string }
        if (url === 'about:blank') return
        let title = url
        try { title = new URL(url).host } catch { /* keep the URL */ }
        emit('browser://state', { id, url, title, loading: true })
        setTimeout(() => emit('browser://state', { id, url, title, loading: false }), 400)
        return
      }
      case 'browser_bounds': case 'browser_go': case 'browser_devtools': case 'browser_close': case 'browser_reset': return
      case 'browser_screenshot': throw new Error('The browser preview has no native browser to take a screenshot of.')
      case 'browser_local_file': throw new Error('The browser preview cannot serve local files.')
      case 'browser_mcp': throw new Error('Simulated agents do not use the browser tools.')
      // Simulated agents call no tools: `/ask` runs through the store instead.
      case 'screen_tool': return false
      case 'agents_mcp': throw new Error('Simulated agents do not use the agents tools.')
      case 'agent_call_answer': throw new Error('No call is waiting in the browser preview.')
      case 'plugin_tools_mcp': throw new Error('Simulated agents do not use plugins\' tools.')
      case 'plugin_tool_answer': throw new Error('No call is waiting in the browser preview.')
      case 'mcp_servers': return mockMcpServers()
      case 'mcp_servers_save': return mockMcpSave(args.servers)
      case 'voice_models': return voiceModels.map(m => ({ ...m }))
      case 'voice_download': return fakeVoiceDownload(args.model)
      case 'voice_download_cancel': voiceCancel.add(args.model); return
      case 'voice_delete': { const m = voiceModels.find(x => x.id === args.model); if (m) m.downloaded = false; return }
      case 'voice_prepare': return
      case 'voice_transcribe_cancel': transcribing.get(args.requestId)?.(); return
      case 'voice_transcribe': {
        const duration = Math.round((atob(args.audio).length / 2 / 16000) * 10) / 10
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 700)
          if (args.requestId) transcribing.set(args.requestId, () => {
            clearTimeout(timer)
            reject(new Error('Transcription cancelled.'))
          })
        }).finally(() => { if (args.requestId) transcribing.delete(args.requestId) })
        return { text: `Simulated transcription of ${duration} s of audio; the desktop app runs the speech model here.`, language: args.language ?? 'en', duration }
      }
    }
    // Project env files, not remote environments: the in-memory project answers them.
    if (cmd === 'env_files' || cmd === 'env_gitignore_add') return mockFiles(cmd, args)
    if (cmd === 'git_base') return mockBaseFile(args.file)
    if (cmd.startsWith('git_') || cmd.startsWith('vcs_')) return mockGit(cmd, args)
    if (cmd.startsWith('fs_')) return mockFiles(cmd, args)
    if (cmd.startsWith('env_')) return envs(cmd, args)
    // Plugins: the catalog and official plugins from this repository's plugins/ folder (mockPlugins.ts).
    if (cmd.startsWith('plugins_')) return mockPlugins(cmd, args, emit)
    if (cmd.startsWith('plugin_data_')) return mockPluginData(cmd, args, emit)
    throw new Error(`mock: unknown command ${cmd}`)
  }

  function on(event: string, handler: (p: any) => void): Unlisten {
    if (event === 'plugins://data') followMockPluginData(emit)
    if (!listeners.has(event)) listeners.set(event, new Set())
    listeners.get(event)!.add(handler)
    return () => listeners.get(event)?.delete(handler)
  }

  return { call: call as <K extends keyof Commands>(cmd: K, args: Args<K>) => Promise<Result<K>>, on: on as <E extends keyof Events>(e: E, h: (p: Events[E]) => void) => Unlisten }
})()
