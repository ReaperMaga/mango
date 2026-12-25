import { format, type Params } from '@/i18n/format'
import { gitChanges } from '@/i18n/messages/gitChanges'
import { utf8Encode } from '../bytes'
import { cleanRel, DIFF_CAP, finishDiff, isNewFileDiff, parseNumstat, parseStatus, tidyOutput, type GitFile, type Numstat, type ParsedStatus } from '../git'
import { utf8Length } from '../shell'
import type { RemoteBackend } from '../types'
import './changesPreview'
import { MAX_COMMANDS } from './check'
import type { GitCommand, GitResult } from './types'

/**
 * What the Changes screen does to a repository: ports of `diff_of`, `stage`, `unstage`, `discard` and `commit` in the
 * desktop's `git.rs`, over `backend.gitBatch`. A commit never stages by itself: what goes into it is asked for.
 */
type Git = Pick<RemoteBackend, 'gitBatch'>

/** Why Mango would not do it. `message` is English; a screen shows `m.gitChanges.<key>` in the person's language. */
export class ChangesRefusal extends Error {
  constructor(readonly key: keyof typeof gitChanges, readonly params: Params = {}, readonly count?: number) {
    super(format('en', gitChanges[key][0], params, count))
  }
}

/** The working copy, both sides of every file apart. */
export interface Changes extends ParsedStatus {
  /** Lines added and removed on each side, by path. */
  staged: Numstat
  unstaged: Numstat
}

/* ---------- running git ---------- */

/** One command's paths stay well under what a batch may hold: quoting makes them longer. */
const CHUNK_BYTES = 24 * 1024
const STATUS_CAP = 16 * 1024 * 1024

/** A path as an argument after `--`: never outside the repository, never what looks like an option. */
const fileArg = (file: string) => (cleanRel(file).startsWith('-') ? `./${file}` : file)

/** `files` as arguments, in lists that each fit one command. */
function chunks(files: readonly string[]): string[][] {
  const out: string[][] = []
  let bytes = Infinity
  for (const file of new Set(files.map(fileArg))) {
    const size = utf8Length(file) + 1
    if (bytes + size > CHUNK_BYTES) { out.push([]); bytes = 0 }
    out.at(-1)!.push(file)
    bytes += size
  }
  return out
}
const over = (args: readonly string[], files: readonly string[]): GitCommand[] => chunks(files).map(list => ({ args: [...args, '--', ...list] }))

function failed(r: GitResult, what: string): Error {
  return new Error(tidyOutput(`${r.err}\n${r.out}`) || (r.code === null ? `${what} was interrupted` : `${what} failed (exit code ${r.code})`))
}

/** The changes one after another, in as many batches as they need; throws at the first that fails. */
async function write(git: Git, path: string, commands: readonly GitCommand[]) {
  let batch: GitCommand[] = []
  let bytes = 0
  const send = async () => {
    if (!batch.length) return
    const results = await git.gitBatch(path, batch, { write: true })
    const at = results.findIndex(r => r.code !== 0)
    if (at >= 0) throw failed(results[at]!, `git ${batch[at]!.args[0]}`)
    batch = []
    bytes = 0
  }
  for (const c of commands) {
    const size = c.args.reduce((n, a) => n + utf8Length(a) + 1, 0)
    if (batch.length === MAX_COMMANDS || bytes + size > CHUNK_BYTES * 1.5) await send()
    batch.push(c)
    bytes += size
  }
  await send()
}

const statusCmd = (untracked: boolean): GitCommand => ({
  // Every untracked file, not just its folder: each one is a row with a diff.
  args: ['status', '--porcelain=v2', '--branch', '-z', untracked ? '--untracked-files=all' : '--untracked-files=no'], cap: STATUS_CAP,
})

/** A status that was cut off would hide files, so it is no answer at all. */
function statusOf(r: GitResult): ParsedStatus {
  if (r.truncated) throw new ChangesRefusal('tooMany')
  if (r.code !== 0) throw failed(r, 'git status')
  return parseStatus(utf8Encode(r.out))
}
const readStatus = async (git: Git, path: string, untracked: boolean) => statusOf((await git.gitBatch(path, [statusCmd(untracked)]))[0]!)

