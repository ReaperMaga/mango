/**
 * IPC contract between the Nuxt frontend and the Rust (Tauri) backend.
 * Command names are snake_case Tauri commands; argument objects use camelCase
 * keys (Tauri converts them to snake_case Rust parameters).
 * Rust structs serialize with #[serde(rename_all = "camelCase")].
 */

import type { EnvAccess, EnvDestination, EnvGuests, EnvGuestsChange, ServerAccount, ServerAsked, ServerLook, ServerPut, ServerSync, SyncedEnvData } from './mangoCloud'
import type { TranscriptTail } from '~/agents/types'
import type { AgentId, Attachment, CliAgentId, ProviderId } from '~/types/chat'

/** A stored attachment as the backend reports it (the preview is made in the webview). */
export type AttachmentInfo = Omit<Attachment, 'thumb'>

/** Version control a project is under: git, Unity Version Control (formerly Plastic SCM, CLI `cm`), or Epic Games' Lore (CLI `lore`). */
export type VcsKind = 'git' | 'plastic' | 'lore'

export interface ProjectInfo {
  /** Absolute path of the project folder. */
  path: string
  /** Folder name. */
  name: string
  /** Under version control: a git repository, a Unity VCS workspace or a Lore repository (see `vcs`). */
  isGit: boolean
  /** Which version control; null (or missing, from older builds) when there is none. */
  vcs?: VcsKind | null
  /** Current branch (`/main/task` for Unity VCS), null when there is none or it is detached. */
  branch: string | null
  /** Unix ms, when it was last opened in Mango. */
  lastOpened: number
}

export interface AgentInfo {
  id: 'claude' | 'codex' | 'opencode'
  name: string
  installed: boolean
  version: string | null
  /** Resolved binary path when installed. */
  path: string | null
}

export interface CloneProgress {
  /** Opaque id returned by git_clone's caller-supplied jobId. */
  jobId: string
  /** A raw line of git's stderr progress output. */
  line: string
}

/** How a provider bills: per token from a prepaid balance or account, or a monthly coding plan. */
export type ProviderBilling = 'tokens' | 'plan'

/** An Anthropic-compatible provider as the backend knows it (`providers_list`). */
export interface ProviderInfo {
  id: ProviderId
  name: string
  billing: ProviderBilling
  /** The endpoint Claude Code is pointed at; '' for a custom provider not set up yet. */
  baseUrl: string
  /** Whether a key is saved in the keychain (the key itself never leaves the backend). */
  keySet: boolean
  /** The user lets it run in remote environments ("Use in remote environments"; off by default): its key then goes there over SSH with each run. */
  remote: boolean
  /** Where the user makes a key. '' for the custom provider. */
  keyUrl: string
  /** Where the user tops up or manages the plan. '' for the custom provider. */
  manageUrl: string
  /** Only for `custom`: what the user set up. */
  custom: CustomProvider | null
}

/** What a coordinator needs in an environment (`coordinator_check`). */
export interface CoordinatorCheck {
  /** Node's version (`v22.11.0`); null: missing. */
  node: string | null
  /** Node 20 or newer. */
  nodeOk: boolean
  clis: { claude: boolean; codex: boolean; opencode: boolean }
  gh: 'ready' | 'signed-out' | 'missing'
}

/** The custom Anthropic-compatible endpoint. Model ids are passed to Claude Code as they are. */
export interface CustomProvider {
  /** Shown in place of "Custom"; '' for the default name. */
  name: string
  /** https://…, or http://localhost / 127.0.0.1 / [::1]. No trailing /v1: Claude Code adds /v1/messages. */
  baseUrl: string
  /** The models to offer, the first the default. At least one. */
  models: string[]
  /** For Claude Code's background work and sub-agents; '' uses the first model. */
  fastModel: string
  /** Send the key as x-api-key (ANTHROPIC_API_KEY) instead of a bearer token (ANTHROPIC_AUTH_TOKEN). */
  apiKeyHeader: boolean
}

/** A prepaid balance (DeepSeek's `/user/balance`), amounts as the provider wrote them. */
export interface ProviderBalance {
  /** false when the balance no longer covers calls */
  available: boolean
  balances: Array<{ currency: string; total: string; granted: string; toppedUp: string }>
}

/** Sign-in state of an agent CLI. For a provider: installed is Claude Code's, signed in means a key is saved. */
export interface AuthStatus {
  agent: AgentId
  installed: boolean
  loggedIn: boolean
  /** e.g. the account email, when the CLI reports one */
  account: string | null
  /** e.g. "max", "pro" */
  plan: string | null
  /** a team or company the account belongs to; null for a personal account */
  organization: string | null
  /** e.g. "claude.ai", "ChatGPT", "API key" */
  method: string | null
  /** raw first line of the CLI's status output */
  detail: string | null
  /** OpenCode only: its Go subscription is connected (a key saved for `opencode-go`). */
  opencodeGo?: boolean
}

/** A language server Mango knows how to run (`lsp_servers`). The backend owns each one's command line. */
export type LspServerId = 'typescript' | 'rust' | 'python' | 'go' | 'clangd' | 'csharp' | 'java' | 'vue'

export interface LspServer {
  id: LspServerId
  /** The program's own name, e.g. "rust-analyzer". */
  name: string
  /** LSP language ids it serves, e.g. "typescript", "typescriptreact". */
  languages: string[]
  installed: boolean
  /** The executable found; null when it is not installed. */
  path: string | null
  /** The installer Mango would run (`lsp_install`), as the user would type it; null when it has none here. */
  install: string | null
  /** The updater Mango would run for the installed one (`lsp_install`), as the user would type it; null when it has none here. */
  update: string | null
  helpUrl: string
}

export interface LspStarted {
  /** The project folder the server runs in: absolute, no `\\?\` prefix. What file URIs are built from. */
  root: string
  /** Mango's own process id, for `initialize`'s processId. */
  pid: number
  /** Its folder is watched (it was asked to, and could be): changes on disk come as `lsp://files`. */
  watching: boolean
  /** The tsserver plugins the TypeScript server is to load: Vue's, where the Vue server is installed. Empty for other servers. */
  plugins: LspTsPlugin[]
}

/** A tsserver plugin, found by the backend outside the project (`initializationOptions.plugins`). */
export interface LspTsPlugin {
  name: string
  /** The folder tsserver looks for it in. */
  location: string
  /** The languages of the documents it reads, beside TypeScript's own. */
  languages: string[]
}

/** One JSON-RPC message from a language server, its framing already removed. */
export interface LspMessageEvent { id: string; message: string }

/** Files changed on disk in a watched server's folder, gathered over a moment. */
export interface LspFilesEvent {
  id: string
  /** Relative to the folder, forward slashes; `type` is LSP's FileChangeType (1 created, 2 changed, 3 deleted). */
  changes: Array<{ file: string; type: 1 | 2 | 3 }>
  /** Some changes were not listed: too many at once, or the system lost track. */
  more: boolean
}

/** A language server ended; sent once, also after `lsp_stop`. */
export interface LspExitEvent { id: string; code: number | null; stderr: string }

/** Something Mango needs (or, for Lore, can use), offered by the setup dialog (`setup_check`). */
export type SetupToolId = 'git' | 'claude' | 'codex' | 'opencode' | 'lore'

export interface SetupTool {
  id: SetupToolId
  name: string
  installed: boolean
  /** First line of `<bin> --version`, as the tool prints it. */
  version: string | null
  path: string | null
  /** How Mango would install it on this computer; null when it can't (send the user to `helpUrl`). */
  install: { command: string; via: string } | null
  /** The vendor's own install page. */
  helpUrl: string
}

/* ---------- git hosting: the GitHub CLI and the GitLab CLI (Settings > Version control) ---------- */

export type HostingToolId = 'gh' | 'glab'

/** One account a forge CLI holds for one host. Tokens never reach the frontend. */
export interface HostingAccount {
  host: string
  /** The user name, when the CLI reports one. */
  user: string | null
  /** The CLI could use it just now. */
  ok: boolean
  /** The account the CLI uses on this host (gh can hold several per host). */
  active: boolean
  /** The token comes from an environment variable (GH_TOKEN, GITLAB_TOKEN): signing out cannot remove it. */
  fromEnv: boolean
  /** What went wrong, as the CLI says it (tokens removed). */
  error: string | null
}

export interface HostingCli {
  id: HostingToolId
  name: string
  installed: boolean
  /** The version number, e.g. "2.101.0". */
  version: string | null
  path: string | null
  accounts: HostingAccount[]
  /** The sign-in state could not be read (accounts are then empty). */
  error: string | null
  /** How Mango would install it here (`setup_install`); null when it can't (send the user to `helpUrl`). */
  install: { command: string; via: string } | null
  helpUrl: string
}

/* ---------- Lore: Epic Games' version control (Settings > Version control > Lore, New project, Clone) ---------- */

/** The `lore` CLI on this computer. */
export interface LoreCli {
  installed: boolean
  /** e.g. "0.14.0" */
  version: string | null
  path: string | null
  /** How Mango would install it here (`setup_install` with `lore`); null when it can't (send the user to `helpUrl`). */
  install: { command: string; via: string } | null
  helpUrl: string
}

/** Where a Lore server runs when Mango set it up: an Incus instance on a saved environment server, or a machine (its one environment). */
export interface LoreOrigin { hostId: string; instance: string }

/** A saved Lore server (`lore-servers.json` in the app data folder; no secrets). */
export interface LoreServer {
  id: string
  name: string
  /** How this computer reaches it: `lore://host[:port]` (the default port 41337 left out). */
  url: string
  /** How projects in environments on the origin's server reach it (`lore://<instance>.incus`). */
  insideUrl: string | null
  /** null for a server Mango did not set up. */
  origin: LoreOrigin | null
}

/** A server to add (no `id`; one with the same `origin` is updated instead) or change (`id`). */
export interface LoreServerInput {
  id?: string | null
  name: string
  url: string
  insideUrl?: string | null
  origin?: LoreOrigin | null
}

/** How Mango runs a Lore server on a machine: Docker when it can (x86_64, Docker running), else a service. */
export type LoreMachineRuntime = 'auto' | 'docker' | 'service'

/** How Mango's Lore server runs on a machine (`EnvMachine.lore`, `env_machine_lore`). No secrets. */
export interface LoreSetup {
  runtime: LoreMachineRuntime
  /** Where it listens there: an IP, or 0.0.0.0 / [::] for all of them. */
  address: string
  listenPort: number
  /** Its sign-in (Dex and Caddy beside it); null: anyone who reaches it can read and write. */
  auth?: LoreSignIn | null
}

/**
 * A Lore server's sign-in (`lore_auth.rs`): Dex beside the server keeps who may sign in, Caddy gets a
 * Let's Encrypt certificate for `domain` (ports 80 and 443), and clients use `lores://domain[:port]`.
 * No secrets: passwords and the GitHub client secret are typed in a terminal on the server.
 */
export interface LoreSignIn {
  /** The DNS name that points at the server. */
  domain: string
  /** People sign in with an email and a password kept on the server. */
  passwords: boolean
  /** People sign in with GitHub, when they belong to one of the organisations. */
  github: LoreSignInGithub | null
}

export interface LoreSignInGithub {
  /** The GitHub OAuth app's client ID (not a secret). */
  clientId: string
  orgs: string[]
}

/** A sign-in as the server has it (read back from an instance). */
export interface LoreSignInState {
  /** On: only signed-in callers get in. Off: set up before, turned off since. */
  on: boolean
  domain: string | null
  passwords: boolean
  github: LoreSignInGithub | null
  /** The GitHub client secret has been typed in. */
  githubSecret: boolean
  /** Caddy has the certificate for the domain. */
  certificate: boolean
  /** The password users' emails. */
  users: string[]
}

/** What Mango does to a sign-in, in a terminal: set it up (or change it), turn it off, a user, the secret. */
export type LoreSignInAction = 'setup' | 'off' | 'user-add' | 'user-remove' | 'github-secret'

/**
 * What `env_machine_lore` does: set up (also update or move, with its sign-in), restart, remove (the
 * data stays), or, with sign-in, add or remove a password user or type the GitHub secret again.
 */
export type LoreMachineAction = 'setup' | 'restart' | 'remove' | 'user-add' | 'user-remove' | 'github-secret'

/**
 * How a server answered this computer. Lore talks gRPC over TCP (listing, creating) and QUIC over UDP
 * (file data) on the same port: `udp` is TCP fine, UDP blocked.
 */
export type LoreReach = 'ok' | 'noCli' | 'dns' | 'refused' | 'timeout' | 'udp' | 'notLore' | 'error'
export type LoreAuth = 'notRequired' | 'signedIn' | 'signedOut' | 'unknown'

export interface LoreServerCheck {
  url: string
  reach: LoreReach
  auth: LoreAuth
  /** Who the CLI is signed in as. */
  user: string | null
  /** The server's repositories, when it listed them. */
  repositories: string[] | null
  /** The UDP (data) port was proved too; false when there was no repository to read. */
  dataChecked: boolean
  /** What is wrong and what to do, in plain words. */
  message: string | null
}

/** A new project's Lore repository: on `server` (`lore://host[:port]`), or only in the folder (`server` null). */
export interface LoreNew { server: string | null; repository: string }

/**
 * An existing project folder about to become a Lore repository (`lore_init_info`): what it is under now
 * and the ignore files a `.loreignore` can be made from (`utils/loreIgnore.ts`).
 */
export interface LoreInitInfo {
  /** The version control Mango sees for the folder now (in it or a folder above), if any. */
  vcs: VcsKind | null
  vcsRoot: string | null
  /** `.git` in the folder itself: git keeps winning there, so Mango goes on showing git. */
  gitHere: boolean
  /** `.plastic` in the folder itself: Lore wins over Unity VCS, so Mango switches to Lore. */
  plasticHere: boolean
  /** `Assets/` and `ProjectSettings/`. */
  unity: boolean
  /** It already has a `.loreignore` (never overwritten). */
  loreignore: boolean
  gitignore: string | null
  /** Unity VCS's `ignore.conf`. */
  plasticIgnore: string | null
}

/* ---------- source control ----------
 * The `git_*` commands serve git repositories and Unity VCS workspaces alike:
 * the backend works out which one a folder is and answers in these shapes.
 * Unity VCS has no staging area; "staged" files are the ones picked for the
 * next checkin, remembered by the backend while it runs.
 */

export interface GitFile {
  /** Path relative to the repository root, forward slashes. */
  path: string
  /** Previous path for renames/copies. */
  origPath: string | null
  /** Status of the staged side: 'M' | 'A' | 'D' | 'R' | 'C', or null when nothing is staged. */
  index: string | null
  /** Status of the working-tree side: 'M' | 'D', '?' for untracked, or null. */
  worktree: string | null
  conflicted: boolean
}

export interface GitStatus {
  vcs: VcsKind
  /** Unity VCS only: the repository the workspace is bound to, e.g. "game@org@cloud". */
  repository: string | null
  isRepo: boolean
  /** Repository root (absolute), null when not a repo. */
  root: string | null
  /**
   * Set when this folder is a linked git worktree (`git worktree add`): the root of the
   * repository's main working tree, in the same form as `root`. Null for the main one and for Unity VCS.
   */
  mainRoot: string | null
  /** Current branch, null when detached or not a repo. */
  branch: string | null
  /** Short hash of HEAD (Unity VCS: the loaded changeset number; Lore: `r<revision>`), null on an unborn branch. */
  head: string | null
  /** Upstream ref such as "origin/main" (Lore: "remote/main", the server's side), null when none is set. */
  upstream: string | null
  ahead: number
  /** Commits on the upstream not here yet (Unity VCS: newer changesets on the branch). */
  behind: number
  files: GitFile[]
  /**
   * A merge, rebase, cherry-pick or revert that stopped half way (on conflicts, or a rebase's `edit`);
   * Lore: a merge waiting to be committed. Null when nothing is in progress, and for Unity VCS.
   */
  operation: GitOperation | null
}

export type GitOperationKind = 'merge' | 'rebase' | 'cherry-pick' | 'revert'

