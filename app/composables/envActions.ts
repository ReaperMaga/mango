import type { EnvComponentId, EnvCreateInput, EnvLoginTool, EnvUnityEditor, EnvVersions, LoreMachineAction, LoreSignIn, LoreSignInAction } from '~/types/ipc'
import type { AgentId } from '~/types/chat'
import { t } from '~/i18n'
import { call } from '~/composables/useBackend'
import { envLabels, envState } from '~/composables/envProjects'
import { effectiveComponents, envComponentName, instanceKey, machineProblem, useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import { useMangoCloud } from '~/stores/mangoCloud'
import { useLore } from '~/stores/lore'
import { useModels } from '~/stores/models'
import { useWorkspace } from '~/stores/workspace'
import { typedSignIn } from '~/utils/agentCli'
import { componentOfSection, SERVER_STEPS, serverStepOfSection } from '~/utils/envProgress'
import { GITLAB_COM } from '~/utils/gitHosts'
import { firstUserOf } from '~/utils/loreSignIn'
import { setupFromDraft, type MachineLoreDraft } from '~/utils/machineLore'
import { SURFACE } from '~/utils/surface'

/**
 * What the user can have done to an environment or a server: each starts a job of stores/envJobs.ts and says what is
 * read again once it ends, so nothing here depends on a page staying open.
 */
export interface EnvAt { hostId: string; instance: string }

export const placeOf = (at: EnvAt) => instanceKey(at.hostId, at.instance)
const nameOf = (at: EnvAt) => envLabels(at.hostId, at.instance).label

/** What is installed and signed in there, read again (it says nothing while it can't be reached). */
export async function readTools(at: EnvAt) {
  if (envState(at.hostId, at.instance).tone !== 'ready') return
  const envs = useEnvironments()
  await Promise.all([envs.refreshComponents(at.hostId, at.instance), envs.refreshAgentAuth(at.hostId, at.instance)])
}

/* ---------- installing ---------- */

export function installTools(at: EnvAt, ids: EnvComponentId[], opts: { versions?: EnvVersions; unity?: EnvUnityEditor | null } = {}): Promise<unknown> | undefined {
  const envs = useEnvironments()
  const jobs = useEnvJobs()
  // A machine's Lore server is set up with where it listens and who may sign in: a dialog of its own.
  if (envs.host(at.hostId)?.machine && ids.includes('lore-server')) {
    if (ids.length === 1) {
      envs.dialog = { kind: 'machine-lore', hostId: at.hostId }
      return
    }
    ids = ids.filter(id => id !== 'lore-server')
  }
  if (!ids.length) return
  const place = placeOf(at)
  const have = (id: EnvComponentId) => envs.components[place]?.some(c => c.id === id && c.installed)
  return jobs.run({
    place,
    slot: 'setup',
    name: nameOf(at),
    kind: ids.every(have) ? 'update' : 'install',
    label: t('envs.log.label', { name: nameOf(at) }),
    steps: effectiveComponents(ids),
    stepOf: componentOfSection,
    start: (cols, rows) => envs.install(at.hostId, at.instance, ids, cols, rows, opts.versions, opts.unity),
    again: () => installTools(at, remaining(place, ids), opts),
    after: () => readTools(at),
  })
}

/** What a failed job had not finished, of what was asked for. */
function remaining(place: string, ids: EnvComponentId[]): EnvComponentId[] {
  const jobs = useEnvJobs()
  const job = jobs.job(place, 'setup')
  const left = ids.filter(id => jobs.step(job, id) !== 'done')
  return left.length ? left : ids
}

/** A new environment: created and set up in one go. Its page is there at once, before the server lists it. */
export function createEnvironment(input: EnvCreateInput): Promise<unknown> {
  const envs = useEnvironments()
  const jobs = useEnvJobs()
  const at = { hostId: input.hostId, instance: input.name }
  const place = placeOf(at)
  const list = () => envs.refreshInstances(at.hostId)
  return jobs.run({
    place,
    slot: 'setup',
    name: input.name,
    kind: 'create',
    label: t('envs.log.label', { name: input.name }),
    steps: input.components,
    stepOf: componentOfSection,
    start: (cols, rows) => envs.create(input, cols, rows),
    // The first tool's turn: the environment exists.
    onStep: (step) => { if (step === input.components[0]) void list() },
    // Created before it failed: only what is missing goes in.
    again: () => (envs.instance(at.hostId, at.instance)
      ? installTools(at, remaining(place, input.components), { versions: input.versions })
      : createEnvironment(input)),
    after: async (code) => {
      await list()
      if (envs.instance(at.hostId, at.instance)) return readTools(at)
      // Stopped before there was anything: nothing left to show.
      if (code === null && envs.selected?.hostId === at.hostId && envs.selected.instance === at.instance) envs.select(at.hostId)
    },
  })
}

/** Set a machine up: its agent user, Mango's key and what was picked. */
export function setupMachine(hostId: string, ids: EnvComponentId[] = ['base'], versions: EnvVersions = {}): Promise<unknown> {
  const envs = useEnvironments()
  const jobs = useEnvJobs()
  const host = envs.host(hostId)
  if (!host?.machine) return Promise.resolve()
  const at = { hostId, instance: host.machine.instance }
  const place = placeOf(at)
  const own = effectiveComponents(ids).filter(id => id !== 'lore-server')
  return jobs.run({
    place,
    slot: 'setup',
    name: host.name,
    kind: 'machine',
    label: t('envs.log.label', { name: host.name }),
    steps: own,
    stepOf: componentOfSection,
    hint: host.machine.password ? t('lore.machine.runHintPassword') : t('lore.machine.runHint'),
    start: (cols, rows) => envs.setupMachine(hostId, own, cols, rows, versions),
    again: () => setupMachine(hostId, ['base', ...remaining(place, own)], versions),
    after: async () => {
      await envs.refreshHost(hostId)
      return readTools(at)
    },
  })
}

/** Incus on a server: installed, initialised, given access to, or updated, whatever is next there. */
export function setupServer(hostId: string) {
  const envs = useEnvironments()
  const host = envs.host(hostId)
  if (!host) return
  const update = envs.probes[hostId]?.incus === 'ready'
  return useEnvJobs().run({
    place: hostId,
    slot: 'setup',
    name: host.name,
    kind: update ? 'update' : 'server',
    label: t('envs.log.label', { name: host.name }),
    steps: update ? ['incus'] : SERVER_STEPS,
    stepOf: serverStepOfSection,
    start: (cols, rows) => envs.setupServer(hostId, cols, rows),
    after: () => envs.refreshHost(hostId).then(() => {}),
  })
}

/* ---------- signing in ---------- */

/** The tool a sign-in is for, as it is installed. */
export const toolOfLogin = (tool: EnvLoginTool): EnvComponentId => (tool === 'opencode-go' ? 'opencode' : tool)
export const loginName = (tool: EnvLoginTool) => (tool === 'opencode-go' ? 'OpenCode Go' : envComponentName(toolOfLogin(tool)))

/** Sign one tool in; the sign-in under way there, if any, gives way. `server`: the GitLab host or, for lore, the Lore server address. */
export async function signIn(at: EnvAt, tool: EnvLoginTool, server?: string | null): Promise<unknown> {
  const envs = useEnvironments()
  const jobs = useEnvJobs()
  const place = placeOf(at)
  const chain = jobs.chains[place]
  if (chain && chain.tools[chain.at] !== tool) delete jobs.chains[place]
  const now = jobs.running(place, 'signin')
  if (now) jobs.dismiss(now.id)
  // Another GitLab server asks in the terminal: a token works on any version of it.
  const own = tool === 'glab' && !!server && server !== GITLAB_COM
  return jobs.run({
    place,
    slot: 'signin',
    name: nameOf(at),
    tool,
    host: tool === 'glab' ? server ?? GITLAB_COM : tool === 'lore' ? server ?? null : null,
    typed: typedSignIn(tool) || own,
    hint: own
      ? t('envs.job.signIn.tokenMore', { server: server! })
      : typedSignIn(tool) ? t(`envs.job.signIn.${tool === 'opencode-go' ? 'opencodeGo' : 'opencode'}`) : undefined,
    label: t('envs.job.signIn.label', { name: own ? server! : loginName(tool), place: nameOf(at) }),
    start: (cols, rows) => envs.login(at.hostId, at.instance, tool, cols, rows, server),
    again: () => signIn(at, tool, server),
    after: async (code) => {
      // Whatever the exit code: a sign-in can finish and still be closed with Cancel.
      if (tool === 'gh' || tool === 'glab' || tool === 'lore' || tool === 'tailscale') await envs.refreshComponents(at.hostId, at.instance)
      else {
        await envs.refreshAgentAuth(at.hostId, at.instance)
        if (code === 0) useModels().forget(toolOfLogin(tool) as AgentId)
      }
      if (code === 0 && tool === 'tailscale') await envs.refreshInstances(at.hostId)
      if (code === 0 && own) void envs.loadGitlabHosts()
      if (code !== 0) return
      const c = jobs.chains[place]
      if (!c || c.tools[c.at] !== tool) return
      const next = c.tools[c.at + 1]
      if (!next) {
        delete jobs.chains[place]
        return
      }
      c.at++
      void signIn(at, next)
    },
  })
}

/** Sign several in, one after the other. */
export function signInAll(at: EnvAt, tools: EnvLoginTool[]) {
  if (!tools.length) return
  const jobs = useEnvJobs()
  if (tools.length > 1) jobs.chains[placeOf(at)] = { tools: [...tools], at: 0 }
  return signIn(at, tools[0]!)
}

/* ---------- shells ---------- */

export function openShell(at: EnvAt) {
  const envs = useEnvironments()
  return useEnvJobs().run({
    place: placeOf(at),
    slot: 'shell',
    name: nameOf(at),
    label: t('envs.instance.shellIn', { name: nameOf(at) }),
    start: (cols, rows) => envs.shell(at.hostId, at.instance, null, cols, rows),
  })
}
/** On the server itself, as the SSH user, where Incus runs. */
export function openServerShell(hostId: string) {
  const envs = useEnvironments()
  const name = envs.host(hostId)?.name ?? ''
  return useEnvJobs().run({
    place: hostId,
    slot: 'shell',
    name,
    label: t('envs.server.shellTitle', { name }),
    start: (cols, rows) => envs.serverShell(hostId, cols, rows),
  })
}

/* ---------- Lore servers ---------- */

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const loreEntry = (at: EnvAt) => useLore().servers?.find(s => s.origin?.hostId === at.hostId && s.origin.instance === at.instance) ?? null

/**
 * Something done to a single machine's Lore server, as its agent user, or as the user's own account while the machine is
 * not set up (ssh and sudo then ask in the terminal). `draft`: how it is set up from now on; without one, as it is saved.
 */
export function machineLore(hostId: string, action: LoreMachineAction, opts: { draft?: MachineLoreDraft; email?: string | null } = {}) {
  const envs = useEnvironments()
  const lore = useLore()
  const host = envs.host(hostId)
  const setup = opts.draft ? setupFromDraft(opts.draft) : host?.machine?.lore
  if (!host?.machine || !setup) return
  const at = { hostId, instance: host.machine.instance }
  const admin = machineProblem(envs.probes[hostId]) === 'setup'
  const email = opts.email ?? (opts.draft?.signInOn ? firstUserOf(opts.draft.signIn) : null)
  const d = opts.draft
  return useEnvJobs().run({
    place: placeOf(at),
    slot: 'lore',
    name: host.name,
    label: loreTitle(action, host.name, email),
    hint: [
      admin ? (host.machine.password ? t('lore.machine.runHintPassword') : t('lore.machine.runHint')) : '',
      setup.auth && action !== 'restart' && action !== 'remove' ? t('lore.signIn.runHint') : '',
    ].filter(Boolean).join(' ') || undefined,
    start: (cols, rows) => envs.machineLore(hostId, setup, action, cols, rows, { email, admin }),
    after: async (code) => {
      if (code !== 0) return
      try {
        if (action === 'remove') {
          // Gone from the machine: nothing is left for the entry to point at.
          const entry = loreEntry(at)
          await envs.saveMachineLore(hostId, null)
          if (entry) await lore.remove(entry.id)
        } else if (action === 'setup' && d) {
          await envs.saveMachineLore(hostId, setup)
          const saved = SURFACE.loreClient && await lore.upsert({ id: loreEntry(at)?.id ?? null, name: d.name.trim(), url: d.url.trim(), insideUrl: null, origin: at })
          if (saved) void lore.check(saved.url)
        } else {
          const entry = loreEntry(at)
          if (entry) void lore.check(entry.url)
        }
      } catch (e) {
        envs.notes[placeOf(at)] = t('lore.machine.saveFailed', { message: message(e) })
      }
      await envs.refreshComponents(at.hostId, at.instance)
    },
  })
}

function loreTitle(action: LoreMachineAction | LoreSignInAction, host: string, email: string | null): string {
  const e = email ?? ''
  switch (action) {
    case 'off': return t('lore.signIn.turningOff')
    case 'user-add': return t('lore.signIn.adding', { email: e })
    case 'user-remove': return t('lore.signIn.removing', { email: e })
    case 'github-secret': return t('lore.signIn.secret')
    case 'restart': return t('lore.machine.jobRunning.restart', { host })
    case 'remove': return t('lore.machine.jobRunning.remove', { host })
    default: return t('lore.machine.running', { host })
  }
}

/** The sign-in of a Lore server in an instance: set up, turned off, its people. Passwords are typed on the server. */
export function loreSignIn(at: EnvAt, action: LoreSignInAction, opts: { signIn?: LoreSignIn | null; email?: string | null; saved?: () => unknown } = {}) {
  const envs = useEnvironments()
  return useEnvJobs().run({
    place: placeOf(at),
    slot: 'lore',
    name: nameOf(at),
    label: action === 'setup' ? t('lore.signIn.setting') : loreTitle(action, nameOf(at), opts.email ?? null),
    hint: t('lore.signIn.runHint'),
    start: (cols, rows) => call('env_lore_auth', {
      hostId: at.hostId, instance: at.instance, action, signIn: action === 'setup' ? opts.signIn ?? null : null, email: opts.email ?? null, cols, rows,
    }),
    after: async (code) => {
      await envs.refreshLore(at.hostId, at.instance)
      // The saved entry for this server, if any, follows its new address.
      if (code === 0 && (action === 'setup' || action === 'off') && loreEntry(at)) await opts.saved?.()
    },
  })
}

/* ---------- the environment itself ---------- */

const reason = (e: unknown) => message(e).replace(/\.$/, '')

/** Start, stop or restart it. What went wrong is a note on it, wherever it is shown. */
export async function power(at: EnvAt, action: 'start' | 'stop' | 'restart') {
  const envs = useEnvironments()
  delete envs.notes[placeOf(at)]
  try {
    await envs.act(at.hostId, at.instance, action)
    if (action !== 'stop') await readTools(at)
  } catch (e) {
    envs.notes[placeOf(at)] = t(`envs.instance.failed.${action}`, { error: reason(e) })
  }
}

/** Look at it again: its server, then what is in it. */
export async function checkAgain(at: EnvAt) {
  const envs = useEnvironments()
  await envs.refreshHost(at.hostId)
  await readTools(at)
  if (!envs.host(at.hostId)?.direct && envState(at.hostId, at.instance).tone === 'ready') await envs.refreshShares(at.hostId, at.instance)
}

/** Take a server, a machine or an environment joined from a link off Mango, after asking. */
export function askRemove(hostId: string) {
  const envs = useEnvironments()
  const host = envs.host(hostId)
  if (!host) return
  const only = host.direct?.instance ?? host.machine?.instance ?? null
  const name = host.name
  const server = useMangoCloud()
  // Taken from Mango Cloud: only this computer lets go of it. The user's own, shared there, goes from there too.
  const taken = !!host.knownHosts
  const shared = !taken && !!server.linkOf(hostId)?.shared
  useWorkspace().confirm = {
    title: t(host.direct ? 'envs.instance.leaveTitle' : 'envs.server.removeTitle', { name }),
    body: taken
      ? t('settings.server.envs.removeHereBody', { server: server.host })
      : [t(host.direct ? 'envs.instance.leaveBody' : host.machine ? 'envs.machine.removeBody' : 'envs.server.removeBody'), shared ? t('settings.server.envs.alsoThere', { server: server.host }) : ''].filter(Boolean).join(' '),
    label: host.direct ? t('envs.instance.leave') : t('envs.server.remove'),
    danger: true,
    run: async () => {
      try {
        if (only) await envs.closeDesktop(hostId, only)
        if (taken) {
          await server.removeHere(hostId)
          if (server.errors[hostId]) throw new Error(server.errors[hostId])
        } else {
          await envs.removeHost(hostId)
          await server.removed(hostId)
        }
        useEnvJobs().drop(hostId)
      } catch (e) {
        envs.notes[only ? instanceKey(hostId, only) : hostId] = t(host.direct ? 'envs.instance.leaveFailed' : 'envs.machine.removeFailed', { error: reason(e) })
      }
    },
  }
}
