import type { EnvComponent, EnvComponentId, EnvLoginTool } from '~/types/ipc'
import { formatLocale, t } from '~/i18n'
import { type EnvAt, loginName, placeOf, toolOfLogin } from '~/composables/envActions'
import { envState } from '~/composables/envProjects'
import { ENV_COMPONENTS, envComponentName, useEnvironments } from '~/stores/environments'
import { type EnvJob, useEnvJobs } from '~/stores/envJobs'
import { useWorkspace } from '~/stores/workspace'
import { type EnvLocation, parseEnvPath } from '~/utils/envPath'
import { baseName } from '~/utils/paths'
import { GITHUB_COM, GITLAB_COM } from '~/utils/gitHosts'

/**
 * An environment as the interface shows it: one row per tool with the one thing to do about it, and the one thing that
 * is next for the whole of it. Its page, the list of machines and the tool window beside a chat all read it from here.
 * Everything is derived from what the stores know (`environments`, `envJobs`); nothing is fetched.
 */

/** The tools in the order they are shown: agents first, then what they work with. */
export const TOOL_ORDER: readonly EnvComponentId[] = [
  'claude', 'codex', 'opencode', 'gh', 'glab', 'lore', 'node', 'java', 'docker', 'chromium', 'desktop', 'gpu-desktop', 'unity', 'tailscale', 'lore-server',
]
/**
 * The tools to pick for an environment. A Lore server is not one: Mango Server has its own. One an older Mango set up in an
 * environment or on a machine stays in the list of what is there, and is looked after as before.
 */
export const INSTALLABLE: readonly EnvComponentId[] = TOOL_ORDER.filter(id => id !== 'lore-server')
const AGENT_TOOLS: readonly EnvComponentId[] = ['claude', 'codex', 'opencode']
export const isAgentTool = (id: EnvComponentId) => AGENT_TOOLS.includes(id)

/** "Claude Code, Codex and GitHub", in the interface's language. */
export function listNames(names: string[]): string {
  // English without the comma before "and", as everywhere in the app.
  return new Intl.ListFormat(formatLocale(), { type: 'conjunction' }).format(names).replace(/, and (?=[^,]*$)/, ' and ')
}

/**
 * How one tool stands: `ok`; `sign`: it wants a sign-in; `signing`; `installing`, `updating`, `waiting` its turn;
 * `failed` to install; `left`: a failed install never got to it.
 */
export type ToolState = 'ok' | 'sign' | 'signing' | 'installing' | 'updating' | 'waiting' | 'failed' | 'left'
export interface ToolRow {
  id: EnvComponentId
  name: string
  state: ToolState
  /** What the environment says about it; null while it is not installed yet. */
  component: EnvComponent | null
  /** Version and account; while it installs, the last line it printed (`mono`). */
  detail: string
  mono: boolean
  /** It has a sign-in, and which; `signed` once one is known to be done. */
  login: EnvLoginTool | null
  signed: boolean
  /** Its last sign-in ended without one. */
  signInFailed: boolean
}

const LOGIN_OF: Partial<Record<EnvComponentId, EnvLoginTool>> = {
  claude: 'claude', codex: 'codex', opencode: 'opencode', gh: 'gh', glab: 'glab', lore: 'lore', tailscale: 'tailscale',
}

/** "octocat", or "ops on gitlab.example.com" for a server that is not the usual one. */
const accountText = (s: { host: string | null; account: string | null }) => {
  if (!s.host || s.host === GITHUB_COM || s.host === GITLAB_COM) return s.account
  return s.account ? t('envs.kit.accountOn', { account: s.account, host: s.host }) : s.host
}

/** Whether a tool is signed in, from what was read: null while nothing says so. */
function signedIn(at: EnvAt, c: EnvComponent): { on: boolean | null; account: string | null } {
  if (c.id === 'gh' || c.id === 'glab' || c.id === 'tailscale') {
    if (!c.signIns) return { on: null, account: null }
    // A tailnet's account is an address, which the details have.
    return { on: c.signIns.length > 0, account: c.id === 'tailscale' ? null : c.signIns.map(accountText).filter(Boolean).join(', ') || null }
  }
  const auth = useEnvironments().agentAuth[placeOf(at)]?.find(a => a.agent === c.id && a.installed)
  if (!auth) return { on: null, account: null }
  // OpenCode works without a sign-in: which providers it has is all there is to say.
  if (c.id === 'opencode') return { on: null, account: auth.account && auth.account !== 'Free models only' ? auth.account : t('envs.kit.freeModels') }
  return { on: auth.loggedIn, account: auth.loggedIn ? auth.account ?? auth.method : null }
}