export interface GitOperation {
  kind: GitOperationKind
  /** The branch the result lands on: merged into, or being rebased. Null when detached. */
  branch: string | null
  /** What comes in: the merged branch (or a short hash), a rebase's new base, the picked or reverted commit. */
  incoming: string | null
  /** The commit being applied now (rebase, cherry-pick, revert), short hash. */
  commit: string | null
  subject: string | null
  /** Rebase: which of its commits is being applied (from 1), and how many there are. */
  step: number | null
  steps: number | null
  /** The message the commit that finishes it gets (git's `MERGE_MSG` without comments; Lore: "Merge x into y"). */
  message: string | null
}

/** One side of a conflicted file (`git_conflict`). */
export interface GitConflictSide {
  /** The side has the file at all (it may have deleted it). */
  present: boolean
  /** Its text; null when absent, binary or too large. */
  text: string | null
}

/**
 * The sides of a conflicted file. `ours` is the current branch, or for a rebase the branch being rebased
 * onto (git's stage 2); `theirs` is what comes in, or the commit a rebase is applying (stage 3).
 * Lore: its `~base`, `~mine` and `~theirs` files beside the conflicted one.
 */
export interface GitConflict {
  base: GitConflictSide
  ours: GitConflictSide
  theirs: GitConflictSide
  /** A side isn't text: only taking one side whole works. */
  binary: boolean
  /** A side is larger than the editor opens. */
  tooLarge: boolean
}

/** Commit subjects on each side of the operation since the sides met, newest first (`git_conflict_history`). */
export interface GitConflictHistory {
  ours: string[]
  theirs: string[]
}

/* ---------- history graph (`git_graph`, `git_commit_show`, `git_commit_diff`) ----------
 * Read-only views of a repository's history for the commit graph (the "Git log" plugin uses them).
 * Git only: Unity VCS answers with an error a person can read.
 */

/** A ref pointing at a commit. `head` is a detached HEAD; the checked-out branch is a `branch` with `current`. */
export interface GitRef {
  /** Short name: "main", "origin/main", "v1.2.0", "HEAD". */
  name: string
  kind: 'branch' | 'remote' | 'tag' | 'head'
  /** The checked-out branch (or the detached HEAD). */
  current: boolean
}

/** One commit of the history graph. */
export interface GitGraphCommit {
  hash: string
  shortHash: string
  /** Parent hashes, first parent first; empty for a root commit. */
  parents: string[]
  subject: string
  author: string
  authorEmail: string
  /** Author date, unix ms. */
  time: number
  refs: GitRef[]
}

export interface GitGraph {
  /** Full hash of HEAD, null on an unborn branch. */
  head: string | null
  /** The checked-out branch, null when detached. */
  branch: string | null
  /** Newest first in `--date-order` (a parent never comes before its children). */
  commits: GitGraphCommit[]
  /** More commits follow: ask again with `skip` advanced by `commits.length`. */
  more: boolean
}

/** One file a commit changed, compared with its first parent (a root commit: with nothing). */
export interface GitCommitFile {
  /** Path relative to the repository root, forward slashes (the new path for a rename). */
  path: string
  /** The path before a rename or copy, else null. */
  oldPath: string | null
  /** 'A' | 'M' | 'D' | 'R' | 'C' | 'T' */
  status: string
  /** Null for binary files. */
  additions: number | null
  deletions: number | null
}

export interface GitCommitDetail {
  hash: string
  shortHash: string
  parents: string[]
  subject: string
  /** The message after the subject line, trimmed ("" when there is none). */
  body: string
  author: string
  authorEmail: string
  /** Author date, unix ms. */
  time: number
  committer: string
  /** Committer date, unix ms. */
  commitTime: number
  refs: GitRef[]
  files: GitCommitFile[]
}

/** How far a folder's branch is ahead of another (`git_ahead`). */
export interface GitAhead {
  /** The branch compared with. */
  base: string
  /** Commits on HEAD that `base` doesn't have. */
  ahead: number
}

export interface GitCommit {
  hash: string
  /** e.g. "a1b2c3d"; "cs:12" for a Unity VCS changeset. */
  shortHash: string
  subject: string
  author: string
  /** Unix ms */
  time: number
}

export interface GitBranches { current: string | null; local: string[] }

/**
 * One working tree of a repository (`git worktree list`): the main one the clone made, and the
 * linked ones that let chats work on their own branches side by side.
 */
export interface GitWorktree {
  /** Its folder, in the same form as the `path` asked about (an `env://` path for a remote project). */
  path: string
  /** Checked-out branch, null when detached. */
  branch: string | null
  /** Short hash of its HEAD, null when unborn. */
  head: string | null
  /** The repository's main working tree. */
  isMain: boolean
  /** The working tree the asked-about folder is in. */
  isCurrent: boolean
  locked: boolean
  /** Its folder is gone; git would drop it on `worktree prune`. */
  prunable: boolean
}

/**
 * A worktree `git_worktree_add` just made, with the env files (`.env`, `.env.*`, `*.env`) git does not track
 * that were copied into it from the folder it was made from: relative paths with `/`, names only.
 */
export interface GitWorktreeAdded extends GitWorktree, WorktreeEnvCopy {}

export interface WorktreeEnvCopy {
  envCopied: string[]
  /** Found, but not copied (unreadable, a link out of the project, could not be written). */
  envNotCopied: string[]
  /** The folder could not be looked through: nothing is known. */
  envUnread: boolean
}

/** One working tree `git_worktree_states` is asked about. */
export interface GitWorktreeAsk {
  /** Its folder, as `git_worktrees` gives it. */
  path: string
  /** The branch checked out there; null when detached. */
  branch: string | null
  /** The branch it was made from (Mango keeps it); null: the branch checked out in the main folder. */
  base: string | null
}

/** How one working tree stands. Unknown parts are null. */
export interface GitWorktreeState {
  /** The folder, as asked. */
  path: string
  /** Its folder is gone; pruning forgets it. */
  gone: boolean
  /** Files with uncommitted changes, untracked ones included. */
  changed: number | null
  /** Of those, files with unresolved conflicts. */
  conflicts: number
  /** The branch compared with; null for the main folder. */
  base: string | null
  /** Commits here that the base doesn't have. */
  ahead: number | null
  /** Commits on the base not here yet. */
  behind: number | null
  /**
   * Everything committed here is in the base: the base has every commit (a branch never committed to, only
   * made or brought up to date with its base, is new, not merged), or merging it would change nothing (a
   * squash or rebase merge; needs git 2.38).
   */
  merged: boolean
}

/** A local branch and how it stands against its upstream. */
export interface GitLocalBranch {
  name: string
  isCurrent: boolean
  /** e.g. "origin/main"; null when the branch tracks nothing. */
  upstream: string | null
  /** The upstream was deleted on the remote. */
  upstreamGone: boolean
  ahead: number
  behind: number
  /** Tip commit time, unix ms (0 on an unborn branch). */
  time: number
  subject: string
}

export interface GitRemoteBranch {
  /** e.g. "origin/feature/x" */
  name: string
  remote: string
  time: number
  subject: string
}

export interface GitBranchList {
  current: string | null
  local: GitLocalBranch[]
  remote: GitRemoteBranch[]
  remotes: string[]
}

/**
 * A Unity VCS lock (exclusive checkout) in the workspace's repository (`vcs_locks`).
 * Unity scenes, prefabs and binary assets can't be merged, so the server's lock rules
 * make a checkout lock them; nobody else can check them out until it is released.
 */
export interface VcsLock {
  /** Relative to the workspace root, forward slashes. */
  path: string
  /** Who holds it, as the server names them (often an email address). */
  owner: string
  /** The workspace it was taken from. */
  workspace: string
  /** The branch it was taken on. */
  branch: string
  /** `locked`: checked out now. `retained`: checked in on a task branch, held until it reaches the destination branch. */
  status: 'locked' | 'retained'
  /** When it was taken, unix ms; null when unknown. */
  time: number | null
  /** Held by the signed-in user (in any workspace). */
  mine: boolean
}

/** Unity VCS: what merging a branch into the workspace would do, read before anything changes. */
export interface MergePreview {
  /** The branch merged from (`/main/task`). */
  branch: string
  /** The branch the workspace is on, which the merge goes into. */
  into: string | null
  /** Items the merge changes, relative to the workspace root. Empty with no conflicts: nothing to merge. */
  files: string[]
  /** Items changed on both branches. Mango doesn't merge these; the Unity VCS app resolves them. */
  conflicts: string[]
  /** Why the merge can't run from Mango right now (pending changes, not up to date). */
  blocker: string | null
}

/** A Unity VCS shelve (`sh:12`): pending changes parked on the server (`vcs_shelves`). */
export interface VcsShelve {
  /** The number in `sh:12`. */
  id: number
  comment: string
  owner: string
  /** Unix ms. */
  time: number
  /** Branch of the changeset it was shelved from, when known. */
  branch: string | null
}

/* ---------- pull requests and issues (linked to chats, read through the GitHub CLI) ---------- */

export interface GhLabel {
  name: string
  /** Hex without `#`, as GitHub stores it. */
  color: string
}

export type GhState = 'open' | 'draft' | 'merged' | 'closed'

/** A Unity VCS code review's status (`cm codereview --status`). */
export type PlasticReviewStatus = 'underReview' | 'reviewed' | 'reworkRequired'

export interface PlasticReviewer {
  /** A user or group name (an email on Unity Cloud). */
  name: string
  status: PlasticReviewStatus
}

/** One Unity VCS code review as `cm find review` reports it. */
export interface PlasticReview {
  id: number
  guid: string | null
  title: string
  status: PlasticReviewStatus
  owner: string
  /** The single assignee of older reviews; newer ones have reviewers. */
  assignee: string | null
  reviewers: PlasticReviewer[]
  targetType: 'branch' | 'changeset'
  /** The branch (`/main/task-1`) or changeset (`cs:12`); empty when `cm` named it only by id. */
  target: string
  /** Unix ms; 0 when unknown. */
  created: number
  /** Last activity, Unix ms, when the client reports it. */
  modified: number | null
  comments: number | null
  /** Change requests not applied plus questions not answered, when the client reports it. */
  unresolved: number | null
}

/** Code reviews of a Unity VCS workspace (`plastic_reviews`). */
export interface PlasticReviews {
  repository: string | null
  /** The branch the workspace is on; null when pinned to a changeset or label. */
  branch: string | null
  /** Reviews of that branch, newest first, whatever their status (at most 20). */
  branchReviews: PlasticReview[]
  /** The repository's reviews under review or waiting for rework, newest first, without the branch's own (at most 50). */
  open: PlasticReview[]
  /** More open reviews exist than `open` holds. */
  more: boolean
}

/**
 * The forge a repository lives on. The `gh_*` commands serve both: for a project on GitHub they run `gh`,
 * for one on a GitLab server (gitlab.com or a self-managed one) `glab`. GitLab merge requests come back as
 * `kind: 'pr'` and pipelines as runs; on GitLab `owner` is the whole namespace (`group/subgroup`).
 */
export type ForgeProvider = 'github' | 'gitlab'

/** One open pull request or issue as `gh_open_items` lists it. */
export interface GhListItem {
  kind: 'pr' | 'issue'
  url: string
  number: number
  title: string
  state: 'open' | 'draft'
  /** A pull request's branch. */
  headRef: string | null
  author: string | null
  updatedAt: string
}

/** The GitHub repository a project's git remotes name (`gh_repo_link`): `https://{host}/{owner}/{repo}`. */
export interface GhRepoLink {
  provider: ForgeProvider
  host: string
  owner: string
  repo: string
}

/** An issue Mango made (`gh_issue_create`). */
export interface GhIssueRef { number: number; url: string }

/** A comment on an issue; `association` is GitHub's `authorAssociation` (`OWNER`, `MEMBER`, `COLLABORATOR`, `NONE`, …). */
export interface GhIssueComment { author: string; association: string; body: string; createdAt: string }

/** An issue with its newest comments (`gh_issue_read`). */
export interface GhIssueThread { number: number; url: string; title: string; body: string; state: 'open' | 'closed'; comments: GhIssueComment[] }

/** The open pull requests and issues of a project's GitHub repository (`gh_open_items`). */
export interface GhOpenItems {
  provider: ForgeProvider
  host: string
  owner: string
  repo: string
  /** Pull requests and issues together, most recently updated first. */
  items: GhListItem[]
}

/** One pull request or issue as `gh_item` reads it. */
export interface GhItem {
  provider: ForgeProvider
  kind: 'pr' | 'issue'
  url: string
  host: string
  owner: string
  repo: string
  number: number
  title: string
  state: GhState
  /** Closed issues: "completed", "not_planned" or "duplicate". */
  stateReason: string | null
  author: { login: string; avatarUrl: string | null } | null
  /** ISO timestamps. */
  createdAt: string
  updatedAt: string
  /** The description as GitHub renders it. Untrusted: sanitise before showing (`utils/safeHtml.ts`). */
  bodyHtml: string
  labels: GhLabel[]
  comments: number
  /* Pull requests only; null for issues. */
  headRef: string | null
  baseRef: string | null
  additions: number | null
  deletions: number | null
  changedFiles: number | null
  reviewDecision: 'approved' | 'changes_requested' | 'review_required' | null
  /** The latest commit's checks. */
  checks: 'success' | 'failure' | 'pending' | null
  /** Each check on the latest commit; empty for issues. */
  checkRuns: GhCheck[]
  /** The commit the branch points at; `gh_merge` only goes through while it still does. */
  headSha: string | null
  /** "unknown" while GitHub is still working it out. */
  mergeable: 'mergeable' | 'conflicting' | 'unknown' | null
  /** GitHub's `mergeStateStatus`, lower case. */
  mergeState: GhMergeState | null
  /** The merge methods the repository allows. */
  mergeMethods: GhMergeMethod[]
  defaultMergeMethod: GhMergeMethod | null
  /** The account gh is signed in with may merge (write access or more). */
  canMerge: boolean
  /**
   * The forge removes the head branch when this pull request merges: GitHub's repository setting
   * "Automatically delete head branches" (`deleteBranchOnMerge`) or GitLab's "Remove source branch
   * after merge" (`shouldRemoveSourceBranch`). False for issues and when the forge did not say.
   */
  deleteBranchOnMerge: boolean
}

export type GhMergeMethod = 'merge' | 'squash' | 'rebase'
export type GhMergeState = 'clean' | 'blocked' | 'behind' | 'dirty' | 'unstable' | 'has_hooks' | 'draft' | 'unknown'

/** One check on a pull request's latest commit: a GitHub Actions job, another app's check run, or a commit status. */
export interface GhCheck {
  name: string
  /** The workflow a GitHub Actions job belongs to. */
  workflow: string | null
  state: 'success' | 'failure' | 'pending' | 'cancelled' | 'skipped' | 'neutral'
  /** Its log or details page. */
  url: string | null
  /** A commit status's one-line description. */
  description: string | null
  /** Branch protection requires it before merging. */
  required: boolean
}

/** A job's or step's state: like a check's, plus "queued" for one that has not started. */
export type GhRunState = GhCheck['state'] | 'queued'

/** One step of a GitHub Actions job, with its share of the log. */
export interface GhJobStep {
  number: number
  name: string
  state: GhRunState
  /** ISO timestamps. */
  startedAt: string | null
  completedAt: string | null
  /** Its log lines without timestamps: untrusted text with ANSI colour codes and `##[group]`-style markers. */
  lines: string[]
  /** Earlier lines left out of a very long step. */
  omitted: number
}

/** A GitHub Actions job as `gh_job` reads it. */
export interface GhJob {
  provider: ForgeProvider
  id: number
  name: string
  workflow: string | null
  /** The job's page on GitHub. */
  url: string
  state: GhRunState
  startedAt: string | null
  completedAt: string | null
  steps: GhJobStep[]
  /** The log was read; GitHub has it only once the job finished. */
  logReady: boolean
  /** Why a finished job's log could not be read. */
  logError: string | null
  /** The log was too long and its end is missing. */
  logTruncated: boolean
}

/* ---------- releases (the Releases tool window) ---------- */

