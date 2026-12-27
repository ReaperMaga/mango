import type { SyncedEnv, SyncedEnvData } from '~/types/mangoCloud'
import { sameEnv, type EnvIdentity } from '~/utils/serverEnvs'
import type { Access } from './mangoCloud'
import { validHostKey } from './shareLink'
import { AGENT_USER, validEnvId, validInstance, validRemote } from './shell'
import type { Env } from './types'

/**
 * The environments on a Mango Cloud beside those on this phone. Which two are the same is the desktop's to decide
 * (`~/utils/serverEnvs`); the phone only reads the list: it takes what the person picks, and what is gone there it names.
 */

/** This phone's entry as the shared rules compare it. A shared environment is one instance, as a machine is. */
export const identityOf = ({ endpoint: e, joined, server }: Env): EnvIdentity => ({
  kind: joined ? 'machine' : 'incus',
  ssh: `${e.user}@${e.host}`,
  port: e.port,
  incusRemote: server?.incusRemote ?? null,
  instance: joined?.instance ?? null,
})

/**
 * `add`: only on the server. `here`: on this phone and in order. `again`: taken with a key the server no longer lets in
 * (this phone signed in anew). `moved`: it has another address now.
 */
export type ServerRowState = 'add' | 'here' | 'again' | 'moved'
/** `owner`: whose it is, when it is someone else's. */
export interface ServerRow { id: string; data: SyncedEnvData; env: Env | null; state: ServerRowState; owner: string | null }
export interface ServerRows {
  rows: ServerRow[]
  /** Taken from the server, and removed there since or no longer this person's to use. */
  gone: Env[]
}

/** `at`: the server and the key this phone has there. */
export function serverRows(entries: readonly SyncedEnv[], envs: readonly Env[], at: { url: string; keyId: string }): ServerRows {
  const taken = (id: string) => envs.find(e => e.fromServer?.url === at.url && e.fromServer.envId === id)
  const rows = entries.flatMap(({ id, data, access }): ServerRow[] => {
    // Its id becomes part of this phone's paths.
    if (!data || !validEnvId(id)) return []
    const owner = access?.owner?.name ?? null
    const own = taken(id)
    if (own) return [{ id, data, owner, env: own, state: own.endpoint.keyId !== at.keyId ? 'again' : sameEnv(own.fromServer!.data, data) ? 'here' : 'moved' }]
    const env = envs.find(e => e.id === id || sameEnv(identityOf(e), data)) ?? null
    return [{ id, data, owner, env, state: env ? 'here' : 'add' }]
  })
  return {
    rows: rows.sort((a, b) => a.data.name.localeCompare(b.data.name)),
    // One that is merely missing from the list was forgotten there (an older copy put back), not removed.
    gone: entries.flatMap(e => (e.data ? [] : taken(e.id) ?? [])),
  }
}

/** The first host key this phone can pin: Ed25519, as everywhere in Mango. */
export function pinnable(hostKeys: readonly string[]): string | null {
  for (const text of hostKeys) {
    const [type, key] = text.trim().split(/\s+/)
    if (type === 'ssh-ed25519' && key && validHostKey(key)) return key
  }
  return null
}

/** How this phone reaches an entry it was let in to. Everything in it came from the server: all of it is checked. */
export function endpointFrom(data: SyncedEnvData, access: Access, keyId: string): Pick<Env, 'endpoint' | 'joined' | 'server'> {
  const host = data.ssh.slice(data.ssh.lastIndexOf('@') + 1)
  const port = data.port ?? 22
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9.:-]{0,252})$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535 || !/^[a-z_][a-z0-9_.-]{0,63}$/i.test(access.user)) {
    throw new Error(`The address of ${data.name} on Mango Cloud is not one this phone can use.`)
  }
  const hostKey = pinnable(access.hostKeys)
  if (!hostKey) throw new Error(`Mango Cloud knows no Ed25519 host key of ${data.name}, so this phone could not tell it from an impostor. It was not added.`)
  const endpoint = { host, port, user: access.user, keyId, hostKey }
  if (data.kind === 'machine') {
    const instance = data.instance ?? ''
    validInstance(instance)
    if (access.user !== AGENT_USER) throw new Error(`${data.name} is not set up for agents yet. Finish its setup in Mango Cloud's dashboard first.`)
    return { endpoint, joined: { instance, sharedFrom: '', shareId: '', expiresAt: null } }
  }
  const incusRemote = data.incusRemote?.trim() || null
  if (incusRemote) validRemote(incusRemote)
  return { endpoint, server: { incusRemote } }
}