export function toolRows(at: EnvAt): ToolRow[] {
  const envs = useEnvironments()
  const jobs = useEnvJobs()
  const place = placeOf(at)
  const components = envs.components[place] ?? []
  const setup = jobs.job(place, 'setup')
  const login = jobs.job(place, 'signin')
  // A finished job keeps speaking for its tools until they are read again.
  const live = setup && (setup.phase !== 'done' || setup.settling) ? setup : null

  return TOOL_ORDER.flatMap((id): ToolRow[] => {
    const component = components.find(c => c.id === id && c.installed) ?? null
    const step = live ? jobs.step(live, id) : null
    if (!component && !step) return []
    const row: ToolRow = {
      id, name: envComponentName(id), state: 'ok', component, detail: '', mono: false, login: LOGIN_OF[id] ?? null, signed: false, signInFailed: false,
    }
    const known = component ? signedIn(at, component) : null
    const version = component?.editors?.length ? component.editors.join(', ') : component?.version
    row.signed = known?.on === true
    row.detail = [version, known?.account].filter(Boolean).join(' · ')
    if (live && step === 'now') {
      row.state = component ? 'updating' : 'installing'
      if (live.line) Object.assign(row, { detail: live.line, mono: true })
      return [row]
    }
    if (live && step === 'waiting' && live.phase === 'running') return [{ ...row, state: 'waiting' }]
    if (step === 'failed') return [{ ...row, state: 'failed', detail: t('envs.kit.failed') }]
    if (!component) return [step === 'done' ? { ...row, detail: t('envs.common.installed') } : { ...row, state: 'left', detail: t('envs.kit.left') }]
    if (login && toolOfLogin(login.tool!) === id) {
      if (login.phase === 'running') return [{ ...row, state: 'signing' }]
      if (login.phase === 'done') return [{ ...row, signed: true }]
      row.signInFailed = true
    }
    if (known?.on === false) row.state = 'sign'
    return [row]
  })
}

/** What can still be added there, in the order shown. */
export function toolsToAdd(at: EnvAt, rows = toolRows(at)): EnvComponentId[] {
  const machine = !!useEnvironments().host(at.hostId)?.machine
  const has = (id: EnvComponentId) => rows.some(r => r.id === id)
  return INSTALLABLE.filter((id) => {
    const c = ENV_COMPONENTS.find(x => x.id === id)!
    return !has(id) && (machine || !c.machineOnly) && !(c.excludes && has(c.excludes))
  })
}
/** "OpenCode, GitLab, Lore and 3 more" */
export function fewNames(ids: EnvComponentId[]): string {
  const names = ids.map(envComponentName)
  return names.length > 4 ? t('envs.kit.andMore', { names: names.slice(0, 3).join(', '), n: names.length - 3 }) : listNames(names)
}

/** "3 of 6" of a running install; the base system it begins with is not a tool, so it does not count. */
export function stepOf(job: EnvJob): { name: string | null; n: number; of: number } {
  const steps = job.steps.filter(s => s !== 'base')
  const now = job.steps[job.at]
  if (!now || now === 'base') return { name: null, n: 0, of: steps.length }
  return { name: envComponentName(now as EnvComponentId), n: steps.indexOf(now) + 1, of: steps.length }
}

/** What is next for an environment that is up, most pressing first; null when it is ready. */
export type EnvNext =
  | { kind: 'password' | 'answer'; job: EnvJob }
  | { kind: 'setup'; job: EnvJob }
  | { kind: 'failed'; job: EnvJob; name: string }
  | { kind: 'signing'; job: EnvJob; name: string; n: number; of: number }
  | { kind: 'sign'; tools: EnvLoginTool[]; names: string }