/** A file attached to a release. */
export interface GhAsset {
  name: string
  size: number
  downloads: number
  /** Where it downloads from (https). */
  url: string
  /** "uploaded", or "starter" while its upload is under way. */
  state: string
}

/** One GitHub release as `gh_releases` lists it. */
export interface GhRelease {
  id: number
  tag: string
  /** Its title; the tag when it has none. */
  name: string
  draft: boolean
  prerelease: boolean
  url: string
  author: { login: string; avatarUrl: string | null } | null
  /** ISO timestamps; a draft has no `publishedAt`. */
  createdAt: string
  publishedAt: string | null
  /** The branch or commit the tag was made from. */
  target: string
  /** The notes as GitHub renders them. Untrusted: goes through `safeHtml` before `v-html`. */
  bodyHtml: string
  assets: GhAsset[]
}

/** One GitHub Actions workflow run. */
export interface GhRun {
  id: number
  workflowId: number
  /** The workflow's name. */
  workflow: string
  /** The head commit's subject for a push. */
  title: string
  /** "push", "release", "workflow_dispatch", … */
  event: string
  /** The branch, or for a tag push the tag. */
  headBranch: string | null
  headSha: string
  state: GhRunState
  url: string
  number: number
  attempt: number
  createdAt: string
  startedAt: string | null
  /** For a finished run, about when it finished. */
  updatedAt: string
}

/** One job of a run; `url` is what `gh_job` reads its log from. */
export interface GhRunJob {
  id: number
  name: string
  state: GhRunState
  url: string
  startedAt: string | null
  completedAt: string | null
}

export interface GhRunDetail {
  run: GhRun
  jobs: GhRunJob[]
}

/** A repository's releases, newest first, and its recent workflow runs (`gh_releases`). */
export interface GhReleases {
  provider: ForgeProvider
  host: string
  owner: string
  repo: string
  releases: GhRelease[]
  runs: GhRun[]
}

export type GhRunAction = 'rerun-failed' | 'rerun' | 'cancel'

/** A repository's recent workflow runs (GitLab: pipelines), newest first (`gh_runs`, the Actions tool window). */
export interface GhRunList {
  provider: ForgeProvider
  host: string
  owner: string
  repo: string
  runs: GhRun[]
}

/* ---------- project files (the Files view and the editor) ----------
 * Paths are relative to the project folder, with forward slashes; the backend
 * refuses anything that leads outside it.
 */

export interface FsEntry {
  name: string
  /** Relative to the project, e.g. "app/stores/files.ts". */
  path: string
  isDir: boolean
  /** Matched by the repository's ignore rules (git only). */
  ignored: boolean
}

export interface FsListing {
  /** Folders first, then by name. `.git` is left out. */
  entries: FsEntry[]
  /** The folder holds more than 5000 entries; the rest are left out. */
  truncated: boolean
  /**
   * Asked for with `ahead`: whole listings of some subfolders, read in the same call so opening
   * one needs no round trip. Up to 24 folders and 2000 entries between them; folders git ignores,
   * `node_modules` and any that would not fit whole are left out.
   */
  ahead?: FsAhead[]
}

export interface FsDeleted {
  deleted: boolean
  reason: string | null
}

/** A subfolder's listing read ahead with its parent; never cut short. */
export interface FsAhead {
  dir: string
  entries: FsEntry[]
}

/* ---------- the browser: native webviews laid over browser tabs (src-tauri/src/browser.rs) ---------- */

/** Where a browser's webview sits, in CSS pixels of the main window (getBoundingClientRect). */
export interface BrowserBounds {
  x: number
  y: number
  width: number
  height: number
}

/** A browser's page as it changes (`browser://state`). */
export interface BrowserState {
  /** The id the browser was opened with. */
  id: string
  url: string
  title: string
  loading: boolean
}

/**
 * An agent's first browser call in a chat with no browser yet (`browser://agent-open`): open a browser
 * tab with this id for that chat (its root chat) and call `browser_open` with it. The tool call waits
 * up to 15 seconds for it.
 */
export interface BrowserAgentOpen {
  id: string
  threadId: string
  url: string
}

/** The browser tools Mango hands an agent run (an MCP server over HTTP on 127.0.0.1). */
export interface BrowserMcp {
  /** Streamable-HTTP MCP endpoint; the secret token in its path ties it to the chat. */
  url: string
  /** Name to register the server under: tools are `mcp__<name>__<tool>` in Claude Code. */
  name: string
  /** Tools that only read the page (snapshot, screenshot, console logs), safe to allow without asking. */
  readOnlyTools: string[]
}

/** `mango-agents`: the MCP server through which a chat's agent asks other agents (`src-tauri/src/agents_mcp.rs`). */
export interface AgentsMcp {
  /** Streamable-HTTP MCP endpoint on 127.0.0.1; the secret token in its path ties it to the chat. */
  url: string
  name: string
  /** Tools that change nothing and spend nothing (list_agents, wait_agent). */
  readOnlyTools: string[]
  /** The tool-call timeout to set for the server where the CLI lets Mango (seconds). */
  timeoutSec: number
}

/** A tool call of `mango-agents` for the window that holds the chat (`agents://call`). */
export interface AgentCallRequest {
  callId: string
  /** The calling chat. */
  threadId: string
  /** 'list': say which agents can be called; 'ask': run `prompt` in a new called chat. */
  op: 'list' | 'ask' | 'orchestrator_create' | 'orchestrator_status'
  agent: string | null
  model: string | null
  prompt: string | null
  title: string | null
}

/** A window's word on a call it took: taken, still working (also a heartbeat), or how it ended. */
export type AgentCallState = 'started' | 'working' | 'done' | 'error' | 'stopped'

/** A plugin's tools as an MCP server gives them to agents (`mango.agents.registerTools`, `src-tauri/src/plugin_tools.rs`). `input`: a JSON schema. */
export interface PluginToolServer {
  name: string
  title: string
  instructions: string
  tools: { name: string; description: string; input: Record<string, unknown>; readOnly: boolean }[]
}

/** Where a run reaches a plugin's tools; as `AgentsMcp`. */
export type PluginToolsMcp = AgentsMcp

/** A call of a plugin's tool for the window that holds the chat (`plugin-tools://call`). */
export interface PluginToolCall {
  callId: string
  threadId: string
  /** `PluginToolServer.name` and the name of one of its tools. */
  server: string
  tool: string
  args: Record<string, unknown>
  /** How long the agent waits for the answer. */
  waitMs: number
}

export type PluginToolContent = { type: 'text'; text: string } | { type: 'image'; data: string }

/** A name and value of an MCP server: an environment variable of its command, or an HTTP header. Values are secrets. */
export interface McpPair {
  name: string
  value: string
}

/**
 * An MCP server the user added for agent chats (`mcp_servers`, kept in `mcp-servers.json` in the app
 * data folder, readable by its owner only). Global (`project` null: every project on this computer)
 * or one project's own. Only the transport's own fields are kept.
 */
export interface McpServerConfig {
  /** Assigned by the backend on first save. */
  id: string
  /** Tools are called `mcp__<name>__<tool>`; letters, digits, - and _ (see `mcpNameProblem`). */
  name: string
  /** Null: all projects on this computer. Otherwise the project's path (`env://…` for a remote one). */
  project: string | null
  enabled: boolean
  /** Which agents get it. */
  agents: Array<'claude' | 'codex' | 'opencode'>
  /** `stdio`: a command the agent's CLI starts. `http`: a streamable HTTP endpoint. */
  transport: 'stdio' | 'http'
  command: string
  args: string[]
  env: McpPair[]
  url: string
  headers: McpPair[]
}

/** A picture an agent's reply points at (`chat_image`). */
export interface ChatImage {
  /** The whole file, base64. */
  data: string
  /** Read from the file's bytes, not its name. */
  mime: string
  size: number
  modifiedMs: number
}

export interface FileBytes {
  /** The whole file, base64. */
  data: string
  size: number
  modifiedMs: number
}

export interface FileContent {
  /** The file as text; null when it is binary or too large to open. */
  text: string | null
  binary: boolean
  /** Over 5 MB: not opened. */
  tooLarge: boolean
  size: number
  /** The file starts with a UTF-8 byte order mark (not part of `text`; written back on save). */
  bom: boolean
  /** ms since the epoch: hand it back on save so a change on disk is noticed. */
  modifiedMs: number
  /** SHA-256 of the file's bytes, when read whole: hand it back on save too (times can be as coarse as two seconds). */
  hash?: string
}

export interface WriteResult {
  /** False when the file changed on disk since `expectedHash` or `expectedModifiedMs`; nothing was written. */
  saved: boolean
  modifiedMs: number
  /** SHA-256 of what was saved. */
  hash?: string
}

/** An env file at a project's root (Project settings > Environment variables). */
export interface EnvFile {
  /** File name at the project root, e.g. ".env", ".env.vault", "prod.env". */
  name: string
  size: number
  modifiedMs: number
  /** Whether git ignores it (`git check-ignore`); null when the folder is not a git repository or git is unavailable. */
  ignored: boolean | null
}

/** A shell the terminal can run, found on this machine. */
export interface TerminalProfile {
  /** Stable id, e.g. "zsh", "git-bash", "wsl:Ubuntu". */
  id: string
  /** Display name, e.g. "Zsh", "PowerShell 7", "WSL · Ubuntu". */
  name: string
  /** Program to start, with its arguments. */
  path: string
  args: string[]
  /** What a new terminal uses when the user has not chosen a shell. */
  isDefault: boolean
}

export interface AgentLineEvent { id: string; line: string }
export interface AgentExitEvent { id: string; code: number | null }
/**
 * A run in a remote environment lost its connection (`lost`: it goes on there, and Mango keeps
 * attaching again) or has it back (`back`). Never sent for runs on this computer.
 */
export interface AgentConnectionEvent { id: string; state: 'lost' | 'back'; hostId: string; instance: string }

export interface PtyDataEvent { id: string; data: string }
export interface PtyExitEvent { id: string; code: number | null }

/* ---------- run configurations ---------- */

/** A file that says how a project (or one of its sub-projects) runs, as `run_manifests` found it. */
export interface RunManifest {
  /** Relative to the project folder, '/'-separated: 'package.json', 'frontend/package.json', 'cmd/api/main.go'. */
  path: string
  /** Its text, or null when only its presence counts (lockfiles, 'src/main.rs', 'main.go') or it is too large to read. */
  content: string | null
}

/** One of a run configuration's environment variables. */
export interface RunEnvVar {
  name: string
  value: string
}

/** A run that started (`run_start`). */
export interface RunStarted {
  /** Its terminal's pty id. */
  id: string
  /** The port it was given: the one asked for, or the next free one when something else held that (null: none asked for). */
  port: number | null
}

/** A port of a remote project's environment, reachable on this computer's loopback (`run_forward`). */
export interface RunForward {
  /** The env:// project it belongs to. */
  project: string
  /** The port inside the environment. */
  port: number
  /** The port on 127.0.0.1 here: the same number when it was free. */
  local: number
}

/** A newer release found on GitHub (`update_check`). */
export interface UpdateInfo {
  version: string
  currentVersion: string
  /** Release notes (markdown), when the release has any. */
  notes: string | null
  /** Publish date, ms since the epoch. */
  dateMs: number | null
}
export interface UpdateProgress { downloaded: number; total: number | null }

/** A speech model for voice input (`voice_models`): NVIDIA's Parakeet, the others are Whisper's. Multilingual; runs on this computer. */
export type VoiceModelId = 'parakeet' | 'tiny' | 'base' | 'small'
export interface VoiceModel {
  id: VoiceModelId
  name: string
  /** Bytes to download. */
  sizeBytes: number
  downloaded: boolean
  downloading: boolean
}
export interface VoiceProgress { model: VoiceModelId; downloaded: number; total: number }
export interface Transcript {
  text: string
  /** Language code Whisper used, e.g. "en"; detected unless one was asked for. Null from Parakeet, which doesn't say. */
  language: string | null
  /** Seconds of audio. */
  duration: number
}

/* ---------- remote environments ----------
 * Incus instances (containers and VMs) on a "master" server Mango reaches over SSH.
 * Mango runs nothing of its own there: each action is one `ssh … incus …` call that uses
 * the user's own SSH keys. Instances are addressed as { hostId, instance }.
 */

/** Tailscale for a server's instances: they join the tailnet with these tags. */
export interface EnvTailscale {
  /** e.g. ['tag:mango']; the tailnet's ACLs decide what the tags may reach. */
  tags: string[]
  /** A file on the master holding a Tailscale auth key. Null: interactive sign-in (the installer prints a link). */
  authKeyFile: string | null
}

/** A master server. `id` is '' when adding one with `env_host_save`. */
export interface EnvHost {
  id: string
  name: string
  /** `user@host`, or an alias from ~/.ssh/config */
  ssh: string
  port: number | null
  /** A private key on this computer; null uses the SSH defaults. */
  identityFile: string | null
  /** The Incus remote on the master that holds the instances (`incus remote list`); null is its default. */
  incusRemote: string | null
  tailscale: EnvTailscale | null
  /** The address other people reach this server at, for share links over a public port; null uses the SSH host name. */
  publicAddress?: string | null
  /** Set for one taken from Mango Cloud: the file with the host keys the server knows it by. The backend's alone to set. */
  knownHosts?: string | null
  /**
   * Set for an environment joined from a share link (`env_join`): SSH goes straight into that one environment
   * as its agent user. There is no master and no Incus: it has exactly one instance, `direct.instance`, which can't
   * be started, stopped, created or deleted from here.
   */
  direct?: EnvDirect | null
  /**
   * Set for a single machine without Incus (`env_machine_add`): the machine itself is its one environment,
   * `machine.instance`. `ssh`, `port` and `identityFile` are the user's own account there, used to set it up
   * (`env_machine_setup`); everything else signs in as its agent user with a key Mango made for it.
   */
  machine?: EnvMachine | null
  /** Who is in it. Only from Mango Cloud's dashboard, where someone else may own it: then they alone change it. */
  access?: EnvAccess | null
}

/** A single machine (see `EnvHost.machine`). */
export interface EnvMachine {
  /** Its name as an environment (in env:// paths), fixed when it was added. */
  instance: string
  /** Mango's private key for it, in the app data folder. */
  keyFile: string
  /** That key's public half, as the agent user's authorized_keys has it. */
  publicKey: string
  /** The user's own account there signs in with a password, typed into ssh in a terminal (setting up only). */
  password: boolean
  /** Its Lore server, as Mango last set it up there; null for none. */
  lore: LoreSetup | null
}

/** How to reach the user's own account on a machine. `password`: ssh asks for one in a terminal (no look then). */
export interface EnvMachineAccess { ssh: string; port: number | null; identityFile: string | null; password: boolean }

/** A machine to add (`env_machine_add`). */
export interface EnvMachineInput extends EnvMachineAccess { name: string }

/** What a machine has, from a look as the user's own account (`env_machine_look`, keys only). */
export interface EnvMachineLook {
  os: string | null
  arch: string
  /** root: signed in as root; nopass: sudo without a password; password: sudo will ask; none: no sudo. */
  sudo: 'root' | 'nopass' | 'password' | 'none'
  systemd: boolean
  /** apt-get is there: Mango's components install (Debian and Ubuntu). */
  apt: boolean
  /** It has Incus: it can be an Incus server with many environments instead. */
  incus: boolean
  docker: boolean
  /** Docker answered without a password. */
  dockerReady: boolean
  /** Epic's Lore server image runs here (x86_64). */
  dockerImage: boolean
  /** How Mango's Lore server already runs there. */
  lore: 'docker' | 'service' | null
  /** The agent user is there already. */
  agent: boolean
  addresses: EnvHostAddress[]
}

export interface EnvDirect {
  /** The environment's name, shown as the only instance. */
  instance: string
  /** Its pinned SSH host key (base64 `ssh-ed25519` blob). */
  hostKey: string
  /** Where it was shared from, as the link says, e.g. "forge/dev". */
  sharedFrom: string
  shareId: string
  /** When access ends (unix ms); null = no end. */
  expiresAt: number | null
}

