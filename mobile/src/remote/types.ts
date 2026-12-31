import type { AgentId } from '~/types/chat'
import type { SyncedEnvData } from '~/types/mangoCloud'
import type { SpawnFn } from '~/agents/types'
import type { SshEndpoint } from '@/ssh/types'
import type { GhJob, GhMergeMethod, GhOpenItems, GhRepoLink, GhRunAction, GhRunDetail } from '~/types/ipc'
import type { GhDetail, GhRef } from './github'
import type { StoppedOperation } from './gitBatch/operation'
import type { GitBatchOptions, GitCommand, GitResult } from './gitBatch/types'
import type { ChatPicture } from './images'
import type { Releases } from './releases'
import type { AgentAuth } from './auth'
import type { ChatRuns } from './chatRuns'

/**
 * The contract between the app's state/screens and a remote environment. Implemented over SSH
 * (`src/remote/sshBackend.ts`, the real one) and in memory (`src/remote/mockBackend.ts`, for the
 * web preview and the simulator without a server). `src/remote/index.ts` picks one.
 *
 * Everything here mirrors the desktop (`crates/mango-envs/src/`, `chats_remote.rs`, `git.rs`), so a
 * phone is just one more computer opening the same environment: same commands inside the
 * instance, same chat files, same `env://` project paths.
 */

/** A saved environment on this phone (the desktop's `EnvHost`). */
export interface Env {
  /** This phone's id for it: `[a-z0-9-]{1,64}`, the `<hostId>` of `env://<hostId>/…`. */
  id: string
  name: string
  /** Where SSH goes. `keyId` names the Keychain entry with this env's private key. */
  endpoint: SshEndpoint
  /**
   * Joined from a share link (`mango://join/…`): SSH lands inside the environment as its agent
   * user, there is exactly one instance (`instance`), no master, no Incus.
   */
  joined?: {
    instance: string
    /** e.g. "forge/dev", as the link says */
    sharedFrom: string
    shareId: string
    /** unix ms; null = no end */
    expiresAt: number | null
  }
  /**
   * A master server added by hand (the user put this phone's public key in its
   * `authorized_keys`): instances are reached with `incus exec`.
   */
  server?: {
    /** The Incus remote on the master holding the instances; null = its default. */
    incusRemote: string | null
  }
  /**
   * Taken from a Mango Cloud's list (Settings > Mango Cloud). It signs in with this phone's one key for that server,
   * which `state/server.ts` owns. A server is `server` as usual; a machine is `joined` without a share: its one instance.
   */
  fromServer?: {
    url: string
    /** The entry's id there. */
    envId: string
    /** The entry as it was when this phone was let in. */
    data: SyncedEnvData
  }
  addedAt: number
}

/** As the desktop maps Incus' statuses (`envs/incus.rs::status_of`). */
export type InstanceState = 'running' | 'stopped' | 'starting' | 'stopping' | 'frozen' | 'error' | 'unknown'

export interface Instance {
  name: string
  state: InstanceState
  /** 'container' | 'virtual-machine' | … as Incus says; null for a joined env. */
  kind: string | null
}

/** A project folder inside an instance. */
export interface RemoteProject {
  /** `env://<envId>/<instance>/<absolute dir>` (see `~/utils/envPath.ts`). */
  path: string
  name: string
  /** Current branch when it is a git repository, else null. */
  branch: string | null
}

/** The desktop's `chats_remote` listing: a chat's revision, null when it was deleted there. */
export interface RemoteChatEntry {
  id: string
  rev: number | null
}

export type RemotePut = 'ok' | 'stale' | 'gone'

/** Which instance of which env (the desktop's `EnvRemote`, with this phone's env id). */
export interface EnvRemote {
  hostId: string
  instance: string
}

export type GitChangeKind = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted'

export interface GitChange {
  path: string
  /** For a rename: where it came from. */
  from?: string
  kind: GitChangeKind
  staged: boolean
  additions: number | null
  deletions: number | null
}

