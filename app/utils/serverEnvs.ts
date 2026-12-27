import type { EnvHost } from '~/types/ipc'
import type { EnvAccess, EnvDestination, ServerLink, ServerSync, SyncedEnv, SyncedEnvData, SyncedEnvs } from '~/types/mangoCloud'

/**
 * Which environments a computer shares through Mango Cloud, and what to do so both sides stay in step: decided here,
 * from plain records, and done by whoever asks (`stores/mangoCloud.ts`; the phone uses the matching). No Vue, Pinia or
 * Tauri. The rules (docs/development/mango-cloud.md):
 *
 * - Nothing goes onto a machine without a click: what is only on one side is offered (`offers`), never shared or added.
 * - The same machine under two ids is one environment (`sameEnv`): it is mapped, and each side keeps its own way there.
 * - Changed on both sides: the server's newest counts.
 * - The server is not trusted with the user's own entries (`!isTaken`): it never says where one leads and never takes one
 *   off the list. Moved there, the row says so (`elsewhere`) and the person decides; removed there, it is only no longer in step.
 *   What was taken from the server follows it, in both.
 * - The server's key follows an entry to a new address only when it was shared from here (`ServerLink.shared`).
 * - Each entry on the server has one owner, who lets others in. Someone else's (`!isMine`) is never changed or removed from
 *   here, and says nothing about an entry of one's own for the same machine.
 * - An entry the server forgot (set back to an older copy) is no removal: it stays here and is offered again.
 */

export const emptySync = (): ServerSync => ({ rev: 0, entries: [], links: [], removed: [] })

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v : null)

function readData(v: unknown): SyncedEnvData | null {
  if (!isObject(v) || (v.kind !== 'incus' && v.kind !== 'machine') || typeof v.name !== 'string' || typeof v.ssh !== 'string') return null
  return {
    kind: v.kind,
    name: v.name,
    ssh: v.ssh,
    port: typeof v.port === 'number' ? v.port : null,
    publicAddress: text(v.publicAddress),
    incusRemote: text(v.incusRemote),
    tailscaleTags: Array.isArray(v.tailscaleTags) ? v.tailscaleTags.filter((x): x is string => typeof x === 'string') : null,
    instance: text(v.instance),
  }
}

/** Undefined: the server does not say, as before entries had owners. */
function readAccess(v: unknown): EnvAccess | undefined {
  if (!isObject(v)) return undefined
  const o = v.owner
  const owner = isObject(o) ? { handle: text(o.handle) ?? '', name: text(o.name) ?? text(o.handle) ?? '' } : null
  return { owner, people: Array.isArray(v.people) ? v.people.filter((x): x is string => typeof x === 'string') : [] }
}

/** Entries as a server sent them or as they were saved. One of a kind this build does not know is left out: it is not removed. */
export function readEntries(v: unknown): SyncedEnv[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((e): SyncedEnv[] => {
    if (!isObject(e) || typeof e.id !== 'string' || typeof e.rev !== 'number') return []
    const data = e.data === null ? null : readData(e.data)
    if (e.data !== null && !data) return []
    const access = data ? readAccess(e.access) : undefined
    return [{ id: e.id, rev: e.rev, updatedAt: Number(e.updatedAt) || 0, updatedBy: text(e.updatedBy) ?? '', data, ...(access ? { access } : {}) }]
  })
}

/** What was saved, by this build or an older one. */
export function normalizeSync(v: unknown): ServerSync {
  if (!isObject(v)) return emptySync()
  const links = (Array.isArray(v.links) ? v.links : []).flatMap((l): ServerLink[] => {
    const data = isObject(l) ? readData(l.data) : null
    if (!isObject(l) || !data || typeof l.hostId !== 'string' || typeof l.envId !== 'string' || typeof l.rev !== 'number' || !isObject(l.local) || typeof l.local.ssh !== 'string') return []
    return [{ hostId: l.hostId, envId: l.envId, rev: l.rev, data, local: { ssh: l.local.ssh, port: typeof l.local.port === 'number' ? l.local.port : null }, ...(l.shared === true ? { shared: true } : {}) }]
  })
  return {
    rev: typeof v.rev === 'number' ? v.rev : 0,
    entries: readEntries(v.entries),
    links,
    removed: Array.isArray(v.removed) ? v.removed.filter((x): x is string => typeof x === 'string') : [],
  }
}

