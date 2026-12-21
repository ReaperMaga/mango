/** The coordinator and desktop execute this same Git protocol in the project root.
 * The private index captures uncommitted inputs without staging anything in the user's index.
 * Never trust branch names, paths, patches or object IDs supplied by a task. */
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { RunChanges, TaskWorkspace } from '../types/orchestration.ts'
import type { WorkspaceRequest, WorkspaceResult } from '../utils/workerWorktrees.ts'

interface Record extends TaskWorkspace {
  applying?: string
  applied?: string
  before?: string
  snapshot?: string
  checkout?: string
  alongside?: string
  inputs?: string[]
}
const oid = (s: string) => {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s)) throw new Error('Invalid Git object.')
  return s
}
const excluded = /(^|\/)(?:\.env(?:\..*)?|\.npmrc|\.netrc|id_rsa|id_ed25519|credentials(?:\..*)?|[^/]*\.(?:key|pem|p12|pfx))$/i
const safe = (s: string) => !!s && !/[:\\\x00-\x1f]/.test(s) && !s.split('/').some(v => !v || v === '..' || v === '.' || /^\.git$/i.test(v))
const same = (a: string, b: string) => realpathSync.native(a) === realpathSync.native(b)
const split = (s: string) => s.split('\0').filter(Boolean)
const digest = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24)

