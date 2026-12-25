import { envPath, parseEnvPath } from '~/utils/envPath'
import type { GitBranchList, GitLocalBranch, GitRemoteBranch } from '~/types/ipc'
import type { RemoteBackend } from '../types'
import { count, explainSyncFailure, NO_REMOTE, parseWorktrees, type RawWorktree } from '../git'
import {
  change, changed, conflictedFiles, conflictLines, ConflictsError, saidBy, STATUS, statusIn, stoppedOnConflicts,
} from './operation'
import { branchRef, refArg, revArg, shaArg } from './refs'
import type { GitCommand, GitResult } from './types'

/**
 * Branches: listing, making, checking out, merging, rebasing, renaming and deleting them, and the exchange with
 * the remote. Ports of the desktop's `branch_*`, `checkout*`, `fetch`, `pull`, `merge` and `rebase` (`git.rs`) with
 * its sentences. Git decides about uncommitted changes, as there. Whether a chat is at work in the folder is
 * the screen's to ask first (`state/folderBusy.ts`), for a branch's worktree too when that goes with it.
 */

type Batch = Pick<RemoteBackend, 'gitBatch'>

/** The worktree a branch is checked out in, other than the folder asked about. */
export interface BranchWorktree {
  /** Its folder, as an `env://` path. */
  path: string
  /** The repository's main working tree. */
  isMain: boolean
  locked: boolean
  /** Its folder is gone; git would forget it on a prune. */
  gone: boolean
}

export interface LocalBranch extends GitLocalBranch {
  /** Where else it is checked out: it can't be checked out here too, and goes only with that worktree. */
  worktree: BranchWorktree | null
}

export interface BranchList extends GitBranchList {
  local: LocalBranch[]
}

/** Git won't delete the branch without `force`: some of its commits are nowhere else. */
export class UnmergedError extends Error {
  constructor(message: string, readonly branch: string) {
    super(message)
    this.name = 'UnmergedError'
  }
}

const line = (r: GitResult) => r.out.replace(/[\r\n]+$/, '')
const names = (r: GitResult) => r.out.split('\n').map(l => l.trim()).filter(Boolean)
const ok = (r: GitResult) => r.code === 0

const HEAD_REF: GitCommand = { args: ['symbolic-ref', '-q', 'HEAD'] }
const HEAD_OID: GitCommand = { args: ['rev-parse', '-q', '--verify', 'HEAD^{commit}'] }
const REMOTES: GitCommand = { args: ['remote'] }
const TOP: GitCommand = { args: ['rev-parse', '--show-toplevel'] }
const worktreeList = (z: boolean): GitCommand => ({ args: ['worktree', 'list', '--porcelain', ...(z ? ['-z'] : [])] })
const exists = (ref: string): GitCommand => ({ args: ['show-ref', '--verify', '--quiet', ref] })

/** The branch HEAD is on, also one with no commit yet; null when detached. */
const onBranch = (r: GitResult): string | null => (ok(r) && line(r).startsWith('refs/heads/') ? line(r).slice('refs/heads/'.length) : null)
const oidIn = (r: GitResult): string | null => (ok(r) && line(r) ? line(r) : null)

/* ---------- the list ---------- */

/** Field separator of the list's format (never appears in ref data). */
const SEP = '\x1f'
export const BRANCH_FORMAT = `--format=${[
  '%(refname)', '%(refname:short)', '%(upstream:short)', '%(upstream:track,nobracket)', '%(committerdate:unix)', '%(contents:subject)',
].join('%1f')}`

/** "ahead 2, behind 1", "gone" or "". */
function parseTrack(track: string): { ahead: number; behind: number; gone: boolean } {
  const n = (word: string) => Number(new RegExp(`(?:^|, )${word} (\\d+)`).exec(track)?.[1] ?? 0)
  return { ahead: n('ahead'), behind: n('behind'), gone: track.split(',').some(p => p.trim() === 'gone') }
}