/* ---------- reading ---------- */

/** The status with the size of every change, in one round trip; null where there is no repository. */
export async function readChanges(git: Git, path: string): Promise<Changes | null> {
  const numstat = (...side: string[]): GitCommand => ({ args: ['diff', '--numstat', '-z', '--no-color', '-M', ...side], cap: STATUS_CAP })
  let results: GitResult[]
  try {
    results = await git.gitBatch(path, [statusCmd(true), numstat('--cached'), numstat()])
  } catch (e) {
    if (e instanceof Error && e.message.endsWith('is not inside a git repository')) return null
    throw e
  }
  const [status, staged, unstaged] = results as [GitResult, GitResult, GitResult]
  const parsed = statusOf(status)
  const sizes = (r: GitResult): Numstat => {
    if (r.truncated) throw new ChangesRefusal('tooMany')
    return r.code === 0 ? parseNumstat(utf8Encode(r.out)) : new Map()
  }
  return { ...parsed, staged: sizes(staged), unstaged: sizes(unstaged) }
}

/** The path a staged rename to `file` came from, in `git diff --name-status -z` (`rename_source`). */
function renameSource(nameStatus: string, file: string): string | null {
  const fields = nameStatus.split('\0')
  for (let i = 0; i + 2 < fields.length; i += 3) if (fields[i + 2] === file) return fields[i + 1]!
  return null
}

/** One side of a file as a unified diff. A file git does not know yet is all new, and read by the backend. */
export async function diffOf(git: Pick<RemoteBackend, 'gitBatch' | 'gitDiff'>, path: string, file: string, staged: boolean): Promise<string> {
  const diff = (...files: string[]): GitCommand => ({
    args: ['diff', '--no-color', '-M', ...(staged ? ['--cached'] : []), '--', ...files.map(fileArg)], cap: DIFF_CAP,
  })
  const text = (r: GitResult) => {
    // A capped diff ends git with a broken pipe; that is still a result.
    if (r.code !== 0 && !r.truncated) throw failed(r, 'git diff')
    return finishDiff(utf8Encode(r.out), r.truncated)
  }
  const [shown, more] = await git.gitBatch(path, [
    diff(file),
    staged ? { args: ['diff', '--cached', '-M', '--name-status', '-z', '--diff-filter=R'] } : { args: ['ls-files', '-z', '--', fileArg(file)] },
  ]) as [GitResult, GitResult]
  const own = text(shown)
  if (staged) {
    // A rename limited to its new path looks like a new file: both sides, so only the real edits show.
    const from = isNewFileDiff(own) && more.code === 0 ? renameSource(more.out, file) : null
    return from ? text((await git.gitBatch(path, [diff(from, file)]))[0]!) : own
  }
  if (own) return own
  if (more.code !== 0) throw failed(more, 'git ls-files')
  return more.out ? '' : git.gitDiff(path, file)
}

/* ---------- staging and discarding ---------- */

export async function stage(git: Git, path: string, files: readonly string[]) {
  await write(git, path, over(['add', '-A'], files))
}

/** Everything but conflicts: staging one of those says it is resolved, which takes a deliberate press. */
export async function stageAll(git: Git, path: string) {
  const { files } = await readStatus(git, path, true)
  if (!files.some(f => f.conflicted)) return write(git, path, [{ args: ['add', '-A'] }])
  return stage(git, path, files.filter(f => f.worktree && !f.conflicted).map(f => f.path))
}

export async function unstage(git: Git, path: string, files: readonly string[] | 'all') {
  if (files !== 'all') files.forEach(cleanRel)
  const { oid, files: now } = await readStatus(git, path, false)
  // Only what is staged, and never a conflicted path: resetting one would silently drop its conflict.
  const paths = now
    .filter(f => f.index && !f.conflicted && (files === 'all' || files.includes(f.path)))
    // The other half of a rename, or it would stay behind as a staged deletion.
    .flatMap(f => (f.index === 'R' && f.origPath ? [f.path, f.origPath] : [f.path]))
  await write(git, path, oid
    ? over(['restore', '--staged'], paths)
    // No HEAD to restore from: out of the index. `-f` for one edited since; with `--cached` the file itself stays as it is.
    : over(['rm', '--cached', '-f', '-q', '--ignore-unmatch'], paths))
}

