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

/* What is in the Lore server's repositories (`/api/lore/repos/…`): ids and revisions are hex. */

/** Who did something. `name`: null when nobody here has (or had) that handle; `handle` is then what Lore wrote. */
export interface LorePerson { handle: string; name: string | null }
export interface LoreRevision { rev: string; number: number; branch: string | null; message: string; at: number; by: LorePerson; merge: boolean }
/** `defaultBranch`: its name. `latest`: the newest on any branch. */
export interface LoreRepo { id: string; name: string; description: string; createdAt: number; createdBy: LorePerson; defaultBranch: string; latest: LoreRevision | null }
export interface LoreRecent { repo: { id: string; name: string }; branch: { id: string; name: string }; revision: LoreRevision }
export interface LoreBranch { id: string; name: string; isDefault: boolean; createdAt: number; createdBy: LorePerson; latest: LoreRevision | null }
/** `last`: the revision that changed it last. A folder's size is all that is in it. */
export interface LoreEntry { name: string; kind: 'dir' | 'file' | 'link'; size: number; executable: boolean; last: LoreRevision | null }
/** `text` only for kind `text` (UTF-8, up to 1 MiB); `large`: text or a picture over the limit (pictures 20 MiB). */
export interface LoreFile { rev: string; path: string; size: number; kind: 'text' | 'image' | 'binary' | 'large'; text: string | null; last: LoreRevision | null }
/** `GET /api/lore/repos`. */
export interface LoreRepos { repos: LoreRepo[]; recent: LoreRecent[] }
export interface LoreRepoDetail extends LoreRepo { branches: LoreBranch[] }
export interface LoreFolder { rev: string; path: string; entries: LoreEntry[]; more: boolean }
export interface LoreHistory { revisions: LoreRevision[]; next: string | null }
export interface LoreRevisionDetail extends LoreRevision { parents: string[]; changes: LoreChange[]; more: boolean }
export interface LorePeople { people: LoreContributor[]; counted: number; all: boolean }
export interface LoreContributor { person: LorePerson; revisions: number; lastAt: number }
export interface LoreChange { path: string; from: string | null; action: 'add' | 'modify' | 'delete' | 'move' | 'copy'; kind: 'dir' | 'file' | 'link' }
/** `text`: a unified diff's hunks as git prints them (`@@ …`), null when `binary` or `large`. */
export interface LoreDiff { path: string; from: string | null; added: number; removed: number; binary: boolean; large: boolean; text: string | null }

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
  /** When GitHub last said which one is the newest. */
  checkedAt: number | null
  auto: boolean
  run: { state: 'running' | 'done' | 'failed'; from: string; to: string; reason: string; at: number } | null
}

export interface Backup { name: string; size: number; createdAt: number }