/** `for-each-ref` output in `BRANCH_FORMAT`. */
export function parseRefs(text: string, current: string | null): { local: GitLocalBranch[]; remote: GitRemoteBranch[] } {
  const local: GitLocalBranch[] = []
  const remote: GitRemoteBranch[] = []
  for (const record of text.split('\n')) {
    const f = record.split(SEP)
    if (f.length < 6) continue
    const [ref, , upstream, track, seconds, subject] = f as [string, string, string, string, string, string]
    const time = (Number.parseInt(seconds, 10) || 0) * 1000
    if (ref.startsWith('refs/heads/')) {
      const name = ref.slice('refs/heads/'.length)
      const { ahead, behind, gone } = parseTrack(track)
      local.push({ name, isCurrent: name === current, upstream: upstream || null, upstreamGone: gone, ahead, behind, time, subject })
    } else if (ref.startsWith('refs/remotes/')) {
      const name = ref.slice('refs/remotes/'.length)
      // "origin/HEAD" points at the default branch, it is not one.
      if (!name.endsWith('/HEAD') && name.includes('/')) remote.push({ name, remote: name.split('/')[0]!, time, subject })
    }
  }
  return { local, remote }
}

/** The worktrees `git worktree list -z` answered, main first; git before 2.36 has no `-z` and is asked again. */
async function worktreesIn(git: Batch, path: string, r: GitResult): Promise<RawWorktree[]> {
  if (ok(r)) return parseWorktrees(r.out, '\0')
  const [plain] = r.err.includes('unknown switch') ? await git.gitBatch(path, [worktreeList(false)]) : [r]
  if (!ok(plain!)) throw new Error(saidBy(plain!, 'git worktree list'))
  return parseWorktrees(plain!.out, '\n')
}

/** A folder of the environment `path` is in, as an `env://` path. */
function there(path: string, dir: string): string {
  const loc = parseEnvPath(path)
  if (!loc) throw new Error(`${path} is not a folder in an environment.`)
  return envPath({ ...loc, dir })
}

const sameDir = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '')

/** Local and remote branches, newest first, with where each local one is checked out. One round trip. */
export async function listBranches(git: Batch, path: string): Promise<BranchList> {
  const [head, refs, remotes, top, trees] = await git.gitBatch(path, [
    HEAD_REF,
    { args: ['for-each-ref', '--sort=-committerdate', BRANCH_FORMAT, 'refs/heads', 'refs/remotes'], cap: 16 * 1024 * 1024 },
    REMOTES, TOP, worktreeList(true),
  ])
  if (!ok(refs!)) throw new Error(saidBy(refs!, 'git for-each-ref'))
  if (!ok(remotes!)) throw new Error(saidBy(remotes!, 'git remote'))
  const current = onBranch(head!)
  const { local, remote } = parseRefs(refs!.out, current)
  // A branch with no commits yet has no ref, but it is still where you are.
  if (current !== null && !local.some(b => b.name === current)) {
    local.unshift({ name: current, isCurrent: true, upstream: null, upstreamGone: false, ahead: 0, behind: 0, time: 0, subject: '' })
  }
  const elsewhere = new Map<string, BranchWorktree>()
  const list = await worktreesIn(git, path, trees!)
  list.forEach((w, i) => {
    if (w.bare || w.branch === null || sameDir(w.path, line(top!))) return
    elsewhere.set(w.branch, { path: there(path, w.path), isMain: i === 0, locked: w.locked, gone: w.prunable })
  })
  return { current, local: local.map(b => ({ ...b, worktree: elsewhere.get(b.name) ?? null })), remote, remotes: names(remotes!) }
}

/* ---------- making and checking out ---------- */

const validName = (name: string): GitCommand => ({ args: ['check-ref-format', '--branch', name] })
function checkName(r: GitResult, name: string): void {
  if (!ok(r)) throw new Error(`"${name}" is not a valid branch name`)
}

/** Whether a branch and a tag both have the name: git would take the tag. */
const twice = (name: string): GitCommand[] => [exists(`refs/heads/${name}`), exists(`refs/tags/${name}`)]
/** The name to hand git: as it is (a merge's message quotes it), unless a tag has it too. */
const branchFirst = (name: string, [branch, tag]: readonly GitResult[]) => (ok(branch!) && ok(tag!) ? `heads/${name}` : revArg(name))

/** A new branch at `from` (a branch, tag or commit; null: at HEAD), checked out when `checkout` is set. */
export async function createBranch(git: Batch, path: string, name: string, from: string | null, checkout: boolean): Promise<void> {
  const branch = refArg(name)
  const start = from?.trim() ? refArg(from) : null
  const [valid, ...both] = await git.gitBatch(path, [validName(branch), ...(start ? twice(start) : [])])
  checkName(valid!, branch)
  await changed(git, path, ...(checkout ? ['switch', '--create'] : ['branch']), branch, ...(start ? [branchFirst(start, both)] : []))
}

/** Check out a local branch. */
export async function checkoutBranch(git: Batch, path: string, branch: string): Promise<void> {
  await changed(git, path, 'switch', refArg(branch))
}

