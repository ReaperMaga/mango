import type { RemoteBackend } from './types'

/**
 * The states a screen has besides its usual one, for the web preview: `?mock=slow` (every read takes long
 * enough to look at what shows meanwhile), `?mock=empty` (nothing there yet) and `?mock=fail` (every read
 * fails as an unreachable server does). `?mock=none` is a phone that has just been set up: no environment yet.
 * Read once when the page loads: moving between screens keeps it.
 * Only reads change; what a person starts still works, but with `fail` what is read after it does not.
 */
export type MockState = 'slow' | 'empty' | 'fail' | 'none'

export const SLOW_MS = 8000
export const FAILURE = 'Could not reach forge at forge.example.net port 22. Check this phone\'s connection, and that the server is up.'

export function parseMockState(search: string | undefined): MockState | null {
  const value = new URLSearchParams(search ?? '').get('mock')
  return value === 'slow' || value === 'empty' || value === 'fail' || value === 'none' ? value : null
}

/** The page's own; null in the app and in tests, which have no address. */
export const pageMockState: MockState | null = parseMockState((globalThis as { location?: { search?: string } }).location?.search)

/** One answer of the preview's own as `state` has it: late, or not at all. */
export async function answered<T>(state: MockState | null, answer: () => T | Promise<T>): Promise<T> {
  if (state === 'slow') await new Promise(resolve => setTimeout(resolve, SLOW_MS))
  if (state === 'fail') {
    await new Promise(resolve => setTimeout(resolve, 300))
    throw new Error(FAILURE)
  }
  return answer()
}

/** Whether a call only reads: these methods always do, the others say so by what they are asked. */
const always = () => true
const READS: { [K in keyof RemoteBackend]?: (...args: Parameters<Extract<RemoteBackend[K], (...a: never[]) => unknown>>) => boolean } = {
  check: always, instances: always, projects: always, agentsInstalled: always, agentAuth: always, allRuns: always, teamRuns: always, coordinatorCheck: always,
  chatsList: always, chatsFetch: always, chatImage: always,
  projectFile: (_path, tool) => tool.kind !== 'save', reviewRules: (_path, save) => !save,
  // Connecting a shell; an install or a sign-in is something a person starts.
  terminal: (_path, _handlers, setup) => !setup,
  gitState: always, gitDiff: always, gitWorktrees: always,
  gitBatch: (_path, _commands, options) => !options?.write, gitOperation: always,
  ghDetail: always, ghResolve: always, ghOpenItems: always, ghRepo: always, ghRuns: always, ghReleases: always,
  ghTagRun: always, ghRun: always, ghJob: always,
}

/** What is left of an answer when nothing is there yet. What names one thing (a pull request, a file) stays as it is. */
const EMPTY: { [K in keyof RemoteBackend]?: (answer: Awaited<ReturnType<Extract<RemoteBackend[K], (...a: never[]) => unknown>>>, ...args: Parameters<Extract<RemoteBackend[K], (...a: never[]) => unknown>>) => unknown } = {
  // A joined environment is its one instance.
  instances: (list, env) => (env.joined ? list : []),
  projects: () => [],
  agentsInstalled: () => [],
  agentAuth: list => list.map(a => ({ ...a, installed: false, version: null, loggedIn: false, account: null, plan: null, method: null, detail: null })),
  allRuns: () => ({ teams: [], slices: [] }),
  teamRuns: () => [],
  coordinatorCheck: () => ({ node: null, nodeOk: false, clis: { claude: false, codex: false, opencode: false }, gh: 'missing' }),
  chatsList: () => [],
  projectFile: (result, _path, tool) => (tool.kind === 'list' ? { entries: [] } : result),
  reviewRules: () => ({ content: null, version: null }),
  ghOpenItems: list => ({ ...list, items: [] }),
  ghRuns: () => [],
  ghReleases: list => ({ ...list, releases: [], runs: [] }),
}

/** The mock, with its reads in `state`. */
export function withMockState(backend: RemoteBackend, state: MockState | null): RemoteBackend {
  if (!state) return backend
  const out = { ...backend } as Record<string, unknown>
  const all = backend as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
  for (const [name, isRead] of Object.entries(READS) as [string, (...args: unknown[]) => boolean][]) {
    out[name] = async (...args: unknown[]) => {
      if (!isRead(...args)) return all[name]!(...args)
      const answer = await answered(state, () => all[name]!(...args))
      const empty = state === 'empty' ? (EMPTY as Record<string, ((answer: unknown, ...args: unknown[]) => unknown) | undefined>)[name] : undefined
      return empty ? empty(answer, ...args) : answer
    }
  }
  return out as unknown as RemoteBackend
}
