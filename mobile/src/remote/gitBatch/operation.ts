import type { GitConflictHistory, GitOperation, GitOperationKind } from '~/types/ipc'
import type { RemoteBackend } from '../types'
import { splitNul, utf8Decode, utf8Encode } from '../bytes'
import { cleanRel, parseStatus, tidyOutput } from '../git'
import type { GitCommand, GitResult } from './types'

/**
 * A merge, rebase, cherry-pick or revert that stopped half way: what it is, from the files git keeps while
 * one runs, and the ways out. A port of the desktop's `src-tauri/src/git/operation.rs`; errors carry the
 * desktop's sentences.
 */

/** What is in progress, with the two tips whose histories meet (for `conflictHistory`). */
export interface StoppedOperation extends GitOperation {
  revs: readonly [ours: string, theirs: string] | null
}

export type OperationBackend = Pick<RemoteBackend, 'gitBatch' | 'gitOperation'>

/** The files of the git folder the state is read from. */
export const FILES = [
  'MERGE_HEAD', 'MERGE_MSG', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'REBASE_HEAD',
  'rebase-merge/head-name', 'rebase-merge/onto', 'rebase-merge/orig-head', 'rebase-merge/msgnum', 'rebase-merge/end',
  'rebase-merge/stopped-sha', 'rebase-merge/message',
  'rebase-apply/head-name', 'rebase-apply/onto', 'rebase-apply/orig-head', 'rebase-apply/next', 'rebase-apply/last',
  'rebase-apply/rebasing', 'rebase-apply/applying', 'rebase-apply/original-commit',
] as const

/** Pseudo file: the refs pointing at a rebase's `onto`, one per line. */
const ONTO_REFS = 'onto-refs'
/** The most output of `STATE` that is read. */
export const STATE_CAP = 512 * 1024

/** The desktop's `STATE`, byte for byte (`operation.test.ts` compares them). Only `FILES` are its arguments. */
export const STATE = String.raw`g=$(git rev-parse --git-dir 2>/dev/null) || exit 0
for f in "$@"; do
  [ -f "$g/$f" ] && { printf '%s\0' "$f"; head -c 65536 "$g/$f"; printf '\0'; }
done
o=
[ -f "$g/rebase-merge/onto" ] && o=$(head -c 100 "$g/rebase-merge/onto")
[ -z "$o" ] && [ -f "$g/rebase-apply/onto" ] && o=$(head -c 100 "$g/rebase-apply/onto")
if [ -n "$o" ]; then
  printf '%s\0' onto-refs
  git for-each-ref --points-at="$o" --format='%(refname)' 2>/dev/null
  printf '\0'
fi
exit 0`

export const stateWords = (): string[] => ['sh', '-c', STATE, 'sh', ...FILES]

/** What `STATE` printed, as file name to content. */
export function parseState(stdout: Uint8Array): Map<string, string> {
  const out = new Map<string, string>()
  const parts = splitNul(stdout).map(utf8Decode)
  for (let i = 0; i + 1 < parts.length; i += 2) if (parts[i]) out.set(parts[i]!, parts[i + 1]!)
  return out
}

const linesOf = (text: string) => text.split(/\r?\n/)

const firstLine = (text: string): string | null =>
  linesOf(text).map(l => l.trim()).find(l => l && !l.startsWith('#')) ?? null

/** A commit message as `git commit` would keep it: comment lines and trailing space gone. */
export const cleanMessage = (text: string): string | null =>
  linesOf(text).filter(l => !l.startsWith('#')).map(l => l.trimEnd()).join('\n').trim() || null

const isHash = (s: string) => /^[0-9a-fA-F]{4,64}$/.test(s)
const short = (oid: string | undefined): string | null => (oid !== undefined && isHash(oid.trim()) ? oid.trim().slice(0, 7) : null)
const full = (oid: string | undefined): string | null => (oid !== undefined && isHash(oid.trim()) && oid.trim().length >= 40 ? oid.trim() : null)

/**
 * The name in a merge message: `Merge branch 'x'`, `Merge remote-tracking branch 'origin/x'`, `Merge tag 'v1'`;
 * a pull's `Merge branch 'main' of <url>` is the upstream.
 */
