import type { GitCommitDetail, GitCommitFile, GitGraph, GitGraphCommit, GitRef } from '~/types/ipc'
import { utf8Encode } from '../bytes'
import { cleanRel, DIFF_CAP, errorOf, finishDiff, isNewFileDiff, outputOf, parseNumstat } from '../git'
import type { RemoteBackend } from '../types'
import './graphPreview'
import { revArg } from './refs'
import type { GitCommand, GitResult } from './types'

/**
 * The history: `graph`, `commit_show` and `commit_diff` of `src-tauri/src/git.rs` with their formats and parsers, over
 * `gitBatch`. Read only.
 */

type Git = Pick<RemoteBackend, 'gitBatch'>

/** What to show of the history. */
export interface GraphQuery {
  /** Null or empty: every local branch, remote branch, tag and HEAD. */
  refs?: readonly string[] | null
  skip?: number
  limit: number
  /** In the commit message, as it is written (no pattern), in any case. Together with `author` both must match. */
  text?: string | null
  author?: string | null
}

/** The most commits one page has. */
export const MAX_PAGE = 1000

/** The subject last, so a stray separator in it is harmless. */
const GRAPH_FORMAT = '--pretty=format:%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1e'
/** The body last, as it may hold anything. */
const DETAIL_FORMAT = '--format=%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%cn%x1f%ct%x1f%D%x1f%s%x1f%b'

const ok = (r: GitResult) => r.code === 0
const lineOf = (r: GitResult) => r.out.replace(/[\r\n]+$/, '')
const failed = (r: GitResult, what: string) => new Error(errorOf(outputOf(r.code, r.out, r.err), what))

/** A commit hash: 4 to 64 hex digits; throws for anything else (`safe_hash`). */
export function safeHash(hash: string): string {
  const h = hash.trim()
  if (!/^[0-9a-f]{4,64}$/i.test(h)) throw new Error(`"${h}" is not a commit hash`)
  return h
}

/** Split at the first `n - 1` separators only; null when there are fewer parts (Rust's `splitn`). */
function fields(text: string, n: number): string[] | null {
  const parts = text.split('\x1f')
  return parts.length < n ? null : [...parts.slice(0, n - 1), parts.slice(n - 1).join('\x1f')]
}

const parentsOf = (field: string) => field.split(/\s+/).filter(Boolean)
const unixMs = (field: string) => (/^\s*-?\d+\s*$/.test(field) ? Number(field) * 1000 : null)

/**
 * The refs in a `%D` decoration printed with `--decorate=full` (`HEAD -> refs/heads/main, tag: refs/tags/v1`).
 * Stashes, notes, `origin/HEAD` and anything else that is not a branch or tag are left out.
 */
export function parseDecorations(text: string): GitRef[] {
  const refs: GitRef[] = []
  for (const part of text.split(', ').map(p => p.trim())) {
    if (part === 'HEAD') {
      refs.push({ name: 'HEAD', kind: 'head', current: true })
      continue
    }
    const current = part.startsWith('HEAD -> ')
    const full = current ? part.slice('HEAD -> '.length) : part.replace(/^tag: /, '')
    const m = /^refs\/(heads|remotes|tags)\/(.+)$/.exec(full)
    if (!m) continue
    const name = m[2]!
    // "origin/HEAD" points at the default branch; it is not one.
    if (m[1] === 'remotes' && (name.endsWith('/HEAD') || !name.includes('/'))) continue
    refs.push({ name, kind: m[1] === 'heads' ? 'branch' : m[1] === 'remotes' ? 'remote' : 'tag', current })
  }
  return refs
}