/* ---------- the same environment ---------- */

/** What tells one environment from another, whatever it is called. */
export type EnvIdentity = Pick<SyncedEnvData, 'kind' | 'ssh' | 'port' | 'incusRemote' | 'instance'>

const splitSsh = (ssh: string) => {
  const at = ssh.lastIndexOf('@')
  return { user: at < 0 ? '' : ssh.slice(0, at), host: ssh.slice(at + 1).toLowerCase().replace(/\.$/, '') }
}

/**
 * The same environment, by where it is: host and port, its kind and, on a machine, its name as an environment. An Incus
 * server's account counts too (it decides what one sees there); a machine is always signed in to as its agent user.
 */
export function sameEnv(a: EnvIdentity, b: EnvIdentity): boolean {
  if (a.kind !== b.kind || (a.port ?? 22) !== (b.port ?? 22)) return false
  const [x, y] = [splitSsh(a.ssh), splitSsh(b.ssh)]
  if (!x.host || x.host !== y.host) return false
  return a.kind === 'machine'
    ? a.instance === b.instance
    : x.user === y.user && (a.incusRemote || null) === (b.incusRemote || null)
}

const sameList = (a: string[] | null, b: string[] | null) => a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]))
export const sameData = (a: SyncedEnvData, b: SyncedEnvData) =>
  a.kind === b.kind && a.name === b.name && a.ssh === b.ssh && a.port === b.port && (a.publicAddress || null) === (b.publicAddress || null)
  && (a.incusRemote || null) === (b.incusRemote || null) && a.instance === b.instance && sameList(a.tailscaleTags, b.tailscaleTags)

/* ---------- this computer's entries, as the server has them ---------- */

/** One's own on the server, to change, to remove and to let others in to. */
export const isMine = (e: SyncedEnv) => !e.access?.owner

/** May be shared: a server or machine of the user's own, not one joined from someone's link. */
export const canSync = (h: EnvHost) => !h.direct
/** Taken from the server: it signs in with the key the server let in, and leaves the list with the connection. */
export const isTaken = (h: EnvHost) => !!h.knownHosts

const stays = (h: EnvHost, link: ServerLink) => h.ssh === link.local.ssh && h.port === link.local.port
const localOf = (h: EnvHost) => ({ ssh: h.ssh, port: h.port })
const plainPort = (port: number) => (port === 22 ? null : port)

/** Entry `h` as another computer would have to write it; null while its address means something only here. */
export function dataOf(h: EnvHost, dest: EnvDestination | undefined, link?: ServerLink): SyncedEnvData | null {
  if (!canSync(h)) return null
  const there = link && stays(h, link)
    ? { ssh: link.data.ssh, port: link.data.port }
    : dest?.ssh && !dest.proxied ? { ssh: dest.ssh, port: plainPort(dest.port) } : link ? { ssh: link.data.ssh, port: link.data.port } : null
  if (!there) return null
  return {
    kind: h.machine ? 'machine' : 'incus',
    name: h.name,
    ...there,
    publicAddress: h.publicAddress || null,
    incusRemote: h.machine ? null : h.incusRemote || null,
    tailscaleTags: h.tailscale ? [...h.tailscale.tags] : null,
    // Fixed where it was added: it is in the paths of projects.
    instance: h.machine ? (link?.data.instance ?? h.machine.instance) : null,
  }
}

/** Entry `h` with what the server says of it; where it leads is the server's word only for one taken from there. */
export function applyData(h: EnvHost, data: SyncedEnvData): EnvHost {
  return {
    ...h,
    name: data.name,
    ...(isTaken(h) ? { ssh: data.ssh, port: data.port } : {}),
    publicAddress: data.publicAddress,
    incusRemote: h.machine ? null : data.incusRemote,
    tailscale: data.tailscaleTags ? { tags: [...data.tailscaleTags], authKeyFile: h.tailscale?.authKeyFile ?? null } : null,
  }
}

/* ---------- in step ---------- */