export function mergedName(message: string, upstream: string | null): string | null {
  const m = /^Merge [^']*'([^']+)'(.*)$/.exec(firstLine(message) ?? '')
  if (!m) return null
  return m[2]!.trimStart().startsWith('of ') && upstream ? upstream : m[1]!
}

/** The best name for a rebase's base among the refs at it: a branch other than the one being rebased, a remote branch, a tag. */
export function ontoName(refs: string, rebasing: string | null): string | null {
  const names = linesOf(refs).map(l => l.trim())
  for (const prefix of ['refs/heads/', 'refs/remotes/', 'refs/tags/']) {
    const found = names.filter(n => n.startsWith(prefix)).map(n => n.slice(prefix.length)).find(n => n !== rebasing && !n.endsWith('/HEAD'))
    if (found) return found
  }
  return null
}

/** What is in progress, from the state files. `branch` and `upstream` are the status's own. */
export function parseOperation(files: ReadonlyMap<string, string>, branch: string | null, upstream: string | null): StoppedOperation | null {
  const get = (name: string) => files.get(name)
  const none: StoppedOperation = { kind: 'merge', branch, incoming: null, commit: null, subject: null, step: null, steps: null, message: null, revs: null }

  // A rebase: `rebase-merge/` (the default), or `rebase-apply/` unless that is `git am`.
  const apply = (files.has('rebase-apply/head-name') || files.has('rebase-apply/rebasing')) && !files.has('rebase-apply/applying')
  if (files.has('rebase-merge/head-name') || files.has('rebase-merge/onto') || apply) {
    const merge = !(apply && !files.has('rebase-merge/onto'))
    const at = (f: string) => get(`${merge ? 'rebase-merge' : 'rebase-apply'}/${f}`)
    const num = (f: string) => { const s = at(f)?.trim() ?? ''; return /^\d{1,9}$/.test(s) ? Number(s) : null }
    const head = at('head-name')?.trim()
    const rebasing = head?.startsWith('refs/heads/') ? head.slice('refs/heads/'.length) : null
    const onto = at('onto')
    const message = merge ? cleanMessage(at('message') ?? '') : null
    const [ours, theirs] = [full(onto), full(at('orig-head'))]
    return {
      kind: 'rebase',
      branch: rebasing,
      incoming: ontoName(get(ONTO_REFS) ?? '', rebasing) ?? short(onto),
      commit: short(at(merge ? 'stopped-sha' : 'original-commit') ?? get('REBASE_HEAD')),
      subject: message === null ? null : firstLine(message),
      step: num(merge ? 'msgnum' : 'next'),
      steps: num(merge ? 'end' : 'last'),
      message,
      revs: ours && theirs ? [ours, theirs] : null,
    }
  }

  const raw = get('MERGE_MSG')
  const message = cleanMessage(raw ?? '')
  const mergeHead = get('MERGE_HEAD')
  if (mergeHead !== undefined) {
    const first = linesOf(mergeHead)[0]!.trim()
    const theirs = full(first)
    return { ...none, incoming: mergedName(raw ?? '', upstream) ?? short(first), revs: theirs ? ['HEAD', theirs] : null, message }
  }
  for (const [file, kind] of [['CHERRY_PICK_HEAD', 'cherry-pick'], ['REVERT_HEAD', 'revert']] as const) {
    const oid = get(file)
    if (oid === undefined) continue
    const theirs = full(oid)
    return {
      ...none, kind, incoming: short(oid), commit: short(oid), subject: message === null ? null : firstLine(message),
      revs: theirs ? ['HEAD', theirs] : null, message,
    }
  }
  return null
}

/* ---------- what a batch answered ---------- */

/** A failed command's own words, or what failed (the desktop's `Output::error`). */
export const saidBy = (r: GitResult, what: string): string =>
  tidyOutput(`${r.err}\n${r.out}`) || (r.code === null ? `${what} was interrupted` : `${what} failed (exit code ${r.code})`)

/** One git command that changes something; its result, a failed one too. */
export async function change(git: Pick<RemoteBackend, 'gitBatch'>, path: string, ...args: string[]): Promise<GitResult> {
  return (await git.gitBatch(path, [{ args }], { write: true }))[0]!
}

/** The same, rejecting with git's words when it failed. */
export async function changed(git: Pick<RemoteBackend, 'gitBatch'>, path: string, ...args: string[]): Promise<void> {
  const r = await change(git, path, ...args)
  if (r.code !== 0) throw new Error(saidBy(r, `git ${args[0]}`))
}

/** The status without untracked files. */
export const STATUS: GitCommand = { args: ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=no'], cap: 64 * 1024 * 1024 }
export const statusIn = (r: GitResult) => parseStatus(utf8Encode(r.out))

/* ---------- conflicts ---------- */

/** Something stopped on conflicts: the operation is in progress now and `files` wait to be resolved. */
export class ConflictsError extends Error {
  constructor(message: string, readonly files: readonly string[]) {
    super(message)
    this.name = 'ConflictsError'
  }
}

/** The files a stop left in conflict, twelve by name. */
export function conflictLines(files: readonly string[]): string {
  const more = files.length - 12
  return files.slice(0, 12).map(f => `  ${f}`).join('\n') + (more > 0 ? `\n  …and ${more} more` : '')
}

/** What to say when an operation stopped (again) on conflicts; null when there are none. */
export function stoppedOnConflicts(files: readonly string[], what: string): ConflictsError | null {
  if (!files.length) return null
  return new ConflictsError(
    `${what} stopped: conflicts in ${files.length} file${files.length === 1 ? '' : 's'}.\n${conflictLines(files)}\nResolve them in the Changes view, or abort from the bar at its top.`,
    files,
  )
}

/** The paths still in conflict. None when the status can't be read: what failed before says more. */
export async function conflictedFiles(git: Pick<RemoteBackend, 'gitBatch'>, path: string): Promise<string[]> {
  try {
    const [r] = await git.gitBatch(path, [STATUS])
    return r!.code === 0 ? statusIn(r!).files.filter(f => f.conflicted).map(f => f.path) : []
  } catch { return [] }
}

/** Which stages the index holds in `git ls-files -u -z` output (1 base, 2 ours, 3 theirs). */
const stagesIn = (out: string): number[] => out.split('\0').flatMap(r => /^\d+ [0-9a-f]+ ([1-3])\t/.exec(r)?.slice(1).map(Number) ?? [])

/** A file larger than this is not merged line by line (the desktop's `BASE_CAP`). */
const MERGE_CAP = 5 * 1024 * 1024

/**
 * Whether a file in conflict is taken whole, not merged line by line (the desktop's `wholeOnly`): a side deleted it, it
 * is no text, or it is too large. Git leaves our version of such a file in the folder, without a marker in it: only the
 * index's versions of it (1 base, 2 ours, 3 theirs) tell that a side is still to be picked. False once it is staged.
 */
export async function takenWhole(git: Pick<RemoteBackend, 'gitBatch'>, path: string, file: string): Promise<boolean> {
  const stage = (n: number) => `:${n}:${cleanRel(file)}`
  const size = (n: number): GitCommand => ({ args: ['cat-file', '-s', stage(n)] })
  // Git's own judgement: it names no lines for a file that is not text on either side.
  const compared = (a: number, b: number): GitCommand => ({ args: ['diff', '--no-color', '--numstat', stage(a), stage(b), '--'] })
  const [listed, base, ours, theirs, ...lines] = await git.gitBatch(path, [
    { args: ['ls-files', '-u', '-z', '--', file.startsWith('-') ? `./${file}` : file] },
    size(1), size(2), size(3), compared(2, 3), compared(1, 2),
  ])
  if (listed!.code !== 0) throw new Error(saidBy(listed!, 'git ls-files'))
  if (!stagesIn(listed!.out).length) return false
  return ours!.code !== 0 || theirs!.code !== 0
    || [base, ours, theirs].some(r => r!.code === 0 && Number(r!.out) > MERGE_CAP)
    || lines.some(r => r.out.startsWith('-\t-\t'))
}

/**
 * Put one side's whole `file` in the folder; it stays in conflict until it is staged. A side that deleted
 * the file deletes it, which also settles the conflict: a git batch can't remove a file and leave it in conflict.
 * `ours` is the current branch, or for a rebase the branch rebased onto.
 */
export async function takeSide(git: Pick<RemoteBackend, 'gitBatch'>, path: string, file: string, side: 'ours' | 'theirs'): Promise<void> {
  if (side !== 'ours' && side !== 'theirs') throw new Error(`"${String(side)}" is not a side of a conflict`)
  cleanRel(file)
  // The batch refuses what looks like an option, after `--` too.
  const name = file.startsWith('-') ? `./${file}` : file
  const [listed] = await git.gitBatch(path, [{ args: ['ls-files', '-u', '-z', '--', name] }])
  if (listed!.code !== 0) throw new Error(saidBy(listed!, 'git ls-files'))
  const have = stagesIn(listed!.out)
  if (!have.length) throw new Error(`${file} is not in conflict any more.`)
  if (have.includes(side === 'ours' ? 2 : 3)) await changed(git, path, 'restore', `--${side}`, '--', name)
  else await changed(git, path, 'rm', '-q', '--', name)
}

/** The commit subjects on each side since they met, newest first, at most `cap` each. A picked or reverted commit has only its own. */
export async function conflictHistory(git: OperationBackend, path: string, cap = 50): Promise<GitConflictHistory> {
  const { kind, revs } = await inProgress(git, path)
  if (!revs) return { ours: [], theirs: [] }
  const [ours, theirs] = revs
  const log = (count: number, range: string): GitCommand => ({ args: ['log', '--no-show-signature', '--no-color', '--format=%s', `--max-count=${count}`, range, '--'] })
  const lines = (r: GitResult | undefined) => (r?.code === 0 ? r.out.split('\n').filter(Boolean) : [])
  if (kind === 'cherry-pick' || kind === 'revert') return { ours: [], theirs: lines((await git.gitBatch(path, [log(1, theirs)]))[0]) }
  const most = Math.min(Math.max(Math.trunc(cap) || 1, 1), 200)
  const [a, b] = await git.gitBatch(path, [log(most, `${theirs}..${ours}`), log(most, `${ours}..${theirs}`)])
  return { ours: lines(a), theirs: lines(b) }
}

/* ---------- abort, continue, skip ---------- */

async function inProgress(git: OperationBackend, path: string): Promise<StoppedOperation> {
  const op = await git.gitOperation(path)
  if (!op) throw new Error('Nothing is in progress here any more: no merge, rebase, cherry-pick or revert.')
  return op
}

const WORD: Record<GitOperationKind, string> = { merge: 'Merge', rebase: 'Rebase', 'cherry-pick': 'Cherry-pick', revert: 'Revert' }

/** Go back to before the operation started. Destroys its resolutions: ask first. */
export async function abortOperation(git: OperationBackend, path: string): Promise<string> {
  const { kind } = await inProgress(git, path)
  await changed(git, path, kind, '--abort')
  return `${WORD[kind]} aborted. Everything is as it was before it started.`
}

/** Carry on once every conflict is resolved, with the message git prepared. Rejects with a `ConflictsError` when it stops on the next ones. */
export async function continueOperation(git: OperationBackend, path: string): Promise<string> {
  const op = await inProgress(git, path)
  const files = await conflictedFiles(git, path)
  if (files.length) {
    const one = files.length === 1
    throw new ConflictsError(`${files.length} file${one ? '' : 's'} still ${one ? 'has' : 'have'} conflicts. Resolve ${one ? 'it' : 'them'}, then continue.`, files)
  }
  return afterStep(git, path, op, 'continue')
}

/** Rebase or cherry-pick: leave out the commit being applied and go on with the next. */
export async function skipOperation(git: OperationBackend, path: string): Promise<string> {
  const op = await inProgress(git, path)
  if (op.kind !== 'rebase' && op.kind !== 'cherry-pick') throw new Error(`A ${op.kind} has no commit to skip. Abort it, or resolve and finish it.`)
  return afterStep(git, path, op, 'skip')
}

async function afterStep(git: OperationBackend, path: string, op: StoppedOperation, how: 'continue' | 'skip'): Promise<string> {
  const { kind } = op
  const r = await change(git, path, kind, `--${how}`)
  if (r.code !== 0) throw stoppedOnConflicts(await conflictedFiles(git, path), WORD[kind]) ?? new Error(saidBy(r, `git ${kind} --${how}`))
  const next = await git.gitOperation(path).catch(() => null)
  if (next) {
    if (kind !== 'rebase') return `${WORD[kind]} is still in progress.`
    return next.step !== null && next.steps !== null ? `Rebase stopped at step ${next.step} of ${next.steps}.` : 'Rebase stopped again.'
  }
  return kind === 'rebase' && op.branch ? `Rebase finished: ${op.branch} is up to date with ${op.incoming ?? 'its new base'}.` : `${WORD[kind]} finished.`
}
