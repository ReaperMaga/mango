/**
 * What the disk does for a run in slices (`slices/contract.ts` `DiskOps`): each slice's copy of the project is a Git worktree
 * beside it, `<repository>-mango-<key>-<place>` on the branch `mango/<key>/<place>`, where the key stands for the project and the
 * run. The coordinator calls it in its own process, the desktop through a helper (`main.ts --slices`, `slices.rs`).
 *
 * What has to hold:
 * - It only touches copies of its own run: record, folder, branch and repository have to agree. The person's folder changes in
 *   `begin` and `land` only.
 * - Commands run on exactly what lands, with what setup and commands made and known caches beside it. Files of a builder that will
 *   not be part of its change are named (`left`) and out of the way while a command runs (`setAside`).
 * - Everything can be cut off between any two steps, also by a kill, and be called again. What cannot be read off Git
 *   afterwards is written down first (`Copy`, `Landing`, the mark of a command at work).
 * - Paths, names and messages come from agents and the disk: they are arguments or standard input, never a shell's.
 */

import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants, existsSync, readdirSync, realpathSync } from 'node:fs'
import { chmod, copyFile, lstat, mkdir, open as openFile, readFile, readdir, readlink, realpath, rename, rm, rmdir, stat, symlink, unlink, utimes, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Change, CommandRun, FileChange, Folder } from '../types/slices.ts'
import { LIMITS, RULES_FILE, type DiskOps, type Gathered, type Landed, type Look, type OpName, type OpRequest } from '../slices/contract.ts'
import { endLeft, endOf, endTree, runCommand, withoutGit, type LeftBehind } from './commands.ts'

/* ---------- Git ---------- */

export interface GitOptions { input?: string | Buffer; env?: Record<string, string>; limitMs?: number }
export interface GitOutput { code: number; out: Buffer; err: string }
/** Runs Git once. Rejects only when it cannot be started. */
export type RunGit = (cwd: string, args: string[], options?: GitOptions) => Promise<GitOutput>

/** What tests put in place of the real thing. */
export interface DiskSeams {
  git?: RunGit
  /** How long a lock that somebody holds is waited for. */
  lockMs?: number
}

const windows = process.platform === 'win32'
/** For Git that only asks, and for Git that writes files or gets them from a server (`slices.rs` gives an operation as long). */
const GIT_LIMIT_MS = 170_000
const GIT_FILES_LIMIT_MS = 30 * 60_000
const WRITES_FILES = new Set(['worktree', 'submodule', 'fetch', 'merge', 'reset', 'checkout', 'checkout-index', 'switch', 'revert', 'add', 'rm', 'clean', 'commit'])
/** How long output may stay quiet after Git has ended, before it counts as whole. */
const GIT_QUIET_MS = 150
const OUTPUT_LIMIT = 64 * 1024 * 1024
/** The same for every call: no hooks, no signing, no helpers or upkeep in the background, plain paths. */
const SETTINGS = Object.entries({
  'core.hooksPath': windows ? 'NUL' : '/dev/null',
  'core.quotePath': 'false',
  'core.fsmonitor': 'false',
  'commit.gpgSign': 'false',
  'gc.auto': '0',
  'maintenance.auto': 'false',
  'submodule.recurse': 'false',
  'rerere.enabled': 'false',
  'merge.conflictStyle': 'merge',
  'merge.autoStash': 'false',
  'advice.addEmbeddedRepo': 'false',
  'log.showSignature': 'false',
  'core.safecrlf': 'false',
  ...(windows ? { 'core.longpaths': 'true' } : {}),
}).flatMap(([k, v]) => ['-c', `${k}=${v}`])

const GIT_MISSING = 'Git is missing on this computer. Install it, then try again.'

export const runGit: RunGit = (cwd, args, options = {}) => new Promise((resolve, reject) => {
  const env = {
    ...withoutGit(process.env), LC_ALL: 'C', LANGUAGE: 'C',
    GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1', GIT_OPTIONAL_LOCKS: '0', GCM_INTERACTIVE: 'never', ...options.env,
  }
  const child = spawn('git', [...SETTINGS, ...args], { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  const out: Buffer[] = []
  const err: Buffer[] = []
  let size = 0
  let heard = 0
  let broken = ''
  let exited = false
  let quiet: NodeJS.Timeout | undefined
  const settle = (code: number | null) => {
    clearTimeout(limit)
    clearTimeout(quiet)
    for (const s of child.stdio) s?.destroy()
    if (broken) reject(new Error(broken))
    else resolve({ code: code ?? 1, out: Buffer.concat(out), err: Buffer.concat(err).toString('utf8') })
  }
  const end = (why: string) => {
    if (broken) return
    broken = why
    // TERM lets Git take its locks away. What it started goes with it.
    if (child.pid && !exited) void endTree(child.pid, 5000, () => exited)
  }
  const verb = args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-c') ?? ''
  const limit = setTimeout(() => end('Git took too long. Try again.'), options.limitMs ?? (WRITES_FILES.has(verb) ? GIT_FILES_LIMIT_MS : GIT_LIMIT_MS))
  child.stdout.on('data', (d: Buffer) => { heard++; size += d.length; if (size > OUTPUT_LIMIT) end('Git had too much to say.'); else out.push(d) })
  child.stderr.on('data', (d: Buffer) => { heard++; if (err.length < 1000) err.push(d) })
  child.on('error', (e: NodeJS.ErrnoException) => {
    clearTimeout(limit)
    reject(e.code === 'ENOENT' && existsSync(cwd) ? new Error(GIT_MISSING) : new Error(`Git could not be started: ${e.message}`))
  })
  child.on('close', settle)
  // A filter may leave something in the background that holds the outputs open: Git's own words are here soon after its end.
  child.on('exit', (code) => {
    exited = true
    const wait = (before: number) => {
      quiet = setTimeout(() => setImmediate(() => { if (heard === before) settle(code); else wait(heard) }), GIT_QUIET_MS)
    }
    wait(heard)
  })
  child.stdin.on('error', () => { /* Git ended before it read everything: its exit code says why. */ })
  child.stdin.end(options.input ?? '')
})

const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
/** The lock Git found in its way, if that is why it failed. */
const lockIn = (err: string) => {
  const file = /Unable to create '(.+\.lock)': File exists/i.exec(err)?.[1]
  const config = /could not lock config file (.+): File exists/i.exec(err)?.[1]
  return file ?? (config && `${config}.lock`)
}
class Locked extends Error {}
const locked = (file: string) => new Locked(`Another Git command is at work in this repository. Wait for it, or remove ${file} when none is running.`)
const reason = (r: GitOutput) => {
  const lines = (r.err || r.out.toString('utf8')).split('\n').map(l => l.trim()).filter(l => l && !/^(?:hint|warning):/i.test(l))
  return lines.slice(0, 3).join(' ').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/(^| )(?:fatal|error): /g, '$1').slice(0, 300)
}

/* ---------- names, paths, objects ---------- */

const RUN = /^[A-Za-z0-9-]{1,48}$/
const PLACE = /^[a-z][a-z0-9-]{0,40}$/

function placed(place: unknown): string {
  if (typeof place !== 'string' || !PLACE.test(place)) throw new Error('This is no name for a copy of the project.')
  return place
}
function oid(value: unknown): string {
  if (typeof value !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value)) throw new Error('This is no Git commit.')
  return value
}
/** As `safe_ref` in `git.rs`; Git itself judges the rest where a branch is made. */
function branchName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name) throw new Error('Enter a branch name.')
  if (name.length > 200 || name.startsWith('-') || name.includes('..') || /[\s\x00-\x1f\x7f~^:?*[\\]/.test(name)) throw new Error(`"${name.slice(0, 80).replace(/[\x00-\x1f\x7f]/g, ' ')}" is not a valid branch name.`)
  return name
}
/** A path as Git lists it, that is safe to touch and to show. */
const goodPath = (p: string) => !!p && !/[\x00-\x1f\x7f]/.test(p) && !isAbsolute(p) && !p.split('/').some(s => !s || s === '.' || s === '..' || /^\.git$/i.test(s))

const TEMPLATE = /^(?:\.env\.(?:example|sample|template)|(?:example|sample|template)\.env)$/i
/** `env_files::is_env_name` in Rust: the files a new worktree gets from the project. */
const isEnv = (name: string) => (name === '.env' || name.startsWith('.env.') || name.endsWith('.env')) && !TEMPLATE.test(name)
const SECRET = /^(?:\.npmrc|\.netrc|_netrc|\.pgpass|\.pypirc|\.htpasswd|\.git-credentials|id_(?:rsa|dsa|ecdsa|ed25519)|credentials(?:\.(?:json|ya?ml|ini|toml|xml|csv|txt|env))?|service[-_]?account[^/]*\.json|.*\.(?:key|pem|p12|pfx|jks|keystore|ppk|kdbx))$/i
const isSecret = (path: string) => {
  const name = path.slice(path.lastIndexOf('/') + 1)
  return (isEnv(name) && !/\.d\.ts$/.test(name)) || SECRET.test(name)
}
/** What of a builder's files never becomes part of a change: nothing here says it was forgotten, so it is named. */
const staysOut = (path: string) => isSecret(path) || path.endsWith('/') || !goodPath(path)

/** Outputs and caches that tools make again: what of them is ignored is no builder's work. */
const CACHES = new Set(`node_modules bower_components .pnp .yarn .pnpm-store dist build target out coverage .next .nuxt .output .svelte-kit .astro .angular .vite .vitest .parcel-cache
  .turbo .nx .cache .expo .docusaurus storybook-static test-results playwright-report .nyc_output __pycache__ .venv venv .tox .nox .pytest_cache .mypy_cache .ruff_cache .hypothesis .eggs
  .gradle .kotlin .dart_tool .terraform .bundle Pods DerivedData .build .zig-cache zig-out .stack-work _build .elixir_ls .ccls-cache .idea .vs .claude .codex .opencode tmp logs`.split(/\s+/))
const CACHE_FILES = /(?:\.log|\.tsbuildinfo|\.py[co]|\.sw[op]|\.egg-info|\.pid)$|^(?:\.eslintcache|\.stylelintcache|\.coverage|\.DS_Store|Thumbs\.db|desktop\.ini)$/
/** Names that say it only beside a file of the tool that makes them. */
const CACHES_BESIDE: [RegExp, RegExp][] = [
  [/^(?:bin|obj)$/, /\.(?:cs|fs|vb)proj$/i],
  [/^(?:Library|Temp|Logs|obj|UserSettings)$/, /^ProjectSettings$/],
  [/^vendor$/, /^(?:composer\.json|go\.mod|Gemfile)$/],
]
function isCache(root: string, path: string): boolean {
  const parts = path.split('/').filter(Boolean)
  return CACHE_FILES.test(parts.at(-1) ?? '') || parts.some((name, i) => {
    if (CACHES.has(name)) return true
    const beside = CACHES_BESIDE.filter(([is]) => is.test(name)).map(([, by]) => by)
    if (!beside.length) return false
    try { return readdirSync(join(root, ...parts.slice(0, i))).some(f => beside.some(by => by.test(f))) } catch { return false }
  })
}
const split = (out: Buffer) => out.toString('utf8').split('\0').filter(Boolean)
const line = (r: GitOutput) => r.out.toString('utf8').replace(/\r?\n$/, '')
const list = (paths: string[]) => paths.join('\0') + '\0'
/** Six characters that every file system and Git take, whatever their case. */
const keyOf = (...parts: string[]) => BigInt(`0x${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`).toString(36).padStart(50, '0').slice(-6)