/** What to do, in order. Only `put` and `take` talk to the server. */
export type SyncStep =
  /** Save this entry here: the server has it newer. */
  | { kind: 'save'; host: EnvHost }
  /** Take one that came from the server off this computer's list, and nothing else. */
  | { kind: 'drop'; hostId: string }
  /** The server moved it: ask to be let in there again. */
  | { kind: 'take'; envId: string }
  /** Tell the server. `letIn`: it goes somewhere new, so the server's key has to go there first, over this entry's access. */
  | { kind: 'put'; envId: string; base: number; data: SyncedEnvData | null; letIn: string | null }

const linkTo = (h: EnvHost, e: SyncedEnv, data: SyncedEnvData, shared = false): ServerLink =>
  ({ hostId: h.id, envId: e.id, rev: e.rev, data, local: localOf(h), ...(shared ? { shared } : {}) })

/** What to ask the server for: what is new, or everything while what is known does not say whose it is (read by an older build). */
export const askFrom = (sync: ServerSync) => (sync.entries.some(e => e.data && !e.access) ? 0 : sync.rev)

/** The server's answer to `from` taken in. A whole list, or one that starts over (its counter went back), replaces everything. */
export function takeIn(sync: ServerSync, read: SyncedEnvs, from = sync.rev): ServerSync {
  const entries = readEntries(read.envs)
  if (!from || read.rev < sync.rev) return { ...sync, rev: read.rev, entries }
  const newer = new Set(entries.map(e => e.id))
  return { ...sync, rev: read.rev, entries: [...sync.entries.filter(e => !newer.has(e.id)), ...entries] }
}

/**
 * What has to happen so `hosts` and the server's list are in step again, and the notes once it has. A `put` changes
 * nothing in the notes yet: `settle` does, with the server's answer.
 */
export function planSync(sync: ServerSync, hosts: EnvHost[], dests: EnvDestination[]): { sync: ServerSync; steps: SyncStep[] } {
  const steps: SyncStep[] = []
  const links: ServerLink[] = []
  const removed: string[] = []
  const entry = (id: string) => sync.entries.find(e => e.id === id)
  const dest = (id: string) => dests.find(d => d.hostId === id)
  const met = new Set<string>()

  for (const link of sync.links) {
    const h = hosts.find(x => x.id === link.hostId)
    const e = entry(link.envId)
    // Gone here without a removal (a damaged or replaced list): the server's stays, and is offered again.
    if (!h || !e) continue
    if (!e.data) {
      if (!isTaken(h)) continue
      steps.push({ kind: 'drop', hostId: h.id })
      met.add(h.id)
      continue
    }
    const moved = e.data.ssh !== link.data.ssh || e.data.port !== link.data.port
    // Never shared from here, and one side went elsewhere: two machines now.
    if (!isTaken(h) && !(link.shared && isMine(e)) && (moved || !stays(h, link)) && !meets(h, dest(h.id), e.data)) continue
    met.add(h.id)
    if (!isTaken(h) && !isMine(e)) {
      // The same machine, someone else's entry: it is known to be there, and each side keeps its own.
      links.push(linkTo(h, e, e.data))
      continue
    }
    if (!sameData(e.data, link.data)) {
      const next = applyData(h, e.data)
      steps.push({ kind: 'save', host: next })
      if (moved && isTaken(h)) steps.push({ kind: 'take', envId: e.id })
      links.push(linkTo(next, e, e.data, link.shared))
      continue
    }
    const now = dataOf(h, dest(h.id), link)
    if (isMine(e) && now && !sameData(now, link.data)) {
      const goes = now.ssh !== link.data.ssh || now.port !== link.data.port
      steps.push({ kind: 'put', envId: e.id, base: e.rev, data: now, letIn: goes ? h.id : null })
    }
    links.push({ ...link, rev: e.rev })
  }

  for (const id of sync.removed) {
    const e = entry(id)
    if (!e?.data || !isMine(e)) continue
    removed.push(id)
    steps.push({ kind: 'put', envId: id, base: e.rev, data: null, letIn: null })
  }

  // On both sides already, and never met: one's own by being the same place, one taken before by its id.
  for (const e of sync.entries) {
    if (!e.data || removed.includes(e.id) || links.some(l => l.envId === e.id)) continue
    const h = hosts.find(x => !met.has(x.id) && canSync(x) && (isTaken(x) ? x.id === e.id : meets(x, dest(x.id), e.data!)))
    if (!h || (h.machine ? 'machine' : 'incus') !== e.data.kind) continue
    met.add(h.id)
    if (!isMine(e) && !isTaken(h)) {
      links.push(linkTo(h, e, e.data))
      continue
    }
    const next = applyData(h, e.data)
    const now = dataOf(h, dest(h.id))
    if (!now || !sameData({ ...now, ssh: e.data.ssh, port: e.data.port, instance: e.data.instance }, e.data)) steps.push({ kind: 'save', host: next })
    links.push(linkTo(next, e, e.data))
  }
  // What only changes the list here first, then what needs the server.
  const order = (s: SyncStep) => (s.kind === 'put' || s.kind === 'take' ? 1 : 0)
  return { sync: { ...sync, links, removed }, steps: steps.sort((a, b) => order(a) - order(b)) }
}

