/** What the server answers, as docs/development/mango-cloud.md has it. Times are unix ms. */

export type Role = 'owner' | 'admin' | 'member'
export interface Person { id: string; handle: string; name: string; role: Role }
/** How someone signs in, and how they came here. */
export interface Account extends Person { github: { login: string } | null; via: 'setup' | 'invite' | 'github-org'; password: boolean }
export interface PersonRow extends Account { createdAt: number; lastSeenAt: number | null }

/** `github`: "Sign in with GitHub" is on. */
export interface ServerState { version: string; publicUrl: string; needsSetup: boolean; me: Account | null; github: boolean }
/** Someone an organisation let in, before they picked their handle (`login`: at GitHub). */
export interface Joining { login: string; name: string; handle: string; next: string | null }
export interface GithubApp { clientId: string; orgs: string[]; hasSecret: boolean; callbackUrl: string }

/** `envs`: names of the environments it lets in to, as far as they are the asking admin's own. */
export interface Invite { id: string; label: string; role: Role; createdAt: number; expiresAt: number; envs: string[] }
export interface InviteLook { label: string; role: Role; expiresAt: number }

export type DeviceKind = 'desktop' | 'phone' | 'lore'
export interface Device { id: string; name: string; kind: DeviceKind; person: Person; createdAt: number; lastSeenAt: number | null }
export interface DeviceRequest { userCode: string; kind: DeviceKind; name: string; createdAt: number; /** The IP address the request came from. */ address: string }

export type LoreState = 'absent' | 'installing' | 'stopped' | 'starting' | 'running' | 'failed'
export interface LoreStatus {
  state: LoreState
  version: string | null
  latest: string
  port: number
  url: string | null
  problem: string | null
  startedAt: number | null
  storeBytes: number | null
  progress: { step: string; done: number; total: number } | null
}

export interface ServerInfo {
  version: string
  publicUrl: string
  sshPublicKey: string
  lore: { state: LoreState; url: string | null }
  planner: { url: string }
  update: { latest: string; url: string } | null
}

/** `GET /api/update`, for admins. */
export interface UpdateInfo {
  version: string
  update: { latest: string; url: string } | null
  /** The installer's update service is there: "Update now" works. */
  possible: boolean
  /** It looks for newer releases at all. */
  checks: boolean
  auto: boolean
  run: { state: 'running' | 'done' | 'failed'; from: string; to: string; reason: string; at: number } | null
}

export interface Backup { name: string; size: number; createdAt: number }