export interface GitState {
  /** False when the folder is not a git repository. */
  repo: boolean
  branch: string | null
  ahead: number
  behind: number
  /** Has an upstream to push to. */
  upstream: boolean
  changes: GitChange[]
}

/** A git worktree of a project (the desktop's `GitWorktree`, without what the phone doesn't show). */
export interface GitWorktree {
  /** Its folder, as an `env://` path in the same environment. */
  path: string
  /** Checked-out branch; null when detached. */
  branch: string | null
  /** The repository's main working tree (listed first). */
  isMain: boolean
}

/** What naming a new worktree's branch must avoid: the worktrees there are, and the local branches. */
export interface GitWorktreeList {
  worktrees: GitWorktree[]
  branches: string[]
}

export interface RemoteBackend {
  /** True for SSH; false for the simulation (its replies are labelled "Simulated"). */
  readonly real: boolean

  /**
   * How `env://<hostId>/…` paths and `EnvRemote`s find their saved env: the envs store
   * (`src/state/envs.ts`) hands this over when it loads.
   */
  setEnvLookup(lookup: (hostId: string) => Env | null): void

  /** Connect and run a trivial command; rejects with a message a person can act on. */
  check(env: Env): Promise<void>
  /** The Orchestrator runs of an environment, or of one project: of a team, and of slices. */
  allRuns(path: string | EnvRemote): Promise<import('./slices').AllRuns>
  /** Only the ones of a team. */
  teamRuns(path: string | EnvRemote): Promise<import('./teams').TeamRun[]>
  /** What a run would find in the project's environment: Node, the agents' CLIs, gh's sign-in. */
  coordinatorCheck(path: string): Promise<import('~/types/ipc').CoordinatorCheck>
  teamAction(path: string, action: import('./teams').TeamAction): Promise<void>
  /** Does something to a run of slices. The run as it was saved; null when its coordinator was told instead, and saves it itself. */
  sliceAction(path: string, action: import('./slices').SliceAction): Promise<import('./slices').SliceTeam | null>
  installComponent(envId: string, instance: string, id: import('./components').ComponentId): Promise<void>
  power(env: Env, instance: string, action: 'start' | 'stop'): Promise<void>
  instances(env: Env): Promise<Instance[]>
  /** Project folders in an instance (git repositories under the agent's home, as the desktop finds them). */
  projects(env: Env, instance: string): Promise<RemoteProject[]>
  /** Which agent CLIs are installed in the instance. */
  agentsInstalled(env: Env, instance: string): Promise<AgentId[]>
  /** Whether the installed agent CLIs are signed in (their own status commands; Claude Code, Codex and OpenCode, always all three). */
  agentAuth(env: Env, instance: string): Promise<AgentAuth[]>

  /* Chats kept in the environment: exactly the desktop's `chats_remote_*` scripts and files. */
  chatsList(at: EnvRemote): Promise<RemoteChatEntry[]>
  /** The chats' JSON, in the shared form (`env://@/…`), skipping missing ones. */
  chatsFetch(at: EnvRemote, ids: string[]): Promise<string[]>
  chatsPut(at: EnvRemote, id: string, base: number, rev: number, data: string): Promise<RemotePut>
  chatsRemove(at: EnvRemote, ids: string[]): Promise<void>

  /**
   * Put a file attached to a message into the environment, where the agent can read it:
   * `~/.local/share/mango/attachments/<id>/<name>` of the agent user. `data` is base64.
   * Resolves with the file's absolute path there.
   */
  attachmentPut(at: EnvRemote, id: string, name: string, data: string): Promise<string>