/**
 * Check out a remote branch such as "origin/feature": the local branch of that name if there is one, else a
 * new one tracking it. Resolves with the local branch's name.
 */
export async function checkoutRemote(git: Batch, path: string, branch: string): Promise<string> {
  const name = refArg(branch)
  const [remotes, heads] = await git.gitBatch(path, [REMOTES, { args: ['for-each-ref', '--format=%(refname)', 'refs/heads'] }])
  if (!ok(remotes!)) throw new Error(saidBy(remotes!, 'git remote'))
  if (!ok(heads!)) throw new Error(saidBy(heads!, 'git for-each-ref'))
  const remote = names(remotes!).filter(r => name.startsWith(`${r}/`)).sort((a, b) => b.length - a.length)[0]
  if (!remote) throw new Error(`"${name}" is not a remote branch`)
  const local = refArg(name.slice(remote.length + 1))
  if (names(heads!).includes(`refs/heads/${local}`)) await checkoutBranch(git, path, local)
  else await changed(git, path, 'switch', '--create', local, '--track', `refs/remotes/${name}`)
  return local
}

/** Check out one commit (its full id) as a detached HEAD. */
export async function checkoutCommit(git: Batch, path: string, sha: string): Promise<void> {
  await changed(git, path, 'switch', '--detach', `${shaArg(sha)}^{commit}`)
}

/* ---------- fetch and pull ---------- */

const REMOTE_REFS: GitCommand = { args: ['for-each-ref', '--format=%(objectname) %(refname)', 'refs/remotes'], cap: 16 * 1024 * 1024 }

const remoteRefs = (r: GitResult): Map<string, string> => new Map((ok(r) ? names(r) : []).flatMap((l) => {
  const at = l.indexOf(' ')
  return at < 0 || l.endsWith('/HEAD') ? [] : [[l.slice(at + 1), l.slice(0, at)] as const]
}))

/** What a fetch changed among the remote branches. */
export function describeFetch(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>): string {
  const updated = [...after].filter(([ref, oid]) => before.has(ref) && before.get(ref) !== oid).length
  const added = [...after.keys()].filter(ref => !before.has(ref)).length
  const removed = [...before.keys()].filter(ref => !after.has(ref)).length
  const parts = [[updated, 'updated'], [added, 'new'], [removed, 'removed']] as const
  const said = parts.filter(([n]) => n > 0).map(([n, word]) => `${count(n, 'branch', 'branches')} ${word}`)
  return said.length ? `Fetched: ${said.join(', ')}.` : 'Fetched. Nothing new on the remote.'
}

function needRemote(r: GitResult): void {
  if (!ok(r)) throw new Error(saidBy(r, 'git remote'))
  if (!names(r).length) throw new Error(NO_REMOTE)
}

/** Fetch, forgetting remote branches deleted there: what changed, then how far behind the current branch is. */
export async function fetchRemote(git: Batch, path: string): Promise<string> {
  const [remotes, before] = await git.gitBatch(path, [REMOTES, REMOTE_REFS])
  needRemote(remotes!)
  const fetched = await change(git, path, 'fetch', '--prune')
  if (!ok(fetched)) throw new Error(explainSyncFailure(saidBy(fetched, 'git fetch')))
  const [after, status] = await git.gitBatch(path, [REMOTE_REFS, STATUS])
  const title = describeFetch(remoteRefs(before!), remoteRefs(after!))
  const { branch, upstream, behind } = ok(status!) ? statusIn(status!) : { branch: null, upstream: null, behind: 0 }
  if (!branch || !upstream || behind <= 0) return title
  return `${title}\n${branch} is ${count(behind, 'commit', 'commits')} behind ${upstream}. Update to bring them in.`
}

/** "12 files changed, +80 −10", from `git diff --numstat`. */
export function describeSize(numstat: string): string {
  let [files, added, removed] = [0, 0, 0]
  for (const l of numstat.split('\n')) {
    if (!l.trim()) continue
    const [a, r] = l.split('\t')
    files++
    added += Number.parseInt(a!, 10) || 0
    removed += Number.parseInt(r ?? '', 10) || 0
  }
  const lines = [...(added ? [`+${added}`] : []), ...(removed ? [`\u2212${removed}`] : [])].join(' ')
  return `${count(files, 'file', 'files')} changed${lines ? `, ${lines}` : ''}`
}