/**
 * Throw away changes, never to come back. A file git does not know is deleted; one changed in the folder goes back to
 * what is staged; one only staged goes back to the last commit. Files without changes any more are skipped.
 */
export async function discard(git: Git, path: string, files: readonly string[]) {
  files.forEach(cleanRel)
  const { oid, files: now } = await readStatus(git, path, true)
  const targets = [...new Set(files)].flatMap((file): GitFile[] => {
    const sides = now.filter(f => f.path === file)
    return (sides.find(f => f.worktree) ?? sides[0]) ? [sides.find(f => f.worktree) ?? sides[0]!] : []
  })
  const conflict = targets.find(f => f.conflicted)
  if (conflict) throw new ChangesRefusal('inConflict', { path: conflict.path })

  const untracked: string[] = []
  const intentToAdd: string[] = []
  const worktree: string[] = []
  const stagedOnly: string[] = []
  let nested: string | null = null
  for (const f of targets) {
    if (f.worktree === '?') {
      // Only a repository of its own is reported as a folder. Too much to delete on a tap.
      if (f.path.endsWith('/')) nested ??= f.path.replace(/\/+$/, '')
      else untracked.push(f.path)
    } else if (!f.index && ['A', 'R', 'C'].includes(f.worktree ?? '')) intentToAdd.push(f.path) // `git add -N`: a placeholder, no content
    else if (f.worktree) worktree.push(f.path)
    else {
      stagedOnly.push(f.path)
      // A new file under the old name is somebody's work: it is not written over.
      if (f.index === 'R' && f.origPath && !now.some(o => o.path === f.origPath)) stagedOnly.push(f.origPath)
    }
  }
  await write(git, path, [
    ...over(['rm', '--cached', '-f', '-q'], intentToAdd),
    // Before a changed `.gitignore` goes back, which could make git leave these alone.
    ...over(['clean', '-f', '-q'], [...intentToAdd, ...untracked]),
    ...over(['restore', '--worktree'], worktree),
    // Paths the last commit does not have leave the index and the folder.
    ...over(oid ? ['restore', '--source=HEAD', '--staged', '--worktree'] : ['rm', '-f', '-q'], stagedOnly),
  ])
  if (nested !== null) throw new ChangesRefusal('nestedRepo', { path: nested })
}

/* ---------- committing ---------- */

/**
 * Commit what is staged, or with `amend` add it to the last commit, whose message stays unless there is a new one.
 * Resolves with the commit's short hash ('' when only that could not be read any more).
 */
export async function commit(git: Git, path: string, text: string, amend = false): Promise<string> {
  const message = text.trim()
  if (!message && !amend) throw new Error('Write a commit message first')
  const [result] = await git.gitBatch(path, [{
    args: ['commit', '-q', ...(amend ? ['--amend'] : []), ...(message ? ['-F', '-'] : ['--no-edit'])],
    ...(message ? { stdin: `${message}\n` } : {}),
  }], { write: true })
  if (result!.code === 0) {
    return git.gitBatch(path, [{ args: ['rev-parse', '--short', 'HEAD'] }]).then(([r]) => (r!.code === 0 ? r!.out.trim() : ''), () => '')
  }
  // Work out why, without depending on the language of git's messages.
  const [status, identity, merging] = await git.gitBatch(path, [
    statusCmd(false), { args: ['var', 'GIT_AUTHOR_IDENT'] }, { args: ['rev-parse', '-q', '--verify', 'MERGE_HEAD'] },
  ]) as [GitResult, GitResult, GitResult]
  const files = status.code === 0 ? parseStatus(utf8Encode(status.out)).files : []
  const conflicts = files.filter(f => f.conflicted).length
  if (conflicts) throw new ChangesRefusal('conflictsLeft', {}, conflicts)
  if (identity.code !== 0) throw new ChangesRefusal('whoAreYou')
  if (!amend && merging.code !== 0 && !files.some(f => f.index)) throw new ChangesRefusal('nothingStaged')
  throw failed(result!, 'git commit')
}