/**
 * How a share link reaches the environment:
 * - `public`: a port on the server (an Incus proxy device) forwards to the environment's own SSH server, key-only.
 * - `tailscale`: the environment's tailnet address (the person joining must be able to reach it on the tailnet).
 */
export type EnvShareVia = 'public' | 'tailscale'

/** One person's access to an environment (a key in its agent user's authorized_keys). */
export interface EnvShare {
  id: string
  /** Who it is for, e.g. "Sam". */
  label: string
  via: EnvShareVia
  /** host:port the link connects to. */
  endpoint: string
  /** unix ms */
  createdAt: number
  /** unix ms; null = no end */
  expiresAt: number | null
}

/** A new share: the link exists only here, once (Mango keeps no copy of its key). */
export interface EnvShareLink {
  share: EnvShare
  /** `mango://join/…`, one line; also shown as a QR code. */
  url: string
  /** What the owner may still need to do, e.g. open the port in a firewall (with a ufw command when ufw is active). */
  note?: string | null
}

/** What a share link would add, before joining. */
export interface EnvJoinPreview {
  instance: string
  sharedFrom: string
  endpoint: string
  expiresAt: number | null
  /** An environment from this link (same share id) is already in the list. */
  alreadyJoined: boolean
}

/**
 * Incus on a server, as `env_probe` finds it:
 * - `ready`: installed, initialised, and usable by the SSH user
 * - `missing`: not installed (`env_server_setup` can install it when `canSetup`)
 * - `uninitialised`: installed but has no storage pool or network yet (`env_server_setup` initialises it)
 * - `no-access`: installed, but the SSH user may not use it (not in `incus-admin`; setup adds them)
 */
export type EnvIncusState = 'ready' | 'missing' | 'uninitialised' | 'no-access'

export interface EnvProbe {
  /** SSH worked and Incus is ready to use. */
  ok: boolean
  /** SSH worked (whatever the state of Incus). */
  reachable: boolean
  /** null when the server could not be reached. */
  incus: EnvIncusState | null
  incusVersion: string | null
  /** The server's OS, e.g. "Ubuntu 24.04.1 LTS". */
  os: string | null
  /** Mango can install, initialise or update Incus here (a supported distribution with systemd). */
  canSetup: boolean
  /** Why it can't, when `canSetup` is false and Incus isn't ready (e.g. "Fedora is not supported yet"). */
  setupNote: string | null
  /** Instance remotes the server's `incus` knows. */
  remotes: string[]
  error: string | null
}

export type EnvKind = 'container' | 'vm'
export type EnvInstanceStatus = 'running' | 'stopped' | 'starting' | 'stopping' | 'frozen' | 'error' | 'unknown'

export interface EnvInstance {
  name: string
  kind: EnvKind
  status: EnvInstanceStatus
  /** The image's description, e.g. "Ubuntu noble amd64 (20261101_07:42)". */
  image: string | null
  ipv4: string[]
  /** Address on the tailnet, once it has joined one. */
  tailscaleIp: string | null
  cpus: number | null
  /** e.g. "8GiB" */
  memory: string | null
  /** The root disk's size, e.g. "40GiB"; null is the storage pool's default (or unknown). */
  disk: string | null
  /** Unix ms */
  createdAt: number
}

export type EnvInstanceAction = 'start' | 'stop' | 'restart' | 'delete'

/** What an instance can have installed with one click (and updated the same way). */
export type EnvComponentId =
  | 'base' | 'claude' | 'codex' | 'opencode' | 'gh' | 'glab' | 'lore' | 'lore-server' | 'node' | 'java' | 'chromium' | 'desktop'
  | 'gpu-desktop' | 'unity' | 'docker' | 'tailscale'

export interface EnvComponent {
  id: EnvComponentId
  name: string
  description: string
  installed: boolean
  version: string | null
  /** Installed along with it when missing. */
  requires: EnvComponentId[]
  /** A version can be picked for it (`env_versions` lists them): Node.js and Java. */
  versioned: boolean
  /** For a component that is a service (the Lore server): whether it runs; null for the others. */
  running?: boolean | null
  /** Unity's installed Editor versions (`6000.0.23f1`), newest first; empty for the others. */
  editors?: string[]
  /**
   * The sign-ins of a tool that has its own (GitHub CLI, GitLab CLI, Tailscale): empty when it is signed in nowhere, null for
   * the others and while it is not installed. The agents' come from `env_agent_auth`.
   */
  signIns?: EnvSignIn[] | null
}

/** One sign-in of a tool inside an environment, as its own files or daemon say (never a token). */
export interface EnvSignIn {
  /** The GitHub or GitLab server; null for Tailscale. */
  host: string | null
  /** The user name there, or the tailnet address; null when it does not say. */
  account: string | null
}

/**
 * The Unity Editor to install along with Unity Hub (`env_install`'s `unity`), checked as the backend
 * does (`utils/unity.ts`). Modules are Unity Hub's ids from `UNITY_MODULES`.
 */
export interface EnvUnityEditor {
  /** `6000.0.23f1` */
  version: string
  /** `1c4764c07fb4` */
  changeset: string
  modules: string[]
}

/** Versions picked for components that take one, by component id; a missing one takes the default. */
export type EnvVersions = Partial<Record<EnvComponentId, string>>

/** One version a component can install (`env_versions`). */
export interface EnvVersion {
  /** What the install takes: `22.11.0`, or an SDKMAN identifier such as `21.0.5-tem`. */
  id: string
  /** The version as people read it. */
  version: string
  /** The release line (`Node.js 22`) or Java's vendor (`Temurin`). */
  group: string
  /** Node.js's LTS name (`LTS Jod`), or a Java build's flavour (`JavaFX`, `CRaC`, `Early access`). */
  note: string | null
  /** `2024-10-28`, when known. */
  date: string | null
  /** What the install takes when no version is picked. */
  default: boolean
}

export interface EnvCreateInput {
  hostId: string
  name: string
  /** e.g. 'images:ubuntu/24.04' (VMs use the '/cloud' variant automatically) */
  image: string
  kind: EnvKind
  cpus: number | null
  memoryGib: number | null
  diskGib: number | null
  components: EnvComponentId[]
  /** Versions picked for some of them. */
  versions?: EnvVersions
  /** Publish its Lore server outside the server once installed (needs 'lore-server' in `components`). */
  lorePublish?: EnvLorePublishInput | null
}

/** Where to publish a Lore server on the Incus host: one of its addresses (or 0.0.0.0 / :: for all) and a port (1024 and up). */
export interface EnvLorePublishInput { address: string; port: number }

/** An address of a server's Incus host something can be published at. */
export interface EnvHostAddress {
  address: string
  kind: 'tailscale' | 'private' | 'public'
  interface: string
}

/** `env_host_addresses`: what to offer, or why there is nothing (an Incus remote: type one). */
export interface EnvHostAddresses { addresses: EnvHostAddress[]; note: string | null }

/** A Lore server in an instance (`env_lore_server`), and where to reach it. */
export interface EnvLoreServer {
  /** The 'lore-server' component is installed. */
  installed: boolean
  version: string | null
  running: boolean
  /** For the other environments on the same server: `lore://<instance>.incus` (when its network has DNS). */
  insideUrl: string | null
  /** The same by the instance's IPv4 address. */
  insideIpUrl: string | null
  /** Where it is published outside the server (UDP and TCP), when it is. */
  published: EnvLorePublished | null
  /** A host firewall that may block the published port, with the commands that open it (empty: say what to accept). */
  firewall: { kind: 'ufw' | 'firewalld' | 'nftables'; commands: string[] } | null
  /** Addresses of the Incus host it can be published at. */
  addresses: EnvHostAddress[]
  /** Why it can't be published from here (a joined environment). */
  publishNote: string | null
  /** Its sign-in, once set up (on or off); null before. */
  auth: LoreSignInState | null
}

export interface EnvLorePublished {
  /** The listen address on the Incus host (`0.0.0.0` / `[::]`: all of them). */
  address: string
  port: number
  /** `lore://<host>[:port]`: what this computer and anyone outside uses. */
  url: string | null
  urlNote: string | null
  /** This computer could open a TCP connection to the port just now (a hint; UDP can't be checked that way). */
  reachable: boolean | null
  /** Both proxy devices (UDP and TCP) are there. */
  complete: boolean
  /** TCP ports 80 and 443 are published at the same address too (for the sign-in). */
  web: boolean
}

/** New limits for an instance (`env_resize`); null leaves that one as it is. A disk only grows. */
export interface EnvResizeInput {
  cpus: number | null
  memoryGib: number | null
  diskGib: number | null
}

/** A folder inside an environment, for picking where a project lives. */
export interface EnvDirEntry {
  name: string
  /** Absolute path inside the environment. */
  path: string
  /** Has a `.git` folder. */
  isGit: boolean
}

export interface EnvDirListing {
  /** The folder listed (absolute, normalised; `~` resolved to the agent's home). */
  dir: string
  /** Its parent; null at `/`. */
  parent: string | null
  /** Sub-folders only, sorted by name; hidden ones (`.x`) left out. */
  entries: EnvDirEntry[]
  /** More than the limit (500) existed. */
  truncated: boolean
}

/** The desktop of an instance, served by noVNC through a tunnel on this computer. */
export interface EnvDesktop { url: string }

/** Where a remote agent run happens. */
export interface EnvRemote { hostId: string; instance: string }

/** What `env_login` can sign in to inside an instance (each CLI's own flow). */
export type EnvLoginTool = 'claude' | 'codex' | 'opencode' | 'opencode-go' | 'gh' | 'glab' | 'lore' | 'tailscale'

/** One chat as saved in the chat history (`chats_save`): the chat itself is JSON. */
export interface ChatRow { id: string; projectPath: string; updatedAt: number; data: string }

/** A saved chat without its content: `size` is the bytes of its JSON. */
export interface ChatEntry { id: string; size: number }
/** What the chat history holds (`chats_index`): its chats, oldest first, and the layout's JSON (null before the first save). */
export interface ChatIndex { chats: ChatEntry[]; ui: string | null }

/** A chat saved inside an environment (`chats_remote_list`): its revision (when it was saved there, ms), null once deleted. */
export interface RemoteChatEntry { id: string; rev: number | null }

/**
 * What `chats_remote_put` / `runs_remote_put` did: saved, refused because the copy there changed since `base`, or because
 * it was deleted there; `busy` (runs only): the run's coordinator drives it in the environment, which no desktop writes over.
 */
export type RemotePut = 'ok' | 'stale' | 'gone' | 'busy'

/** Commands: name -> [args, result] */
/* ---------- Plugins (src-tauri/src/plugins.rs, app/plugin-host/) ---------- */

/** One field of a plugin's declarative settings (`settings` in `mango-plugin.json`), shown in Settings > Plugins. */
export interface PluginSettingField {
  key: string
  type: 'boolean' | 'string' | 'text' | 'number' | 'select'
  label: string
  description?: string
  default?: string | number | boolean
  /** For `select`. */
  options?: { value: string; label: string }[]
  placeholder?: string
  min?: number
  max?: number
}

/**
 * `mango-plugin.json` at the root of a plugin's folder. `main` is one bundled ES module (no relative
 * or bare imports: Vue and the rest come in through the API object `activate` receives).
 */
export interface PluginManifest {
  /** `[a-z0-9][a-z0-9._-]{0,63}`: unique among installed plugins; also its storage namespace. */
  id: string
  name: string
  version: string
  description?: string
  author?: string
  homepage?: string
  /** Entry module, relative to the plugin folder. Default `main.js`. */
  main?: string
  /** A stylesheet injected while the plugin is active, relative to the plugin folder. */
  styles?: string
  /** Oldest Mango version it works with (semver). Older apps refuse to activate it. */
  minAppVersion?: string
  settings?: PluginSettingField[]
  /** Free tags Browse filters by, when the plugin is listed from a saved plugin repository. */
  tags?: string[]
  /** A lucide icon name (kebab-case) shown in Browse, when listed from a saved plugin repository. */
  icon?: string
}

/**
 * Where a plugin came from. `git`: a repository (`https://…`, `ssh://…` or `git@host:path`), optionally a
 * branch/tag/commit and a folder inside it (a repository may hold several plugins). `local`: a folder on
 * this computer, used in place (for plugin authors: edit, then Reload).
 */
export type PluginSource =
  | { kind: 'git'; url: string; ref: string | null; subpath: string | null }
  | { kind: 'local'; path: string }

export interface InstalledPlugin {
  manifest: PluginManifest
  source: PluginSource
  /** Absolute folder the plugin runs from (a copy under the app data folder, or the local folder itself). */
  dir: string
  enabled: boolean
  /** Commit it was installed or last updated at (git sources only). */
  commit: string | null
  /** Unix ms. */
  installedAt: number
  updatedAt: number
}

/** A plugin found in a repository by `plugins_probe`. */
export interface PluginCandidate {
  /** Folder inside the repository ('' for the root), `/`-separated. */
  subpath: string
  manifest: PluginManifest
  /** Already installed with this id (installing again replaces it). */
  installed: boolean
}

export interface PluginProbe {
  /** Hand it back to `plugins_install`; the checkout waits in a staging folder until then (or until the next probe). */
  probeId: string
  url: string
  ref: string | null
  commit: string
  /** The plugin at the given subpath, or every plugin found in the repository when none was given. */
  candidates: PluginCandidate[]
}

export interface PluginUpdateInfo {
  id: string
  current: string | null
  latest: string | null
  /** Version in the latest manifest, when it could be read. */
  latestVersion: string | null
  hasUpdate: boolean
  /** Set when the check failed for this plugin (offline, repository gone…). */
  error: string | null
}

/** A plugin's saved document (`mango.data`, plugin_data.rs): a `PluginDoc` with its data as JSON text. */
export interface PluginDataRow {
  collection: string
  id: string
  rev: number
  seq: number
  createdAt: number
  updatedAt: number
  deleted: boolean
  /** JSON text; null once deleted. */
  data: string | null
}

export type PluginDataWriteOp =
  | { op: 'put'; collection: string; id: string; data: string; expectedRev?: number }
  | { op: 'delete'; collection: string; id: string; expectedRev?: number }

export interface PluginDataWritten {
  /** The document after each operation, in their order, without its data (the operation has it); empty when there are conflicts. */
  docs: PluginDataRow[]
  /** Documents not at their `expectedRev`, as they are now (`rev` 0: there is none). Then nothing was written. */
  conflicts: PluginDataRow[]
  seq: number
}

export interface PluginProgress {
  jobId: string
  /** A raw line of git's progress output. */
  line: string
}

/** A file of a plugin read as bytes (pictures and fonts for its UI). */
export interface PluginAsset {
  mime: string
  /** base64 */
  data: string
}

/**
 * One plugin in the official catalog (`plugins/catalog.json` in Mango's repository). Official plugins
 * live beside it (`plugins/<id>/`, source url = Mango's repository); community ones point at their own.
 */
export interface PluginCatalogEntry {
  id: string
  name: string
  description: string
  author: string
  /** Version in the catalog (the installed manifest is the truth once installed). */
  version: string
  /** Free tags the browse view filters by ("theme", "git", "chat", "productivity"…). */
  tags: string[]
  /** Maintained in Mango's repository. */
  official: boolean
  homepage?: string
  /** A lucide icon name (kebab-case, e.g. `sparkles`) shown in the list. */
  icon?: string
  /** Where to install it from (a `plugins_probe` source). */
  source: { url: string; ref: string | null; subpath: string | null }
  minAppVersion?: string
  /** Set on entries listed from a saved plugin repository (`PluginRepo.id`), absent in the official catalog. */
  repo?: string
}

export interface PluginCatalog {
  schema: 1
  plugins: PluginCatalogEntry[]
}

export interface PluginCatalogResult {
  catalog: PluginCatalog
  /** Unix ms of the copy returned. */
  fetchedAt: number
  /** Served from the cached copy because the network fetch failed (the reason). */
  stale: string | null
}

/**
 * A repository the user saved in Settings > Plugins > Browse: every plugin in it (each folder with a
 * `mango-plugin.json`, as `plugins_probe` finds them) is listed beside the official catalog.
 */