/** What came in since the commit `from`: where HEAD is, the commits up to `to` (merges left out), and their size. */
async function broughtIn(git: Batch, path: string, from: string | null, to: string): Promise<{ head: string | null; commits: number; size: string }> {
  const results = await git.gitBatch(path, [HEAD_OID, ...(from === null ? [] : [
    { args: ['rev-list', '--count', '--no-merges', `${from}..${to}`] },
    { args: ['diff', '--numstat', '--no-color', from, 'HEAD'], cap: 16 * 1024 * 1024 },
  ])]).catch(() => [])
  const [head, commits, size] = results
  return {
    head: head ? oidIn(head) : null,
    commits: commits && ok(commits) ? Number.parseInt(line(commits), 10) || 0 : 0,
    size: describeSize(size && ok(size) ? size.out : ''),
  }
}

/** Pull the current branch from its upstream, as the repository's settings merge or rebase it. */
export async function pullBranch(git: Batch, path: string): Promise<string> {
  const [remotes, status, before] = await git.gitBatch(path, [REMOTES, STATUS, HEAD_OID])
  needRemote(remotes!)
  if (!ok(status!)) throw new Error(saidBy(status!, 'git status'))
  const { branch, upstream } = statusIn(status!)
  if (branch === null) throw new Error('HEAD is detached, so there is no branch to pull into. Switch to a branch first.')
  if (upstream === null) throw new Error(`${branch} isn't tracking a remote branch yet. Publish it first, then pull.`)
  const r = await change(git, path, 'pull', '--prune')
  if (!ok(r)) {
    const files = await conflictedFiles(git, path)
    if (!files.length) throw new Error(explainSyncFailure(saidBy(r, 'git pull')))
    throw new ConflictsError(
      `Pull stopped: merge conflicts in ${files.length} file${files.length === 1 ? '' : 's'}.\n${conflictLines(files)}\nResolve them in the Changes view and commit, or abort from the bar at its top.`,
      files,
    )
  }
  const from = oidIn(before!)
  const { head, commits, size } = await broughtIn(git, path, from, upstream)
  if (from === null || head === null) return `Pulled ${upstream} into ${branch}.`
  if (from === head) return `${branch} is already up to date with ${upstream}.`
  return `${commits > 0 ? `Pulled ${count(commits, 'commit', 'commits')} into ${branch}.` : `Updated ${branch} from ${upstream}.`}\n${size}`
}

/** Switch to the branch a merged pull request went into, and pull it: the desktop's `after_merge`, up to deleting the merged branch. */
export async function switchAndPull(git: Batch, path: string, base: string): Promise<string> {
  const name = refArg(base)
  const [head] = await git.gitBatch(path, [HEAD_REF])
  const said: string[] = []
  if (onBranch(head!) !== name) {
    const r = await change(git, path, 'switch', name)
    if (!ok(r)) throw new Error(`Couldn't switch to ${name}: ${saidBy(r, 'git switch')}`)
    said.push(`Switched to ${name}.`)
  }
  try {
    said.push(await pullBranch(git, path))
  } catch (e) {
    throw e instanceof ConflictsError ? e : new Error(`Couldn't pull ${name}: ${e instanceof Error ? e.message : String(e)}`)
  }
  return said.join('\n')
}

/* ---------- merge and rebase ---------- */

/** Merge `branch` (local or remote) into the current one. A `ConflictsError` when it stopped and is now in progress. */
export async function mergeBranch(git: Batch, path: string, branch: string): Promise<string> {
  const name = refArg(branch)
  const [head, before, ...both] = await git.gitBatch(path, [HEAD_REF, HEAD_OID, ...twice(name)])
  const current = onBranch(head!) ?? 'HEAD'
  const r = await change(git, path, 'merge', '--no-edit', branchFirst(name, both))
  if (!ok(r)) throw stoppedOnConflicts(await conflictedFiles(git, path), 'Merge') ?? new Error(saidBy(r, 'git merge'))
  const from = oidIn(before!)
  const after = await broughtIn(git, path, from, 'HEAD')
  if (from === null || after.head === null) return `Merged ${name} into ${current}.`
  if (from === after.head) return `${current} already has every commit from ${name}.`
  return `Merged ${count(after.commits, 'commit', 'commits')} from ${name} into ${current}.\n${after.size}`
}