  /* Git, in a project folder (`projectPath` is an env:// path). */
  /**
   * Git commands of a feature's own (`gitBatch/`), at the root of the project's repository. Reads: one
   * round trip, every result in order, a failed one too. With `write`: one after another, up to and with the
   * first that fails (then the last result). Rejects before anything runs for a command that is not
   * allowed, and when the environment can't be reached or the folder is no repository.
   */
  gitBatch(projectPath: string, commands: readonly GitCommand[], options?: GitBatchOptions): Promise<GitResult[]>
  /**
   * The merge, rebase, cherry-pick or revert that stopped half way in the project's repository, in one round
   * trip; null when nothing is in progress or the folder is no repository. `gitBatch/operation.ts` has the ways out.
   */
  gitOperation(projectPath: string): Promise<StoppedOperation | null>
  projectFile(projectPath: string, tool: import('./workspace').FileTool): Promise<import('./workspace').FileResult>
  /** The project's review rules (`REVIEW.md`), read, or saved in place of the version they were read as. */
  reviewRules(projectPath: string, save?: import('./workspace').RulesSave): Promise<import('./workspace').RulesFile>
  forward(projectPath: string, port: number, handlers: import('@/ssh/types').ExecHandlers): Promise<import('@/ssh/types').ExecProcess>
  terminal(projectPath: string, handlers: import('@/ssh/types').ExecHandlers, setup?: import('./sessions').Setup): Promise<import('@/ssh/types').ExecProcess>
  gitState(projectPath: string): Promise<GitState>
  /** Unified diff of one file (staged and unstaged together, against HEAD; untracked: the whole file). */
  gitDiff(projectPath: string, file: string): Promise<string>
  /** Push the current branch (publishing it on the first push); resolves with what happened, in a sentence. */
  gitPush(projectPath: string): Promise<string>
  /** The repository's worktrees (main first) and local branches, in one round trip. */
  gitWorktrees(projectPath: string): Promise<GitWorktreeList>
  /**
   * Add a linked worktree on a new branch `branch` from HEAD, beside the repository
   * (`<parent>/<repo>.worktrees/<branch>`, the desktop's `git_worktree_add` with `create`).
   * Rejects with git's reason; a taken name says "already exists".
   */
  gitWorktreeAdd(projectPath: string, branch: string): Promise<GitWorktree>
  /** Remove the linked worktree `worktree` (an `env://` path) and its files; its branch stays. Refused for the main one and with uncommitted changes. */
  gitWorktreeRemove(projectPath: string, worktree: string): Promise<void>

  /*
   * The pull request screen: the desktop's `gh_item`, `gh_merge`, `gh_job` and `gh_pr_create`, with gh
   * (github.com) or glab (a GitLab server; merge requests are `kind: 'pr'`) run inside the project's
   * environment (the phone has neither of its own). Each rejects with a message a person can act on
   * (the CLI missing or signed out there, no such item, a refused merge).
   */

  /** One pull request or issue in full: state, branches, checks, reviews, labels, description, merge options. */
  ghDetail(projectPath: string, ref: GhRef): Promise<GhDetail>
  /**
   * The item `reference` names, to link it to a chat: a github.com or GitLab link, `owner/repo#12`,
   * `group/project!12`, or `#12` / `!12` / `12` in the project's own repository (read from its git remotes
   * inside the environment; on GitLab a bare number is the merge request, else the issue).
   */
  ghResolve(projectPath: string, reference: string): Promise<GhDetail>
  /**
   * The open pull requests (merge requests) and issues of the project's own repository, up to 30 of each,
   * most recently updated first, to pick one to link (the desktop's `gh_open_items`).
   */
  ghOpenItems(projectPath: string): Promise<GhOpenItems>
  /**
   * Merge a pull request on GitHub with `method`, only while its branch still points at `headSha`
   * (GitHub refuses with 409 otherwise). Nothing in the environment's checkout changes.
   */
  ghMerge(projectPath: string, ref: GhRef, method: GhMergeMethod, headSha: string): Promise<void>
  /**
   * A GitHub Actions job by its details link (`https://github.com/o/r/actions/runs/<run>/job/<job>`):
   * its steps, and once it finished, its log split into them (the desktop's `split_log`). Or a GitLab CI
   * job (`https://host/group/project/-/jobs/<id>`): its log so far, its sections as steps (`split_trace`).
   */
  ghJob(projectPath: string, url: string): Promise<GhJob>
  /**
   * Open a pull request from the branch checked out in `projectPath` (pushed already) into `base`
   * (null: the repository's default branch), titled and described from its commits (`gh pr create
   * --fill`; on GitLab a merge request, `glab mr create --fill --yes`), or find the one already open
   * for the branch; then read it.
   */
  ghPrCreate(projectPath: string, base: string | null): Promise<GhDetail>