export interface PluginRepo {
  /** Stable id Mango gave it when saved. */
  id: string
  url: string
  ref: string | null
  /** Look only under this folder of the repository (null: the whole repository). */
  subpath: string | null
  /** Unix ms. */
  addedAt: number
}

/** One saved repository and what it holds at its last scan. */
export interface PluginRepoListing {
  repo: PluginRepo
  /** Its plugins as catalog entries (`official: false`, `repo` = this repo's id, `source.subpath` = the plugin's folder). */
  entries: PluginCatalogEntry[]
  /** The commit scanned, null when it was never scanned. */
  commit: string | null
  /** Unix ms of the scan these entries come from (0 when never scanned). */
  scannedAt: number
  /** The last scan failed (the reason); `entries` are then the last good scan's, if any. */
  error: string | null
}

/** A collection of the Asset Browser on this computer: a folder. */
export interface AssetFolder {
  id: string
  name: string
  dir: string
  /** Mango made it, in its own data folder. */
  managed: boolean
  /** The folder is not there now (another disk, moved away). */
  missing: boolean
}

export interface AssetFile {
  path: string
  dir: boolean
  size: number
  modifiedMs: number
  /** Null until `assets_look_put` said what it is, or when it changed since. */
  look: { info: Record<string, unknown>; thumb: boolean } | null
}


export interface Commands {
  /** Recent projects, most recent first. Missing folders are filtered out. */
  recent_projects: [Record<string, never>, ProjectInfo[]]
  /** Inspect a folder and record it as recently opened. */
  open_project: [{ path: string }, ProjectInfo]
  forget_project: [{ path: string }, void]
  /** mkdir parent/name, optionally `git init`, record as recent. Errors if it exists and is non-empty. */
  /** `lore`: create a Lore repository in the new folder instead (then `gitInit` is ignored). */
  create_project: [{ parent: string; name: string; gitInit: boolean; lore?: LoreNew | null }, ProjectInfo]
  /** An existing local folder (never `env://`) as Lore sees it, before `lore_init`. */
  lore_init_info: [{ path: string }, LoreInitInfo]
  /**
   * `lore repository create` in an existing local folder; its files stay and show as new. `ignore` is
   * written first as `.loreignore` (never over one). On failure the folder is left as it was.
   */
  lore_init: [{ path: string; lore: LoreNew; ignore: string | null }, void]
  /** `git clone --progress url parent/<name>`; streams `clone://progress` events. */
  git_clone: [{ url: string; parent: string; name: string | null; jobId: string }, ProjectInfo]
  /** Default folder for new projects (~/Projects, created lazily) */
  default_projects_dir: [Record<string, never>, string]
  detect_agents: [Record<string, never>, AgentInfo[]]
  /** Spawn the user's login shell in a PTY. Returns the pty id. Emits `pty://data` and `pty://exit`. */
  pty_spawn: [{ cwd: string | null; cols: number; rows: number; command?: string[] | null }, string]
  pty_write: [{ id: string; data: string }, void]
  pty_resize: [{ id: string; cols: number; rows: number }, void]
  pty_kill: [{ id: string }, void]
  /** Shells found on this machine (login shell, /etc/shells, PowerShell, Git Bash, WSL distributions, …). */
  terminal_profiles: [Record<string, never>, TerminalProfile[]]

  /**
   * Start an agent CLI (only the known binaries) with piped stdio. Returns a process id.
   * Emits `agent://stdout` / `agent://stderr` per line and `agent://exit` once.
   */
  /** `cwd` '' starts it in the home folder (for questions that need no project). */
  /**
   * A provider id starts Claude Code with the provider's endpoint, models and keychain key in its environment
   * (set last, over `env` and anything Mango inherited); providers run only on this computer, never `remote`.
   */
  agent_spawn:[{ agent: AgentId; args: string[]; cwd: string; env?: Record<string, string> | null; remote?: EnvRemote | null }, string]
  /** Raw write to the process's stdin (include the trailing newline yourself). */
  agent_write: [{ id: string; data: string }, void]
  agent_close_stdin: [{ id: string }, void]
  /** Kills the process and everything it started. Unknown ids succeed silently. */
  agent_kill: [{ id: string }, void]
  /**
   * The last lines of a Claude Code session's transcript on this computer, at most `maxBytes` of it (32 MB
   * at the very most); null when it has no transcript.
   */
  agent_transcript: [{ sessionId: string; maxBytes: number }, TranscriptTail | null]
  /**
   * The connection to `hostId` (every host when null) is back: remote runs attach again now
   * instead of after their wait, runs stopped while it was gone are stopped there, and the
   * browser tools' way back from the environment is made again.
   */
  agent_reconnect_now: [{ hostId: string | null }, void]

  /**
   * A remote project's turn that runs in its environment by itself (`agents/relay.ts`, `chatRunner/`). `id` names it
   * for `agent_write` and the `agent://…` events; `unavailable`: why this environment cannot (Node.js could not be put there).
   */
  chat_run_start: [{ remote: EnvRemote; runId: string; agent: AgentId; cwd: string }, { id: string | null; unavailable: string | null }]
  /** Take a run for this device (`force`: also from one that has it) and read its output from byte `out`. */
  chat_run_attach: [{ remote: EnvRemote; runId: string; device: string; out: number; force: boolean }, { state: 'mine' | 'held' | 'gone'; id: string | null }]
  /** The device that has the run; null when it is not there. */
  chat_run_holder: [{ remote: EnvRemote; runId: string }, string | null]
  /** Stop reading a run (the `id` of a start or an attach): it goes on. */
  chat_run_leave: [{ id: string }, void]
  /** End a run in its environment; rejects when it could not be reached. */
  chat_run_stop: [{ remote: EnvRemote; runId: string }, void]

  agent_auth_status: [{ agent: AgentId }, AuthStatus]

  /** Git and the agent CLIs: installed or not, and how Mango would install the missing ones here. */
  setup_check: [Record<string, never>, SetupTool[]]
  /**
   * Run the installer of one tool in a PTY (the backend picks the command). Returns the pty id;
   * output and the exit code arrive as `pty://data` / `pty://exit`, and `pty_write` / `pty_kill` work on it.
   */
  setup_install: [{ tool: SetupToolId | HostingToolId; cols: number; rows: number }, string]
  agent_logout: [{ agent: AgentId }, void]

  /** gh and glab: installed or not, and the hosts each is signed in to. Signed-in glab servers join `gitlab_hosts`. */
  hosting_status: [Record<string, never>, HostingCli[]]
  /**
   * Run `tool`'s own sign-in for `host` in a PTY (the backend builds the command). Returns the pty id;
   * output and the exit code arrive as `pty://data` / `pty://exit`.
   */
  hosting_login: [{ tool: HostingToolId; host: string; cols: number; rows: number }, string]
  /** Sign `tool` out of `host`; for gh, of `user` there (it can hold several accounts per host). */
  hosting_logout: [{ tool: HostingToolId; host: string; user: string | null }, void]
  /** Settings > Version control > Lore: the CLI on this computer. */
  lore_cli: [Record<string, never>, LoreCli]
  lore_servers: [Record<string, never>, LoreServer[]]
  /** Add or change a saved server (validated); answers the whole list. */
  lore_server_upsert: [{ server: LoreServerInput }, LoreServer[]]
  lore_server_remove: [{ id: string }, LoreServer[]]
  /** Is the CLI here, does the server answer (TCP, then UDP), and does it want a sign-in. Up to ~20 s. */
  lore_server_check: [{ url: string }, LoreServerCheck]
  /** `lore login <url>` in a terminal; answers the pty id. */
  lore_login: [{ url: string; cols: number; rows: number }, string]
  lore_logout: [{ url: string }, void]
  /** The self-managed GitLab servers the user listed (gitlab.com is always known and never in it). */
  gitlab_hosts: [Record<string, never>, string[]]
  /** Replace that list; every entry must be a server name. Returns it as stored (normalised). */
  gitlab_hosts_save: [{ hosts: string[] }, string[]]

  /** The language servers Mango knows, and which are installed on this computer. */
  lsp_servers: [{ roots?: string[] }, LspServer[]]
  /**
   * Which folder `project` is now, as an identity that changes when it is deleted and made again
   * (null: no such folder here). `allowed` is the identity the user allowed language servers for:
   * the backend starts one in `root` only while `project` still is that folder. Null also when `root`
   * is neither `project` nor, right now, a linked git worktree of it, or is one that such a yes does
   * not reach: `worktree` is the identity of the only folder it does.
   */
  lsp_folder: [{ root: string; project: string; allowed: string | null; worktree?: string | null }, string | null]
  /**
   * Start a server in a local project (remote projects are refused). The caller makes up `id` and
   * listens for it first. Only after the user allowed language servers for the project. `watch`:
   * also watch its folder for changes on disk (for servers that leave watching to their client).
   */
  lsp_start: [{ id: string; root: string; server: LspServerId; watch?: boolean }, LspStarted]
  /** Send one JSON-RPC message; the backend adds the framing. Messages arrive in the order they were sent. */
  lsp_send: [{ id: string; message: string }, void]
  lsp_stop: [{ id: string }, void]
  /** Run a server's installer in a PTY (the backend picks the command). Returns the pty id. */
  lsp_install: [{ server: LspServerId; cols: number; rows: number; roots?: string[] }, string]

  /** `path` is any folder inside the repository (normally the project path). */
  git_status: [{ path: string }, GitStatus]
  /** Unified diff of one file. Untracked files come back as an all-added diff. */
  git_diff: [{ path: string; file: string; staged: boolean }, string]
  /**
   * A file as of the last commit (Unity VCS: the loaded revision), for the editor's change markers. `file` is
   * relative to `path`. Null when there is nothing to compare with: new, untracked, binary, too large, no repository.
   */
  git_base: [{ path: string; file: string }, string | null]
  /** Empty `files` means everything. */
  git_stage: [{ path: string; files: string[] }, void]
  git_unstage: [{ path: string; files: string[] }, void]
  /** Throw away working-tree changes: restores tracked files, deletes untracked ones. */
  git_discard: [{ path: string; files: string[] }, void]
  /** Commits what is staged (Unity VCS: checks it in; no amend). Returns the new short hash, or "cs:12". */
  git_commit: [{ path: string; message: string; amend: boolean }, string]
  /**
   * These three return git's output for display. Push sets the upstream when there is none.
   * Unity VCS: pull is `cm update`; fetch and push are refused (checkins go straight to the server).
   */
  git_fetch: [{ path: string }, string]
  git_pull: [{ path: string }, string]
  git_push: [{ path: string }, string]
  git_log: [{ path: string; limit: number }, GitCommit[]]
  /**
   * A page of the history graph. `refs` null: every local branch, remote branch, tag and HEAD; else only
   * those refs (branch names, tags or commit hashes, each checked like any ref from the UI). `text`
   * keeps commits whose message contains it (case-insensitive, literal), `author` those whose author
   * name or email contains it, `paths` those touching one of these repository-relative paths (literal).
   * `limit` is clamped to 1..1000. Unity VCS: refused.
   */
  git_graph: [
    {
      path: string
      refs: string[] | null
      skip: number
      limit: number
      text?: string | null
      author?: string | null
      paths?: string[] | null
    },
    GitGraph,
  ]
  /** One commit with its full message and the files it changed against its first parent. `hash`: 4–64 hex digits. */
  git_commit_show: [{ path: string; hash: string }, GitCommitDetail]
  /** Unified diff of one file of a commit against its first parent (a root commit: against nothing). `file` as in `GitCommitFile.path`. */
  git_commit_diff: [{ path: string; hash: string; file: string }, string]
  /** Raw bytes of one file of a commit (a deleted file: its first parent's version), for the media viewer. Files over 25 MB are refused. */
  git_commit_bytes: [{ path: string; hash: string; file: string }, FileBytes]
  git_branches: [{ path: string }, GitBranches]
  git_checkout: [{ path: string; branch: string; create: boolean }, void]
  /** Check out one commit as a detached HEAD (`git switch --detach`); git refuses if uncommitted changes would be overwritten. `hash`: 4–64 hex digits. Unity VCS: refused. */
  git_checkout_commit: [{ path: string; hash: string }, void]
  /** `git init` in `path`. Does nothing when the folder is already inside a repository. */
  git_init: [{ path: string }, void]

  /** Local and remote branches, newest commit first. */
  git_branch_list: [{ path: string }, GitBranchList]
  /**
   * Create `name` at `from` (HEAD when null) and optionally switch to it.
   * Unity VCS: a name without a leading `/` becomes a child of `from` (or the current branch).
   */
  git_branch_create: [{ path: string; name: string; from: string | null; checkout: boolean }, void]
  /** Check out a remote branch as a local tracking branch. Returns the local branch name. */
  git_checkout_remote: [{ path: string; branch: string }, string]
  /**
   * Merge `branch` into the current branch. Returns git's output.
   * Unity VCS: merges into the workspace, leaving pending changes (picked for the checkin) that a checkin
   * finishes; refused when the workspace has pending changes, is not up to date, or the merge has conflicts.
   */
  git_merge: [{ path: string; branch: string }, string]
  /** Unity VCS only: what `git_merge` would change, and whether it can run. Fails for git. */
  git_merge_preview: [{ path: string; branch: string }, MergePreview]
  /** Rebase the current branch onto `onto`. Returns git's output. */
  git_rebase: [{ path: string; onto: string }, string]
  /**
   * Abort the operation in progress (`git merge|rebase|cherry-pick|revert --abort`; Lore: `branch merge abort`).
   * Destroys the resolutions made so far: the UI asks first. Returns a line to show.
   */
  git_operation_abort: [{ path: string }, string]
  /** Go on with a rebase, cherry-pick or revert once its conflicts are resolved (no editor opens). Lore: refused. */
  git_operation_continue: [{ path: string }, string]
  /** Rebase (or cherry-pick): leave out the commit being applied and go on. */
  git_operation_skip: [{ path: string }, string]
  /** The sides of a conflicted file, `file` relative to the repository root. */
  git_conflict: [{ path: string; file: string }, GitConflict]
  /**
   * Take one side of a conflicted file whole. Git: written to the working tree (a side that deleted the file
   * deletes it), still in conflict until marked resolved. Lore: resolved at once (`branch merge resolve mine|theirs`).
   */
  git_conflict_take: [{ path: string; file: string; side: 'ours' | 'theirs' }, void]
  /** Commit subjects on each side of the operation in progress, at most 30 each. Lore and Unity VCS: none. */
  git_conflict_history: [{ path: string }, GitConflictHistory]
  git_branch_rename: [{ path: string; from: string; to: string }, void]
  /**
   * Without `force`, an unmerged branch is refused with an error containing "not fully merged".
   * Unity VCS refuses branches with changesets or children; rebase and remote checkout are git only.
   * `withWorktree`: a branch checked out in a linked git worktree takes that worktree with it, once git
   * agrees to delete the branch; one with uncommitted changes is refused. Resolves to the removed
   * worktree's folder, null when there was none.
   */
  git_branch_delete: [{ path: string; branch: string; force: boolean; withWorktree: boolean }, string | null]
  /**
   * After a forge merge: switch to `base`, pull the latest changes and optionally delete the local
   * head branch. `headSha` is the commit the merged branch pointed at: a branch still at it may be
   * force-deleted, since squash and rebase merges never make it an ancestor of the base. Returns
   * the summary lines to show. Git only; fails for Unity VCS and Lore.
   */
  git_after_merge: [{ path: string; base: string; head: string | null; headSha: string | null; deleteBranch: boolean }, string]
  /** The repository's working trees, the main one first. Empty for Unity VCS or no repository. */
  git_worktrees: [{ path: string }, GitWorktree[]]
  /**
   * Add a linked worktree for `branch` in a folder the backend picks beside the repository
   * (`<parent>/<repo>.worktrees/<branch>`). `create`: a new branch from `from` (HEAD when null);
   * otherwise an existing local branch that no other worktree has checked out. Git copies the env files
   * it does not track into it and names them (never their contents); Unity VCS copies nothing.
   */
  git_worktree_add: [{ path: string; branch: string; from: string | null; create: boolean }, GitWorktreeAdded]
  /**
   * Remove the linked worktree at `worktree` (its folder; a locked one is unlocked first); the branch is
   * kept. Refuses the main one, and one with uncommitted or untracked changes unless `force`.
   */
  git_worktree_remove: [{ path: string; worktree: string; force: boolean; cleanupOnly?: boolean }, void]
  /**
   * How each of `worktrees` stands, in the order asked, read in one call (one round trip for a remote
   * project). A folder that is not a worktree of the repository at `path` comes back unknown. Git only:
   * Unity VCS and Lore answer with an empty list.
   */
  git_worktree_states: [{ path: string; worktrees: GitWorktreeAsk[] }, GitWorktreeState[]]
  /**
   * Commits on the branch at `path` that `base` doesn't have. Without `base`: compared with the branch
   * checked out in the repository's main working tree (what a linked worktree is merged into); fails when
   * that is detached. Git only.
   */
  git_ahead: [{ path: string; base: string | null }, GitAhead]
  /** Unity VCS: every lock in the workspace's repository. Empty for git. */
  vcs_locks: [{ path: string }, VcsLock[]]
  /**
   * Unity VCS: lock files (paths relative to the root) by checking them out; the server's lock rules decide
   * whether a checkout locks. Refuses files someone else holds. Returns a note naming the files that were
   * checked out but not locked; empty when all are locked. Git: an error.
   */
  vcs_lock: [{ path: string; files: string[] }, string]
  /** Unity VCS: release the user's own locks on files (the files stay as they are). Refuses other people's. */
  vcs_unlock: [{ path: string; files: string[] }, void]
  /**
   * Shelves, Unity VCS only (a git folder is refused: git has stash). `vcs_shelves` lists the
   * signed-in user's, newest first. `vcs_shelve` takes what the next checkin would (the staged
   * files, or every change when none are; private files can't be shelved and stay) and returns a
   * result line; with `undo` the workspace drops those changes afterwards. Apply brings one back as
   * pending changes and keeps it; delete removes it from the server for good.
   */
  vcs_shelves: [{ path: string }, VcsShelve[]]
  vcs_shelve: [{ path: string; comment: string; undo: boolean }, string]
  vcs_shelve_apply: [{ path: string; id: number }, string]
  vcs_shelve_delete: [{ path: string; id: number }, void]

