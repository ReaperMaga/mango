/**
 * Mango Cloud as a client sees it (docs/development/mango-cloud.md): what it answers, and what a computer notes about
 * the environments it shares through it. Types only, for the desktop and the phone.
 */

export interface ServerPerson { id: string; handle: string; name: string; role: 'owner' | 'admin' | 'member' }

/**
 * One environment on the server. `rev`: the server's counter at its last change; what a change to it is based on. `data`
 * null: removed, or the person is no longer let in. `access`: missing from a server that does not know owners yet.
 */
export interface SyncedEnv { id: string; rev: number; updatedAt: number; updatedBy: string; data: SyncedEnvData | null; access?: EnvAccess | null }
/** Who is in an environment. `owner` null: it is one's own, and `people` are the names of those let in. */
export interface EnvAccess { owner: { handle: string; name: string } | null; people: string[] }
/** Someone on the server, in (`since`) or not. */
export interface EnvGuest { id: string; handle: string; name: string; since?: number }
/** `GET /api/envs/{id}/people`, for the environment's owner: who is in, and everyone else on the server. */
export interface EnvGuests { people: EnvGuest[]; others: EnvGuest[] }
/** After someone was taken out. `unreachable`: machines that still hold a key of theirs; the server goes on trying. */
export interface EnvGuestsChange extends EnvGuests { unreachable?: string[] }
export interface SyncedEnvData {
  kind: 'incus' | 'machine'
  name: string
  /** `user@host`: the Incus server's SSH account, or a person's own account on a machine (setting it up). */
  ssh: string
  port: number | null
  publicAddress: string | null
  incusRemote: string | null
  tailscaleTags: string[] | null
  /** A machine's name as an environment. */
  instance: string | null
}

/** `GET /api/sync/envs?since=`: what changed after a revision, removed ones too; everything when the server is older than that. */
export interface SyncedEnvs { rev: number; envs: SyncedEnv[] }

/** An environment on this computer that is the same as one on the server. */
export interface ServerLink {
  /** Its id in this computer's list. The same as `envId`, unless both were there before they met. */
  hostId: string
  envId: string
  /** What both sides had when they were last in step, and the server's revision of it. */
  rev: number
  data: SyncedEnvData
  /** How this computer gets there when that is the case: an alias of its own, say. While it stays, `data` has the address. */
  local: { ssh: string; port: number | null }
  /** The person shared it from here, so the server's key may follow it. Otherwise both sides only have the same machine. */
  shared?: boolean
}

/** What a computer keeps between looks at the server. */
export interface ServerSync {
  /** Everything up to this revision was read. */
  rev: number
  /** The server's list as last read, removed ones too (their revision is what bringing one back is based on). */
  entries: SyncedEnv[]
  links: ServerLink[]
  /** Removed here, and the server does not know yet (by its id). */
  removed: string[]
}

/** The server this computer is connected to. */
export interface ServerAccount { url: string; me: ServerPerson; sync: ServerSync | null }

/** A look at the server (`mango_cloud_look`). */
export interface ServerLook {
  state: 'ok' | 'offline' | 'signedOut'
  /** Why it could not be reached. */
  problem: string | null
  me: ServerPerson | null
  version: string | null
  lore: { state: 'absent' | 'installing' | 'stopped' | 'starting' | 'running' | 'failed'; url: string | null } | null
  /** One's own and those one is let in to. Null from an older server, for someone who is not an admin there. */
  envs: SyncedEnvs | null
}

/** A sign-in that waits to be allowed in the browser. */
export interface ServerAsked { userCode: string; verificationUrl: string; device: string }

/** Where an entry really goes, without this computer's `~/.ssh/config` (`mango_cloud_destinations`). */
export interface EnvDestination { hostId: string; ssh: string | null; port: number; proxied: boolean }

/** The server's answer to a change; `conflict`: it had a newer one, which is `entry`. */
export interface ServerPut { entry: SyncedEnv | null; conflict: boolean }
