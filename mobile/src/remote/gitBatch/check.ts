import { cleanRel } from '../git'
import { utf8Length } from '../shell'
import type { GitBatchOptions, GitCommand } from './types'

/**
 * What a git batch may run. Only the subcommands listed here, never an option that changes where git works,
 * what it runs or which file it writes. Every value still reaches the shell through `quote`.
 */

export const MAX_COMMANDS = 50
/** All arguments together, in bytes: they travel in one shell word, which Linux caps at 128 KiB, quoted. */
export const MAX_ARG_BYTES = 48 * 1024
export const MAX_STDIN_BYTES = 1024 * 1024
export const DEFAULT_CAP = 4 * 1024 * 1024
export const MAX_CAP = 64 * 1024 * 1024

const any = () => true
const positional = (args: readonly string[]) => args.filter(a => !a.startsWith('-'))
const flagsIn = (args: readonly string[], known: readonly string[]) => args.filter(a => a.startsWith('-')).every(a => known.includes(a))

/** Subcommands that only read. One that can also write is held to the forms that don't. */
const READS = new Map<string, (rest: readonly string[]) => boolean>([
  ...['status', 'diff', 'log', 'show', 'rev-parse', 'rev-list', 'for-each-ref', 'show-ref', 'merge-base', 'ls-files', 'ls-tree',
    'cat-file', 'diff-tree', 'check-ref-format', 'var'].map(name => [name, any] as const),
  ['remote', rest => rest.length === 0 || (rest.length === 1 && rest[0] === '-v') || (rest[0] === 'get-url' && rest.length === 2 && !rest[1]!.startsWith('-'))],
  ['config', rest => rest.length === 2 && (rest[0] === '--get' || rest[0] === '--get-all') && !rest[1]!.startsWith('-')],
  ['symbolic-ref', rest => positional(rest).length === 1 && flagsIn(rest, ['-q', '--quiet', '--short'])],
  ['stash', rest => rest[0] === 'list' || rest[0] === 'show'],
  ['worktree', rest => rest[0] === 'list'],
])

const WRITES = new Set([
  'add', 'rm', 'restore', 'reset', 'clean', 'commit', 'branch', 'switch', 'merge', 'rebase', 'cherry-pick', 'revert', 'stash', 'tag',
  'fetch', 'pull', 'push',
])

/** Long options no batch may use: other folders and settings, programs to run, files to write or read outside the repository. */
const FORBIDDEN = [
  '--git-dir', '--work-tree', '--exec-path', '--output', '--ext-diff', '--textconv', '--upload-pack', '--receive-pack', '--exec',
  '--config-env', '--no-index', '--filters',
]
/** Whole options that only look like the start of a forbidden one. */
const WHOLE = new Set(['--text'])

/** Git takes any clear start of a long option (`--outp=x`), so every start of a forbidden one is refused. */
function forbidden(sub: string, arg: string): boolean {
  if (/^-[cC]/.test(arg)) return true
  if (sub === 'rebase' && /^-[A-Za-z]*x/.test(arg)) return true
  if (!arg.startsWith('--') || arg === '--') return false
  const name = arg.split('=')[0]!
  return !WHOLE.has(name) && FORBIDDEN.some(f => f.startsWith(name))
}

/** The checked commands. Throws before anything runs when one of them is not allowed. */
export function checkBatch(commands: readonly GitCommand[], options: GitBatchOptions = {}): void {
  if (commands.length > MAX_COMMANDS) throw new Error(`At most ${MAX_COMMANDS} git commands at a time.`)
  let bytes = 0
  for (const { args, stdin, cap } of commands) {
    const [sub = '', ...rest] = args
    const allowed = options.write ? WRITES.has(sub) : READS.get(sub)?.(rest) === true
    if (!allowed) throw new Error(`git ${args.slice(0, 2).join(' ')} can't run ${options.write ? 'as a change' : 'as a read'} here.`)
    for (const arg of args) {
      if (arg.includes('\0')) throw new Error('A git argument contains a NUL character.')
      bytes += utf8Length(arg) + 1
    }
    // After `--` too: that one may itself be another option's value. A file named like an option is given as `./-name`.
    const bad = rest.find(arg => forbidden(sub, arg))
    if (bad !== undefined) throw new Error(`git ${sub} can't take ${bad.split('=')[0]} here.`)
    const split = rest.indexOf('--')
    if (split >= 0) rest.slice(split + 1).forEach(cleanRel)
    if (stdin !== undefined && !options.write) throw new Error('A git read takes no input.')
    if (stdin !== undefined && utf8Length(stdin) > MAX_STDIN_BYTES) throw new Error('That is too much text for one git command.')
    if (cap !== undefined && (!Number.isSafeInteger(cap) || cap < 1 || cap > MAX_CAP)) throw new Error('That is not a size git output can be cut to.')
  }
  if (bytes > MAX_ARG_BYTES) throw new Error('Too much at once for git. Pick fewer files.')
}