  /** One folder of a project (`dir` "" for the top). */
  /**
   * A pull request or issue, by link, `owner/repo#12`, or number (`#12`: in the GitHub repository of
   * the project at `path`). Needs the GitHub CLI, signed in; the error says what to do when it is not.
   */
  gh_item: [{ path: string; reference: string }, GhItem]
  /**
   * The open pull requests and issues of the GitHub repository of the project at `path` (which may be a
   * remote project), most recently updated first, up to 30 of each: the list to pick one to link from.
   */
  gh_open_items: [{ path: string }, GhOpenItems]
  /**
   * The GitHub repository of a project (which may be a remote project), from its git remotes only
   * (no gh, no network): null when it is no git repository or no remote is on GitHub.
   */
  gh_repo_link: [{ path: string }, GhRepoLink | null]
  /**
   * The Orchestrator's issues (`utils/orchestrationTracker.ts`) in the GitHub repository of the project at `path` (a
   * remote project too: gh runs here, the repository is read from the remotes there). `repo`: the run's `owner/repo`;
   * the call refuses when the project's repository is another one now. Text goes to gh on stdin.
   */
  gh_issue_create: [{ path: string; repo: string | null; title: string; body: string; labels: string[] }, GhIssueRef]
  gh_issue_comment: [{ path: string; repo: string | null; number: number; body: string }, void]
  /** Closes the issue as completed, or as not planned with `notPlanned`. */
  gh_issue_close: [{ path: string; repo: string | null; number: number; notPlanned?: boolean }, void]
  /** Replaces the issue's body, and its title when one is given. */
  gh_issue_edit: [{ path: string; repo: string | null; number: number; body: string; title?: string }, void]
  /** The issue with its newest 100 comments and each author's association. Untrusted text. */
  gh_issue_read: [{ path: string; repo: string | null; number: number }, GhIssueThread]
  /** The newest issue whose body carries `marker` (`creationMarker`), or null when none of the newest 100 does. */
  gh_issue_find: [{ path: string; repo: string | null; marker: string }, GhIssueRef | null]
  /** Publish the current branch only if origin still points at this run's GitHub repository. */
  gh_run_workflow: [{ path: string; repo: string | null; action: import('../utils/orchestrationWorkflow').WorkflowAction }, unknown]
  gh_repo_push: [{ path: string; repo: string }, void]
  /**
   * Merge a pull request on GitHub, only while its branch still points at `headSha` (otherwise it
   * fails and says the branch moved). The local checkout is not touched.
   */
  gh_merge: [{ path: string; reference: string; method: GhMergeMethod; headSha: string }, void]
  /**
   * Open a pull request from the branch checked out at `path` (push it first) into `base`, titled from
   * its commits like `gh pr create --fill`, and read it back. When one is already open for the branch,
   * that one comes back. Works for remote projects.
   */
  gh_pr_create: [{ path: string; base: string }, GhItem]
  /**
   * A GitHub Actions job by its link (a check's `url`, `…/actions/runs/<run>/job/<job>`): its steps,
   * and once it finished, its log split into them. Other links are refused.
   */
  gh_job: [{ url: string; path?: string }, GhJob]
  /**
   * The GitHub releases of the project at `path` (which may be a remote project), newest first, up to
   * `count` (at most 100), with the repository's 50 most recent workflow runs.
   */
  gh_releases: [{ path: string; count: number }, GhReleases]
  /**
   * The recent workflow runs (GitLab: pipelines) of the project at `path`, newest first, up to `count`
   * (at most 100); only those of `branch` when it names one.
   */
  gh_runs: [{ path: string; branch: string | null; count: number }, GhRunList]
  /** The newest workflow run for a release's tag (its push, or its publishing), with its jobs; null when none ran. */
  gh_tag_run: [{ path: string; tag: string }, GhRunDetail | null]
  /** A workflow run by id, with its jobs. */
  gh_run: [{ path: string; id: number }, GhRunDetail]
  /** Re-run a run's failed jobs, the whole run, or cancel it. The error says when GitHub refuses. */
  gh_run_action: [{ path: string; id: number; action: GhRunAction }, void]
  /**
   * Unity VCS code reviews for the workspace holding `path`: its branch's, and the repository's open
   * ones. Fails for a git folder.
   */
  plastic_reviews: [{ path: string }, PlasticReviews]
  /**
   * Ask for a code review of the branch the workspace at `path` is on (`cm codereview`), optionally
   * naming reviewers (comma-separated users). Returns the new review's id.
   */
  plastic_review_create: [{ path: string; title: string; reviewers: string | null }, number]

  /** `ahead`: also return some subfolders' listings (`FsListing.ahead`), one round trip for two levels. */
  fs_list_dir: [{ root: string; dir: string; ahead?: boolean }, FsListing]
  /** `limit` (bytes) lowers the 5 MB limit, for reading a file ahead of opening it: a larger one comes back `tooLarge`. */
  fs_read_file: [{ root: string; file: string; limit?: number }, FileContent]
  /** Base64 PNG saved in a local Blender file, or null when unavailable. */
  fs_blend_thumbnail: [{ root: string; file: string }, string | null]
  /** A file's raw bytes, for the image and media viewer. Files over 25 MB are refused. */
  fs_read_bytes: [{ root: string; file: string }, FileBytes]
  /**
   * Overwrite an existing file (never creates one). With `expectedHash` (or, without one,
   * `expectedModifiedMs`), a file that changed on disk since it was read is left alone and `saved`
   * is false; null for both writes regardless.
   */
  fs_write_file: [{ root: string; file: string; text: string; bom: boolean; expectedModifiedMs: number | null; expectedHash?: string | null }, WriteResult]
  /** Create a new file (never overwrites: an existing file is an error). `file` is project-relative. Returns its modifiedMs. */
  fs_create_file: [{ root: string; file: string; text: string }, WriteResult]
  /** Delete one file in the project (never a folder; a symlink is removed itself, not its target). */
  fs_delete_file: [{ root: string; file: string }, void]
  /** Up to 64 project-relative approval paths. True means new, false existing, null unsafe or unknown. */
  fs_inside: [{ root: string; paths: string[] }, (boolean | null)[]]
  /*
   * The Files view's operations (src-tauri/src/file_ops.rs). Each acts on the entry named (a link,
   * not its target), never replaces anything, and refuses the project itself, .git and .plastic.
   */
  fs_create_dir: [{ root: string; dir: string }, void]
  /** Rename in place: `name` is a name, not a path. A change of case alone works. */
  fs_rename: [{ root: string; path: string; name: string }, void]
  /** Copy a file next to itself as `name`. */
  fs_duplicate: [{ root: string; file: string; name: string }, void]
  /**
   * Move to the trash, or delete for good with `permanent`. When the trash cannot take it, nothing is
   * deleted and `reason` says why; a remote project has no trash. `isDir` is what the user was asked
   * about (links followed): something else by that name now is refused.
   */
  fs_delete: [{ root: string; path: string; isDir: boolean; permanent: boolean }, FsDeleted]
  /** Show an entry in the system's file manager ("" is the project folder). Not for remote projects. */
  fs_reveal: [{ root: string; path: string }, void]
  /** Open a project file in the app the system has for its type; never a runnable one (`file_ops::RUNNABLE_EXTENSIONS`). Local projects only. */
  fs_open_external: [{ root: string; path: string }, void]
  /**
   * Env files at the project root: names that are `.env`, start with `.env.`, or end in `.env`, except
   * example/template files (`.env.example`, `.env.sample`, `.env.template`, `example.env`, `sample.env`,
   * `template.env`, any case); plus any `extra` names that exist as files there (templates included).
   * Sorted, `.env` first. Works for remote (env://) projects. `extra` must be plain file names (no
   * separators, not `.`/`..`).
   */
  env_files: [{ root: string; extra: string[] }, EnvFile[]]
  /**
   * Append `/<name>` on its own line to the project's root .gitignore (creating it; adds a leading newline
   * if the file doesn't end with one; no-op if that exact line is already there). `name` is a project-relative
   * path with `/` (a folder ends in `/`); glob characters in it are escaped (`\*`). `*.<ext>` (letters, digits,
   * `_`, `-`) is written as it is: that extension anywhere. A CRLF file gets CRLF.
   */
  env_gitignore_add: [{ root: string; name: string }, void]

  /** Stores pasted or browser-picked bytes (`data` is base64, at most 25 MB) as an attachment called `name`. */
  attachment_save: [{ name: string; data: string }, AttachmentInfo]
  /** Copies a picked or dropped file (absolute path) into the attachment store. */
  attachment_import: [{ path: string }, AttachmentInfo]
  /** A stored attachment's bytes as base64. Paths outside the store are refused. */
  attachment_read: [{ path: string }, string]
  /**
   * Puts a stored attachment into a remote environment (`~/.local/share/mango/attachments/<id>/<name>`
   * in the agent user's home, where the phone app puts its own), so the agent there can read it.
   * Answers its absolute path there.
   */
  attachment_put_remote: [EnvRemote & { path: string }, string]
  /**
   * A picture an agent's reply shows (`![alt](path)`): an absolute path anywhere on this computer,
   * or relative to `base`, the chat's project folder. For a remote project (`base` is `env://…`) the
   * path is inside its environment, read there as the agent user. Only real PNG, JPEG, GIF, WebP, AVIF or BMP
   * files are read (checked by their bytes, not their name), up to 25 MB.
   */
  chat_image: [{ path: string; base: string | null }, ChatImage]
  /** A system notification (text is cut to what systems show). Fails when the system refuses it. */
  notify: [{ title: string; body: string; sound: boolean }, void]
  /** Which chats are saved and how large each is, and the layout, from the chat history database. */
  chats_index: [Record<string, never>, ChatIndex]
  /** These chats' JSON (ones that are gone left out). Never the whole history at once: read in batches (`utils/chatLoad.ts`). */
  chats_read: [{ ids: string[] }, string[]]
  /** Save the chats that changed and delete the removed ones, in one transaction; `ui` only when it changed. */
  chats_save: [{ upsert: ChatRow[]; remove: string[]; ui: string | null }, void]
  /** Every saved Orchestrator run's JSON (`stores/orchestrator.ts`), from the chat history database. */
  orchestrations_load: [Record<string, never>, string[]]
  /** Save the runs that changed and delete the removed ones, in one transaction (rows as `ChatRow`, the run as JSON). */
  orchestrations_save: [{ upsert: ChatRow[]; remove: string[] }, void]
  /** The chats a remote project's environment keeps (`chats_remote.rs`), so every computer sees them. */
  chats_remote_list: [EnvRemote, RemoteChatEntry[]]
  /** These chats' JSON from the environment (missing ones left out). */
  chats_remote_fetch: [EnvRemote & { ids: string[] }, string[]]
  /** Save one chat in the environment as revision `rev`, unless the copy there changed since `base` or it was deleted there. */
  chats_remote_put: [EnvRemote & { id: string; base: number; rev: number; data: string }, RemotePut]
  /** Delete chats from the environment (other computers drop them too). */
  chats_remote_remove: [EnvRemote & { ids: string[] }, void]
  /**
   * A remote project's Orchestrator runs kept in its environment (`~/.local/share/mango/runs/`, `chats_remote.rs`), with the
   * chats' rules: the list (revisions, null once deleted), the saved envelopes, a save refused when the copy there moved on
   * since `base`, and deletes that leave a mark. What goes in and who may drive a run: `utils/remoteRuns.ts`. Unlike a chat,
   * a run whose coordinator is alive is not deleted: `runs_remote_remove` answers with those.
   */
  runs_remote_list: [EnvRemote, (RemoteChatEntry & { coordinatorGone?: boolean })[]]
  runs_remote_fetch: [EnvRemote & { ids: string[] }, string[]]
  runs_remote_put: [EnvRemote & { id: string; base: number; rev: number; data: string }, RemotePut]
  runs_remote_remove: [EnvRemote & { ids: string[] }, string[]]

  /*
   * The browser. Each browser is a native webview, its own label `browser-<id>` (`id`: letters,
   * digits, `-`, `_`, up to 64), laid over the main window at `bounds` and kept until `browser_close`,
   * hidden while its tab is not in a pane. Only http(s) pages and about:blank load in it (local files
   * are served read-only over a token-protected loopback server by `browser_local_file`); it
   * has no access to Mango's commands. Page changes arrive as `browser://state`.
   */
  /**
   * Create the webview over the calling window (or, for an id that exists, move it and load `url`). `projectPath` is the
   * tab's project: in a remote environment (`env://…`) local addresses such as `localhost:3000` are
   * the environment's own, reached through an SSH tunnel; `browser://state` reports them as typed.
   */
  browser_open: [{ id: string; url: string; bounds: BrowserBounds; visible: boolean; projectPath: string | null }, void]
  /** Move or resize it, show or hide it (hidden while an overlay covers it or its tab is not shown). */
  browser_bounds: [{ id: string; bounds: BrowserBounds; visible: boolean }, void]
  /** Load a page (routed like `browser_open`, by the project it was opened with). */
  browser_navigate: [{ id: string; url: string }, void]
  browser_go: [{ id: string; action: 'back' | 'forward' | 'reload' | 'stop' }, void]
  /** The webview's own developer tools. */
  browser_devtools: [{ id: string }, void]
  browser_close: [{ id: string }, void]
  /** Close the calling window's browser webviews (the frontend calls it when it starts: a reloaded UI leaves none behind). */
  browser_reset: [Record<string, never>, void]
  /** The page as a PNG, base64. Linux only for now; elsewhere it rejects with a message saying so. */
  browser_screenshot: [{ id: string }, string]
  /**
   * Serve a local file (HTML, picture, PDF, text or media) for this browser tab over a loopback HTTP server and return its URL.
   * `path` is relative to `projectPath` or an absolute local path outside it. The server stops
   * when the tab closes; remote projects (`env://…`) are refused.
   */
  browser_local_file: [{ id: string; projectPath: string; path: string }, string]
  /**
   * The browser tools for an agent run in `threadId` (the root chat) of the project at `projectPath`.
   * Starts the local MCP server on first use; the URL stays the same for the chat while Mango runs.
   * For a remote environment the URL is one that works inside it (a reverse SSH forward back to Mango).
   */
  browser_mcp: [{ threadId: string; projectPath: string }, BrowserMcp]
  /**
   * The `mango-agents` server for a run of `client` (the CLI) in the top-level chat `threadId` of the project at
   * `projectPath`. Starts it on first use; the URL stays the same for the chat while Mango runs. For a remote project
   * (`env://…`) the URL works inside its environment (a reverse SSH forward back to Mango, as `browser_mcp`'s).
   * How long a tool call is held open depends on `client`.
   */
  agents_mcp: [{ agents: boolean; orchestrator: boolean; threadId: string; client: CliAgentId; projectPath: string }, AgentsMcp]
  /**
   * Whether the environment of the remote project at `projectPath` (`env://…`) has the screenshot tool
   * (`mango-screen`, installed with a desktop), which a run there then gets. False for a project on this computer.
   */
  screen_tool: [{ projectPath: string }, boolean]
  /**
   * The answer to an `agents://call`: `started` once taken, `working` with what the other agent does now (at least
   * every 30 s, or the call counts as lost), then `done` with the reply, or `error` / `stopped` with the reason.
   * `label` names who was asked ("Codex (gpt-5.5)"). Rejects when the call is unknown or over.
   */
  agent_call_answer: [{ callId: string; state: AgentCallState; text?: string | null; activity?: string | null; label?: string | null }, void]