function meets(h: EnvHost, dest: EnvDestination | undefined, data: SyncedEnvData): boolean {
  const own = dataOf(h, dest)
  return !!own && sameEnv(own, data)
}

/** Where one's own entry `h` leads, when the server has another address for it; else null. */
export function elsewhere(h: EnvHost, dest: EnvDestination | undefined, link: ServerLink): SyncedEnvData | null {
  if (isTaken(h)) return null
  const own = dataOf(h, dest)
  return own && !sameEnv({ ...own, instance: link.data.instance }, link.data) ? own : null
}

/**
 * The notes after a `put` and the server's answer (`entry` null: there is none). `h`: the entry here, when there is one;
 * `shared`: the person just shared it.
 */
export function settle(sync: ServerSync, envId: string, entry: SyncedEnv | null, conflict: boolean, h: EnvHost | null, shared = false): ServerSync {
  const entries = [...sync.entries.filter(e => e.id !== envId), ...(entry ? [entry] : [])]
  // The server had a newer one: the next plan sees it as changed there, or as gone.
  if (conflict) return { ...sync, entries, removed: sync.removed.filter(id => id !== envId) }
  const others = sync.links.filter(l => l.envId !== envId && l.hostId !== h?.id)
  const was = sync.links.some(l => l.envId === envId && l.hostId === h?.id && l.shared)
  const link = h && entry?.data ? [linkTo(h, entry, entry.data, shared || was)] : []
  return { ...sync, entries, links: [...others, ...link], removed: sync.removed.filter(id => id !== envId) }
}

/** One's own entry was removed here: the server is told with the next plan, when it was shared from here. */
export function markRemoved(sync: ServerSync, hostId: string): ServerSync {
  const link = sync.links.find(l => l.hostId === hostId)
  if (!link?.shared) return unlink(sync, hostId)
  return { ...sync, links: sync.links.filter(l => l !== link), removed: [...sync.removed.filter(id => id !== link.envId), link.envId] }
}

/** No longer in step, with both sides left as they are. */
export const unlink = (sync: ServerSync, hostId: string): ServerSync => ({ ...sync, links: sync.links.filter(l => l.hostId !== hostId) })

/* ---------- what is only on one side ---------- */

/** Why an environment can't be shared as it is: a jump host, or an address ssh can't resolve. */
export type ShareProblem = 'proxied' | 'unknown'
export interface EnvOffers {
  /** Here and not on the server. */
  share: Array<{ host: EnvHost; data: SyncedEnvData | null; problem: ShareProblem | null; base: number }>
  /** On the server and not here. */
  add: SyncedEnv[]
}

export function offers(sync: ServerSync, hosts: EnvHost[], dests: EnvDestination[]): EnvOffers {
  const linked = new Set(sync.links.map(l => l.hostId))
  return {
    share: hosts.filter(h => canSync(h) && !isTaken(h) && !linked.has(h.id)).map((host) => {
      const dest = dests.find(d => d.hostId === host.id)
      const data = dataOf(host, dest)
      return { host, data, problem: data ? null : dest?.proxied ? 'proxied' : 'unknown', base: sync.entries.find(e => e.id === host.id)?.rev ?? 0 }
    }),
    add: sync.entries.filter(e => e.data && !sync.removed.includes(e.id) && !sync.links.some(l => l.envId === e.id))
      .sort((a, b) => a.data!.name.localeCompare(b.data!.name)),
  }
}
