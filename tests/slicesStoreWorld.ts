/**
 * The real store of runs (`app/stores/slices.ts`) in plain Node, for `slicesStoreWindows.test.ts`: as many windows of Mango as a
 * test opens, each with its own copy of every module, over one table and one environment. What is around the store is
 * replaced: the chats, the windows, Git, the backend. Time passes twenty times as fast. No tests in here.
 */
import { existsSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import type { DiskOps, OpName } from '../app/slices/contract.ts'
import type { SliceRun } from '../app/types/slices.ts'
import type { useSlices } from '../app/stores/slices.ts'

const FASTER = 20
const app = new URL('../app/', import.meta.url)

export interface Chat { id: string; projectPath: string; status: string; team: { run: string; persona: string }; worktree?: string; messages: unknown[] }
type Store = ReturnType<typeof useSlices>
type Answer = (args: Record<string, never>) => unknown

/** What every window has in common: this computer's table, and what the backend answers. */
export const shared = {
  rows: new Map<string, string>(),
  /** Calls beside those to the table, as the backend got them. */
  calls: [] as [command: string, args: Record<string, unknown>][],
  answers: {} as Record<string, Answer | undefined>,
}

export interface Window {
  store: Store
  /** Everything this window's modules export, by their path in `app/`. */
  load<T>(path: string): Promise<T>
  owns: boolean
  open: string[]
  activeProject?: string
  shown?: { project?: string; tab: string }
  chats: Chat[]
  /** Turns its agents were given, and the runs it told the person about. */
  turns: string[]
  told: string[]
  stopped: string[]
  /** The agent of this part ends its turn with these words. */
  reply(persona: string, text: string): void
}
const windows: Record<string, Window & Record<string, unknown>> = {}
let count = 0

const at = (id: string) => `globalThis.sliceWindows[${JSON.stringify(id)}]`
/** Modules that are not the store's own, in the words of one window. */
const STUBS: Record<string, (w: string) => string> = {
  '~/composables/notify': w => `export const notifySlices = r => { ${w}.told.push(r.status) }, notifyNeed = (r, n) => { ${w}.told.push(n.key) }`,
  '~/composables/useBackend': w => `export const call = (...a) => ${w}.call(...a), isTauri = () => true, on = async () => {}, openExternal = () => {}`,
  '~/composables/runWorkspace': () => 'export const viewedRuns = new Map()',
  '~/stores/gitLog': () => 'export const useGitLog = () => ({})',
  '~/utils/time': () => 'export const shortAgo = () => ""',
  '~/i18n': () => 'export const t = key => key, formatLocale = "en"',
  '~/agents': () => 'export const releaseAgents = async () => {}',
  '~/stores/agentCalls': () => 'export const useAgentCalls = () => ({ callable: () => [] })',
  '~/stores/files': () => 'export const useFiles = () => ({ aroundChange: (_, work) => work() })',
  '~/stores/git': () => 'export const useGit = () => ({ refresh() {} })',
  '~/stores/models': () => 'export const useModels = () => ({ list: () => [], label: () => "" })',
  '~/stores/orchestrator': () => 'export const useOrchestrator = () => ({ runs: [], byId: () => null })',
  '~/stores/providers': () => 'export const useProviders = () => ({ canRunIn: () => true })',
  '~/stores/threads': w => `export const useThreads = () => ${w}.threads, isBusy = c => c.status === 'running'`,
  '~/stores/windows': w => `export const useWindows = () => ({ owns: () => ${w}.owns })`,
  '~/stores/workspace': w => `export const useWorkspace = () => ({
    get openProjects() { return ${w}.open.map(path => ({ path })) },
    get activeProjectPath() { return ${w}.activeProject },
    setActiveProject(path) { ${w}.activeProject = path },
    agents: [], projectPrefs: {}, defaultMode: 'auto'
  })`,
  '~/utils/attachments': () => 'export const makeThumb = async () => undefined',
}

const find = createRequire(import.meta.url)
const packages: Record<string, string> = { vue: pathToFileURL(find.resolve('vue')).href, pinia: pathToFileURL(find.resolve('pinia')).href }
registerHooks({
  resolve(name, context, next) {
    const window = /[?&]window=(\w+)/.exec(context.parentURL ?? '')?.[1]
    if (!window) return next(name, context)
    const stub = STUBS[name]
    if (stub) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stub(at(window)))}` }
    if (name === 'vue') return next(packages.vue!, context)
    const own = (url: string) => next(`${url}${url.includes('?') ? '&' : '?'}window=${window}`, context)
    if (name === 'pinia') return own(packages.pinia!)
    if (!name.startsWith('~/') && !name.startsWith('.')) return next(name, context)
    const file = name.startsWith('~/') ? new URL(name.slice(2), app) : new URL(name, context.parentURL)
    file.search = ''
    if (!file.href.startsWith(app.href)) return next(name, context)
    return own(existsSync(file) && /\.\w+$/.test(file.pathname) ? file.href : existsSync(new URL(`${file.href}.ts`)) ? `${file.href}.ts` : `${file.href}/index.ts`)
  },
})

const real = globalThis.setTimeout
Object.assign(globalThis, {
  sliceWindows: windows,
  setTimeout: (work: () => void, ms = 0, ...args: []) => real(work, ms / FASTER, ...args),
  window: { addEventListener() {} },
  document: { hidden: false, addEventListener() {}, createElement: () => ({}) },
  localStorage: { getItem: () => null, setItem() {} },
})
/** Waits, in the time of the windows. */
export const pass = (ms: number): Promise<void> => new Promise(resolve => real(resolve, ms / FASTER))

/** Everything a run asks of the disk works, and does nothing. */
const DISK: Partial<Record<OpName, (args: never) => unknown>> = {
  begin: (): DiskOps['begin']['result'] => ({ branch: 'main', start: 'c0' }),
  open: ({ place }: { place: string }) => ({ path: `/copies/${place}`, branch: `mango/${place}`, from: 'c0' }),
  tidy: () => ({ closed: [] }),
  look: () => ({ branch: 'main', commit: 'c0', dirty: 0 }),
  rules: () => ({ text: '' }),
}

/** A window of Mango that has read the saved runs. Its agents begin their turns, and end them only when they are stopped or told to (`reply`). */
export async function openWindow({ owns = true, open = [] as string[] } = {}): Promise<Window> {
  const id = `w${++count}`
  const ends = new Map<string, (how: 'stopped' | 'done', text?: string) => void>()
  const byId = (chat: string) => w.chats.find(c => c.id === chat) ?? null
  const w = windows[id] = {
    owns, open, chats: [], turns: [], told: [], stopped: [],
    load: (path: string) => import(`${new URL(path, app).href}?window=${id}`),
    reply: (persona: string, text: string) => ends.get(w.chats.find(c => c.team.persona === persona)!.id)!('done', text),
    async call(command: string, args: Record<string, never> = {}) {
      if (command === 'orchestrations_load') return [...shared.rows.values()]
      if (command === 'orchestrations_save') {
        const { upsert, remove } = args as unknown as { upsert: { id: string; data: string }[]; remove: string[] }
        for (const row of upsert) shared.rows.set(row.id, row.data)
        for (const row of remove) shared.rows.delete(row)
        return
      }
      shared.calls.push([command, structuredClone(args)])
      const answer = shared.answers[command]
      if (answer) return await answer(args)
      if (command.startsWith('runs_remote_')) return command === 'runs_remote_put' ? 'ok' : []
      if (command === 'slice_op') {
        const { op, ...rest } = (args as unknown as { request: { op: OpName } }).request
        return DISK[op]?.(rest as never)
      }
    },
    threads: {
      get threads() { return w.chats },
      show(tab: string) { w.shown = { project: w.activeProject, tab } },
      byId, whenLoaded: async () => {}, defaultsFor: () => ({ agent: 'claude', model: 'opus', effort: null }),
      createTeamChat(projectPath: string, { run, persona }: { run: string; persona: string }) {
        const chat: Chat = { id: `t-${id}-${w.chats.length}`, projectPath, status: 'idle', team: { run, persona }, messages: [] }
        w.chats.push(chat)
        return chat
      },
      syncTeamChat() {}, startFreshConversation() {}, showWords() {}, forgetWorktree() {},
      async moveToWorktree(chat: string, folder: string) { byId(chat)!.worktree = folder },
      steerTurn: async () => false,
      runJob(chat: string, _prompt: string, turn: { onStart(): void; onDispatch(): void }) {
        const { team } = byId(chat)!
        w.turns.push(team.persona)
        byId(chat)!.status = 'running'
        turn.onStart()
        turn.onDispatch()
        return new Promise(resolve => ends.set(chat, (status, text = '') => {
          byId(chat)!.status = 'idle'
          resolve({ status, text })
        }))
      },
      stop(chat: string) {
        w.stopped.push(chat)
        ends.get(chat)?.('stopped')
      },
      remove(chat: string) { w.chats = w.chats.filter(c => c.id !== chat) },
    },
  } as unknown as Window & Record<string, unknown>
  const pinia = await import(`${packages.pinia}?window=${id}`) as typeof import('pinia')
  pinia.setActivePinia(pinia.createPinia())
  Object.assign(globalThis, { defineStore: pinia.defineStore })
  w.store = (await w.load<{ useSlices: () => Store }>('stores/slices.ts')).useSlices()
  await w.store.load()
  w.store.reopen()
  return w
}

/** The run as the table has it. */
export const saved = (id: string): SliceRun | null => {
  const row = shared.rows.get(id)
  return row ? JSON.parse(row) as SliceRun : null
}
export function clear(): void {
  shared.rows.clear()
  shared.calls.length = 0
  shared.answers = {}
}