export function workspaceOperation(folder: string, request: WorkspaceRequest, authorize?: () => void): WorkspaceResult {
  if (+process.versions.node.split('.')[0]! < 20) throw new Error('Install Node 20 or newer to use worker worktrees.')
  const dir = realpathSync.native(folder)
  const { run, phase, task, op, writes, alongside } = request
  if (![run, phase, ...(task ? [task] : []), ...(alongside !== undefined ? [alongside] : [])].every(v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v))) throw new Error('Invalid task identity.')
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1', GIT_OPTIONAL_LOCKS: '0' }
  for (const k of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/i.test(k)) Reflect.deleteProperty(env, k)
  function git(at: string, args: string[], input?: string, index?: string): string {
    try {
      return execFileSync('git', ['-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'), '-c', 'core.quotePath=false', ...args], {
        cwd: at, env: index ? { ...env, GIT_INDEX_FILE: index } : env, windowsHide: true,
        input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 90000, maxBuffer: 16 * 1024 * 1024,
      })
    } catch (e) {
      const why = String((e as { stderr?: string }).stderr || '').trim().slice(0, 300)
      throw new Error(why || 'Git could not check the worker workspace.')
    }
  }
  if (!same(dir, git(dir, ['rev-parse', '--show-toplevel']).trim())) throw new Error('Open the Git repository root to use worktrees.')
  const head = oid(git(dir, ['rev-parse', '--verify', 'HEAD']).trim())
  const common = realpathSync.native(resolve(dir, git(dir, ['rev-parse', '--git-common-dir']).trim()))
  const data = join(common, 'mango-runs', digest(dir, run))
  const clean = () => !git(dir, ['status', '--porcelain', '-z', '--untracked-files=all'])
  if (op === 'preflight') {
    if (!clean()) throw new Error('Commit or set aside existing changes before using isolated worktrees, or choose Shared.')
    return {}
  }
  mkdirSync(data, { recursive: true, mode: 0o700 })
  if (realpathSync.native(data) !== data) throw new Error('Unsafe workspace metadata directory.')
  const key = digest(dir, run, phase, task ?? '')
  const file = join(data, key + '.json')
  const current = join(data, 'integrated')
  const path = join(dirname(dir), basename(dir) + '-mango-' + key)
  const branch = 'feat/mango-' + key
  const save = (f: string, value: string) => {
    const tmp = join(data, randomUUID() + '.tmp')
    writeFileSync(tmp, value, { flag: 'wx', mode: 0o600 })
    renameSync(tmp, f)
  }
  const store = (rec: Record) => save(file, JSON.stringify(rec))
  const read = (): Record | undefined => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
  function privateIndex(job: (index: string) => string) {
    const index = join(data, randomUUID() + '.index')
    try { return job(index) } finally { if (existsSync(index)) unlinkSync(index) }
  }
  function tree(at: string) {
    const paths = split(git(at, ['ls-files', '--modified', '--deleted', '--others', '--exclude-standard', '-z']))
    paths.push(...split(git(at, ['diff', '--cached', '--name-only', '--no-renames', '-z', 'HEAD', '--'])))
    if (paths.some(f => !safe(f) || excluded.test(f))) throw new Error('Review sensitive or unsupported files before integrating.')
    if (git(at, ['ls-files', '--unmerged', '-z'])) throw new Error('Resolve Git conflicts before continuing.')
    return privateIndex(index => {
      git(at, ['read-tree', 'HEAD'], undefined, index)
      git(at, ['add', '-A', '--', '.'], undefined, index)
      return oid(git(at, ['write-tree'], undefined, index).trim())
    })
  }
  const diff = (from: string, to: string) => git(dir, ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--binary', oid(from), oid(to), '--'])
  function changes(base: string, now: string): RunChanges {
    const files = split(git(dir, ['diff', '--no-renames', '--name-only', '-z', oid(base), oid(now), '--']))
    if (files.some(f => !safe(f) || excluded.test(f))) throw new Error('Review sensitive or unsupported files before integrating.')
    const patch = git(dir, ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', base, now, '--'])
    return { base, current: now, patch: patch.length > 200000 ? '' : patch, files: files.slice(0, 500) }
  }
  const checkout = () => git(dir, ['branch', '--show-current']).trim()
  const saved = read()
  if (op === 'snapshot') {
    if (task !== undefined) throw new Error('A phase snapshot cannot replace a worker record.')
    const now = tree(dir)
    const base = saved?.base ?? now
    store({ base, head, branch, key, path, snapshot: now, checkout: checkout() })
    return { changes: changes(base, now) }
  }
  if (!task) throw new Error('Missing worker task.')
  const rec: Record = saved ?? { head, key, branch, path, base: tree(dir) }
  // An early task keeps its original HEAD. Only the exact recorded end of the preceding
  // phase on the same local branch (or our own subsequent integrations) may advance the root.
  let previous: Record | undefined
  if (rec.alongside && op === 'integrate') {
    const priorKey = digest(dir, run, rec.alongside, '')
    const prior: Record = JSON.parse(readFileSync(join(data, priorKey + '.json'), 'utf8'))
    if (prior.key !== priorKey || !prior.snapshot || prior.head !== head || !rec.checkout ||
        rec.checkout !== prior.checkout || checkout() !== rec.checkout) throw new Error('The previous phase checkout changed.')
    if (head !== rec.head) git(dir, ['merge-base', '--is-ancestor', oid(rec.head), head])
    previous = prior
  }
  if (rec.key !== key || !previous && rec.head !== head || rec.path !== path || rec.branch !== branch) throw new Error('The task base changed. Inspect the worktree before continuing.')
  if (op === 'open' && !saved) {
    if (!clean() && (!existsSync(current) || readFileSync(current, 'utf8') !== rec.base)) throw new Error('The project has unrelated changes. Integrate or set them aside before starting this task.')
    if (alongside) {
      rec.alongside = alongside
      rec.checkout = checkout()
      rec.inputs = [...(request.reads ?? []), ...(writes ?? [])]
      if (!rec.checkout || !writes?.length || !rec.inputs.every(safe)) throw new Error('Independent work needs a branch and explicit file scopes.')
    }
    store(rec)
  } else if (!saved) throw new Error('Missing worktree record.')
  if (op === 'open' && !existsSync(path)) {
    if (rec.result || rec.before) throw new Error('The worker worktree is no longer available.')
    authorize?.()
    git(dir, ['worktree', 'add', '-b', branch, '--', path, head])
  }
  if (realpathSync.native(path) !== path || !same(common, resolve(path, git(path, ['rev-parse', '--git-common-dir']).trim())) ||
      git(path, ['symbolic-ref', '--short', 'HEAD']).trim() !== branch || git(path, ['rev-parse', 'HEAD']).trim() !== rec.head) {
    throw new Error('The worker branch or revision changed. Inspect it before integrating.')
  }
  if (op === 'open') {
    if (!rec.before) {
      const initial = tree(path)
      if (initial !== rec.base) {
        const input = diff(head, rec.base)
        if (!input || initial !== git(dir, ['rev-parse', 'HEAD^{tree}']).trim()) throw new Error('Worker inputs have changed.')
        authorize?.()
        git(path, ['apply', '--whitespace=nowarn', '-'], input)
      }
      if (tree(path) !== rec.base) throw new Error('Could not transfer the integrated inputs.')
      rec.before = rec.base
      store(rec)
    }
    return { workspace: rec }
  }
  const result = tree(path)
  const delta = changes(rec.base, result)
  if (op === 'collect') {
    rec.result = result
    store(rec)
    return { workspace: rec, changes: delta }
  }
  if (op !== 'integrate' || !rec.before || rec.result !== result || request.expectedResult !== result) {
    throw new Error('The worker change moved. Inspect it before integrating.')
  }
  const paths = Array.isArray(writes) ? writes.filter(v => typeof v === 'string' && safe(v)) : []
  if (delta.files.length >= 500 || (paths.length && delta.files.some(f => !paths.some(p => f === p || f.startsWith(p + '/'))))) throw new Error('The worker edited files outside the task. Review its diff and integrate manually.')
  const now = tree(dir)
  // The run's global marker may predate the previous lead's final edits. Only a
  // result integrated into this phase may supersede its recorded starting tree.
  const marker = previous ? join(data, 'integrated-' + digest(phase, head, previous.snapshot!)) : current
  const baseline = previous?.snapshot ?? rec.base
  const last = () => existsSync(marker) ? oid(readFileSync(marker, 'utf8')) : baseline
  function integrated(tree: string) {
    if (marker !== current) save(marker, tree)
    save(current, tree)
    store(rec)
  }
  if (request.acceptCurrent !== undefined && !rec.applied) {
    // A person resolved overlapping changes in the lead folder. Only acknowledge the exact tree
    // they inspected, without applying the worker patch again or absorbing unrelated dirty files.
    if (now !== oid(request.acceptCurrent)) throw new Error('The resolution changed. Inspect the combined files again.')
    const extra = changes(last(), now)
    if (extra.files.length >= 500 || extra.files.some(f => !delta.files.includes(f))) throw new Error('Set aside unrelated changes before accepting this resolution.')
    rec.applying = now
  }
  if (rec.applied || rec.applying === now) {
    if (rec.applied && rec.applied !== now) throw new Error('The integrated files changed. Check them before continuing.')
    rec.applied = now
    authorize?.()
    integrated(now)
    return { workspace: rec, changes: delta }
  }
  if (previous) {
    const changed = changes(rec.base, previous.snapshot!)
    const norm = (p: string) => p.normalize().toLowerCase().replaceAll('\\', '/')
    if (changed.files.length >= 500 || !rec.inputs || changed.files.some(file => rec.inputs!.some(path => {
      const a = norm(file), b = norm(path)
      return a === b || a.startsWith(b + '/') || b.startsWith(a + '/')
    }))) throw new Error('The previous phase changed an independent task input. Inspect both diffs before integrating.')
  }
  if (now !== baseline && last() !== now) throw new Error('The project changed outside this run. Inspect both changes before integrating.')
  const other = changes(rec.base, now)
  if (other.files.length >= 500 || delta.files.some(f => other.files.includes(f))) throw new Error('Worker changes overlap. Inspect both diffs and resolve the conflict.')
  const patch = diff(rec.base, result)
  if (patch) {
    git(dir, ['apply', '--check', '--whitespace=nowarn', '-'], patch)
    rec.applying = privateIndex(index => {
      git(dir, ['read-tree', now], undefined, index)
      git(dir, ['apply', '--cached', '--whitespace=nowarn', '-'], patch, index)
      return oid(git(dir, ['write-tree'], undefined, index).trim())
    })
    store(rec)
    if (head !== git(dir, ['rev-parse', 'HEAD']).trim() || now !== tree(dir)) throw new Error('The project changed during integration.')
    authorize?.()
    git(dir, ['apply', '--whitespace=nowarn', '-'], patch)
    if (rec.applying !== tree(dir)) throw new Error('Integration needs inspection. Your files have been preserved.')
  } else authorize?.()
  rec.applied = rec.applying ?? now
  integrated(rec.applied)
  return { workspace: rec, changes: delta }
}
