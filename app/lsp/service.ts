import type * as Monaco from 'monaco-editor'
import { effectScope, watch } from 'vue'
import type { LspServerId } from '~/types/ipc'
import { Session, type Connect } from '~/lsp/session'
import { Pool, poolKey, type PoolKey } from '~/lsp/pool'
import { PROFILES, lspLanguage } from '~/lsp/languages'
import { forwardTsserver } from '~/lsp/vue'
import { FILE_CHANGED, FILE_CREATED, FILE_DELETED, type FileChange } from '~/lsp/watched'
import { joinRoot, relativeTo } from '~/lsp/uri'
import { PROVIDES, languageProviders, type Feature, type Served } from '~/lsp/providers'
import { useLanguageServers } from '~/lsp/store'
import { t } from '~/i18n'
import { call, on } from '~/composables/useBackend'
import { useFiles } from '~/stores/files'
import { useGit } from '~/stores/git'
import { isBusy, useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { editorModel } from '~/utils/editorModels'
import { isEnvPath } from '~/utils/envPath'
import { reloadDocument } from '~/composables/editorDocuments'
import type { MonacoApi } from '~/composables/monaco'

/**
 * Runs the language servers for the open files: one per server and project folder, only where the
 * user allowed them, started when a file needs one and kept while its project is open in the window,
 * so a project is indexed once. Loaded with the editor and lives as long as the window.
 */

/** Each server's markers have their owner: a .vue file has two servers' (`lsp/vue.ts`). */
const markers = (server: LspServerId) => `mango-lsp:${server}`
/** The markers Monaco's TypeScript worker sets, by their owner. */
const WORKER_MARKERS = ['typescript', 'javascript']
/** After focus or an agent's turn, git's list catches up before servers are told. */
const CATCH_UP_MS = 1500
/** More changed files than this are not listed to a server one by one. */
const MAX_FILE_EVENTS = 500

interface Binding extends PoolKey<LspServerId> {
  /** `tabId` and `server`: a tab may have more than one server. */
  key: string
  tabId: string
  /** Its server's place among the file's: the first answers where only one may (colours). */
  rank: number
  /** The file's name when it was bound: a rename binds it again. */
  file: string
  language: string
  model: Monaco.editor.ITextModel
  session: Session
  modifiedMs: number
  disk: string | null
  subs: Monaco.IDisposable[]
}

interface LanguageService {
  /** A tab's model was made or replaced. */
  track(): void
  /** The running servers answering for a model with this feature, the file's own first. */
  served(model: Monaco.editor.ITextModel, feature: Feature): Served[]
  retry(key: PoolKey<LspServerId>): void
  /** The user's restart: it leaves and starts again, keeping its files. */
  restart(key: PoolKey<LspServerId>): void
  /** Ask it to cancel a piece of work it reported as cancellable. */
  cancel(key: PoolKey<LspServerId>, token: string | number): void
}

let service: LanguageService | null = null

export const languageService = () => service

export function startLanguageService(monaco: MonacoApi): LanguageService {
  return (service ??= effectScope(true).run(() => create(monaco))!)
}

/* ---------- the backend's processes */

const processes = new Map<string, Parameters<Connect>[0]>()
let listening: Promise<unknown> | null = null

function listen() {
  return (listening ??= Promise.all([
    on('lsp://message', e => processes.get(e.id)?.message(e.message)),
    on('lsp://files', e => processes.get(e.id)?.files?.(e.changes, e.more)),
    on('lsp://exit', (e) => {
      const process = processes.get(e.id)
      processes.delete(e.id)
      process?.exit(e.code, e.stderr)
    }),
  ]).catch((e) => {
    listening = null
    throw e
  }))
}

function connector(key: PoolKey<LspServerId>): Connect {
  return async (handlers) => {
    await listen()
    // The last word before a process starts: the answer may have changed meanwhile.
    if (!useLanguageServers().allowed(key.root)) throw new Error(t('files.server.off'))
    const id = crypto.randomUUID()
    processes.set(id, handlers)
    try {
      const watch = !!PROFILES[key.server].clientWatches
      const { root, pid, watching, plugins } = await call('lsp_start', { id, root: key.root, server: key.server, watch })
      let queue: Promise<unknown> = Promise.resolve()
      let killed = false
      return {
        root,
        pid,
        watching,
        initializationOptions: plugins?.length ? { plugins } : undefined,
        // One after another: a change that overtook the one before would corrupt the server's copy.
        send(message) {
          queue = queue.then(() => (killed ? undefined : call('lsp_send', { id, message }))).catch(() => {})
        },
        kill() {
          if (killed) return
          killed = true
          processes.delete(id)
          void call('lsp_stop', { id }).catch(() => {})
        },
      }
    } catch (e) {
      processes.delete(id)
      throw e
    }
  }
}

/* ---------- */

function create(monaco: MonacoApi): LanguageService {
  const store = useLanguageServers()
  const files = useFiles()
  const threads = useThreads()
  const ws = useWorkspace()
  const git = useGit()

  const bindings = new Map<string, Binding>()
  /** By model, in rank order. */
  const byModel = new Map<Monaco.editor.ITextModel, Binding[]>()

  function served(model: Monaco.editor.ITextModel, feature: Feature): Served[] {
    return (byModel.get(model) ?? [])
      .filter(b => b.session.ready && PROVIDES[feature](b.session.caps))
      .map(b => ({ session: b.session, file: b.file, project: b.root }))
  }
  const { ensure: ensureProviders, refreshTokens } = languageProviders(monaco, served)

  let recolour: ReturnType<typeof setTimeout> | undefined
  /** Ask for the open files' colours again: what a server knows of them changed. */
  function recolourSoon() {
    clearTimeout(recolour)
    recolour = setTimeout(refreshTokens, 100)
  }

  /** Monaco's worker checks files a server checks too: the server's word is enough. */
  function hushWorker(model: Monaco.editor.ITextModel) {
    if (!byModel.get(model)?.some(b => b.session.ready)) return
    for (const owner of WORKER_MARKERS) {
      if (monaco.editor.getModelMarkers({ resource: model.uri, owner }).length) monaco.editor.setModelMarkers(model, owner, [])
    }
  }

  let wake: ReturnType<typeof setTimeout> | undefined
  /** A server went: the worker looks at its files again. */
  function wakeWorker() {
    clearTimeout(wake)
    wake = setTimeout(() => {
      const defaults = [monaco.typescript.typescriptDefaults, monaco.typescript.javascriptDefaults]
      for (const d of defaults) d.setDiagnosticsOptions({ ...d.getDiagnosticsOptions() })
    }, 300)
  }

  /** Its project is open in this window (a worktree's, its chat's project). */
  const live = (root: string) => ws.openProjects.some(p => p.path === threads.ownerOf(root))

  const pool = new Pool<LspServerId, Session>({
    allowed: key => store.allowed(key.root),
    live: key => live(key.root),
    create(key) {
      const id = poolKey(key)
      const name = store.servers?.find(s => s.id === key.server)?.name ?? key.server
      let ready = false
      let busy = false
      const session: Session = new Session({
        name,
        profile: PROFILES[key.server],
        connect: connector(key),
        changed(view) {
          if (view.state === 'stopped') delete store.sessions[id]
          else store.sessions[id] = view
          // Loading a project ended: names it did not know before may be known now.
          if (busy && !view.busy && view.state === 'ready') recolourSoon()
          busy = !!view.busy
          if (ready === (view.state === 'ready')) return
          ready = view.state === 'ready'
          for (const b of bindings.values()) {
            if (b.session !== session) continue
            if (ready) {
              ensureProviders(b.model.getLanguageId(), session.caps)
              hushWorker(b.model)
            }
          }
          if (!ready && key.server === 'typescript') wakeWorker()
          recolourSoon()
        },
        tokensChanged: recolourSoon,
        // Its folder's watch missed some: git knows at least what it lists as changed.
        filesLost: () => fromGit(key.root, true, true),
        diagnostics(file, found) {
          for (const b of bindings.values()) {
            if (b.session === session && b.file === file && !b.model.isDisposed()) monaco.editor.setModelMarkers(b.model, markers(key.server), found)
          }
        },
        // The Vue server's questions for the TypeScript server in the same folder.
        notification: key.server === 'vue'
          ? (method, params) => {
              if (method === 'tsserver/request') void forwardTsserver(session, () => pool.get({ server: 'typescript', root: key.root }), params)
            }
          : undefined,
      })
      return session
    },
  })

  function unbind(b: Binding, disposing = false) {
    if (bindings.get(b.key) === b) bindings.delete(b.key)
    const left = byModel.get(b.model)?.filter(x => x !== b) ?? []
    if (left.length) byModel.set(b.model, left)
    else byModel.delete(b.model)
    b.subs.forEach(sub => sub.dispose())
    b.session.close(b.file)
    if (disposing || b.model.isDisposed()) return
    monaco.editor.setModelMarkers(b.model, markers(b.server), [])
    // Its server may run on a while for other files: what it said of this one goes.
    recolourSoon()
    if (b.server === 'typescript' && b.session.ready) wakeWorker()
  }

  function bind(want: Omit<Binding, 'session' | 'subs' | 'modifiedMs' | 'disk'>, session: Session) {
    const f = files.open[want.tabId]!
    const b: Binding = { ...want, session, modifiedMs: f.modifiedMs, disk: f.disk, subs: [] }
    bindings.set(b.key, b)
    byModel.set(b.model, [...byModel.get(b.model) ?? [], b].sort((x, y) => x.rank - y.rank))
    b.subs.push(
      b.model.onDidChangeContent(e => session.change(b.file, e.isFlush || e.isEolChange ? null : e.changes)),
      // While its text can still be read.
      b.model.onWillDispose(() => unbind(b, true)),
    )
    session.open({ file: b.file, language: b.language, text: () => b.model.getValue() })
    if (!session.ready) return
    ensureProviders(b.model.getLanguageId(), session.caps)
    hushWorker(b.model)
    // Monaco may have asked before the file was bound, and heard nothing.
    recolourSoon()
  }

  /** Bring sessions and documents in step with the open tabs. */
  function update() {
    const wanted = new Map<string, Omit<Binding, 'session' | 'subs' | 'modifiedMs' | 'disk'>>()
    for (const [tabId, f] of Object.entries(files.open)) {
      const model = editorModel(tabId)?.model
      if (!model || model.isDisposed() || !store.allowed(f.projectPath)) continue
      const language = lspLanguage(f.file, model.getLanguageId())
      store.serversFor(language).forEach((server, rank) => {
        const key = `${tabId}\0${server.id}`
        wanted.set(key, { key, tabId, rank, file: f.file, language, model, server: server.id, root: f.projectPath })
      })
    }
    // Once per file, however many servers it had.
    const renamed = new Map<string, { root: string; from: string; to: string }>()
    for (const b of [...bindings.values()]) {
      const w = wanted.get(b.key)
      if (w && w.model === b.model && w.language === b.language && w.rank === b.rank) continue
      for (const next of wanted.values()) {
        if (next.model === b.model && next.file !== b.file) renamed.set(`${b.root}\0${b.file}`, { root: b.root, from: b.file, to: next.file })
      }
      unbind(b)
    }
    // Every time: this also starts and ends the idle waits.
    pool.update(wanted.values())
    for (const want of wanted.values()) {
      if (bindings.has(want.key)) continue
      const session = pool.get(want)
      if (session) bind(want, session)
    }
    for (const r of renamed.values()) {
      tellFiles(r.root, [{ file: r.from, type: FILE_DELETED }, { file: r.to, type: FILE_CREATED }])
    }
  }

  /* ---------- following the app */

  watch(() => ws.editorLanguageServers, (on) => { if (on) void store.load() }, { immediate: true })
  watch(() => [
    ws.editorLanguageServers,
    store.servers?.map(s => `${s.id}${s.installed}`).join(),
    // A tab, or a worktree changing whose project it is.
    ...Object.entries(files.open).map(([id, f]) => `${id}\n${store.allowed(f.projectPath)}`),
    // The gate, and whether its project is still open, also where no file needs a server any more.
    ...Object.keys(store.sessions).map((id) => {
      const root = id.slice(id.indexOf('\0') + 1)
      return `${id}\n${store.allowed(root)}\n${live(root)}`
    }),
  ].join('\0'), update)
  monaco.editor.onDidChangeModelLanguage(update)

  // Installed or updated in Settings: what could not run may now.
  watch(() => store.servers, () => {
    for (const { key, session } of pool.all()) if (store.servers?.some(s => s.id === key.server && s.installed)) session.retry()
  })
  // The Vue server installed, moved or gone: the TypeScript servers start again with its plugin, or
  // without, and then the Vue servers, which keep what the TypeScript server said of each file.
  watch(() => (store.servers ? store.servers.find(s => s.id === 'vue')?.path ?? null : undefined), async (now, before) => {
    if (before === undefined || now === undefined) return
    const again = (server: LspServerId) => pool.all().filter(({ key, session }) => key.server === server && session.view.state !== 'failed')
    // Starting, not ready: the Vue server's questions wait for it from there (`forwardTsserver`).
    await Promise.all(again('typescript').map(async ({ session }) => {
      await session.stop()
      void session.start()
    }))
    for (const { session } of again('vue')) void session.stop().then(() => session.start())
  })

  monaco.editor.onDidChangeMarkers((uris) => {
    for (const uri of uris) {
      const model = monaco.editor.getModel(uri)
      if (model) hushWorker(model)
    }
  })

  // Files read again from disk reach their models also while no pane shows them, and saves reach the servers.
  watch(() => Object.entries(files.open).map(([id, f]) => [id, f.version, f.modifiedMs, f.disk] as const), (open) => {
    for (const [id, version, modifiedMs, disk] of open) {
      const f = files.open[id]
      const entry = editorModel(id)
      if (!f || !entry || entry.model.isDisposed()) continue
      if (entry.loadedVersion !== version) reloadDocument(monaco, entry, f)
      const b = bindings.get(id)
      if (!b || (b.modifiedMs === modifiedMs && b.disk === disk)) continue
      b.modifiedMs = modifiedMs
      b.disk = disk
      b.session.save(b.file)
    }
  })

  /*
   * ---------- changes outside the editor, for the servers that leave watching to Mango. The backend
   * watches their folders (`lsp://files`); where it could not, git's list of changes stands in.
   */

  function watchingRoots() {
    return pool.all().filter(({ key, session }) => PROFILES[key.server].clientWatches && !session.watching).map(({ key }) => key.root)
  }
  /** `watched`: also to servers whose folder is watched, which hear of changes on disk by themselves. */
  function tellFiles(root: string, changes: Array<{ file: string; type: FileChange }>, watched = false) {
    for (const { key, session } of pool.all()) {
      if (key.root === root && (watched || !session.watching)) session.filesChanged(changes.slice(0, MAX_FILE_EVENTS))
    }
  }

  /** What git lists as changed in a folder, as a way to see files change without watching the disk. */
  const listed = new Map<string, { head: string | null; files: Map<string, FileChange> }>()
  function fromGit(root: string, again = false, watched = false) {
    const status = git.status(root)
    if (!status) return
    const now = new Map<string, FileChange>()
    const add = (path: string | null, type: FileChange) => {
      const file = path ? relativeTo(root, joinRoot(status.root ?? root, path)) : null
      if (file) now.set(file, type)
    }
    for (const f of status.files) {
      add(f.origPath, FILE_DELETED)
      add(f.path, f.worktree === 'D' || (f.index === 'D' && !f.worktree) ? FILE_DELETED : f.worktree === '?' || f.index === 'A' ? FILE_CREATED : FILE_CHANGED)
    }
    const before = listed.get(root)
    listed.set(root, { head: status.head, files: now })
    const changes: Array<{ file: string; type: FileChange }> = []
    // Again: git says no more about a file that changed once more.
    for (const [file, type] of now) if (again || before?.files.get(file) !== type) changes.push({ file, type })
    for (const [file, type] of before?.files ?? []) {
      if (now.has(file)) continue
      // Gone from the list: put back, committed, or a new file that was deleted.
      const back = type === FILE_DELETED ? FILE_CREATED : type === FILE_CREATED && before!.head === status.head ? FILE_DELETED : FILE_CHANGED
      changes.push({ file, type: back })
    }
    if (changes.length) tellFiles(root, changes, watched)
  }
  watch(() => Object.keys(store.sessions).map(id => git.status(id.slice(id.indexOf('\0') + 1))), () => {
    for (const root of watchingRoots()) fromGit(root)
  })

  let catchUp: ReturnType<typeof setTimeout> | undefined
  function catchUpSoon() {
    clearTimeout(catchUp)
    if (!watchingRoots().length) return
    catchUp = setTimeout(() => {
      for (const root of watchingRoots()) if (!isEnvPath(root)) fromGit(root, true)
    }, CATCH_UP_MS)
  }
  window.addEventListener('focus', catchUpSoon)
  window.addEventListener('mango:files-changed', catchUpSoon)
  watch(() => threads.threads.filter(isBusy).length, (now, before) => { if (now < before) catchUpSoon() })
  window.addEventListener('pagehide', () => pool.stopAll())

  return {
    track: update,
    served,
    retry: key => pool.get(key)?.retry(),
    restart: key => void pool.get(key)?.restart(),
    cancel: (key, token) => pool.get(key)?.cancel(token),
  }
}