  /**
   * A plugin's tools for a run of `client` in the chat `threadId` of the project at `projectPath`, as `agents_mcp`. The same tools
   * again give the same URL while Mango runs, other ones a new one. Rejects when a name or a size will not do.
   */
  plugin_tools_mcp: [{ threadId: string; client: CliAgentId; projectPath: string; server: PluginToolServer }, PluginToolsMcp]
  /**
   * The answer to a `plugin-tools://call`: `started` by the window that takes it (rejects for a second one), `working` at least
   * every 30 s, then `done` with `content` or `error`. Rejects when the call is over: nobody waits for it any more.
   */
  plugin_tool_answer: [{ callId: string; state: 'started' | 'working' | 'done' | 'error'; content?: PluginToolContent[]; error?: string }, void]

  /** The Mango Cloud this computer is connected to, null for none. The token stays in the OS keychain and is never answered. */
  mango_cloud_account: [Record<string, never>, ServerAccount | null]
  /**
   * Starts signing this computer in to the server at `url` (https, or http on this computer): the page opens
   * `verificationUrl` in the browser, shows `userCode` to compare, and waits with `mango_cloud_wait`.
   */
  mango_cloud_connect: [{ url: string }, ServerAsked]
  /** Answers once the sign-in was allowed (the account is saved then), refused, ran out or was cancelled. */
  mango_cloud_wait: [Record<string, never>, 'connected' | 'denied' | 'expired' | 'cancelled']
  mango_cloud_cancel: [Record<string, never>, void]
  /**
   * Signs this computer out: what it took from the server leaves the list, its own stay. Works without the server too
   * (`told` false: it still lists this computer). `unreachable`: machines that still hold this computer's key.
   */
  mango_cloud_disconnect: [Record<string, never>, { told: boolean; unreachable: string[] }]
  /** Who this computer is there, its services, and the environments that changed after revision `since`. */
  mango_cloud_look: [{ since: number }, ServerLook]
  /** Keeps the sync's notes (`utils/serverEnvs.ts`); every window hears `mango-cloud://changed`. */
  mango_cloud_sync_save: [{ sync: ServerSync }, void]
  /** An address and access token for the Planner, made by the server for this person and computer. */
  mango_cloud_planner: [Record<string, never>, { url: string; token: string }]
  /**
   * The same for the Asset Browser's collections there (`/api/assets`). Every window gets the same token, as a new one ends the
   * one before: `refused` is the token the server did not take any more, null at first.
   */
  mango_cloud_assets: [{ refused: string | null }, { url: string; token: string }]
  /**
   * Downloads a file of an asset collection there straight to the disk: `to` is an absolute folder (made when missing), written beside its
   * place and renamed. `exists`: the name is taken and `replace` is false; nothing was written. Progress as `assets://progress`; `assets_cancel` ends it.
   * With `project` (a project's folder or worktree, also `env://…`) `to` is a folder in it, with `/`, and nothing leads out of it.
   */
  mango_cloud_asset_save: [{ jobId: string; entry: string; version: string; to: string; name: string; replace: boolean; project?: string }, 'saved' | 'exists']
  /**
   * Takes environment `id` from the server, which puts this computer's public key on the machine. `known`: the machine
   * was here already (same SSH host key, and none of `linked`): `host` is that entry, and nothing was added.
   */
  mango_cloud_take: [{ id: string; linked: string[] }, { host: EnvHost; known: boolean }]
  /** Takes entry `hostId` off this computer's list and nothing more. `signOff`: this computer's own key off the machine first. */
  mango_cloud_drop: [{ hostId: string; signOff: boolean }, void]
  /** Sends a change made on revision `base` (null removes the entry for everyone). `letIn`: first puts the server's key there, over host `letIn`. */
  mango_cloud_put: [{ id: string; base: number; data: SyncedEnvData | null; letIn?: string | null }, ServerPut]
  /** Who is let in to one's own environment `id` there, and who else is on the server. */
  mango_cloud_people: [{ id: string }, EnvGuests]
  /** Lets `person` in to it, or takes them out again, with their computers' keys. */
  mango_cloud_let_in: [{ id: string; person: string; allow: boolean }, EnvGuestsChange]
  /** Where each of the user's own servers and machines really goes (`ssh -G`; connects to nothing). */
  mango_cloud_destinations: [Record<string, never>, EnvDestination[]]

  /**
   * The Anthropic-compatible providers (DeepSeek, coding plans, a custom endpoint), each run as Claude Code
   * against its endpoint. Says whether a key is saved, never the key.
   */
  providers_list: [Record<string, never>, ProviderInfo[]]
  /**
   * Saves `provider`'s API key in the OS keychain (Windows Credential Manager, macOS Keychain, Secret Service).
   * The key goes no further than the keychain and the environment of the Claude Code runs it starts.
   */
  provider_key_save: [{ provider: ProviderId; key: string }, void]
  /** Takes `provider`'s key out of the keychain. Succeeds when there is none. */
  provider_key_clear: [{ provider: ProviderId }, void]
  /** Lets `provider` run in remote environments, or not (stored with its key marker in `providers.json`). */
  provider_remote_set: [{ provider: ProviderId; allowed: boolean }, void]
  /**
   * A coordinator inside a remote environment (`coordinator.rs`), driving one Orchestrator run there.
   * `coordinator_check`: what it needs there, in one round trip (Node 20+, the CLIs on the agent's login PATH, `gh`'s sign-in).
   * `coordinator_start`: uploads the script when its hash differs, starts it detached (run id `coord-<runId>`) in `dir`, and
   * writes the handoff (the named providers' environment and keys, read from the keychain here) to its standard input.
   * Refused while that run's coordinator is alive, and for a provider not allowed in remote environments.
   * `coordinator_control`: writes the control file; `stop` also ends its process tree when it has not ended within ~5 s.
   * `coordinator_alive`: its `.alive` file is younger than 90 s.
   * `coordinator_message`: the person's message to the team, into the run's inbox there (on stdin); the coordinator adds it
   * to the run, and with `steer` hands it to the lead's turn going now. `goal`: the text is the run's new goal.
   */
  coordinator_check: [EnvRemote & { dir: string }, CoordinatorCheck]
  coordinator_start: [EnvRemote & { dir: string; runId: string; providers: ProviderId[] }, void]
  coordinator_control: [EnvRemote & { runId: string; command: 'pause' | 'stop' }, void]
  coordinator_alive: [EnvRemote & { runId: string }, boolean]
  coordinator_message: [EnvRemote & { runId: string; message: { id: string; text: string; goal?: boolean; steer?: boolean; payload?: import('../utils/runInbox.ts').InboxPayload | import('../slices/contract.ts').ActionPayload } }, void]
  run_workspace: [{ path: string; request: import('../utils/workerWorktrees.ts').WorkspaceRequest }, import('../utils/workerWorktrees.ts').WorkspaceResult]
  /**
   * The disk of an Orchestrator run in slices (`src-tauri/src/slices.rs`): one operation of `DiskOps` (`slices/contract.ts`,
   * which says what each answers) for the project at `path`, done by a Node helper there. `id` names the call, for
   * `slice_op_cancel`, which ends the command it runs with everything that started. Rejects with a sentence for the person.
   * In a remote environment only `look`, `close` and `tidy`: its coordinator does the rest there itself.
   */
  slice_op: [{ path: string; id: string; request: import('../slices/contract.ts').OpRequest }, unknown]
  slice_op_cancel: [{ id: string }, void]
  plugin_question: [{ id: string; agent: string; model: string; prompt: string }, string]
  plugin_question_cancel: [{ id: string }, void]
  run_question: [{ agent: import('../utils/runWorkspace.ts').AskAgent; model: string; prompt: string; pictures: { mime: string; data: string }[] }, { text: string; usage: number }]
  /** The custom provider's endpoint and models, checked (https, or http on this computer only). Returns it as saved. */
  provider_custom_save: [{ custom: CustomProvider }, CustomProvider]
  /**
   * What the provider says about the account, asked with its key: DeepSeek's prepaid balance. Null for a
   * provider that has no such question, or when no key is saved.
   */
  provider_balance: [{ provider: ProviderId }, ProviderBalance | null]

  /** Every MCP server the user added, global and per project. */
  mcp_servers: [Record<string, never>, McpServerConfig[]]
  /**
   * Replaces the saved list after checking it (names, one per scope; transports; header and variable
   * names). Returns it as saved, new servers with their ids. Errors name the server, never a value.
   */
  mcp_servers_save: [{ servers: McpServerConfig[] }, McpServerConfig[]]

  /**
   * Open another window (see `utils/windows.ts`): on a project (`path`; none: the welcome screen) or on
   * a chat (`threadId`, with its project in `path`). `x`/`y` place its top-left corner on the screen
   * (logical pixels; omitted: centred), `width`/`height` default to the main window's. Returns its label
   * (`w-<n>`). It looks like the main window (same settings, macOS titlebar included).
   */
  window_open: [{ kind: 'project' | 'chat'; path?: string | null; threadId?: string | null; x?: number; y?: number; width?: number; height?: number }, string]
  /** Bring one of Mango's windows (`main`, `w-<n>`) to the front. */
  window_focus: [{ label: string }, void]
  /** The labels of Mango's open windows. */
  window_list: [Record<string, never>, string[]]
  /**
   * The label of another of Mango's windows under a point of the screen (logical pixels, as a
   * pointer event's `screenX`/`screenY`), or null: where a dragged chat was let go.
   */
  window_at: [{ x: number; y: number }, string | null]
  /** Whether no other Mango window is on screen (closing this one ends the app). */
  window_alone: [Record<string, never>, boolean]
  /**
   * The page heard `window://close`; unsaid within a few seconds, the backend decides without it (with
   * unsaved text, the user does). False: that close is no longer the page's to answer.
   */
  window_close_heard: [{ id: number }, boolean]
  /** Whether this window has unsaved text, said as it changes: what closing a silent page would lose. */
  window_unsaved: [{ unsaved: boolean }, void]
  /** The answer to `window://close`: the window may go (the main one hides while others are open), or stays and comes into view. */
  window_close_answer: [{ id: number; close: boolean }, void]

  /** Reads `latest.json` of the latest GitHub release. Null when Mango is up to date. */
  update_check: [Record<string, never>, UpdateInfo | null]
  /** Downloads and verifies the update from the last check, without installing it. Emits `update://progress`. */
  update_download: [Record<string, never>, void]
  /**
   * Installs what `update_download` fetched (an error when it has not; it never downloads by itself),
   * then restarts Mango (terminals and agent runs are stopped). Never resolves on success.
   */
  update_install: [Record<string, never>, void]

  /** Window-owned loopback stream. Read drains base64 mono s16le at 16 kHz. */
  desktop_audio_start: [Record<string, never>, string]
  desktop_audio_read: [{ id: string; stop: boolean }, string]
  /** The speech models on offer and which are downloaded. */
  voice_models: [Record<string, never>, VoiceModel[]]
  /** Fetch a model from Hugging Face (pinned commit, SHA-256 checked). Emits `voice://progress`; resolves when ready. */
  voice_download: [{ model: VoiceModelId }, void]
  /** Stops a download in progress; `voice_download` then rejects with "Download cancelled.". */
  voice_download_cancel: [{ model: VoiceModelId }, void]
  voice_delete: [{ model: VoiceModelId }, void]
  /** Warm the already-downloaded model during recording. */
  voice_prepare: [{ model: VoiceModelId }, void]
  voice_transcribe_cancel: [{ requestId: string }, void]
  /**
   * Speech to text, locally. `audio` is base64 of 16 kHz mono 16-bit little-endian PCM, at most 10 minutes.
   * `language` is a code such as "en"; null detects it. Parakeet always detects it, and rejects one it doesn't know.
   */
  voice_transcribe: [{ model: VoiceModelId; audio: string; language: string | null; requestId?: string }, Transcript]