/** Rebase the current branch onto `onto`. A `ConflictsError` when it stopped and is now in progress. */
export async function rebaseOnto(git: Batch, path: string, onto: string): Promise<string> {
  const name = refArg(onto)
  const [head, before, ...both] = await git.gitBatch(path, [HEAD_REF, HEAD_OID, ...twice(name)])
  const current = onBranch(head!) ?? 'HEAD'
  const target = branchFirst(name, both)
  const r = await change(git, path, 'rebase', target)
  if (!ok(r)) throw stoppedOnConflicts(await conflictedFiles(git, path), 'Rebase') ?? new Error(saidBy(r, 'git rebase'))
  const from = oidIn(before!)
  const after = await broughtIn(git, path, from, target)
  if (from !== null && from === after.head) return `${current} is already up to date with ${name}.`
  const done = `Rebased ${current} onto ${name}.`
  return after.commits > 0 ? `${done}\nPicked up ${count(after.commits, 'commit', 'commits')} from ${name}.` : done
}

/* ---------- rename and delete ---------- */

/** Rename a local branch. Git refuses a name that is taken. */
export async function renameBranch(git: Batch, path: string, from: string, to: string): Promise<void> {
  const [old, name] = [refArg(from), refArg(to)]
  const [valid] = await git.gitBatch(path, [validName(name)])
  checkName(valid!, name)
  await changed(git, path, 'branch', '-m', old, name)
}

/**
 * Delete a local branch. Without `force` one whose commits aren't merged anywhere is refused with an
 * `UnmergedError`, so the screen can offer to delete it anyway.
 *
 * Git refuses a branch checked out in another worktree. With `withWorktree` that worktree goes too, but only once
 * git has agreed to delete the branch, and never one with uncommitted changes (`force` is about commits, not
 * about those) or the folder `path` is in. Resolves with the removed worktree's `env://` path, else null.
 */
export async function deleteBranch(
  git: Pick<RemoteBackend, 'gitBatch' | 'gitWorktreeRemove'>, path: string, branch: string, force: boolean, withWorktree: boolean,
): Promise<string | null> {
  const name = refArg(branch)
  const [top, trees] = await git.gitBatch(path, [TOP, worktreeList(true)])
  const list = await worktreesIn(git, path, trees!)
  const remove = async () => {
    const r = await change(git, path, 'branch', force ? '-D' : '-d', name)
    if (ok(r)) return
    const detail = saidBy(r, 'git branch -d')
    if (!force && await unmerged(git, path, name, detail, list)) throw new UnmergedError(detail, name)
    throw new Error(detail)
  }
  const holds = (w: RawWorktree) => !w.bare && w.branch === name
  if (list.some(w => holds(w) && sameDir(w.path, line(top!)))) throw new Error(`${name} is checked out in this worktree; switch to another branch first`)
  // Never the main working tree: git refuses a branch it is on.
  const entry = withWorktree ? list.slice(1).find(holds) : undefined
  if (!entry) {
    await remove()
    return null
  }
  const folder = there(path, entry.path)
  if (entry.prunable) {
    // The folder is gone already: forget it, then the branch is free.
    await git.gitWorktreeRemove(path, folder)
    await remove()
    return folder
  }
  // Untracked files count, also where the repository's settings hide them.
  const [status] = await git.gitBatch(folder, [{ args: ['status', '--porcelain=v2', '-z', '--untracked-files=normal'] }])
  if (!ok(status!)) throw new Error(saidBy(status!, 'git status'))
  if (status!.out) throw new Error(`${name} has uncommitted changes in its worktree ${entry.path}; commit or discard them first`)
  // Let go of the branch so git can judge it (merged or not) and delete it; put it back if git refuses.
  await changed(git, folder, 'switch', '--quiet', '--detach')
  try {
    await remove()
  } catch (e) {
    await change(git, folder, 'switch', '--quiet', name).catch(() => null)
    throw e
  }
  try {
    await git.gitWorktreeRemove(path, folder)
  } catch (e) {
    throw new Error(`Deleted ${name}, but its worktree ${entry.path} stays: ${e instanceof Error ? e.message : String(e)}`)
  }
  return folder
}

/**
 * Whether git refused a delete because of commits nowhere else: in its English words, or looked up when it speaks
 * another language. A branch some folder has checked out (or is rebasing) is refused with that folder's name, and
 * `force` would not help there.
 */
async function unmerged(git: Batch, path: string, name: string, detail: string, trees: readonly RawWorktree[]): Promise<boolean> {
  if (/not fully merged/i.test(detail)) return true
  if (trees.some(w => detail.includes(w.path))) return false
  const [found, merged] = await git.gitBatch(path, [exists(branchRef(name)), { args: ['merge-base', '--is-ancestor', branchRef(name), 'HEAD'] }]).catch(() => [])
  return !!found && ok(found) && merged?.code === 1
}
