import type { GitChange } from '../types'
import { checkBatch } from './check'
import type { GitBatchOptions, GitCommand, GitResult } from './types'

/**
 * Git batches in the web preview: each subcommand is answered by functions that read and change the mock
 * repository. A feature registers its own with `previewGit`, in a file its parser or screen imports; what a
 * handler has to remember beyond `PreviewRepo` it keeps in a `WeakMap` by repository.
 */

/** The mock's repository of a project. */
export interface PreviewRepo {
  branch: string | null
  /** Local branches; a worktree shares its project's. */
  branches: string[]
  ahead: number
  behind: number
  upstream: boolean
  changes: GitChange[]
  diffs: Record<string, string>
  /** `?mock=empty`: a repository with nothing in it to show. */
  empty: boolean
  /** Its folder. */
  dir?: string
  /** The commit it is on; a made-up one until something moves it. */
  head?: string
  /** All its working trees, the main one first, this one included. */
  trees?: () => { dir: string; repo: PreviewRepo }[]
}

/** The answer of one command: its output, a result of its own (a failure), or null when another handler should answer. */
export type PreviewCommand = (repo: PreviewRepo, args: readonly string[], stdin: string | undefined) => string | GitResult | null

const handlers = new Map<string, PreviewCommand[]>()

/** Answer `git <subcommand>` in the preview. The newest handler is asked first. */
export function previewGit(subcommand: string, answer: PreviewCommand): void {
  handlers.set(subcommand, [answer, ...handlers.get(subcommand) ?? []])
}

export const previewOk = (out = ''): GitResult => ({ code: 0, out, err: '', truncated: false })
export const previewFailed = (err: string, code = 1): GitResult => ({ code, out: '', err, truncated: false })

/** A batch against the mock, by the real one's rules. */
export function runPreview(repo: PreviewRepo, commands: readonly GitCommand[], options: GitBatchOptions = {}): GitResult[] {
  checkBatch(commands, options)
  const results: GitResult[] = []
  for (const { args, stdin } of commands) {
    let result: GitResult | null = null
    for (const answer of handlers.get(args[0]!) ?? []) {
      const said = answer(repo, args, stdin)
      if (said === null) continue
      result = typeof said === 'string' ? previewOk(said) : said
      break
    }
    results.push(result ??= previewFailed(`Simulated: the preview has no answer for git ${args.join(' ')}`))
    if (options.write && result.code !== 0) break
  }
  return results
}

/* ---------- what every screen needs: the state of the files, and staging ---------- */

/** The commit a project of the preview is on at first. */
export const HEAD = '1f0c9a4be2d7536880a1c3e5f7092b4d6e8fa0b1'
const LETTER = { modified: 'M', added: 'A', deleted: 'D', renamed: 'R', untracked: '?', conflicted: 'U' } as const

/** A change as a record of `git status --porcelain=v2 -z`. */
function record(c: GitChange): string {
  if (c.kind === 'untracked') return `? ${c.path}\0`
  if (c.kind === 'conflicted') return `u UU N... 100644 100644 100644 100644 ${HEAD} ${HEAD} ${HEAD} ${c.path}\0`
  const xy = c.staged ? `${LETTER[c.kind]}.` : `.${LETTER[c.kind]}`
  const fields = `${xy} N... 100644 100644 100644 ${HEAD} ${HEAD}`
  return c.kind === 'renamed' ? `2 ${fields} R100 ${c.path}\0${c.from ?? c.path}\0` : `1 ${fields} ${c.path}\0`
}

previewGit('status', (repo, args) => {
  if (!args.includes('--porcelain=v2') || !args.includes('-z')) return null
  const head = [
    `# branch.oid ${repo.empty ? '(initial)' : repo.head ?? HEAD}`, `# branch.head ${repo.branch ?? '(detached)'}`,
    ...(repo.upstream && repo.branch ? [`# branch.upstream origin/${repo.branch}`, `# branch.ab +${repo.ahead} -${repo.behind}`] : []),
  ]
  return (args.includes('--branch') ? head.map(l => `${l}\0`).join('') : '') + repo.changes.map(record).join('')
})

previewGit('rev-parse', (repo, args) => {
  if (args.at(-1) !== 'HEAD') return null
  return `${args.includes('--abbrev-ref') ? repo.branch ?? 'HEAD' : repo.head ?? HEAD}\n`
})

/** The changes a command names after `--`; all of them when it names none and `everything` is set. Null for a file that has none. */
function named(repo: PreviewRepo, args: readonly string[], everything: boolean): GitChange[] | null {
  const at = args.indexOf('--')
  const paths = at < 0 ? [] : args.slice(at + 1)
  if (!paths.length) return everything ? repo.changes : []
  const found = repo.changes.filter(c => paths.some(p => c.path === p || c.from === p || c.path.startsWith(`${p}/`)))
  return paths.every(p => found.some(c => c.path === p || c.from === p || c.path.startsWith(`${p}/`))) ? found : null
}

const noMatch = previewFailed('error: pathspec did not match any file(s) known to git')

previewGit('add', (repo, args) => {
  const files = named(repo, args, args.includes('-A') || args.includes('--all'))
  if (!files) return noMatch
  for (const c of files) {
    c.staged = true
    if (c.kind === 'untracked') c.kind = 'added'
    else if (c.kind === 'conflicted') c.kind = 'modified'
  }
  return ''
})

function unstage(repo: PreviewRepo, args: readonly string[], everything: boolean) {
  const files = named(repo, args, everything)
  if (!files) return noMatch
  for (const c of files) {
    if (c.kind === 'conflicted') continue
    c.staged = false
    if (c.kind === 'added') c.kind = 'untracked'
  }
  return ''
}
previewGit('restore', (repo, args) => (args.includes('--staged') && !args.includes('--worktree') ? unstage(repo, args, false) : null))
previewGit('reset', (repo, args) => {
  const options = args.slice(1, args.includes('--') ? args.indexOf('--') : undefined)
  return options.every(a => a === '-q' || a === 'HEAD') ? unstage(repo, args, true) : null
})