async function kindOf(path: string) {
  try {
    const s = await lstat(path)
    return s.isDirectory() ? 'folder' : 'file'
  } catch (e) {
    if (['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) return null
    throw e
  }
}
const readOr = async (path: string) => {
  try { return await readFile(path) } catch { return null }
}

/** Folders without write permission in it (a module cache) do not stop this. */
async function removeAll(path: string) {
  const go = () => rm(path, { recursive: true, force: true, maxRetries: windows ? 10 : 3, retryDelay: 200 })
  try { await go() } catch (e) {
    if (!['EACCES', 'EPERM'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
    const open = async (dir: string): Promise<void> => {
      await chmod(dir, 0o700)
      for (const entry of await readdir(dir, { withFileTypes: true })) if (entry.isDirectory()) await open(join(dir, entry.name))
    }
    await open(path)
    await go()
  }
}

/** Folders nothing is in any more, from `dir` up to below `root`. */
async function removeEmpty(dir: string, root: string) {
  for (let up = dir; up.startsWith(root + sep); up = dirname(up)) {
    try { await rmdir(up) } catch { return }
  }
}

/* ---------- what is written down ---------- */

/** A copy's record. `making`: `open` has not finished, so nothing in it is worth keeping. */
interface Copy {
  v: 1
  /** Its own Git folder. A `.git` that leads anywhere else would have Mango work in somebody else's. Missing in records of before. */
  git?: string
  run: string
  place: string
  path: string
  branch: string
  from: string
  state: 'making' | 'ready'
  /** While it is made again: its branch holds work of before. */
  work?: true
  /** What setup made, and the env files put in: they stay in the copy and never become part of a change. */
  made: string[]
  /** The tip of the target that the last `gather` ended with. */
  seen: string
  /** The tip it contained when it was last made ready, by `open` or a setup command that ended. What came in since is `brought`. */
  readyAt: string
  /** Files of the merge that waits for the builder, as Git left them (a hash; empty: no file), and what was merged. */
  conflict?: { ours: string; theirs: string; files: Record<string, string> }
}
/** Written before the person's files move: none of `files` had changes of theirs, so what is odd there after a crash is ours. */
interface Landing { v: 1; branch: string; commit: string; onto: string; root: string; at: number; files: string[] }

/** A file as it was: its text too when it is small (`KEPT`), under its hash. */
interface Print { size: number; mtime: number; mode: number; hash?: string }
/** Files beside the commit that are no builder's: setup or a command made them. Null: a folder with too many to look at each. */
interface Known { v: 1; files: [string, Print | null][] }
/**
 * A builder's files that are out of the way while a command runs: each one's place in the folder beside the copy is its number.
 * `back`: they are being moved back, so what is in the copy may be the builder's.
 */
interface Aside { v: 1; at: number; files: string[]; back?: true }
/** A command at work, or cut off. `aside`: files of the builder's were out of the way for it. */
interface Mark extends Partial<LeftBehind> { v: 1; commit: string; aside: boolean }
const KEPT = { size: 1024 * 1024, files: 300, all: 24 * 1024 * 1024 }
/** Files looked at one by one in a folder that Git ignores. */
const FOLDER = 2000
/** Files named in a change's `left`. */
const NAMED = 200

/** Where things are for one project and run. */
interface Place {
  /** The project, the root of its working tree, and the project's path in there (empty: the same). */
  dir: string
  top: string
  sub: string
  /** The Git folder all worktrees share. */
  common: string
  key: string
  data: string
}
interface Entry { path: string; branch: string | null; bare: boolean }
interface Status { head: string | null; branch: string | null; changed: Changed[]; untracked: string[]; ignored: string[] }
/** `index`: the staged content. `sub`: how a submodule differs (`git status --porcelain=v2`). */
interface Changed { path: string; xy: string; index: string; sub: string; unmerged?: { ours: boolean; theirs: boolean } }

const BUSY: [string, string][] = [
  ['MERGE_HEAD', 'A merge'], ['rebase-merge', 'A rebase'], ['rebase-apply', 'A rebase'],
  ['CHERRY_PICK_HEAD', 'A cherry-pick'], ['REVERT_HEAD', 'A revert'], ['BISECT_LOG', 'A bisect'],
]

/** Does one operation for the project in `dir`. The signal ends a command with everything it started. */
export async function sliceOperation(dir: string, request: OpRequest, signal?: AbortSignal, seams: DiskSeams = {}): Promise<DiskOps[OpRequest['op']]['result']> {
  if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('Runs need Node 20 or newer on this computer. Install it, then try again.')
  if (!request || typeof request !== 'object' || typeof request.run !== 'string' || !RUN.test(request.run)) throw new Error('This is no run of the Orchestrator.')
  const disk = new Disk(dir, request.run, signal, seams)
  const r = request
  switch (r.op) {
    case 'look': return disk.look()
    case 'rules': return disk.rules()
    case 'begin': return disk.begin(r.branch === null || r.branch === undefined ? null : branchName(r.branch))
    case 'open': return disk.open(placed(r.place), branchName(r.branch))
    case 'gather': return disk.gather(placed(r.place), branchName(r.branch), String(r.message ?? ''))
    case 'revert': return disk.revert(placed(r.place), branchName(r.branch), oid(r.commit))
    case 'restore': return disk.restoreTo(placed(r.place), oid(r.commit))
    case 'run': return disk.run(placed(r.place), r.commit === null || r.commit === undefined ? null : oid(r.commit), r.command, r.limitMs, r.setup === true)
    case 'seal': return disk.seal(placed(r.place), branchName(r.branch), String(r.message ?? ''))
    case 'land': return disk.land(branchName(r.branch), oid(r.commit), oid(r.onto))
    case 'picture': return disk.picture(placed(r.place), r.path)
    case 'close': return disk.close(placed(r.place))
    case 'tidy': return disk.tidy(Array.isArray(r.keep) ? r.keep.map(placed) : [])
    default: throw new Error(`This version of Mango cannot do "${String((r as { op: OpName }).op).slice(0, 20)}".`)
  }
}

class Disk {
  private readonly given: string
  private readonly id: string
  private readonly signal: AbortSignal | undefined
  private readonly runGit: RunGit
  private readonly lockMs: number
  private where: Place | null = null
  private who: Record<string, string> | null = null

  constructor(dir: string, run: string, signal: AbortSignal | undefined, seams: DiskSeams) {
    this.given = dir
    this.id = run
    this.signal = signal
    this.runGit = seams.git ?? runGit
    this.lockMs = seams.lockMs ?? 5000
  }

  /* ---------- running Git ---------- */

  /**
   * Git, whatever it answers. A lock is waited for. One that is still there afterwards was left by a Git that was killed
   * when `ours` says that nobody else works there; it is taken away then.
   */
  private async try(cwd: string, args: string[], options?: GitOptions, ours?: (lock: string) => boolean | Promise<boolean>): Promise<GitOutput> {
    const until = Date.now() + this.lockMs
    let removed = false
    for (;;) {
      const r = await this.runGit(cwd, args, options)
      const lock = r.code === 0 ? undefined : lockIn(r.err)
      if (!lock) return r
      if (Date.now() < until) { await pause(Math.min(200, this.lockMs)); continue }
      if (!removed && await ours?.(resolve(cwd, lock))) {
        await rm(resolve(cwd, lock), { force: true })
        removed = true
        continue
      }
      throw locked(resolve(cwd, lock))
    }
  }
  private async git(cwd: string, args: string[], options?: GitOptions): Promise<GitOutput> {
    const r = await this.try(cwd, args, options)
    if (r.code !== 0) throw new Error(`Git refused: ${reason(r) || `git ${args[0]} failed.`}`)
    return r
  }
  private async tryIn(copy: Copy, args: string[], options?: GitOptions): Promise<GitOutput> {
    // Only its own operations use the Git folder and the branch of a copy, one at a time.
    return this.try(copy.path, args, options, async (lock) => {
      const { common } = await this.place()
      return lock.includes('-mango-') && lock.includes(`${sep}worktrees${sep}`) || lock.startsWith(join(common, 'refs', 'heads', ...copy.branch.split('/')))
    })
  }
  /** Git in a copy, with the person's name on what it commits. */
  private async in(copy: Copy, args: string[], options?: GitOptions): Promise<GitOutput> {
    const r = await this.tryIn(copy, args, options)
    if (r.code !== 0) throw new Error(`Git refused in the copy of ${copy.place}: ${reason(r) || `git ${args[0]} failed.`}`)
    return r
  }

  /** Where the project's repository is. Rejects when a run cannot work with it. */
  private async place(): Promise<Place> {
    if (this.where) return this.where
    let dir: string
    try { dir = realpathSync.native(this.given) } catch { throw new Error('The project folder does not exist any more.') }
    const r = await this.try(dir, ['rev-parse', '--show-toplevel', '--git-common-dir'])
    const lines = line(r).split(/\r?\n/)
    if (r.code !== 0) throw new Error(/not a git repository|must be run in a work tree/i.test(r.err) ? 'This project is not a Git repository.' : `Git refused: ${reason(r)}`)
    if (lines.length !== 2 || !lines[0]) throw new Error('Git cannot work with the path of this project.')
    const top = realpathSync.native(lines[0])
    const common = realpathSync.native(resolve(dir, lines[1]!))
    const key = keyOf(dir, this.id)
    const sub = relative(top, dir).split(sep).join('/')
    if (sub.startsWith('..') || isAbsolute(sub)) throw new Error('Git cannot work with the path of this project.')
    return this.where = { dir, top, sub, common, key, data: join(common, 'mango-slices', key) }
  }
  private async tip(branch: string): Promise<string | null> {
    const { top } = await this.place()
    const r = await this.try(top, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`])
    return r.code === 0 ? oid(line(r)) : null
  }
  private async tipOf(branch: string): Promise<string> {
    const tip = await this.tip(branch)
    if (!tip) throw new Error(`The branch ${branch} does not exist any more.`)
    return tip
  }
  private async contains(commit: string, part: string): Promise<boolean> {
    if (commit === part) return true
    const { top } = await this.place()
    const r = await this.try(top, ['merge-base', '--is-ancestor', part, commit])
    if (r.code > 1) throw new Error(`Git refused: ${reason(r)}`)
    return r.code === 0
  }
  private async treeOf(commit: string): Promise<string> {
    const { top } = await this.place()
    const r = await this.try(top, ['rev-parse', '--verify', '--quiet', `${commit}^{tree}`])
    if (r.code !== 0) throw new Error('This commit is not in the repository any more.')
    return oid(line(r))
  }
  /** The person's name and address, or Mango's when Git has none. */
  private async identity(): Promise<Record<string, string>> {
    if (this.who) return this.who
    const { top } = await this.place()
    const known = await this.try(top, ['-c', 'user.useConfigOnly=true', 'var', 'GIT_COMMITTER_IDENT'])
    if (known.code === 0) return this.who = {}
    const get = async (key: string) => line(await this.try(top, ['config', '--get', key])).trim()
    const name = await get('user.name') || 'Mango'
    const email = await get('user.email') || 'mango@localhost'
    return this.who = { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email }
  }
  private async worktrees(): Promise<Entry[]> {
    const { top } = await this.place()
    const entries: Entry[] = []
    for (const l of (await this.git(top, ['worktree', 'list', '--porcelain'])).out.toString('utf8').split(/\r?\n/)) {
      if (l.startsWith('worktree ')) entries.push({ path: resolve(l.slice(9)), branch: null, bare: false })
      else if (l.startsWith('branch refs/heads/')) entries.at(-1)!.branch = l.slice(18)
      else if (l === 'bare') entries.at(-1)!.bare = true
    }
    return entries
  }
  /** `ignored`: a whole folder as one, unless only some files in it are. */
  private async status(cwd: string, untracked: 'all' | 'no' | 'ignored', copy?: Copy): Promise<Status> {
    const args = ['status', '--porcelain=v2', '--branch', '-z', '--no-renames', '--ignore-submodules=none', `--untracked-files=${untracked === 'no' ? 'no' : 'all'}`, ...(untracked === 'ignored' ? ['--ignored=matching'] : [])]
    const r = copy ? await this.in(copy, args) : await this.git(cwd, args)
    const s: Status = { head: null, branch: null, changed: [], untracked: [], ignored: [] }
    for (const row of split(r.out)) {
      const f = row.split(' ')
      if (row.startsWith('# branch.oid ')) s.head = f[2] === '(initial)' ? null : oid(f[2])
      else if (row.startsWith('# branch.head ')) s.branch = row.slice(14) === '(detached)' ? null : row.slice(14)
      else if (f[0] === '1') s.changed.push({ xy: f[1]!, sub: f[2]!, index: f[7]!, path: f.slice(8).join(' ') })
      else if (f[0] === 'u') s.changed.push({ xy: f[1]!, sub: f[2]!, index: '', path: f.slice(10).join(' '), unmerged: { ours: f[4] !== '000000', theirs: f[5] !== '000000' } })
      else if (f[0] === '?') s.untracked.push(row.slice(2))
      else if (f[0] === '!') s.ignored.push(row.slice(2))
    }
    return s
  }
  private async gitDir(cwd: string): Promise<string> {
    return resolve(cwd, line(await this.git(cwd, ['rev-parse', '--absolute-git-dir'])))
  }
  private async busy(gitDir: string): Promise<string | null> {
    return BUSY.find(([file]) => existsSync(join(gitDir, file)))?.[1] ?? null
  }

  /* ---------- records ---------- */

  private async folder(): Promise<string> {
    const { data, common } = await this.place()
    await mkdir(data, { recursive: true, mode: 0o700 })
    if (await realpath(data) !== join(await realpath(common), 'mango-slices', basename(data))) throw new Error('The folder for this run\'s records leads somewhere else. Remove mango-slices in the Git folder, then try again.')
    return data
  }
  private async write(name: string, value: unknown) {
    const data = await this.folder()
    const draft = join(data, `${randomUUID()}.tmp`)
    try {
      const file = await openFile(draft, 'wx', 0o600)
      try {
        await file.writeFile(JSON.stringify(value))
        await file.sync()
      } finally { await file.close() }
      await rename(draft, join(data, name))
    } catch (e) {
      await rm(draft, { force: true })
      throw new Error(`Mango could not write in the Git folder of this project: ${(e as Error).message}`)
    }
  }
  private async read<T>(name: string): Promise<T | null> {
    const { data } = await this.place()
    const text = await readOr(join(data, name))
    if (!text) return null
    try {
      const v = JSON.parse(text.toString('utf8'))
      return v && typeof v === 'object' && v.v === 1 ? v as T : null
    } catch { return null }
  }
  private async pathOf(place: string) {
    const { top, key } = await this.place()
    return { path: join(dirname(top), `${basename(top)}-mango-${key}-${place}`), branch: `mango/${key}/${place}` }
  }
  /** The record of a copy, when it says what it has to. */
  private async record(place: string): Promise<Copy | null> {
    const copy = await this.read<Copy>(`${place}.json`)
    if (!copy) return null
    const { path, branch } = await this.pathOf(place)
    if (copy.run !== this.id || copy.place !== place || copy.path !== path || copy.branch !== branch) throw new Error(`The record of the copy ${place} does not fit this run. Mango leaves it alone.`)
    return { ...copy, git: typeof copy.git === 'string' ? copy.git : undefined, from: oid(copy.from), seen: oid(copy.seen), readyAt: oid(copy.readyAt ?? copy.seen), made: Array.isArray(copy.made) ? copy.made.filter(p => typeof p === 'string' && goodPath(p.replace(/\/$/, ''))) : [] }
  }
  private save(copy: Copy) { return this.write(`${copy.place}.json`, copy) }

  /** Whether the folder is the worktree it should be: its own root, with a Git folder of its own in this repository that knows it. */
  private async isCopy(path: string, git?: string): Promise<boolean> {
    if (await kindOf(path) !== 'folder' || !existsSync(join(path, '.git'))) return false
    const { common } = await this.place()
    const r = await this.try(path, ['rev-parse', '--show-toplevel', '--git-common-dir', '--absolute-git-dir'])
    const [top, shared, own] = line(r).split(/\r?\n/)
    if (r.code !== 0 || !top || !shared || !own) return false
    try {
      const dir = realpathSync.native(own)
      const back = (await readFile(join(dir, 'gitdir'), 'utf8')).trim()
      return realpathSync.native(top) === realpathSync.native(path) && realpathSync.native(resolve(path, shared)) === common
        && dirname(dir) === join(common, 'worktrees') && (!git || git === dir)
        && realpathSync.native(dirname(resolve(dir, back))) === realpathSync.native(path)
    } catch { return false }
  }
  /** The copy to work on. What a killed command left behind in it is gone, and the builder's files are back. */
  private async own(place: string): Promise<Copy> {
    const copy = await this.record(place)
    if (!copy || copy.state !== 'ready') throw new Error(`There is no copy of the project for ${place} any more.`)
    if (!await this.isCopy(copy.path, copy.git)) throw new Error(`The copy ${copy.path} is gone or is no worktree of this project any more.`)
    await this.showFlagged(copy)
    await this.afterCrash(copy)
    return copy
  }
  private async projectIn(copy: Copy): Promise<Folder> {
    const { sub } = await this.place()
    return { path: sub ? join(copy.path, ...sub.split('/')) : copy.path, branch: copy.branch, from: copy.from }
  }

  /* ---------- look, rules, begin ---------- */

  async look(): Promise<Look> {
    const none = (problem: Look['problem'], branch: string | null = null): Look => ({ problem, branch, commit: null, dirty: 0 })
    let dir: string
    try { dir = realpathSync.native(this.given) } catch { throw new Error('The project folder does not exist any more.') }
    let version: GitOutput
    try { version = await this.runGit(dir, ['--version']) } catch (e) {
      if (/ENOENT/.test((e as Error).message) || (e as Error).message === GIT_MISSING) return none('git')
      throw e
    }
    const [, major, minor] = /(\d+)\.(\d+)/.exec(line(version)) ?? []
    if (!major || Number(major) < 2 || (Number(major) === 2 && Number(minor) < 30)) return none('git')
    const inside = await this.try(dir, ['rev-parse', '--is-inside-work-tree'])
    if (inside.code !== 0 && !/not a git repository/i.test(inside.err)) throw new Error(`Git refused: ${reason(inside)}`)
    if (inside.code !== 0 || line(inside) !== 'true') return none('no-git')
    const { top, sub } = await this.place()
    const s = await this.status(top, 'all')
    if (!s.head) return none('empty', s.branch)
    // A folder that only happens to be somewhere below a repository, which knows nothing of it.
    if (sub && (await this.try(top, ['cat-file', '-e', `${s.head}:${sub}`])).code !== 0) return none('no-git')
    const rules = sub ? `${sub}/${RULES_FILE}` : RULES_FILE
    const found: Look = { branch: s.branch, commit: s.head, dirty: [...s.changed.map(c => c.path), ...s.untracked].filter(p => p !== rules).length }
    return await this.busy(await this.gitDir(top)) ? { problem: 'busy', ...found } : found
  }

  /** Read as they are, committed or not. A link leads to a file of the project, or it says nothing. */
  async rules(): Promise<{ text: string }> {
    let dir: string
    try { dir = realpathSync.native(this.given) } catch { throw new Error('The project folder does not exist any more.') }
    const none = { text: '' }
    const missing = (e: unknown) => ['ENOENT', 'ENOTDIR', 'ELOOP'].includes((e as NodeJS.ErrnoException).code ?? '')
    const refuse = (e: unknown) => new Error(`${RULES_FILE} could not be read: ${(e as Error).message}`)
    let file: string
    try { file = await realpath(join(dir, RULES_FILE)) } catch (e) {
      if (missing(e)) return none
      throw refuse(e)
    }
    if (staysOut(relative(dir, file).split(sep).join('/'))) return none
    // Not a pipe that never answers, nor a link that was put there this moment.
    const opened = await openFile(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch((e: unknown) => {
      if (missing(e)) return null
      throw refuse(e)
    })
    if (!opened) return none
    try {
      if (!(await opened.stat()).isFile()) return none
      // No character takes more than three bytes for each unit of a string, and the mark at the start takes three.
      const buffer = Buffer.alloc((LIMITS.rules + 1) * 3 + 3)
      let size = 0
      while (size < buffer.length) {
        const { bytesRead } = await opened.read(buffer, size, buffer.length - size, size)
        if (!bytesRead) break
        size += bytesRead
      }
      return { text: rulesIn(buffer.subarray(0, size)) }
    } catch (e) { throw refuse(e) } finally { await opened.close() }
  }

  async begin(name: string | null): Promise<{ branch: string; start: string }> {
    const { top } = await this.place()
    const current = await this.try(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
    const branch = current.code === 0 ? line(current) : null
    if (name === null || name === branch) {
      if (!branch) throw new Error('No branch is checked out in the project. Switch to the branch the slices should land on.')
      const start = await this.tip(branch)
      if (!start) throw new Error('The project has no commit yet. Commit what is there first.')
      return { branch, start }
    }
    const what = await this.busy(await this.gitDir(top))
    if (what) throw new Error(`${what} is going on in the project. Finish it first.`)
    // Our copies need `mango/…`, which Git cannot have beside a branch `mango`.
    if (/^mango(?:\/|$)/i.test(name) || (await this.try(top, ['check-ref-format', '--branch', name])).code !== 0) throw new Error(`"${name}" cannot be used as a branch name here. Choose another one.`)
    if (await this.tip(name)) throw new Error(`A branch named ${name} already exists. Choose another name, or switch to it first.`)
    const r = await this.try(top, ['switch', '--quiet', '--no-track', '-c', name])
    if (r.code !== 0) throw new Error(`The branch ${name} could not be made: ${reason(r)}`)
    return { branch: name, start: await this.tipOf(name) }
  }

  /* ---------- open ---------- */

  async open(place: string, branch: string): Promise<Folder> {
    const { top, sub, data } = await this.place()
    const { path, branch: own } = await this.pathOf(place)
    const there = await this.record(place)
    if (there?.state === 'ready' && await this.isCopy(path, there.git)) return this.projectIn(await this.own(place))

    const tip = await this.tipOf(branch)
    const copy: Copy = { v: 1, run: this.id, place, path, branch: own, from: tip, state: 'making', made: [], seen: tip, readyAt: tip }
    let at = tip
    if (there) {
      const kept = await this.tip(own)
      // Its folder was deleted by somebody: what was committed there is still on its branch.
      if ((there.state === 'ready' || there.work) && kept && kept !== there.from) {
        at = kept
        Object.assign(copy, { from: there.from, seen: there.seen, readyAt: there.seen, work: true })
      }
      const left = await kindOf(path)
      if (there.state === 'ready' && left && (left === 'file' || (await readdir(path)).length)) throw new Error(`${path} is no worktree of this project any more. Move it away, then try again.`)
      await this.save(copy)
      await this.dropWorktree(path)
    } else if (await kindOf(path)) {
      throw new Error(`${path} is in the way of a copy of the project. Move it away, then try again.`)
    }
    await this.save(copy)
    if (sub && (await this.try(top, ['cat-file', '-e', `${at}:${sub}`])).code !== 0) {
      await this.forget(place)
      throw new Error(`The branch ${branch} does not have the project's folder ${sub}. Commit it first.`)
    }
    const added = await this.try(top, ['worktree', 'add', '--quiet', '--force', '--no-track', '-B', own, '--', path, at], undefined, lock => lock.includes(join('mango', copy.branch.split('/')[1]!)))
    if (added.code !== 0) {
      if (await this.tip('mango')) throw new Error('A branch named "mango" is in the way of Mango\'s own branches. Rename it, then try again.')
      throw new Error(`Git could not make a copy of the project in ${dirname(path)}: ${reason(added)}`)
    }
    copy.git = realpathSync.native(await this.gitDir(path))
    copy.made = await this.copyEnv(top, path)
    await this.submodules(top, path)
    await this.learn(copy)
    copy.state = 'ready'
    delete copy.work
    await rm(join(data, `${place}.running`), { force: true })
    await this.save(copy)
    return this.projectIn(copy)
  }

  /**
   * The env files Git does not have, at the same places in the copy (`copy_env_files` in `git.rs`). A link is followed only
   * inside the project, and nothing there is replaced. One that cannot be copied is left out: a command that needs it says so.
   */
  private async copyEnv(top: string, path: string): Promise<string[]> {
    const names = split((await this.git(top, ['ls-files', '-z', '--others', '--directory'])).out)
      .filter(n => !n.endsWith('/') && goodPath(n) && isEnv(n.slice(n.lastIndexOf('/') + 1)))
    const copied: string[] = []
    for (const name of names) {
      const target = join(path, ...name.split('/'))
      try {
        const real = await realpath(join(top, ...name.split('/')))
        const info = await stat(real)
        if (!real.startsWith(top + sep) || !info.isFile()) continue
        if (await kindOf(target)) { continue }
        let parent = dirname(target)
        while (!await kindOf(parent)) parent = dirname(parent)
        if (parent !== path && await realpath(parent) !== parent) continue
        await mkdir(dirname(target), { recursive: true })
        await copyFile(real, target, constants.COPYFILE_EXCL)
        await chmod(target, info.mode & 0o777)
        copied.push(name)
      } catch { /* left out */ }
    }
    return copied
  }

  /**
   * Submodules as the copy's index has them, from the project's own when it has them, so that nothing is downloaded twice.
   * What was changed in them goes.
   */
  private async submodules(from: string, path: string, depth = 0): Promise<void> {
    if (depth > 5 || !existsSync(join(path, '.gitmodules'))) return
    const names = new Map<string, string>()
    const r = await this.try(path, ['config', '-z', '--file', '.gitmodules', '--get-regexp', '^submodule\\..*\\.path$'])
    for (const row of split(r.out)) {
      const [key = '', value = ''] = row.split('\n')
      names.set(value, key.slice('submodule.'.length, -'.path'.length))
    }
    for (const row of split((await this.git(path, ['ls-files', '-z', '--stage'])).out)) {
      const at = row.slice(row.indexOf('\t') + 1)
      const name = names.get(at)
      if (!/^160000 \S+ 0\t/.test(row) || !name || !goodPath(at) || !goodPath(name) || name.includes('=')) continue
      const parts = at.split('/')
      const source = join(from, ...parts)
      const local = await this.isTop(source) ? await this.gitDir(source) : null
      const inside = join(path, ...parts)
      // Not `--init`: it writes in the settings that all worktrees share, the person's own. `--checkout`: also one that says `update = none`.
      const update = ['-c', `submodule.${name}.active=true`, 'submodule', '--quiet', 'update', '--checkout', '--force', '--', at]
      if (local && await this.isTop(inside) && (await this.try(inside, ['cat-file', '-e', `${row.split(' ')[1]}^{commit}`])).code !== 0) {
        await this.try(inside, ['-c', 'protocol.file.allow=always', 'fetch', '--quiet', local, 'HEAD', '+refs/heads/*:refs/remotes/origin/*'])
      }
      let done = false
      if (local) {
        done = (await this.try(path, ['-c', `submodule.${name}.url=${local}`, '-c', 'protocol.file.allow=always', ...update])).code === 0 && await this.isTop(inside)
        // Its own server again, for who fetches there and for submodules with relative addresses.
        const url = done ? line(await this.try(source, ['config', '--get', 'remote.origin.url'])) : ''
        if (url) await this.git(inside, ['config', 'remote.origin.url', url])
      }
      if (!done) {
        const ssh = process.env.GIT_SSH_COMMAND || line(await this.try(path, ['config', '--get', 'core.sshCommand'])) || 'ssh'
        const r = await this.try(path, update, { env: { GIT_SSH_COMMAND: `${ssh} -o BatchMode=yes`, SSH_ASKPASS_REQUIRE: 'never' } })
        // One the project does not have either changes nothing for its commands.
        if (r.code !== 0 && local) throw new Error(`The submodule ${at} could not be copied: ${reason(r)}`)
        if (r.code !== 0 || !await this.isTop(inside)) continue
      }
      await this.git(inside, ['clean', '-ffdq'])
      await this.submodules(source, inside, depth + 1)
    }
  }

  /** Whether a folder is a repository of its own. In any other, Git would work in the one around it. */
  private async isTop(dir: string): Promise<boolean> {
    if (!existsSync(join(dir, '.git'))) return false
    const r = await this.try(dir, ['rev-parse', '--show-toplevel'])
    try { return r.code === 0 && realpathSync.native(line(r)) === realpathSync.native(dir) } catch { return false }
  }

  /* ---------- a copy as a commit has it ---------- */

  /**
   * Files that Git was told not to look at (`update-index --assume-unchanged`, `--skip-worktree`) are looked at again: a change
   * in one would pass and not land. Those of a sparse checkout that are not there keep their mark.
   */
  private async showFlagged(copy: Copy) {
    const rows = split((await this.in(copy, ['ls-files', '-v', '-z'])).out).filter(row => !/^[HMRCK] /.test(row))
    if (!rows.length) return
    const sparse = line(await this.try(copy.path, ['config', '--get', '--type=bool', 'core.sparseCheckout'])) === 'true'
    const path = (row: string) => row.slice(2)
    const unchanged = rows.filter(row => /^[a-z]/.test(row)).map(path)
    const skipped = rows.filter(row => /^s/i.test(row)).map(path).filter(p => !sparse || existsSync(join(copy.path, ...p.split('/'))))
    if (unchanged.length) await this.in(copy, ['update-index', '--no-assume-unchanged', '-z', '--stdin'], { input: list(unchanged) })
    if (skipped.length) await this.in(copy, ['update-index', '--no-skip-worktree', '-z', '--stdin'], { input: list(skipped) })
  }

  /** Puts the copy at `commit`, on its branch. What setup made and what Git ignores stays. `keep`: also what no change takes. */
  private async restore(copy: Copy, commit: string, keep: boolean): Promise<void> {
    const gitDir = await this.gitDir(copy.path)
    const s = await this.status(copy.path, 'all', copy)
    const busy = await this.busy(gitDir)
    if (busy || s.branch !== copy.branch || s.head !== commit || s.changed.length) {
      for (const quit of [['rebase', '--quit'], ['am', '--quit']]) if (existsSync(join(gitDir, quit[0] === 'am' ? 'rebase-apply' : 'rebase-merge'))) await this.tryIn(copy, quit)
      if (existsSync(join(gitDir, 'BISECT_LOG'))) await this.tryIn(copy, ['bisect', 'reset', 'HEAD'])
      if (s.branch !== copy.branch) {
        // The files as they are first belong to no branch, then to the copy's own again.
        await this.in(copy, ['update-ref', `refs/heads/${copy.branch}`, commit])
        await this.in(copy, ['symbolic-ref', 'HEAD', `refs/heads/${copy.branch}`])
      }
      await this.in(copy, ['reset', '--hard', '--quiet', commit])
      await this.submodules((await this.place()).top, copy.path)
    }
    // Read again: `.gitignore` itself may have been among the changes.
    await this.removeNew(copy, (await this.status(copy.path, 'all', copy)).untracked.filter(p => !keep || !staysOut(p)))
    if (copy.conflict) {
      delete copy.conflict
      await this.save(copy)
    }
  }
  /** Files nobody committed, but what setup made. */
  private async removeNew(copy: Copy, untracked: string[]) {
    const made = madeBy(copy)
    for (const path of untracked) {
      if (made(path)) continue
      const file = join(copy.path, ...path.split('/').filter(Boolean))
      if (relative(copy.path, file).startsWith('..')) continue
      await removeAll(file)
      await removeEmpty(dirname(file), copy.path)
    }
  }

  async restoreTo(place: string, commit: string): Promise<Record<string, never>> {
    const copy = await this.own(place)
    await this.treeOf(commit)
    await this.restore(copy, commit, true)
    return {}
  }

  /* ---------- run ---------- */

  async run(place: string, commit: string | null, command: string, limitMs: number, setup: boolean): Promise<CommandRun> {
    if (typeof command !== 'string' || !command.trim() || command.length > LIMITS.command || /[\0\r\n]/.test(command)) throw new Error('A command has to be one line of text.')
    const copy = await this.own(place)
    const at = commit ?? oid(line(await this.in(copy, ['rev-parse', '--verify', 'HEAD^{commit}'])))
    const tree = await this.treeOf(at)
    await this.restore(copy, at, true)
    const most = setup ? LIMITS.setupMs : LIMITS.commandMs
    const limit = Number.isFinite(limitMs) ? Math.min(Math.max(limitMs, 1), most) : most
    const { data } = await this.place()
    const mark = `${place}.running`
    let over = false
    try {
      const aside = await this.setAside(copy)
      const started = Date.now()
      // While this file is touched, what changes in the copy is the command's doing (`afterCrash`).
      const running: Mark = { v: 1, commit: at, aside }
      await this.write(mark, running)
      const touch = setInterval(() => { const now = new Date(); utimes(join(data, mark), now, now).catch(() => {}) }, 1000)
      let r
      try {
        r = await runCommand(command, {
          cwd: (await this.projectIn(copy)).path, limitMs: limit, signal: this.signal, keep: LIMITS.output,
          onStart: left => this.write(mark, { ...running, ...left }), mark: join(data, mark),
        })
      } finally {
        clearInterval(touch)
        over = true
      }
      await this.showFlagged(copy)
      if (setup && r.stopped !== 'signal') {
        await this.in(copy, ['reset', '--hard', '--quiet', at])
        const known = madeBy(copy)
        const more = (await this.status(copy.path, 'all', copy)).untracked.filter(p => !known(p) && goodPath(p.replace(/\/$/, '')))
        if (more.length) copy.made = [...copy.made, ...await this.shorter(copy, more)]
        // Ended by itself, on content that has all that came in: nothing is owed any more.
        const ready = r.code !== null && copy.readyAt !== copy.seen && await this.contains(at, copy.seen)
        if (ready) copy.readyAt = copy.seen
        if (more.length || ready) await this.save(copy)
      }
      await this.restore(copy, at, false)
      await this.learn(copy)
      await this.bringBack(copy)
      await rm(join(data, mark), { force: true })
      if (r.stopped === 'signal') throw Object.assign(new Error('The command was stopped.'), { name: 'AbortError' })
      return { command, code: r.code, ...(r.stopped ? { stopped: r.stopped } : {}), ms: r.ms, at: started, tree, output: r.code === 0 ? endOf(r.output, LIMITS.outputPassed) : r.output }
    } catch (e) {
      // Whoever works in the copy next has its files. The rest is put right by the next operation.
      if (over || !existsSync(join(data, mark))) await this.bringBack(copy).catch(() => {})
      throw e
    }
  }
  /** Files by name, a folder full of them that a tool makes again (`node_modules/`), or far too many, as the folder. */
  private async shorter(copy: Copy, files: string[]): Promise<string[]> {
    if (files.length <= 200) return files
    const count = new Map<string, number>()
    for (const path of files) for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) count.set(path.slice(0, i + 1), (count.get(path.slice(0, i + 1)) ?? 0) + 1)
    // A folder with files of the project in it is not setup's as a whole.
    const apart = split((await this.in(copy, ['ls-files', '-z', '--others', '--exclude-standard', '--directory'])).out).filter(f => f.endsWith('/') && goodPath(f.slice(0, -1)))
    const full = [...count].filter(([folder, n]) => (n > FOLDER || (n > 50 && isCache(copy.path, folder))) && apart.some(f => folder.startsWith(f))).map(([folder]) => folder)
    const top = full.filter(f => !full.some(up => up !== f && f.startsWith(up)))
    return [...top, ...files.filter(p => !top.some(f => p.startsWith(f)))]
  }
  /**
   * Mango was killed while a command ran. What of it is still at work is ended first. Its files are in the copy and would become
   * part of the change: they go, unless somebody has worked there since, which shows in anything newer than the last touch of the
   * mark. A command that went on without Mango makes newer files too, so then they go all the same.
   */
  private async afterCrash(copy: Copy) {
    const { data } = await this.place()
    const file = join(data, `${copy.place}.running`)
    const mark = await this.read<Mark>(`${copy.place}.running`)
    const aside = await this.read<Aside>(`${copy.place}.aside.json`)
    if (!mark) {
      if (aside) await this.bringBack(copy, aside.at)
      return
    }
    let touched = (await stat(file)).mtimeMs
    // Twice: a command that ends without its driver touches the mark once more.
    for (let i = 0; Date.now() - touched < 3000; i++) {
      await pause(3000 - Math.max(Date.now() - touched, 0))
      const now = (await stat(file).catch(() => null))?.mtimeMs
      if (now === touched) break
      if (!now || i) throw new Error(`A command is still running in the copy of ${copy.place}. Try again when it has ended.`)
      touched = now
    }
    const orphan = await endLeft(mark)
    const last = orphan ? Infinity : touched + 2500
    const newer = async (path: string) => {
      const at = join(copy.path, ...path.split('/').filter(Boolean))
      const info = await lstat(at).catch(() => lstat(dirname(at)).catch(() => null))
      return !!info && info.mtimeMs > last
    }
    const some = async (paths: string[]) => {
      for (const path of paths) if (await newer(path)) return true
      return false
    }
    await this.showFlagged(copy)
    const s = await this.status(copy.path, 'ignored', copy)
    const since = (!orphan && (s.head !== mark.commit || s.branch !== copy.branch)) || await some([...s.changed.map(c => c.path), ...s.untracked])
    const out = !!aside && !aside.back
    if (!since) await this.restore(copy, oid(mark.commit), !out)
    // Not when the builder's own are back already, or somebody made more: those would pass for the command's.
    if (!since && (out || !mark.aside) && !await some(await this.strays(copy, s))) await this.learn(copy)
    await this.bringBack(copy, last)
    await rm(file, { force: true })
  }

  /* ---------- files beside the commit ---------- */

  /** The files of an ignored folder, but caches. Null: too many. */
  private async within(copy: Copy, folder: string, most: number): Promise<string[] | null> {
    const found: string[] = []
    const go = async (dir: string): Promise<boolean> => {
      for (const e of await readdir(join(copy.path, ...dir.split('/')), { withFileTypes: true }).catch(() => [])) {
        const path = `${dir}${e.name}`
        if (e.name === '.git' || isCache(copy.path, path)) continue
        if (e.isDirectory()) { if (!await go(`${path}/`)) return false } else if (found.push(path) > most) return false
      }
      return true
    }
    return await go(folder) ? found : null
  }
  private async printOf(copy: Copy, path: string, hash: boolean): Promise<{ print: Print; text?: Buffer } | null> {
    const file = join(copy.path, ...path.split('/'))
    const info = await lstat(file).catch(() => null)
    if (!info) return null
    const print: Print = { size: info.size, mtime: info.mtimeMs, mode: info.isSymbolicLink() ? 0 : info.mode & 0o777 }
    if (!hash || info.size > KEPT.size || !(info.isFile() || info.isSymbolicLink())) return { print }
    const text = info.isSymbolicLink() ? Buffer.from(await readlink(file)) : await readOr(file)
    return text ? { print: { ...print, hash: createHash('sha256').update(text).digest('hex') }, text } : { print }
  }
  /**
   * Remembers what is beside the commit as setup's or a command's. Only called while no file of a builder's can be among it. Small
   * files are kept, so that a command finds them as they were when the builder has changed them.
   */
  private async learn(copy: Copy) {
    const kept = join(await this.folder(), `${copy.place}.kept`)
    await mkdir(kept, { recursive: true, mode: 0o700 })
    const s = await this.status(copy.path, 'ignored', copy)
    const made = madeBy(copy)
    const files: Known['files'] = copy.made.filter(p => p.endsWith('/')).map(p => [p, null])
    const whole = new Set(files.map(([p]) => p))
    const there = new Set(await readdir(kept))
    const used = new Set<string>()
    let room = KEPT.all
    for (const row of [...s.ignored, ...s.untracked.filter(made)]) {
      if ([...whole].some(f => row.startsWith(f)) || isCache(copy.path, row)) continue
      const paths = row.endsWith('/') ? await this.within(copy, row, FOLDER) : [row]
      if (!paths) { files.push([row, null]); continue }
      for (const path of paths) {
        const is = await this.printOf(copy, path, used.size < KEPT.files && room > 0)
        if (!is) continue
        const { print, text } = is
        if (text && !used.has(print.hash!)) {
          room -= text.length
          used.add(print.hash!)
          if (!there.has(print.hash!)) {
            const draft = join(kept, `${randomUUID()}.tmp`)
            await writeFile(draft, text, { mode: 0o600 })
            await rename(draft, join(kept, print.hash!))
          }
        }
        files.push([path, print])
      }
    }
    await this.write(`${copy.place}.known.json`, { v: 1, files } satisfies Known)
    for (const name of there) if (!used.has(name)) await rm(join(kept, name), { force: true })
  }
  /**
   * A builder's files that will not be part of the change though Git does not say so: ignored ones that neither setup nor a command
   * made, and those of setup's that were changed. A folder with nothing else in it is one entry.
   */
  private async strays(copy: Copy, s: Status): Promise<string[]> {
    const read = await this.read<Known>(`${copy.place}.known.json`)
    // A copy of before this was written down: what is there counts as setup's.
    if (!Array.isArray(read?.files)) return []
    const known = new Map(read.files)
    const whole = read.files.filter(([, print]) => !print).map(([p]) => p)
    const made = madeBy(copy)
    const found: string[] = []
    const look = async (path: string) => {
      const was = known.get(path)
      if (!was || await this.differs(copy, path, was)) found.push(path)
    }
    for (const row of [...s.ignored, ...s.untracked.filter(made)]) {
      if (whole.some(f => row.startsWith(f)) || isCache(copy.path, row)) continue
      if (!row.endsWith('/')) { await look(row); continue }
      const paths = await this.within(copy, row, FOLDER * 5)
      if (!paths || (paths.length && !read.files.some(([p]) => p.startsWith(row)))) found.push(row)
      else for (const path of paths) await look(path)
    }
    return found
  }
  private async differs(copy: Copy, path: string, was: Print): Promise<boolean> {
    const now = (await this.printOf(copy, path, false))?.print
    if (!now) return true
    if (now.mode !== was.mode || now.size !== was.size) return true
    return now.mtime !== was.mtime && (!was.hash || (await this.printOf(copy, path, true))?.print.hash !== was.hash)
  }

  /**
   * Moves what will not be part of the change out of the copy, so that a command runs without it, and puts setup's own files back where
   * the builder changed or removed them. A rename into a folder beside the copy: at once, whatever the size, and where no
   * tool looks. What goes where is written down first. True: something was moved.
   */
  private async setAside(copy: Copy): Promise<boolean> {
    const s = await this.status(copy.path, 'ignored', copy)
    const made = madeBy(copy)
    const files = [...new Set([...await this.strays(copy, s), ...s.untracked.filter(p => !made(p) && staysOut(p))])]
    const folder = asideOf(copy.path)
    if (files.length) {
      await this.write(`${copy.place}.aside.json`, { v: 1, at: Date.now(), files } satisfies Aside)
      try {
        await mkdir(folder, { recursive: true, mode: 0o700 })
        for (const [i, path] of files.entries()) {
          const file = join(copy.path, ...path.split('/').filter(Boolean))
          await rename(file, join(folder, String(i)))
          await removeEmpty(dirname(file), copy.path)
        }
      } catch (e) {
        throw new Error(`Files that are not part of the change could not be moved out of ${copy.path}: ${(e as Error).message}`)
      }
    }
    const { data } = await this.place()
    for (const [path, print] of (await this.read<Known>(`${copy.place}.known.json`))?.files ?? []) {
      const file = join(copy.path, ...path.split('/'))
      if (!print?.hash || await kindOf(file)) continue
      const text = await readOr(join(data, `${copy.place}.kept`, print.hash))
      if (!text) continue
      try {
        await mkdir(dirname(file), { recursive: true })
        if (!print.mode) { await symlink(text.toString('utf8'), file); continue }
        await writeFile(file, text, { flag: 'wx', mode: 0o600 })
        await chmod(file, print.mode)
        await utimes(file, print.mtime / 1000, print.mtime / 1000)
      } catch { /* A file is where its folder was: the command says what it misses. */ }
    }
    return files.length > 0
  }
  /** The builder's files are where they were, over what the command made there. What somebody wrote after `last` stays instead. */
  private async bringBack(copy: Copy, last = Infinity) {
    const { data } = await this.place()
    const name = `${copy.place}.aside.json`
    const aside = await this.read<Aside>(name)
    if (!aside) return
    if (!aside.back) await this.write(name, { ...aside, back: true } satisfies Aside)
    const folder = asideOf(copy.path)
    const back = async (from: string, to: string): Promise<void> => {
      const is = await kindOf(from)
      if (!is) return
      const there = await kindOf(to)
      if (is === 'folder' && there === 'folder') {
        for (const entry of await readdir(from)) await back(join(from, entry), join(to, entry))
        return
      }
      if (there && (await lstat(to)).mtimeMs > last) return
      if (there) await removeAll(to)
      else {
        // A file the command made may be where a folder was.
        for (let up = dirname(to); up.startsWith(copy.path + sep); up = dirname(up)) if (await kindOf(up) === 'file') await unlink(up)
        await mkdir(dirname(to), { recursive: true })
      }
      await rename(from, to)
    }
    for (const [i, path] of aside.files.entries()) {
      const to = join(copy.path, ...path.split('/').filter(Boolean))
      if (to.startsWith(copy.path + sep)) await back(join(folder, String(i)), to)
    }
    await removeAll(folder)
    await rm(join(data, name), { force: true })
  }

  /* ---------- gather, revert, seal ---------- */

  async gather(place: string, branch: string, message: string): Promise<Gathered> {
    const copy = await this.own(place)
    const tip = await this.tipOf(branch)
    await this.backOnBranch(copy)
    const open = await this.unresolved(copy, tip)
    if (open.length) return { how: 'conflict', files: open }
    const left = await this.commitAll(copy, tip, message)
    const head = oid(line(await this.in(copy, ['rev-parse', '--verify', 'HEAD^{commit}'])))
    if (!await this.contains(head, tip)) {
      await this.makeRoom(copy, head, tip)
      const env = await this.identity()
      const r = await this.tryIn(copy, ['merge', '--quiet', '--no-edit', '--no-stat', '--no-verify', '--ff', '--no-squash', '--commit', '-m', `Merge ${branch}`, tip], { env })
      await this.submodules((await this.place()).top, copy.path)
      if (r.code !== 0) {
        const s = await this.status(copy.path, 'no', copy)
        const files = s.changed.filter(c => c.unmerged)
        if (!files.length) throw new Error(`What landed meanwhile could not be brought into the copy of ${place}: ${reason(r)}`)
        await this.noteConflict(copy, head, tip, files)
        return { how: 'conflict', files: files.map(f => f.path) }
      }
    }
    return this.gathered(copy, tip, left)
  }

  /** HEAD on the copy's own branch, with the work the agent did elsewhere. */
  private async backOnBranch(copy: Copy) {
    const gitDir = await this.gitDir(copy.path)
    const what = await this.busy(gitDir)
    const s = await this.status(copy.path, 'all', copy)
    const refuse = (why: string) => new Error(`${why} in the copy ${copy.path}. Put it back on its branch ${copy.branch}, then try again.`)
    if (what === 'A rebase' || what === 'A bisect') throw refuse(`${what} is going on`)
    if (s.branch === copy.branch && s.head) return
    if (!s.head) throw refuse('A branch without a commit is checked out')
    const own = await this.tip(copy.branch)
    // Its work goes on from the copy's: the copy's branch moves up to it.
    if (await this.contains(s.head, own ?? copy.from)) {
      await this.in(copy, ['update-ref', `refs/heads/${copy.branch}`, s.head, ...(own ? [own] : [])])
      await this.in(copy, ['symbolic-ref', 'HEAD', `refs/heads/${copy.branch}`])
      return
    }
    const made = madeBy(copy)
    // It only looked at something older or elsewhere, and left nothing there.
    if (!what && !s.changed.length && !s.untracked.some(p => !made(p)) && own && await this.contains(own, s.head)) {
      await this.in(copy, ['checkout', '--quiet', copy.branch, '--'])
      return
    }
    throw refuse('Another branch is checked out')
  }

  /** Remembers how Git left the files, so that one nobody has touched is not taken for resolved. */
  private async noteConflict(copy: Copy, ours: string, theirs: string, files: Changed[]) {
    const seen: Record<string, string> = {}
    for (const f of files) seen[f.path] = await this.print(copy, f.path)
    copy.conflict = { ours, theirs, files: seen }
    await this.save(copy)
  }
  private async print(copy: Copy, path: string): Promise<string> {
    const text = await readOr(join(copy.path, ...path.split('/')))
    return text ? createHash('sha256').update(text).digest('hex') : ''
  }

  /** Files of a merge that nobody has settled yet. */
  private async unresolved(copy: Copy, tip: string): Promise<string[]> {
    const unmerged = (await this.status(copy.path, 'no', copy)).changed.filter(c => c.unmerged)
    const before = copy.conflict
    const paths = [...new Set([...unmerged.map(c => c.path), ...Object.keys(before?.files ?? {}).filter(goodPath)])]
    if (!paths.length) return []
    const head = line(await this.in(copy, ['rev-parse', '--verify', 'HEAD^{commit}']))
    const open: string[] = []
    let unseen = false
    for (const path of paths) {
      const text = await readOr(join(copy.path, ...path.split('/')))
      // `.gitattributes` may ask for longer or shorter ones.
      const asked = Number(/: (\d+)\s*$/.exec(line(await this.try(copy.path, ['check-attr', 'conflict-marker-size', '--', path])))?.[1])
      const size = Math.max(1, Math.min(7, asked || 7))
      if (text && markers(text, size).length) {
        // Lines like these may belong to the file: a test of a merge tool has them on both sides.
        const known = new Set<string>()
        for (const commit of [before?.ours ?? head, before?.theirs ?? tip]) {
          for (const m of markers((await this.try(copy.path, ['cat-file', 'blob', `${commit}:${path}`])).out, size)) known.add(m)
        }
        if (markers(text, size).some(m => !known.has(m))) { open.push(path); continue }
      }
      const entry = unmerged.find(c => c.path === path)
      // A picture, or a file one side deleted: Git leaves no markers there. Staging it or changing it settles it.
      const plain = !entry || !(entry.unmerged!.ours || entry.unmerged!.theirs) || (entry.unmerged!.ours && entry.unmerged!.theirs && !!text && !text.subarray(0, 8000).includes(0))
      if (plain) continue
      if (before?.files[path] === undefined) { open.push(path); unseen = true } else if (before.files[path] === await this.print(copy, path)) open.push(path)
    }
    if (unseen) await this.noteConflict(copy, before?.ours ?? head, before?.theirs ?? tip, unmerged)
    return open
  }

  /** Everything in the copy becomes part of its branch, but secrets (named in the result) and what setup made. */
  private async commitAll(copy: Copy, tip: string, message: string): Promise<string[]> {
    const made = madeBy(copy)
    const left = new Set<string>()
    let s = await this.status(copy.path, 'ignored', copy)
    if (s.changed.some(c => c.sub[1] === 'C') && await this.behind(copy, s.changed)) {
      await this.submodules((await this.place()).top, copy.path)
      s = await this.status(copy.path, 'ignored', copy)
    }
    for (const path of await this.strays(copy, s)) left.add(path)
    for (const c of s.changed) {
      // `S`, then: another commit in it, changed files, new files.
      if (c.sub[2] === 'M') throw new Error(`Files in the submodule ${c.path} were changed. A run cannot land those: undo them in ${copy.path}, or change the submodule on its own.`)
      if (c.sub[1] === 'C' && !line(await this.git(join(copy.path, ...c.path.split('/')), ['branch', '--remotes', '--contains', 'HEAD', '--format=%(refname)']))) {
        throw new Error(`The submodule ${c.path} has a commit that is on no server. A run cannot land it: push it from ${copy.path} first.`)
      }
    }
    const add: string[] = []
    for (const path of s.untracked) {
      if (made(path)) continue
      if (staysOut(path)) left.add(path)
      else add.push(path)
    }
    if (s.changed.length) await this.sparse(copy, 'add', ['--update', '--', '.'])
    if (add.length) await this.sparse(copy, 'add', ['--pathspec-from-file=-', '--pathspec-file-nul'], { input: list(add) })
    // An agent that commits by itself takes everything there is. The files stay in the copy.
    const shared = await this.try(copy.path, ['merge-base', 'HEAD', tip])
    if (shared.code === 0) {
      const others = existsSync(join(await this.gitDir(copy.path), 'MERGE_HEAD')) ? new Set(split((await this.in(copy, ['ls-tree', '-r', '-z', '--name-only', 'MERGE_HEAD'])).out)) : null
      const wrong = split((await this.in(copy, ['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=A', '-z', oid(line(shared)), '--'])).out)
        .filter(p => !others?.has(p) && (made(p) || isSecret(p)))
      if (wrong.length) await this.sparse(copy, 'rm', ['--cached', '--quiet', '--force', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: list(wrong) })
      const known = new Map((await this.read<Known>(`${copy.place}.known.json`))?.files)
      for (const p of wrong) {
        const was = known.get(p)
        if (!made(p) || (was && await this.differs(copy, p, was))) left.add(p)
      }
    }
    const merging = !!await this.busy(await this.gitDir(copy.path))
    const tree = oid(line(await this.in(copy, ['write-tree'])))
    if (merging || tree !== oid(line(await this.in(copy, ['rev-parse', '--verify', 'HEAD^{tree}'])))) {
      await this.in(copy, ['commit', '--quiet', '--no-verify', '--allow-empty', '--cleanup=whitespace', '-F', '-'], { input: wordsOf(message), env: await this.identity() })
    }
    if (copy.conflict) {
      delete copy.conflict
      await this.save(copy)
    }
    return [...left].sort().slice(0, NAMED).map(p => p.replace(/[\x00-\x1f\x7f]/g, '?'))
  }
  /** Also for files outside a sparse checkout. A Git that does not know `--sparse` does not mind them either. */
  private async sparse(copy: Copy, verb: string, args: string[], options?: GitOptions) {
    const r = await this.tryIn(copy, [verb, '--sparse', ...args], options)
    if (r.code === 129) await this.in(copy, [verb, ...args], options)
    else if (r.code !== 0) throw new Error(`Git refused in the copy of ${copy.place}: ${reason(r)}`)
  }

  /** A merge brought a newer submodule and was cut off before that was checked out: its old commit is nobody's change. */
  private async behind(copy: Copy, changed: Changed[]): Promise<boolean> {
    for (const c of changed) {
      if (c.sub !== 'SC..' || !goodPath(c.path)) continue
      const old = await this.try(copy.path, ['rev-parse', '--verify', '--quiet', `${copy.seen}:${c.path}`])
      const now = line(await this.git(join(copy.path, ...c.path.split('/')), ['rev-parse', 'HEAD']))
      if (old.code === 0 && line(old) === now && c.index !== now) return true
    }
    return false
  }

  /** What setup made must not stop a merge that brings the same file: setup runs again after it. */
  private async makeRoom(copy: Copy, head: string, tip: string) {
    const coming = split((await this.in(copy, ['diff', '--name-only', '--no-renames', '--diff-filter=A', '-z', head, tip, '--'])).out)
    const made = madeBy(copy)
    for (const path of coming) if (goodPath(path) && made(path) && await kindOf(join(copy.path, ...path.split('/'))) === 'file') await unlink(join(copy.path, ...path.split('/')))
  }

  /** The copy's commit against the tip it now contains. */
  private async gathered(copy: Copy, tip: string, left: string[]): Promise<Gathered> {
    const [commit, tree, date] = line(await this.in(copy, ['log', '-1', '--format=%H%n%T%n%ct', 'HEAD', '--'])).split('\n')
    const brought = copy.readyAt === tip ? [] : split((await this.in(copy, ['diff', '--name-only', '--no-renames', '-z', copy.readyAt, tip, '--'])).out)
    if (copy.seen !== tip) {
      copy.seen = tip
      await this.save(copy)
    }
    const kept = left.length ? { left } : {}
    if (tree === await this.treeOf(tip)) return { how: 'empty', commit: oid(commit), tree: oid(tree), ...kept, brought }
    // The same date each time makes the same commit each time.
    const when = `${Number(date)} +0000`
    const env = { ...await this.identity(), GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when }
    const shown = oid(line(await this.in(copy, ['commit-tree', oid(tree), '-p', tip, '-F', '-'], { input: `Change of ${copy.place}\n`, env })))
    const change: Change = { commit: oid(commit), tree: oid(tree), onto: oid(tip), shown, files: await this.files(copy.path, tip, shown), ...kept }
    return { how: 'change', change, brought }
  }
  private async files(cwd: string, from: string, to: string): Promise<FileChange[]> {
    const rows = split((await this.git(cwd, ['diff', '--raw', '--numstat', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '-z', from, to, '--'])).out)
    const kinds = new Map<string, FileChange['kind']>()
    const files: FileChange[] = []
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!
      if (row.startsWith(':')) {
        const letter = row.at(-1)
        kinds.set(rows[++i]!, letter === 'A' ? 'added' : letter === 'D' ? 'deleted' : 'changed')
        continue
      }
      const [added, removed, ...path] = row.split('\t')
      files.push({ path: path.join('\t'), added: Number(added) || 0, removed: Number(removed) || 0, kind: kinds.get(path.join('\t')) ?? 'changed' })
    }
    return files
  }

  async revert(place: string, branch: string, commit: string): Promise<Gathered> {
    const copy = await this.own(place)
    const tip = await this.tipOf(branch)
    await this.treeOf(commit)
    if (!await this.contains(tip, commit)) throw new Error(`This change is not on ${branch}, so there is nothing to take out.`)
    await this.restore(copy, tip, true)
    const [subject = '', parents = ''] = line(await this.in(copy, ['log', '-1', '--format=%s%n%P', commit, '--'])).split('\n')
    if (!parents) throw new Error('This is the first commit of the project. It cannot be taken out.')
    await this.makeRoom(copy, tip, `${commit}^1`)
    const env = await this.identity()
    const r = await this.tryIn(copy, ['revert', '--no-commit', ...(parents.includes(' ') ? ['-m', '1'] : []), commit], { env })
    if (r.code !== 0) {
      const files = (await this.status(copy.path, 'no', copy)).changed.filter(c => c.unmerged).map(c => c.path)
      await this.restore(copy, tip, true)
      if (!files.length) throw new Error(`The change could not be taken out: ${reason(r)}`)
      return { how: 'conflict', files }
    }
    await this.in(copy, ['commit', '--quiet', '--no-verify', '--allow-empty', '--cleanup=whitespace', '-F', '-'], { input: wordsOf(`Revert "${subject}"`), env })
    return this.gathered(copy, tip, [])
  }

  async seal(place: string, branch: string, message: string): Promise<{ commit: string; onto: string } | null> {
    const copy = await this.own(place)
    const tip = await this.tipOf(branch)
    const head = await this.tipOf(copy.branch)
    if (!await this.contains(head, tip)) return null
    const commit = oid(line(await this.in(copy, ['commit-tree', await this.treeOf(head), '-p', tip, '-F', '-'], { input: wordsOf(message), env: await this.identity() })))
    return { commit, onto: tip }
  }

  /* ---------- land ---------- */

  async land(branch: string, commit: string, onto: string): Promise<Landed> {
    const { top, data } = await this.place()
    const tip = await this.tipOf(branch)
    await this.treeOf(commit)
    if (await this.contains(tip, commit)) {
      await rm(join(data, LANDING), { force: true })
      return { how: 'landed' }
    }
    const root = (await this.worktrees()).find(w => w.branch === branch && !w.bare && existsSync(w.path))?.path
    // First of all: files that a killed landing left half done have to be whole, whatever comes of this one.
    await this.settleLanding()
    if (tip !== onto) return { how: 'moved' }
    if (!await this.contains(commit, onto)) throw new Error('This change was not made for the branch as it is.')

    if (!root) {
      if (await this.rebased(branch)) throw new Error(`A rebase of ${branch} is going on. Finish it, then try again.`)
      const r = await this.try(top, ['update-ref', '-m', 'mango: land a slice', `refs/heads/${branch}`, commit, onto])
      if (r.code === 0) return { how: 'landed' }
      if (await this.tip(branch) !== onto) return { how: 'moved' }
      throw new Error(`The branch ${branch} could not be moved: ${reason(r)}`)
    }

    const what = await this.busy(await this.gitDir(root))
    if (what) throw new Error(`${what} is going on in ${root}. Finish it, then try again.`)
    const changed = split((await this.git(root, ['diff', '--name-only', '--no-renames', '-z', onto, commit, '--'])).out)
    const yours = await this.inTheWay(root, onto, commit, changed)
    if (yours.length) return { how: 'yours', files: yours }
    await this.write(LANDING, { v: 1, branch, commit, onto, root, at: Date.now(), files: changed } satisfies Landing)
    // The person may have gone to another branch just now: that one must not move.
    if (line(await this.try(root, ['symbolic-ref', '--quiet', 'HEAD'])) !== `refs/heads/${branch}`) return { how: 'moved' }
    let r: GitOutput
    try {
      r = await this.try(root, ['merge', '--ff-only', '--no-squash', '--quiet', '--no-stat', '--no-overwrite-ignore', '--no-verify-signatures', commit], { env: await this.identity() })
    } catch (e) {
      // It never began.
      if (e instanceof Locked) await rm(join(data, LANDING), { force: true })
      throw e
    }
    const now = await this.tipOf(branch)
    if (await this.contains(now, commit)) {
      await rm(join(data, LANDING), { force: true })
      return { how: 'landed' }
    }
    if (now !== onto) {
      await rm(join(data, LANDING), { force: true })
      return { how: 'moved' }
    }
    // Refused, or broken off half way (a full disk): the files as they were.
    const late = await this.inTheWay(root, onto, commit, changed)
    if (/overwritten by merge|untracked working tree|not uptodate/i.test(r.err) && late.length) {
      await rm(join(data, LANDING), { force: true })
      return { how: 'yours', files: late }
    }
    await this.settleLanding()
    throw new Error(`Git could not bring the change into ${root}: ${reason(r)}`)
  }

  /** Puts right what a landing that was killed left in the person's folder. */
  private async settleLanding() {
    const landing = await this.read<Landing>(LANDING)
    if (!landing) return
    const { data } = await this.place()
    const root = (await this.worktrees()).find(w => w.branch === landing.branch && w.path === landing.root && existsSync(w.path))?.path
    if (root && await this.tip(landing.branch) === landing.onto) await this.repair(landing)
    await rm(join(data, LANDING), { force: true })
  }

  /** Whether some worktree is in the middle of rebasing the branch: Git shows none on it then. */
  private async rebased(branch: string): Promise<boolean> {
    const { common } = await this.place()
    const linked = await readdir(join(common, 'worktrees')).catch(() => [])
    for (const dir of [common, ...linked.map(d => join(common, 'worktrees', d))]) {
      for (const kind of ['rebase-merge', 'rebase-apply']) {
        if ((await readOr(join(dir, kind, 'head-name')))?.toString('utf8').trim() === `refs/heads/${branch}`) return true
      }
    }
    return false
  }

  /** The person's files that the change would write over: changed, staged, new or ignored ones. */
  private async inTheWay(root: string, onto: string, commit: string, changed: string[]): Promise<string[]> {
    const found = new Set<string>()
    const next = await this.blobs(root, commit, changed)
    const before = await this.blobs(root, onto, changed)
    const s = await this.status(root, 'no')
    const mine = new Set(changed)
    for (const c of s.changed) {
      // Staged exactly as the change has it: Git goes along with that.
      if (!mine.has(c.path)) continue
      if (c.xy[1] === '.' && (c.xy[0] === 'D' ? !next.has(c.path) : c.index === next.get(c.path))) continue
      // Git leaves the files of a submodule alone.
      if (c.xy[0] === '.' && c.sub.startsWith('S')) continue
      found.add(c.path)
    }
    const staged = new Set(s.changed.map(c => c.path))
    const folded = new Set([...before.keys()].map(p => p.toLowerCase()))
    const caseless = line(await this.try(root, ['config', '--get', '--type=bool', 'core.ignorecase'])) === 'true'
    const seen = new Map<string, Awaited<ReturnType<typeof kindOf>>>()
    const kind = async (path: string) => {
      if (!seen.has(path)) seen.set(path, await kindOf(join(root, ...path.split('/'))))
      return seen.get(path)!
    }
    for (const path of changed) {
      if (before.has(path) || !next.has(path) || staged.has(path)) continue
      const parts = path.split('/')
      let blocked = ''
      for (let i = 1; i < parts.length && !blocked; i++) {
        const up = parts.slice(0, i).join('/')
        const is = await kind(up)
        if (!is) break
        if (is === 'file' && !before.has(up)) blocked = up
      }
      if (blocked) { found.add(blocked); continue }
      const is = await kind(path)
      if (is === 'file' && !(caseless && folded.has(path.toLowerCase()))) found.add(path)
      if (is === 'folder') for (const f of split((await this.git(root, ['ls-files', '-z', '--others', '--', path])).out)) found.add(f)
    }
    return [...found].sort()
  }
  /** What `commit` has at these paths. */
  private async blobs(root: string, commit: string, paths: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>()
    if (!paths.length) return out
    const wanted = new Set(paths)
    for (const row of split((await this.git(root, ['ls-tree', '-r', '-z', '--full-tree', commit])).out)) {
      const path = row.slice(row.indexOf('\t') + 1)
      if (wanted.has(path)) out.set(path, row.split(/[ \t]/)[2]!)
    }
    return out
  }

  /**
   * After a landing that was cut off: its files as they were before it. Each of them was the branch's own then (`inTheWay`),
   * so one that is now missing, as the change has it, or the start of either was left by Git. Any other was the
   * person's doing since, and is left alone.
   */
  private async repair(landing: Landing) {
    const { root, onto, commit } = landing
    const files = landing.files.filter(goodPath)
    await this.clearLock(root, landing.at)
    const before = await this.blobs(root, onto, files)
    const next = await this.blobs(root, commit, files)
    const now = await this.hashes(root, files)
    // Files a sparse checkout leaves out are missing on purpose.
    const absent = new Set(split((await this.git(root, ['ls-files', '-t', '-z'])).out).filter(row => row.startsWith('S ')).map(row => row.slice(2)))
    const ours = async (path: string, file: string) => {
      const hash = now.get(path)
      return (!!hash && (hash === next.get(path) || hash === before.get(path)))
        || await this.partOf(root, file, commit, next.has(path) ? path : null) || this.partOf(root, file, onto, before.has(path) ? path : null)
    }
    const again: string[] = []
    // New ones first: a file may have become a folder, or the other way round.
    for (const path of files.filter(p => !before.has(p))) {
      const file = join(root, ...path.split('/'))
      const is = await kindOf(file)
      if (is === 'folder' || (is && !await ours(path, file))) continue
      if (is) await unlink(file)
      await removeEmpty(dirname(file), root)
      again.push(path)
    }
    const back: string[] = []
    for (const path of files.filter(p => before.has(p))) {
      const file = join(root, ...path.split('/'))
      const is = await kindOf(file)
      if (!is && absent.has(path)) continue
      if (is !== 'folder' && (!is || await ours(path, file))) back.push(path)
    }
    if (back.length || again.length) await this.git(root, ['reset', '--quiet', '--pathspec-from-file=-', '--pathspec-file-nul', onto], { input: list([...back, ...again]) })
    if (back.length) await this.git(root, ['checkout-index', '--force', '--index', '-z', '--stdin'], { input: list(back) })
  }
  /** The index lock of a Git that was killed in the landing. A later one is somebody else's. */
  private async clearLock(root: string, at: number) {
    const lock = join(await this.gitDir(root), 'index.lock')
    const until = Date.now() + this.lockMs
    while (await kindOf(lock)) {
      if (Date.now() < until) { await pause(Math.min(200, this.lockMs)); continue }
      const made = (await stat(lock).catch(() => null))?.mtimeMs ?? 0
      if (made < at - 2000 || made > at + GIT_FILES_LIMIT_MS) throw locked(lock)
      await rm(lock, { force: true })
    }
  }
  /** What Git would make of the files that are there, in one call. */
  private async hashes(root: string, paths: string[]): Promise<Map<string, string>> {
    const there: string[] = []
    for (const path of paths) if ((await lstat(join(root, ...path.split('/'))).catch(() => null))?.isFile()) there.push(path)
    if (!there.length) return new Map()
    const r = await this.git(root, ['hash-object', '--stdin-paths'], { input: `${there.join('\n')}\n` })
    return new Map(line(r).split(/\r?\n/).map((hash, i) => [there[i]!, hash]))
  }
  /** Whether the file is what `commit` has at `path`, or the start of it. */
  private async partOf(root: string, file: string, commit: string, path: string | null): Promise<boolean> {
    if (!path) return false
    const whole = await this.try(root, ['cat-file', '--filters', `${commit}:${path}`])
    if (whole.code !== 0) return false
    const text = (await lstat(file)).isSymbolicLink() ? Buffer.from(await readlink(file)) : await readOr(file)
    return !!text && text.length <= whole.out.length && whole.out.subarray(0, text.length).equals(text)
  }

  /* ---------- pictures ---------- */

  async picture(place: string, path: unknown): Promise<{ name: string; mime: string; data: string }> {
    if (typeof path !== 'string' || !path || path.length > 4096 || path.includes('\0')) throw new Error('This is no path of a picture.')
    let file = path
    if (!isAbsolute(path)) {
      const copy = await this.record(place)
      if (!copy || !await this.isCopy(copy.path, copy.git)) throw new Error(`There is no copy of the project for ${place} any more.`)
      const { path: project } = await this.projectIn(copy)
      file = resolve(project, path)
      if (!file.startsWith(project + sep)) throw new Error('The picture is not in the copy of the project.')
    }
    const name = basename(file).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120)
    // Neither a link, nor a pipe that never answers.
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
    if (windows && (await lstat(file).catch(() => null))?.isSymbolicLink()) throw new Error(`${name} is a link, not a picture.`)
    const opened = await openFile(file, flags).catch(() => { throw new Error(`The picture ${name} could not be opened.`) })
    try {
      const info = await opened.stat()
      if (!info.isFile()) throw new Error(`${name} is no picture.`)
      if (info.size > PICTURE) throw new Error(`The picture ${name} is larger than 10 MB.`)
      const buffer = Buffer.alloc(info.size)
      let size = 0
      while (size < buffer.length) {
        const { bytesRead } = await opened.read(buffer, size, buffer.length - size, size)
        if (!bytesRead) break
        size += bytesRead
      }
      const data = buffer.subarray(0, size)
      const png = data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && data.subarray(12, 16).toString('latin1') === 'IHDR'
      const jpeg = data.length > 4 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
      if (!png && !jpeg) throw new Error(`${name} is no PNG or JPEG picture.`)
      return { name, mime: png ? 'image/png' : 'image/jpeg', data: data.toString('base64') }
    } finally { await opened.close() }
  }

  /* ---------- close, tidy ---------- */

  async close(place: string): Promise<Record<string, never>> {
    const { path, branch } = await this.pathOf(place)
    const copy = await this.record(place)
    const mark = await this.read<Mark>(`${place}.running`)
    if (mark) await endLeft(mark)
    // From here on nothing in it is worth keeping: a folder that is half gone must not pass for a copy.
    if (copy) await this.save({ ...copy, state: 'making' })
    // Without a record only a worktree of this repository that carries the run's name is known to be a copy.
    if (copy || !await kindOf(path) || await this.isCopy(path)) await this.dropWorktree(path)
    await removeAll(asideOf(path))
    const tip = await this.tip(branch)
    if (tip) {
      const { top, common } = await this.place()
      const r = await this.try(top, ['update-ref', '-d', `refs/heads/${branch}`, tip], undefined, lock => lock.startsWith(join(common, 'refs', 'heads', ...branch.split('/'))))
      if (r.code !== 0) throw new Error(`The branch ${branch} could not be removed: ${reason(r)}`)
    }
    await this.forget(place)
    return {}
  }
  /** The folder and what Git knows of it. The caller made sure that it is a copy of this run. */
  private async dropWorktree(path: string) {
    const { top } = await this.place()
    try { await removeAll(path) } catch (e) {
      const why = (e as NodeJS.ErrnoException).code
      throw new Error(why === 'EBUSY' || why === 'EPERM' || why === 'ENOTEMPTY'
        ? `Something still uses the folder ${path}. Close what is open in it, then try again.`
        : `The folder ${path} could not be removed: ${(e as Error).message}`)
    }
    if (!(await this.worktrees()).some(w => w.path === path)) return
    const r = await this.try(top, ['worktree', 'remove', '--force', '--force', '--', path])
    if (r.code !== 0) throw new Error(`Git could not let go of the folder ${path}: ${reason(r)}`)
  }
  private async forget(place: string) {
    const { data } = await this.place()
    for (const name of ['running', 'aside.json', 'known.json', 'kept', 'json']) await rm(join(data, `${place}.${name}`), { recursive: true, force: true })
  }

  async tidy(keep: string[]): Promise<{ closed: string[] }> {
    const { data, top, key } = await this.place()
    await this.settleLanding()
    const places = new Set<string>()
    for (const file of await readdir(data).catch(() => [])) if (file.endsWith('.json') && file !== LANDING) places.add(file.slice(0, -5))
    const start = join(dirname(top), `${basename(top)}-mango-${key}-`)
    for (const w of await this.worktrees()) if (w.path.startsWith(start)) places.add(w.path.slice(start.length))
    for (const name of await readdir(dirname(top)).catch(() => [])) if (name.startsWith(basename(start)) && name.endsWith('.aside')) places.add(name.slice(basename(start).length, -'.aside'.length))
    for (const b of line(await this.git(top, ['for-each-ref', '--format=%(refname)', `refs/heads/mango/${key}/`])).split(/\r?\n/)) places.add(b.slice(`refs/heads/mango/${key}/`.length))
    const closed: string[] = []
    let failed: unknown
    for (const place of [...places].filter(p => PLACE.test(p) && !keep.includes(p)).sort()) {
      try {
        await this.close(place)
        closed.push(place)
      } catch (e) { failed ??= e }
    }
    // What a killed driver left in the others is put right before anybody works there.
    for (const place of keep) {
      try {
        const copy = await this.record(place)
        if (copy?.state === 'ready' && await this.isCopy(copy.path, copy.git)) await this.afterCrash(copy)
      } catch (e) { failed ??= e }
    }
    if (failed) throw failed
    if (!keep.length) {
      await rm(data, { recursive: true, force: true })
      await rmdir(dirname(data)).catch(() => {})
    }
    return { closed }
  }
}

const LANDING = '_landing.json'
/** Where a builder's files wait while a command runs. No place has a dot in its name. */
const asideOf = (path: string) => `${path}.aside`
const PICTURE = 10 * 1024 * 1024

/** Whether setup made a path: by its name, or in a folder it made. */
function madeBy(copy: Copy): (path: string) => boolean {
  const files = new Set(copy.made)
  const folders = copy.made.filter(p => p.endsWith('/'))
  return path => files.has(path) || folders.some(f => path.startsWith(f))
}
/** The lines Git puts around the two sides of a conflict, of `size` signs or more. */
const markers = (text: Buffer, size: number) => text.toString('utf8').match(new RegExp(`^(?:<{${size},}|>{${size},})(?: .*)?$`, 'gm'))?.map(m => m.trimEnd()) ?? []
/** The rules in the first bytes of their file, cut at the end of a line. Empty: it is no text. */
function rulesIn(bytes: Buffer): string {
  let text: string
  // `stream`: a character may be cut in the middle at the end.
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true }) } catch { return '' }
  if (text.includes('\0')) return ''
  text = text.replace(/\r\n?/g, '\n')
  if (text.length > LIMITS.rules) {
    const end = text.lastIndexOf('\n', LIMITS.rules)
    // One line that is most of it is cut where it is too long.
    text = end > LIMITS.rules / 2 ? text.slice(0, end) : text.slice(0, LIMITS.rules).replace(/[\ud800-\udbff]$/, '')
  }
  return text.trim()
}
/** A commit message Git takes. */
const wordsOf = (message: string) => `${message.replace(/\0/g, '').replace(/\r\n?/g, '\n').trim().slice(0, 20_000) || 'Save the work of a slice'}\n`