/** `git log` output in `GRAPH_FORMAT`. */
export function parseGraph(text: string): GitGraphCommit[] {
  const commits: GitGraphCommit[] = []
  for (const record of text.split('\x1e')) {
    const f = fields(record.replace(/^[\r\n]+/, ''), 8)
    const time = f && unixMs(f[5]!)
    if (!f?.[0] || time === null) continue
    commits.push({
      hash: f[0], shortHash: f[1]!, parents: parentsOf(f[2]!), author: f[3]!, authorEmail: f[4]!, time,
      refs: parseDecorations(f[6]!), subject: f[7]!.replace(/[\r\n]+$/, ''),
    })
  }
  return commits
}

/** `git show -s` output in `DETAIL_FORMAT`; `files` is left empty. */
export function parseCommitMeta(text: string): GitCommitDetail | null {
  const f = fields(text.replace(/^[\r\n]+/, ''), 11)
  const time = f && unixMs(f[5]!)
  const commitTime = f && unixMs(f[7]!)
  if (!f?.[0] || time === null || commitTime === null) return null
  return {
    hash: f[0], shortHash: f[1]!, parents: parentsOf(f[2]!), author: f[3]!, authorEmail: f[4]!, time,
    committer: f[6]!, commitTime, refs: parseDecorations(f[8]!), subject: f[9]!, body: f[10]!.trim(), files: [],
  }
}

/** The records of `--name-status -z`: `M NUL path NUL`, or for a rename or copy `R100 NUL old NUL new NUL`. */
function nameStatus(text: string): Array<{ status: string; path: string; oldPath: string | null }> {
  const tokens = text.split('\0')
  const out: ReturnType<typeof nameStatus> = []
  for (let i = 0; i < tokens.length; i++) {
    const status = tokens[i]!.replace(/^\n/, '')[0]
    if (!status) continue
    const oldPath = status === 'R' || status === 'C' ? tokens[++i] : null
    const path = tokens[++i]
    if (path === undefined || oldPath === undefined) break
    out.push({ status, path, oldPath })
  }
  return out
}

/** A commit's files, joined with the line counts of `--numstat -z`; null counts for a binary file. */
export function parseCommitFiles(names: string, counts: string): GitCommitFile[] {
  const stats = parseNumstat(utf8Encode(counts.replace(/^\n/, '')))
  return nameStatus(names).map(f => ({ ...f, additions: null, deletions: null, ...stats.get(f.path) }))
}

function logArgs(q: GraphQuery, limit: number, withHead: boolean): string[] {
  const text = q.text?.trim()
  const author = q.author?.trim()
  const refs = revisions(q)
  return [
    'log', '--date-order', '--no-show-signature', '--no-color', '--decorate=full', GRAPH_FORMAT,
    `--skip=${Math.max(0, Math.trunc(q.skip ?? 0))}`, `--max-count=${limit + 1}`,
    ...(text || author ? ['--regexp-ignore-case', '--fixed-strings'] : []),
    ...(text ? [`--grep=${text}`] : []),
    ...(author ? [`--author=${author}`] : []),
    ...(refs.length ? refs : ['--branches', '--remotes', '--tags', ...(withHead ? ['HEAD'] : [])]),
    '--',
  ]
}

const revisions = (q: GraphQuery) => (q.refs ?? []).map(r => r.trim()).filter(Boolean).map(r => (r === 'HEAD' ? r : revArg(r)))