  /* remote environments (see EnvHost) */
  env_hosts: [Record<string, never>, EnvHost[]]
  /** Add (id '') or update a server; returns it with its id. */
  env_host_save: [{ host: EnvHost }, EnvHost]
  /** Forget a server (its instances are untouched). */
  env_host_remove: [{ id: string }, void]
  /** Can Mango reach it over SSH, and what does its incus know? (A machine or a joined environment: does it let Mango in.) */
  env_probe: [{ hostId: string }, EnvProbe]
  /**
   * A look at a machine, never prompting: as the user's own account before adding or setting it up (`access`, keys
   * only), or as the agent user of a saved machine that is set up (`hostId`).
   */
  env_machine_look: [{ access?: EnvMachineAccess; hostId?: string }, EnvMachineLook]
  /** Add a single machine (Mango makes a key for it); nothing changes on the machine until it is set up. */
  env_machine_add: [{ input: EnvMachineInput }, EnvHost]
  /**
   * Set a machine up, in a terminal, as the user's own account (ssh and sudo may ask for passwords there): the base
   * system and Mango's key for the agent user, then `components`. Running it again updates them. Returns the pty id.
   */
  env_machine_setup: [{ hostId: string; components: EnvComponentId[]; versions?: EnvVersions; cols: number; rows: number }, string]
  /**
   * The machine's Lore server, in a terminal (as the agent user, or with `admin` as the user's own account for a
   * machine not set up yet): set it up as `lore` says, restart, remove (its data stays), a sign-in user, the
   * GitHub secret. Returns the pty id.
   */
  env_machine_lore: [{ hostId: string; lore: LoreSetup; action: LoreMachineAction; email?: string | null; admin?: boolean; cols: number; rows: number }, string]
  /** Remember the machine's Lore server setup after it ran (or null once it is removed). */
  env_machine_lore_save: [{ hostId: string; lore: LoreSetup | null }, EnvHost]
  /** Can Mango reach it right now (one fresh SSH connection running `true`)? For noticing a dropped connection is back. */
  env_ping: [{ hostId: string }, boolean]
  /**
   * Install Incus on the server (or update it when installed), initialise it when it has no storage
   * pool or network, and let the SSH user use it. Runs in a terminal (sudo may ask for a password); returns the pty id.
   */
  env_server_setup: [{ hostId: string; cols: number; rows: number }, string]
  env_instances: [{ hostId: string }, EnvInstance[]]
  /** 'delete' removes the instance and everything in it (the UI confirms first). */
  env_instance_action: [{ hostId: string; instance: string; action: EnvInstanceAction }, void]
  /** Launch an instance and install `components`, in a terminal; returns the pty id. */
  env_create: [{ input: EnvCreateInput; cols: number; rows: number }, string]
  /**
   * Rename an instance (Incus renames only stopped ones: a running one is stopped and started again).
   * Returns a note when the rename worked but something after it did not.
   */
  env_rename: [{ hostId: string; instance: string; newName: string }, string | null]
  /** Change an instance's CPUs, memory and root disk. Returns a note to show (e.g. a VM grows its disk on its next start). */
  env_resize: [{ hostId: string; instance: string; input: EnvResizeInput }, string | null]
  /** Which components are installed, with versions (runs a probe inside the instance). */
  env_components: [{ hostId: string; instance: string }, EnvComponent[]]
  /**
   * Install or update components (with what they require), in a terminal; returns the pty id. `versions` picks
   * versions for Node.js and Java; without one they install the default, or keep what is installed on an update.
   * `unity` is the Unity Editor (and modules) to install along with Unity Hub; without one, the Hub alone.
   */
  env_install: [{ hostId: string; instance: string; components: EnvComponentId[]; versions?: EnvVersions; unity?: EnvUnityEditor | null; cols: number; rows: number }, string]
  /** The versions a component can install, newest first (read from nodejs.org or SDKMAN, not from an environment). */
  env_versions: [{ component: EnvComponentId }, EnvVersion[]]
  /** The Lore server in an instance: running or not, its URLs inside and outside the server, where it can be published. */
  env_lore_server: [{ hostId: string; instance: string }, EnvLoreServer]
  /** Publish it outside the server (Incus proxy devices, UDP and TCP), replacing an earlier publish. Owner only. */
  env_lore_publish: [{ hostId: string; instance: string; address: string; port: number }, EnvLoreServer]
  /** Stop publishing it (its sign-in's ports too). Owner only. */
  env_lore_unpublish: [{ hostId: string; instance: string }, EnvLoreServer]
  /**
   * Its sign-in, in a terminal (passwords and the GitHub secret are typed there): set up or change
   * (`signIn`, `email` the first password user), turn off, add or remove a user (`email`), type the
   * GitHub secret again. Needs it published. Owner only. Returns the pty id.
   */
  env_lore_auth: [{ hostId: string; instance: string; action: LoreSignInAction; signIn?: LoreSignIn | null; email?: string | null; cols: number; rows: number }, string]
  /** The addresses of a server's Incus host to publish at (for the create dialog). */
  env_host_addresses: [{ hostId: string }, EnvHostAddresses]
  /**
   * Files that say how a project runs (package.json, Cargo.toml, go.mod, pyproject.toml, Makefile, compose files, …)
   * in its folder and its sub-projects up to three folders deep, skipping dependency and build folders. An env://
   * project's are read inside its environment, in one round trip.
   */
  run_manifests: [{ path: string }, RunManifest[]]
  /**
   * Run a run configuration's command line through the shell (cmd.exe on Windows, the login shell elsewhere; in an
   * env:// folder a login bash as the agent user inside its environment), in `cwd`, with `env` added. Returns the
   * pty id: output and the exit code arrive as `pty://data` / `pty://exit`, and `pty_write` / `pty_kill` work on it.
   * `port` is the command's own port: when something already listens on it where the command runs, the run gets the
   * next free one, set in each of `portVars` (`PORT`). `settle` (a rerun) first gives the last run a moment to let go of it.
   */
  run_start: [{ cwd: string; command: string; env: RunEnvVar[]; port: number | null; portVars: string[]; settle: boolean; cols: number; rows: number }, RunStarted]
  /**
   * Forward `port` inside an env:// project's environment to 127.0.0.1 here, on the same port number when it is free
   * (else the next free one, else any), as plain TCP. Forwarding a port that already is answers the existing forward.
   */
  run_forward: [{ project: string; port: number }, RunForward]
  /** Stop forwarding `port` of the project's environment (nothing happens when it is not). */
  run_unforward: [{ project: string; port: number }, void]
  /** A login shell as the agent user inside the instance; returns the pty id. */
  env_shell: [{ hostId: string; instance: string; cwd: string | null; cols: number; rows: number }, string]
  /** A login shell as the SSH user on the server itself, where Incus runs; returns the pty id. */
  env_server_shell: [{ hostId: string; cols: number; rows: number }, string]
  /**
   * Run a CLI's own sign-in inside the instance; returns the pty id. `host` is the GitLab server a
   * `glab` sign-in is for (gitlab.com when none; a new one joins `gitlab_hosts`), or the Lore server
   * a `lore` sign-in is for (lore://host or lores://host[:port], required). Other tools ignore it.
   */
  env_login: [{ hostId: string; instance: string; tool: EnvLoginTool; host?: string | null; cols: number; rows: number }, string]
  /** Whether Claude Code, Codex and OpenCode are signed in inside the instance (as the agent user; read-only). */
  env_agent_auth: [{ hostId: string; instance: string }, AuthStatus[]]
  /**
   * Make sure a project folder exists in the instance (cloning `cloneUrl` into it when given, or running
   * `git init` in a new or empty folder when `gitInit`); returns its absolute path.
   */
  /** `cloneUrl` may be a `lore://` repository (cloned with `lore`); `lore` creates a Lore repository in the new folder. */
  env_prepare_dir: [{ hostId: string; instance: string; dir: string; cloneUrl: string | null; gitInit?: boolean; lore?: LoreNew | null }, string]
  /** The sub-folders of `dir` inside the environment (as the agent user); `dir` may be '~'. */
  env_list_dir: [{ hostId: string; instance: string; dir: string }, EnvDirListing]
  /** Open (or reuse) a tunnel to the instance's desktop. */
  env_desktop_open: [{ hostId: string; instance: string }, EnvDesktop]
  env_desktop_close: [{ hostId: string; instance: string }, void]

  /* sharing: give someone full access to one environment (not the server) with a one-line link */
  env_shares: [{ hostId: string; instance: string }, EnvShare[]]
  /** Add an access key to the environment (setting up its SSH server and, for `public`, the forwarded port). */
  env_share_create: [{ hostId: string; instance: string; label: string; via: EnvShareVia; expiresInDays: number | null; tailnetPort?: boolean }, EnvShareLink]
  /** Remove that key (and the forwarded port when no public share is left). */
  env_share_revoke: [{ hostId: string; instance: string; shareId: string }, void]
  /** Read a pasted link without saving anything. */
  env_join_preview: [{ link: string }, EnvJoinPreview]
  /** Save the environment from a link (its key is stored in Mango's app data); returns the new direct host. */
  env_join: [{ link: string; name: string | null }, EnvHost]

  /** Every installed plugin, enabled or not. */
  plugins_list: [Record<string, never>, InstalledPlugin[]]
  /**
   * Shallow-clone a git source into a staging folder (streams `plugins://progress` with `jobId`) and read
   * what it holds: the plugin at `subpath`, or every `mango-plugin.json` found (a few levels deep) when there
   * is none. Nothing is installed yet.
   */
  plugins_probe: [{ source: Extract<PluginSource, { kind: 'git' }>; jobId: string }, PluginProbe]
  /** Install the chosen candidates of a probe (by subpath); replaces an installed plugin with the same id. */
  plugins_install: [{ probeId: string; subpaths: string[] }, InstalledPlugin[]]
  /** Register a local folder holding a `mango-plugin.json` (used in place, never copied). */
  plugins_add_local: [{ path: string }, InstalledPlugin]
  plugins_set_enabled: [{ id: string; enabled: boolean }, InstalledPlugin]
  /** Uninstall: forget it and delete its copy (a local plugin's folder is left alone). */
  plugins_remove: [{ id: string }, void]
  /** Fetch each git plugin's source (all when `ids` is null) and say whether a newer commit is there. */
  plugins_check_updates: [{ ids: string[] | null; jobId: string }, PluginUpdateInfo[]]
  /** Move a git plugin to the latest commit of its source (re-reads its manifest; a local one is just re-read). */
  plugins_update: [{ id: string; jobId: string }, InstalledPlugin]
  /** A text file inside a plugin's folder (its entry module, styles…). `path` is relative; nothing outside the folder is read. */
  plugins_read: [{ id: string; path: string }, string]
  /** A binary file inside a plugin's folder, base64. Same confinement as `plugins_read`. */
  plugins_asset: [{ id: string; path: string }, PluginAsset]
  /**
   * The official catalog: `plugins/catalog.json` from Mango's repository on GitHub (main branch), cached in
   * the app data folder for an hour (`force` skips the cache). Falls back to the cached copy when offline.
   */
  plugins_catalog: [{ force: boolean }, PluginCatalogResult]
  /**
   * The saved plugin repositories and their plugins. Each is fetched again when its last scan is older than
   * an hour (or `force`); a repository that can't be reached keeps its last scan and says why in `error`.
   */
  plugins_repos: [{ force: boolean; jobId: string }, PluginRepoListing[]]
  /** Save a repository: scanned first; refused when it holds no plugin or is saved already. */
  plugins_repo_add: [{ source: { url: string; ref: string | null; subpath: string | null }; jobId: string }, PluginRepoListing]
  /** Forget a saved repository (plugins installed from it stay installed). */
  plugins_repo_remove: [{ id: string }, void]
  /** Show a plugin's folder (the plugins folder when `id` is null) in the system file manager. */
  plugins_reveal: [{ id: string | null }, void]
  /** The folder plugins are installed in (for "Open plugins folder"). */
  plugins_dir: [Record<string, never>, string]

  /* The Asset Browser's collections on this computer: folders the person chose, or ones Mango made. `path`: in the collection, with `/`. */
  assets_folders: [Record<string, never>, AssetFolder[]]
  /** `dir` null: a new folder in Mango's data folder. A folder that is a collection already answers that one. */
  assets_folder_add: [{ name: string; dir: string | null }, AssetFolder]
  assets_folder_rename: [{ id: string; name: string }, AssetFolder]
  /** Off the list. `files`: its folder goes to the trash too. */
  assets_folder_remove: [{ id: string; files: boolean }, void]
  /** The whole tree, folders before what is in them; hidden files, version control's and links are left out. `more`: over 50 000, the rest is missing. */
  assets_list: [{ id: string }, { files: AssetFile[]; more: boolean }]
  assets_make_folder: [{ id: string; path: string }, void]
  /** Renames and moves, all or none; a taken name is refused (`exists: …`). */
  assets_move: [{ id: string; moves: { from: string; to: string }[] }, void]
  /** To the system's trash. */
  assets_delete: [{ id: string; paths: string[] }, void]
  /** Copies a file of this computer to `path`, whose folders are made. `replace: false` refuses a taken name (`exists: …`). */
  assets_copy_in: [{ jobId: string; id: string; source: string; path: string; replace: boolean }, AssetFile]
  /**
   * Writes a file whose bytes are here and not on the disk, a piece at a time (at most 32 MiB): 4 bytes (big endian) with the length of a JSON
   * header, `{ jobId, id, path, replace, at, last }`, then the bytes that go at `at`. Null until the last piece, then the file.
   * As `assets_copy_in` with a taken name; `assets_cancel` ends one that is not finished.
   */
  assets_write: [Uint8Array, AssetFile | null]
  /** Copies a file of a collection out to a folder, as `mango_cloud_asset_save`. */
  assets_save: [{ jobId: string; id: string; path: string; to: string; name: string; replace: boolean; project?: string }, 'saved' | 'exists']
  /** Bytes of a file, from `at` on, at most 32 MiB at once; shorter at its end. */
  assets_read: [{ id: string; path: string; at: number; length: number }, ArrayBuffer]
  /** What was found out by opening a file: kept in the cache folder while its size and time stay. `thumb`: base64 PNG, JPEG or WebP, at most 256 KiB. */
  assets_look_put: [{ id: string; path: string; size: number; modifiedMs: number; info: Record<string, unknown>; thumb: string | null }, void]
  /** Thumbnails of at most 64 files, packed as `/api/assets/…/thumbs` answers them (`id`: the path, `version`: the time). */
  assets_thumbs: [{ id: string; paths: string[] }, ArrayBuffer]
  /** Ids Unity's prefabs and materials name files by, at most 500: for each that is there, the `.meta` files that have it. */
  assets_guids: [{ id: string; guids: string[] }, Record<string, string[]>]
  /** In the system's file manager; `path` null is the collection's own folder. */
  assets_reveal: [{ id: string; path: string | null }, void]
  /** Files dropped or picked: every file in and under these, with the folders above it that come along. At most 20 000. */
  assets_outside: [{ paths: string[] }, { files: { path: string; name: string; folder: string; size: number }[]; more: boolean }]
  assets_outside_read: [{ path: string; at: number; length: number }, ArrayBuffer]
  assets_cancel: [{ jobId: string }, void]
  /** A plugin's saved documents (`app/plugin-host/data.ts`): a collection's, without the deleted ones. */
  plugin_data_list: [{ pluginId: string; collection: string }, PluginDataRow[]]
  plugin_data_get: [{ pluginId: string; collection: string; id: string }, PluginDataRow | null]
  /** How many documents a plugin has (removing it asks about them). */
  plugin_data_count: [{ pluginId: string }, number]
  /** Everything written after `since`, tombstones included, oldest first. */
  plugin_data_changes: [{ pluginId: string; since: number }, { seq: number; docs: PluginDataRow[] }]
  /** All of `ops` or none; `origin` comes back in `plugins://data`. */
  plugin_data_write: [{ pluginId: string; ops: PluginDataWriteOp[]; origin: string }, PluginDataWritten]
  /** Delete a plugin's documents for good. While it is not installed, it can save none after this. */
  plugin_data_clear: [{ pluginId: string }, void]
}

/** Events emitted by the backend. */
export interface Events {
  'pty://data': PtyDataEvent
  'pty://exit': PtyExitEvent
  'clone://progress': CloneProgress
  'agent://stdout': AgentLineEvent
  'agent://stderr': AgentLineEvent
  'agent://exit': AgentExitEvent
  'agent://connection': AgentConnectionEvent
  'lsp://message': LspMessageEvent
  'lsp://files': LspFilesEvent
  'lsp://exit': LspExitEvent
  'update://progress': UpdateProgress
  'voice://progress': VoiceProgress
  /** A browser's page changed: URL, title, loading. */
  'browser://state': BrowserState
  /** An agent wants a browser for its chat: open a tab with this id (see BrowserAgentOpen). */
  'browser://agent-open': BrowserAgentOpen
  /** A chat's agent called a `mango-agents` tool: the window holding that chat answers (`stores/agentCalls.ts`). */
  'agents://call': AgentCallRequest
  /** An agent called a plugin's tool: the window holding that chat answers (`plugin-host/agentToolCalls.ts`). */
  'plugin-tools://call': PluginToolCall
  /** The connection to Mango Cloud, or what is kept of its environments, changed: read it (and the list) again. */
  'mango-cloud://changed': null
  /** Of an `assets_save`, `assets_copy_in` or `mango_cloud_asset_save`, about 10 times a second. `total` 0: unknown. */
  'assets://progress': { jobId: string; done: number; total: number }
  /** A `mango://join/…` link was opened (deep link): show the join dialog for it. */
  'envs://join': { link: string }
  /** One of Mango's windows is gone (closed, or crashed): what it held goes back (`stores/windows.ts`). */
  'window://closed': { label: string }
  /** This window is asked to close (`composables/windowClose.ts`): answer with `window_close_heard`, then `window_close_answer`. */
  'window://close': { label: string; id: number }
  /** The main window was closed while others are open: it is hidden and lets go of its projects. */
  'window://parked': Record<string, never>
  /** Progress of a plugin clone or fetch (`plugins_probe`, `plugins_check_updates`, `plugins_update`). */
  'plugins://progress': PluginProgress
  /**
   * A plugin's documents were written, by any window (`origin`: the one `plugin_data_write` was given). `docs` is
   * null when they are too many or too large to send around: they are the `plugin_data_changes` since `since`, up to `seq`.
   */
  'plugins://data': { pluginId: string; since: number; seq: number; docs: PluginDataRow[] | null; origin: string }
}