  /*
   * The Releases screen: the desktop's `gh_releases`, `gh_tag_run`, `gh_run` and `gh_run_action`, with gh run
   * inside the project's environment against the repository its git remotes name (github.com), or glab
   * against its GitLab project (its pipelines are the runs).
   */

  /**
   * The project's repository on github.com or its project on a GitLab server, from its git remotes in
   * the folder and the servers glab knows there (the desktop's `gh_repo_link`), for the link to it;
   * null when the folder is no git repository or no remote is on either.
   */
  ghRepo(projectPath: string): Promise<GhRepoLink | null>
  /** The project's recent workflow runs (GitLab: pipelines), newest first, up to `count`; a branch's when named. */
  ghRuns(projectPath: string, branch: string | null, count: number): Promise<Releases['runs']>
  /** The project's GitHub releases, newest first, up to `count`, with the repository's recent workflow runs. */
  ghReleases(projectPath: string, count: number): Promise<Releases>
  /** The newest workflow run for a release's tag, with its jobs; null when no workflow ran for it. */
  ghTagRun(projectPath: string, tag: string): Promise<GhRunDetail | null>
  /** A workflow run by id, with its jobs. */
  ghRun(projectPath: string, id: number): Promise<GhRunDetail>
  /** Re-run a run's failed jobs (`rerun-failed`), the whole run (`rerun`), or cancel it (`cancel`). */
  ghRunAction(projectPath: string, id: number, action: GhRunAction): Promise<void>

  /**
   * A picture an agent's reply points at (`![alt](path)`): a file inside the project's environment,
   * `path` absolute or relative to `projectPath`. Only real raster images are read (by their bytes,
   * `images.ts`); rejects with a message a person can act on. The desktop's `chat_image`.
   */
  chatImage(projectPath: string, path: string): Promise<ChatPicture>

  /**
   * Whether the project's environment has the screenshot tool (`~/agents/screen.ts`), installed with a desktop.
   * The desktop's `screen_tool`.
   */
  hasScreen(projectPath: string): Promise<boolean>

  /**
   * The adapters' process bridge for one agent CLI in a project folder (or the agent's home
   * when `projectPath` is the instance root): the same `SpawnFn` the desktop builds over
   * `agent_spawn`, so `~/agents/claude.ts` and `codex.ts` run unchanged. Every run is tagged
   * `MANGO_RUN=<id>` and `kill()` stops its whole process tree in the instance. A run outlives a
   * dropped connection: it is attached again (`onConnection` 'lost', then 'back'), see `agentRun.ts`.
   */
  spawnFor(agent: AgentId, projectPath: string): SpawnFn

  /** Turns that run in their environment by themselves (absent in the simulation). */
  chatRuns?: ChatRuns

  /**
   * The connection may be back (the network returned, the app came to the foreground): runs
   * that lost theirs attach again now instead of after their backoff, and stops and closes still
   * owed to an environment are sent.
   */
  reconnectNow(): void

  /**
   * Hear when an environment's connection fails (`'lost'`: a run's dropped, or a command could
   * not reach it) and when it works again (`'back'`). Returns how to stop listening.
   */
  watchConnections(listener: (envId: string, state: 'lost' | 'back') => void): () => void

  /** Forget shared connections (after the app returns from the background, or an env is removed). */
  reset(env?: Env): Promise<void>
}
