/**
 * The identity of what a check ran against, for reusing its result (`utils/runEvidence.ts`). Computed by the workspace
 * protocol (`workspace.ts`, `verify` on `snapshot` and `collect`) on the desktop and in the environment alike.
 *
 * One SHA-256 over: the command (from the fixed check grammar, never executed here), the folder it ran in (relative to
 * the repository), the workspace content as a Git tree (tracked, modified and untracked files, through the private
 * index), the small ignored files beside it (local configuration such as `.env`, hashed, never kept), the dependency
 * install state (the package manager's own marker in `node_modules`), the toolchain's version output and selected
 * environment variables (hashed, never kept or logged).
 *
 * Anything it cannot prove gives no identity: an unknown command or ecosystem (Python: its environment is not visible),
 * an ignored directory it cannot account for (build output a test may read), an installed `node_modules` without its
 * marker, a large ignored file, a submodule, a toolchain that does not answer. Limits: the toolchain and environment are those of the
 * process computing the identity, which the agent's own shell may not share; files outside the repository are not seen.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { observedTestCommand } from '../utils/criterionEvidence.ts'

export interface VerificationInput {
  /** The folder the check ran in (a repository root or a task worktree), real path. */
  dir: string
  /** The folder's content as a Git tree (`tree()` in `workspace.ts`). */
  tree: string
  command: string
  /** Git in `dir` (the protocol's wrapper: no hooks, literal paths). */
  git(args: string[]): string
  /** A toolchain's version: runs `bin` with `args` (no shell), its output; throws when it cannot. */
  version(bin: string, args: string[]): string
  env: Record<string, string | undefined>
}

/** Ignored directories a check may leave behind or regenerate, accounted for by ecosystem. */
const DERIVED: Record<string, string[]> = {
  node: ['node_modules/', 'coverage/', '.nyc_output/', '.cache/', '.turbo/'],
  rust: ['target/'],
  go: [],
}
/** Each ecosystem's install markers: the first one present stands for the installed dependencies. */
const MARKERS = ['node_modules/.modules.yaml', 'node_modules/.package-lock.json', 'node_modules/.yarn-state.yml', 'node_modules/.yarn-integrity']
const TOOLS: Record<string, { eco: string; versions: Array<[string, string[]]> }> = {
  npm: { eco: 'node', versions: [['node', ['--version']], ['npm', ['--version']]] },
  pnpm: { eco: 'node', versions: [['node', ['--version']], ['pnpm', ['--version']]] },
  yarn: { eco: 'node', versions: [['node', ['--version']], ['yarn', ['--version']]] },
  node: { eco: 'node', versions: [['node', ['--version']]] },
  vitest: { eco: 'node', versions: [['node', ['--version']]] },
  cargo: { eco: 'rust', versions: [['cargo', ['--version']], ['rustc', ['--version']]] },
  go: { eco: 'go', versions: [['go', ['version']]] },
}
const ENV = ['PATH', 'NODE_ENV', 'NODE_OPTIONS', 'CI', 'TZ', 'LANG', 'LC_ALL', 'RUSTFLAGS', 'CARGO_TARGET_DIR', 'GOFLAGS', 'GOOS', 'GOARCH', 'CGO_ENABLED']
const MAX_IGNORED = 200
const MAX_IGNORED_BYTES = 1024 * 1024

const sha = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')

/** The identity for `command` in this workspace, or null when any part of it cannot be proven. Never throws. */
export function verificationIdentity(input: VerificationInput): string | null {
  try {
    const command = input.command.trim()
    if (!observedTestCommand(command) || !/^[a-f0-9]{40,64}$/.test(input.tree)) return null
    const tool = TOOLS[command.split(' ')[0]!]
    if (!tool) return null
    const derived = DERIVED[tool.eco]!
    // A submodule is only its commit in the tree: edits inside it are invisible here.
    if (/^160000 /m.test(input.git(['ls-tree', '-r', '--full-tree', input.tree]))) return null
    const prefix = input.git(['rev-parse', '--show-prefix']).trim()
    // Ignored entries, directories collapsed: each is accounted for or the identity is unknown.
    const ignored = input.git(['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z']).split('\0').filter(Boolean).sort()
    if (ignored.length > MAX_IGNORED) return null
    const files: string[] = []
    for (const entry of ignored) {
      if (entry.endsWith('/')) {
        if (!derived.includes(entry)) return null
        continue
      }
      const at = join(input.dir, entry)
      const stat = lstatSync(at)
      if (!stat.isFile() || stat.size > MAX_IGNORED_BYTES) return null
      files.push(entry, sha(readFileSync(at).toString('base64')))
    }
    let installed = 'none'
    if (tool.eco === 'node' && existsSync(join(input.dir, 'node_modules'))) {
      const marker = MARKERS.find(m => existsSync(join(input.dir, m)))
      if (!marker) return null
      installed = marker + ':' + sha(readFileSync(join(input.dir, marker)).toString('base64'))
    }
    const versions = tool.versions.map(([bin, args]) => bin + ':' + input.version(bin, args).trim())
    // A copy of Windows' environment is an ordinary object: its `Path` is this list's `PATH`.
    const named = new Map(Object.entries(input.env).map(([k, v]) => [k.toUpperCase(), v]))
    const env = ENV.map((k) => {
      const v = input.env[k] ?? named.get(k)
      return k + ':' + (v === undefined ? '-' : sha(v))
    })
    return sha('mango-verification-v1', command, prefix, input.tree, ...files, installed, ...versions, ...env)
  } catch {
    return null
  }
}

/** On Windows the package managers are `.cmd` files, which only `cmd` runs. */
const CMD_SHIMS = ['npm', 'pnpm', 'yarn']

/**
 * A toolchain's version output, run in `cwd` (a version manager may pick by folder). `bin` and `args` come only from
 * `TOOLS`, so nothing of a project or a reply reaches `cmd`, which is also told not to look for them in `cwd`.
 */
export function toolVersion(bin: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, platform = process.platform): string {
  const options = { cwd, env, windowsHide: true, encoding: 'utf8' as const, stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'], timeout: 20000, maxBuffer: 64 * 1024 }
  if (platform !== 'win32' || !CMD_SHIMS.includes(bin)) return execFileSync(bin, args, options)
  return execFileSync(env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', [bin, ...args].join(' ')], { ...options, env: { ...env, NoDefaultCurrentDirectoryInExePath: '1' } })
}