export function envNext(at: EnvAt, rows = toolRows(at)): EnvNext | null {
  const jobs = useEnvJobs()
  const place = placeOf(at)
  const setup = jobs.job(place, 'setup')
  if (setup?.asks) return { kind: setup.asks, job: setup }
  if (setup?.phase === 'running') return { kind: 'setup', job: setup }
  const signing = jobs.running(place, 'signin')
  if (signing) {
    const chain = jobs.chains[place]
    return { kind: 'signing', job: signing, name: signing.typed && signing.host ? signing.host : loginName(signing.tool!), n: chain ? chain.at + 1 : 1, of: chain?.tools.length ?? 1 }
  }
  if (setup?.phase === 'failed') {
    const at = setup.steps[setup.at]
    return { kind: 'failed', job: setup, name: at && at !== 'base' ? envComponentName(at as EnvComponentId) : '' }
  }
  const missing = rows.filter(r => r.state === 'sign')
  if (missing.length) return { kind: 'sign', tools: missing.map(r => r.login!), names: listNames(missing.map(r => r.name)) }
  return null
}

const RELEASES: Record<string, string> = { focal: '20.04', jammy: '22.04', noble: '24.04', resolute: '26.04', bullseye: '11', bookworm: '12', trixie: '13' }
/** "Ubuntu 24.04", from what an image calls itself ("Ubuntu noble amd64 (20261101_07:42)") or /etc/os-release. */
export function systemName(text: string): string {
  const m = /^(Ubuntu|Debian)\D*?\b(focal|jammy|noble|resolute|bullseye|bookworm|trixie)\b/i.exec(text)
  return m ? `${m[1]} ${RELEASES[m[2]!.toLowerCase()]}` : text.replace(/\s*\([^)]*\)\s*$/, '').replace(/^(\S+ \d+\.\d+)\.\d+( LTS)?$/, '$1')
}

/** The projects there that Mango knows: open ones, then recent ones. */
export function projectsAt(at: EnvAt): Array<{ path: string; name: string; loc: EnvLocation }> {
  const ws = useWorkspace()
  const seen = new Map<string, { path: string; name: string; loc: EnvLocation }>()
  for (const p of [...ws.openProjects, ...ws.recent]) {
    const loc = parseEnvPath(p.path)
    if (loc?.hostId === at.hostId && loc.instance === at.instance && !seen.has(p.path)) seen.set(p.path, { path: p.path, name: p.name || baseName(loc.dir), loc })
  }
  return [...seen.values()]
}

/** An environment in one or two words, for a list and for a page with nothing left to do. */
export type Word = { tone: 'good' | 'warn' | 'bad' | 'busy' | 'idle'; label: string }
export function envWord(at: EnvAt): Word {
  const envs = useEnvironments()
  const place = placeOf(at)
  const next = envNext(at)
  if (next && 'job' in next && next.job.slot === 'setup') {
    if (next.kind === 'password' || next.kind === 'answer') return { tone: 'warn', label: t('envs.next.waitsForYou') }
    if (next.kind === 'failed') return { tone: 'bad', label: next.name ? t('envs.next.failedWord', { name: next.name }) : t('envs.next.setupFailed') }
    const kind = next.job.kind
    return { tone: 'busy', label: kind === 'create' && next.job.at < 0 ? t('envs.next.creatingWord') : kind === 'update' ? t('envs.kit.updating') : t('envs.next.settingUpWord') }
  }
  const s = envState(at.hostId, at.instance)
  if (s.tone === 'off') return { tone: 'idle', label: s.label }
  if (s.tone === 'moving') return { tone: 'busy', label: s.label }
  if (s.tone === 'bad') return { tone: envs.host(at.hostId)?.machine || envs.host(at.hostId)?.direct ? 'warn' : 'bad', label: s.label }
  if (s.tone === 'unknown') return { tone: 'idle', label: s.label }
  if (!envs.components[place]) return { tone: 'good', label: s.label }
  const missing = toolRows(at).filter(r => r.state === 'sign' || (r.state === 'signing' && !r.signed)).length
  return missing ? { tone: 'warn', label: t('envs.next.missing', missing) } : { tone: 'good', label: t('envs.state.ready') }
}