/** A page of the history, newest first in `--date-order` (a parent never before its children). One round trip. */
export async function readGraph(git: Git, path: string, q: GraphQuery): Promise<GitGraph> {
  const limit = Math.min(MAX_PAGE, Math.max(1, Math.trunc(q.limit)))
  const refs = revisions(q)
  const [headOut, branchOut, page] = await git.gitBatch(path, [
    { args: ['rev-parse', '-q', '--verify', 'HEAD^{commit}'] },
    { args: ['symbolic-ref', '-q', '--short', 'HEAD'] },
    { args: logArgs(q, limit, true) },
  ])
  const head = ok(headOut!) ? lineOf(headOut!) || null : null
  const branch = ok(branchOut!) ? lineOf(branchOut!) || null : null
  const nothing: GitGraph = { head, branch, commits: [], more: false }
  let out = page!
  if (!head) {
    // The current branch alone, with no commit on it yet: an empty history, not a bad revision.
    if (refs.length === 1 && refs[0] === 'HEAD') return nothing
    // An unborn branch: "HEAD" names nothing yet, but other branches may have commits.
    if (!refs.length) {
      out = (await git.gitBatch(path, [{ args: logArgs(q, limit, false) }]))[0]!
      if (!ok(out) && !out.truncated) return nothing
    }
  }
  if (!ok(out) && !out.truncated) throw failed(out, 'git log')
  // Cut off at the cap: the last record is not whole, and the next page starts with it.
  const commits = parseGraph(out.truncated ? out.out.slice(0, out.out.lastIndexOf('\x1e') + 1) : out.out)
  const more = commits.length > limit || (out.truncated && commits.length > 0)
  return { head, branch, commits: commits.slice(0, limit), more }
}

/** A commit's diff against its first parent (a root commit: against nothing). */
const showArgs = (hash: string) =>
  ['show', '--no-color', '--no-show-signature', '--format=', '-M', '-m', '--first-parent', '--root', `${hash}^{commit}`]

/** Git's complaint about a commit it doesn't have, said plainly. */
function commitError(r: GitResult, hash: string): Error {
  return /unknown revision|bad revision|bad object|Not a valid object name/.test(r.err)
    ? new Error(`There is no commit ${hash} in this repository`)
    : failed(r, 'git show')
}

/** One commit with its whole message and the files it changed against its first parent. */
export async function readCommit(git: Git, path: string, commit: string): Promise<GitCommitDetail> {
  const hash = safeHash(commit)
  const [meta, names, counts] = await git.gitBatch(path, [
    { args: ['show', '-s', '--no-color', '--no-show-signature', '--decorate=full', DETAIL_FORMAT, `${hash}^{commit}`, '--'] },
    { args: [...showArgs(hash), '-z', '--name-status', '--'] },
    { args: [...showArgs(hash), '-z', '--numstat', '--'] },
  ])
  if (!ok(meta!)) throw commitError(meta!, hash)
  const detail = parseCommitMeta(meta!.out)
  if (!detail) throw new Error(`Could not read commit ${hash}`)
  for (const out of [names!, counts!]) if (!ok(out) && !out.truncated) throw failed(out, 'git show')
  return { ...detail, files: parseCommitFiles(names!.out, counts!.out) }
}

/** A path as an argument: one that looks like an option is given as `./-name`. */
const pathArg = (file: string) => (cleanRel(file).startsWith('-') ? `./${file}` : file)

/** The unified diff of one file of a commit against its first parent. `file` as in `GitCommitFile.path`. */
export async function readCommitDiff(git: Git, path: string, commit: string, file: string): Promise<string> {
  const hash = safeHash(commit)
  const diffOf = (...paths: string[]): GitCommand => ({ args: [...showArgs(hash), '--', ...paths.map(pathArg)], cap: DIFF_CAP })
  const textOf = (r: GitResult) => {
    // A capped diff ends git with a broken pipe; that is still a result.
    if (!ok(r) && !r.truncated) throw commitError(r, hash)
    return finishDiff(utf8Encode(r.out), r.truncated)
  }
  // A rename limited to its new path looks like a new file: the renames come along, to ask again with both paths.
  const [out, renames] = await git.gitBatch(path, [
    diffOf(file),
    { args: [...showArgs(hash), '-z', '--name-status', '--diff-filter=RC', '--'] },
  ])
  const text = textOf(out!)
  const from = isNewFileDiff(text) && ok(renames!) ? nameStatus(renames!.out).find(f => f.status === 'R' && f.path === file)?.oldPath : null
  return from ? textOf((await git.gitBatch(path, [diffOf(from, file)]))[0]!) : text
}
