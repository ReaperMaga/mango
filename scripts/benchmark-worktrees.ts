/**
 * Measure what the Orchestrator's worker workspaces cost in real Git, on disposable repositories.
 *
 *   node scripts/benchmark-worktrees.ts [--source <git ref>|worktree] [--repeats 7] [--files 200]
 *        [--modes in-process,desktop-process] [--scenarios a,b] [--out file.json]
 *
 * --source picks the code measured. A ref (default 4fd8f04, release v0.58.0) is read from Git's objects
 * (`git show <ref>:<path>`, read only: the checkout and its index are never touched) into a scratch folder, so
 * the measured copy is isolated from edits in this checkout. `worktree` measures the files as they are now.
 * The measured code is `app/coordinator/workspace.ts` (the Git protocol), `app/utils/workerWorktrees.ts` (the
 * session that decides when snapshots, opens, collects, integrations and checkpoints happen) and, for the desktop
 * mode, the built `src-tauri/resources/coordinator.mjs`.
 *
 * Two real paths are measured:
 * - in-process: the environment coordinator calls `workspaceOperation` in its own process (`coordinator/main.ts`).
 *   Every Git subprocess is counted and timed by wrapping `child_process.execFileSync` (`syncBuiltinESMExports`).
 * - desktop-process: the desktop (`coordinator.rs` `run_workspace`) starts `node --input-type=module - --workspace`
 *   per operation with the whole built script on stdin. Wall time per operation is real; the Git calls inside the
 *   child are the same code and are not counted again there (null). The Rust `exchange` and SSH are not included.
 *
 * Every repeat builds a fresh repository in the OS temp folder (setup is not timed) and removes it afterwards.
 * Real measurements (Git, Node processes) and mocked costs are kept apart in the output: driver refreshes are
 * counted as the desktop store would ask for them (`useGit().refresh` after successful open and integrate) and costed with a
 * labelled proxy (`git status --porcelain=v2 --branch -z` + `rev-parse HEAD`, the core of `git_status`); checkpoints
 * are counted as `workspaceSession` asks for them and costed with a labelled mock (an atomic write of a serialized run).
 */
import cp from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import { cpus, release, tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'

// Setup also runs Git, outside workspaceOperation's private index safeguards.
// Ignore inherited repository paths, hooks, signing and user configuration in scratch repos.
for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k]
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null'

type Op = 'preflight' | 'open' | 'collect' | 'integrate' | 'snapshot'
interface Request { op: Op; run: string; phase: string; task?: string; writes?: string[]; reads?: string[]; alongside?: string; expectedResult?: string; acceptCurrent?: string }
interface Result { workspace?: { result?: string; path: string }; changes?: { current: string; files: string[] } }
type Driver = (r: Request) => Promise<Result>
interface Task { id: string; title: string; isolated?: boolean; writes?: string[]; reads?: string[]; workspace?: { result?: string; path: string }; changes?: unknown; resolvedTree?: string; status?: string }
interface Phase { id: string; status: string; tasks: Task[]; changes?: unknown; independent?: boolean }
interface Run { id: string; format: number; settings: { mode: string; planFirst: boolean }; workflow?: unknown; phases: Phase[] }
interface Session {
  before(phase?: Phase, task?: Task): Promise<{ path: string } | undefined>
  after(phase?: Phase, task?: Task): Promise<void>
  integrate(phase: Phase, task: Task): Promise<void>
}
interface Modules {
  workspaceOperation(folder: string, r: Request): Result
  workspaceSession(o: Run, driver: Driver, checkpoint: () => Promise<void>): Session
  script: string
  blobs: Record<string, string>
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCES = ['app/coordinator/workspace.ts', 'app/utils/workerWorktrees.ts', 'src-tauri/resources/coordinator.mjs']
const SCENARIOS = ['preflight', 'shared-lead', 'disjoint-3', 'dependent', 'conflict-resolve', 'restart-recovery'] as const
type Scenario = typeof SCENARIOS[number]
type Mode = 'in-process' | 'desktop-process'

function args(argv: string[]) {
  const get = (name: string) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : undefined }
  const num = (name: string, d: number) => { const v = Number(get(name) ?? d); if (!Number.isInteger(v) || v < 1) throw new Error(`--${name} needs a positive whole number`); return v }
  const list = <T extends string>(name: string, all: readonly T[], d: readonly T[]) => {
    const v = get(name)
    const picked = v ? v.split(',').map(s => s.trim()) : [...d]
    for (const p of picked) if (!all.includes(p as T)) throw new Error(`Unknown ${name}: ${p}`)
    return picked as T[]
  }
  return {
    source: get('source') ?? '4fd8f04',
    repeats: num('repeats', 7),
    files: num('files', 200),
    modes: list<Mode>('modes', ['in-process', 'desktop-process'], ['in-process', 'desktop-process']),
    scenarios: list<Scenario>('scenarios', SCENARIOS, SCENARIOS),
    out: get('out'),
  }
}

// --- Counting Git -----------------------------------------------------------------------------------------------

const originalExec = cp.execFileSync
interface GitCall { sub: string; cwd: string; ms: number; ok: boolean; out?: string }
let recording: GitCall[] | null = null
/** Every `git` the measured code starts while `recording` is set. The wrapper changes nothing it passes on. */
;(cp as { execFileSync: typeof cp.execFileSync }).execFileSync = function (this: unknown, file: string, a?: readonly string[], o?: cp.ExecFileSyncOptions) {
  if (!recording || file !== 'git') return (originalExec as (...x: unknown[]) => unknown).call(this, file, a, o)
  const list = a ?? []
  let i = 0
  while (list[i] === '-c') i += 2
  const sub = list[i] ?? '?'
  const start = performance.now()
  let ok = false
  let out: unknown
  try {
    out = (originalExec as (...x: unknown[]) => unknown).call(this, file, a, o)
    ok = true
    return out
  } finally {
    recording?.push({ sub, cwd: String(o?.cwd ?? ''), ms: performance.now() - start, ok, ...(sub === 'write-tree' && ok ? { out: String(out).trim() } : {}) })
  }
} as typeof cp.execFileSync
syncBuiltinESMExports()

/** Setup and proxy Git, never counted. */
function git(cwd: string, ...a: string[]) {
  return (originalExec as (...x: unknown[]) => unknown)('git', a, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }) as string
}

// --- The measured code ------------------------------------------------------------------------------------------

async function load(source: string): Promise<Modules> {
  const dir = mkdtempSync(join(tmpdir(), 'mango-bench-src-'))
  try {
    return await loadSource(dir, source)
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function loadSource(dir: string, source: string): Promise<Modules> {
  const blobs: Record<string, string> = {}
  for (const path of SOURCES) {
    const text = source === 'worktree' ? readFileSync(join(ROOT, path), 'utf8') : git(ROOT, 'show', `${source}:${path}`)
    blobs[path] = source === 'worktree'
      ? 'worktree:' + createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex')
      : git(ROOT, 'rev-parse', `${source}:${path}`).trim()
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n')
  const ws = await import(pathToFileURL(join(dir, 'app/coordinator/workspace.ts')).href)
  const ww = await import(pathToFileURL(join(dir, 'app/utils/workerWorktrees.ts')).href)
  const script = readFileSync(join(dir, 'src-tauri/resources/coordinator.mjs'), 'utf8')
  return { workspaceOperation: ws.workspaceOperation, workspaceSession: ww.workspaceSession, script, blobs }
}

// --- One measured repeat ----------------------------------------------------------------------------------------

interface OpSample { op: Op; label: string; ms: number; git: number | null; gitMs: number | null; ok: boolean; error?: string }
interface Sample {
  ms: number
  ops: OpSample[]
  git: GitCall[] | null
  checkpoints: { count: number; ms: number }
  refreshes: { count: number; proxyMs: number }
}

function repository(parent: string, files: number) {
  const dir = join(parent, 'app')
  mkdirSync(join(dir, 'src'), { recursive: true })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'core.autocrlf', 'false')
  git(dir, 'config', 'user.name', 'Bench')
  git(dir, 'config', 'user.email', 'bench@example.invalid')
  for (let i = 0; i < files; i++) writeFileSync(join(dir, 'src', `f${i}.ts`), `export const v${i} = ${i}\n`.repeat(20))
  writeFileSync(join(dir, 'README.md'), 'bench\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'chore: prepare benchmark')
  return dir
}

function sampleRun(id: string, phases: Phase[]): Run {
  return { id, format: 2, settings: { mode: 'auto', planFirst: false }, phases }
}
const task = (id: string, writes: string[], reads: string[] = []): Task => ({ id, title: id, isolated: true, writes, reads })
const edit = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }

async function repeat(m: Modules, scenario: Scenario, mode: Mode, files: number): Promise<Sample> {
  const parent = mkdtempSync(join(tmpdir(), 'mango-bench-'))
  try {
    const dir = repository(parent, files)
    const result = await measure(m, scenario, mode, parent, dir)
    // Outside timed work. A lost edit, staged integration or silently failed snapshot
    // must not look like a performance improvement.
    const expected = {
      preflight: {},
      'shared-lead': { 'f1.ts': 'staged\n', 'f2.ts': 'unstaged\n', 'new.ts': 'untracked\n', 'f3.ts': 'second turn\n' },
      'disjoint-3': { 'f1.ts': 'one\n', 'f2.ts': 'two\n', 'added/x.ts': 'three\n' },
      dependent: { 'f1.ts': 'from one\n', 'f5.ts': 'from two\n' },
      'conflict-resolve': { 'f1.ts': 'one\ntwo\n' },
      'restart-recovery': { 'f1.ts': 'one\n', 'f2.ts': 'two\n' },
    }[scenario]
    for (const [file, text] of Object.entries(expected)) assert.equal(readFileSync(join(dir, 'src', file), 'utf8'), text)
    assert.equal(git(dir, 'diff', '--cached', '--name-only').trim(), scenario === 'shared-lead' ? 'src/f1.ts' : '')
    assert.deepEqual(result.ops.filter(o => !o.ok).map(o => o.label), scenario === 'conflict-resolve' ? ['t2:integrate-refused'] : [])
    return result
  } finally {
    recording = null
    // Worktrees are siblings of the repository inside the scratch parent.
    rmSync(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

async function measure(m: Modules, scenario: Scenario, mode: Mode, parent: string, dir: string): Promise<Sample> {
  const calls: GitCall[] = []
  const ops: OpSample[] = []
  const checkpoints = { count: 0, ms: 0 }
  const refreshes = { count: 0, proxyMs: 0 }
  let label = ''
  // The desktop's checkpoint persists the run (SQLite) and, remote, flushes it to the environment; the coordinator's
  // writes the run file with its lock and history. Mocked here as one atomic write of the serialized run.
  let record: Run | undefined
  const store = join(parent, 'run-store')
  mkdirSync(store)
  const checkpoint = async () => {
    const t = performance.now()
    const tmp = join(store, randomUUID() + '.tmp')
    writeFileSync(tmp, JSON.stringify(record ?? {}))
    renameSync(tmp, join(store, 'run.json'))
    checkpoints.count++
    checkpoints.ms += performance.now() - t
  }
  const operate = (r: Request): Result => {
    if (mode === 'in-process') return m.workspaceOperation(dir, r)
    const env: NodeJS.ProcessEnv = { ...process.env, MANGO_WORKSPACE_REQUEST: JSON.stringify(r) }
    delete env.NODE_OPTIONS
    const p = cp.spawnSync(process.execPath, ['--input-type=module', '-', '--workspace'], { cwd: dir, env, input: m.script, encoding: 'utf8', windowsHide: true, timeout: 180000 })
    if (p.status !== 0) throw new Error(String(p.stderr || p.error?.message || 'workspace failed').trim().slice(0, 300))
    return JSON.parse(p.stdout.trim())
  }
  const driver: Driver = async r => {
    const before = calls.length
    const t = performance.now()
    recording = mode === 'in-process' ? calls : null
    try {
      const out = operate(r)
      ops.push(sample(r.op, true))
      return out
    } catch (e) {
      ops.push(sample(r.op, false, e instanceof Error ? e.message : String(e)))
      throw e
    } finally {
      recording = null
      // _workspace refreshes only if aroundChange returned successfully.
      if (mode === 'desktop-process' && ops.at(-1)?.ok && (r.op === 'open' || r.op === 'integrate')) {
        refreshes.count++
        const s = performance.now()
        git(dir, 'status', '--porcelain=v2', '--branch', '-z')
        git(dir, 'rev-parse', '-q', '--verify', 'HEAD^{commit}')
        refreshes.proxyMs += performance.now() - s
      }
    }
    function sample(op: Op, ok: boolean, error?: string): OpSample {
      const mine = calls.slice(before)
      return { op, label, ms: performance.now() - t, git: mode === 'in-process' ? mine.length : null,
        gitMs: mode === 'in-process' ? mine.reduce((n, c) => n + c.ms, 0) : null, ok, ...(error ? { error } : {}) }
    }
  }
  const session = (o: Run) => { record = o; return m.workspaceSession(o, driver, checkpoint) }
  const expectError = async (p: Promise<unknown>, pattern: RegExp) => {
    try { await p } catch (e) { if (pattern.test(String((e as Error).message))) return; throw e }
    throw new Error('Expected a refusal matching ' + pattern)
  }

  const start = performance.now()
  if (scenario === 'preflight') {
    label = 'preflight'
    await driver({ op: 'preflight', run: 'run', phase: 'preflight' })
  } else if (scenario === 'shared-lead') {
    // A lead turn in a shared folder: a snapshot before and after, with staged, unstaged and new files.
    const phase: Phase = { id: 'p1', status: 'active', tasks: [] }
    const s = session(sampleRun('run', [phase]))
    label = 'lead:before'
    await s.before(phase)
    edit(join(dir, 'src/f1.ts'), 'staged\n')
    git(dir, 'add', '--', 'src/f1.ts')
    edit(join(dir, 'src/f2.ts'), 'unstaged\n')
    edit(join(dir, 'src/new.ts'), 'untracked\n')
    label = 'lead:after'
    await s.after(phase)
    label = 'lead2:before'
    await s.before(phase)
    edit(join(dir, 'src/f3.ts'), 'second turn\n')
    label = 'lead2:after'
    await s.after(phase)
  } else if (scenario === 'disjoint-3') {
    // Three workers on disjoint files: one unstaged edit, one staged in its worktree, one new file; integrated in order.
    const tasks = [task('t1', ['src/f1.ts']), task('t2', ['src/f2.ts']), task('t3', ['src/added'])]
    const phase: Phase = { id: 'p1', status: 'active', tasks }
    const s = session(sampleRun('run', [phase]))
    label = 'preflight'
    await driver({ op: 'preflight', run: 'run', phase: 'preflight' })
    const paths: string[] = []
    for (const t of tasks) { label = `${t.id}:before`; paths.push((await s.before(phase, t))!.path) }
    edit(join(paths[0]!, 'src/f1.ts'), 'one\n')
    edit(join(paths[1]!, 'src/f2.ts'), 'two\n')
    git(paths[1]!, 'add', '--', 'src/f2.ts')
    edit(join(paths[2]!, 'src/added/x.ts'), 'three\n')
    for (const t of tasks) { label = `${t.id}:after`; await s.after(phase, t) }
    for (const t of tasks) { label = `${t.id}:integrate`; await s.integrate(phase, t) }
  } else if (scenario === 'dependent') {
    // The second task opens after the first was integrated: its worktree receives the integrated inputs.
    const one = task('t1', ['src/f1.ts'])
    const two = task('t2', ['src/f5.ts'], ['src/f1.ts'])
    const phase: Phase = { id: 'p1', status: 'active', tasks: [one, two] }
    const s = session(sampleRun('run', [phase]))
    label = 't1:before'
    const a = (await s.before(phase, one))!.path
    edit(join(a, 'src/f1.ts'), 'from one\n')
    label = 't1:after'
    await s.after(phase, one)
    label = 't1:integrate'
    await s.integrate(phase, one)
    label = 't2:before'
    const b = (await s.before(phase, two))!.path
    if (readFileSync(join(b, 'src/f1.ts'), 'utf8') !== 'from one\n') throw new Error('Dependent input was not transferred.')
    edit(join(b, 'src/f5.ts'), 'from two\n')
    label = 't2:after'
    await s.after(phase, two)
    label = 't2:integrate'
    await s.integrate(phase, two)
  } else if (scenario === 'conflict-resolve') {
    // Two tasks write the same file. The second integration is refused; a person combines the files in the project
    // folder, the store snapshots them (`resolveConflict`) and integration accepts exactly that tree.
    const one = task('t1', ['src/f1.ts'])
    const two = task('t2', ['src/f1.ts'])
    const phase: Phase = { id: 'p1', status: 'active', tasks: [one, two] }
    const o = sampleRun('run', [phase])
    const s = session(o)
    label = 't1:before'
    const a = (await s.before(phase, one))!.path
    label = 't2:before'
    const b = (await s.before(phase, two))!.path
    edit(join(a, 'src/f1.ts'), 'one\n')
    edit(join(b, 'src/f1.ts'), 'two\n')
    label = 't1:after'
    await s.after(phase, one)
    label = 't2:after'
    await s.after(phase, two)
    label = 't1:integrate'
    await s.integrate(phase, one)
    label = 't2:integrate-refused'
    await expectError(s.integrate(phase, two), /overlap/)
    edit(join(dir, 'src/f1.ts'), 'one\ntwo\n')
    label = 'resolve:snapshot'
    const snap = await driver({ op: 'snapshot', run: o.id, phase: phase.id })
    two.resolvedTree = snap.changes!.current
    label = 't2:integrate-resolved'
    await s.integrate(phase, two)
  } else if (scenario === 'restart-recovery') {
    // Workers collected, then the driver restarts from the saved record: reopen (verify) and collect again,
    // integrate, and integrate once more as a restart after an interrupted integration would.
    const tasks = [task('t1', ['src/f1.ts']), task('t2', ['src/f2.ts'])]
    const phase: Phase = { id: 'p1', status: 'active', tasks }
    const s = session(sampleRun('run', [phase]))
    const paths: string[] = []
    for (const t of tasks) { label = `${t.id}:before`; paths.push((await s.before(phase, t))!.path) }
    edit(join(paths[0]!, 'src/f1.ts'), 'one\n')
    edit(join(paths[1]!, 'src/f2.ts'), 'two\n')
    for (const t of tasks) { label = `${t.id}:after`; await s.after(phase, t) }
    const saved: Run = JSON.parse(JSON.stringify(record))
    const p2 = saved.phases[0]!
    const s2 = session(saved)
    for (const t of p2.tasks) { label = `restart:${t.id}:before`; await s2.before(p2, t) }
    for (const t of p2.tasks) { label = `restart:${t.id}:after`; await s2.after(p2, t) }
    label = 'restart:t1:integrate'
    await s2.integrate(p2, p2.tasks[0]!)
    const s3 = session(JSON.parse(JSON.stringify(record)))
    const p3 = record!.phases[0]!
    label = 'restart2:t1:integrate-again'
    await s3.integrate(p3, p3.tasks[0]!)
    label = 'restart2:t2:integrate'
    await s3.integrate(p3, p3.tasks[1]!)
  }
  return { ms: performance.now() - start, ops, git: mode === 'in-process' ? calls : null, checkpoints, refreshes }
}

// --- Statistics -------------------------------------------------------------------------------------------------

const round = (v: number) => Math.round(v * 10) / 10
function stats(values: number[]) {
  const s = [...values].sort((a, b) => a - b)
  const at = (q: number) => { const i = (s.length - 1) * q; const lo = Math.floor(i); return s[lo]! + (s[Math.ceil(i)]! - s[lo]!) * (i - lo) }
  const median = at(0.5)
  const d = s.map(v => Math.abs(v - median)).sort((a, b) => a - b)
  const j = (d.length - 1) / 2
  const mad = (d[Math.floor(j)]! + d[Math.ceil(j)]!) / 2
  return { n: s.length, median: round(median), min: round(s[0]!), max: round(s[s.length - 1]!), p25: round(at(0.25)), p75: round(at(0.75)), mad: round(mad) }
}

function summarize(samples: Sample[], mode: Mode) {
  const first = samples[0]!
  const byLabel = new Map<string, OpSample[]>()
  for (const s of samples) for (const o of s.ops) byLabel.set(`${o.label}|${o.op}`, [...(byLabel.get(`${o.label}|${o.op}`) ?? []), o])
  const opCounts: Record<string, number> = {}
  for (const o of first.ops) opCounts[o.op] = (opCounts[o.op] ?? 0) + 1
  const out: Record<string, unknown> = {
    wallMs: stats(samples.map(s => s.ms)),
    driverRequests: opCounts,
    snapshotRequests: first.ops.filter(o => o.op === 'snapshot').length,
    refusedRequests: first.ops.filter(o => !o.ok).length,
    checkpoints: { count: first.checkpoints.count, mockedMs: stats(samples.map(s => s.checkpoints.ms)) },
    driverRefreshes: { count: first.refreshes.count, proxyMs: stats(samples.map(s => s.refreshes.proxyMs)) },
    operations: [...byLabel.values()].map(list => ({
      label: list[0]!.label, op: list[0]!.op, ok: list[0]!.ok, ...(list[0]!.error ? { error: list[0]!.error } : {}),
      ms: stats(list.map(o => o.ms)),
      ...(mode === 'in-process' ? { gitCalls: list[0]!.git, gitMs: stats(list.map(o => o.gitMs ?? 0)) } : {}),
    })),
  }
  if (mode === 'in-process') {
    const counts = samples.map(s => s.git!.length)
    const bySub: Record<string, { calls: number; ms: ReturnType<typeof stats> }> = {}
    for (const sub of new Set(first.git!.map(c => c.sub))) {
      bySub[sub] = { calls: first.git!.filter(c => c.sub === sub).length, ms: stats(samples.map(s => s.git!.filter(c => c.sub === sub).reduce((n, c) => n + c.ms, 0))) }
    }
    // Same tree as the last snapshot in this folder. This does not prove that no edits intervened.
    const repeated = (calls: GitCall[]) => {
      const last = new Map<string, string>()
      let n = 0
      for (const c of calls) {
        if (c.sub !== 'write-tree' || !c.out) continue
        if (last.get(c.cwd) === c.out) n++
        last.set(c.cwd, c.out)
      }
      return n
    }
    Object.assign(out, {
      gitSubprocesses: { median: stats(counts).median, min: Math.min(...counts), max: Math.max(...counts) },
      gitMs: stats(samples.map(s => s.git!.reduce((n, c) => n + c.ms, 0))),
      gitShareOfWall: stats(samples.map(s => 100 * s.git!.reduce((n, c) => n + c.ms, 0) / s.ms)).median / 100,
      gitBySubcommand: bySub,
      treeComputations: first.git!.filter(c => c.sub === 'write-tree').length,
      repeatedUnchangedTrees: repeated(first.git!),
      failedGitCalls: first.git!.filter(c => !c.ok).length,
    })
  }
  return out
}

// --- Main -------------------------------------------------------------------------------------------------------

async function main() {
  const a = args(process.argv.slice(2))
  if (+process.versions.node.split('.')[0]! < 22) throw new Error('Run with Node 22 or newer (TypeScript is loaded directly).')
  const commit = a.source === 'worktree' ? undefined : git(ROOT, 'rev-parse', '--verify', '--end-of-options', a.source + '^{commit}').trim()
  const m = await load(commit ?? 'worktree')
  const results: Record<string, Record<string, unknown>> = {}
  const nodeStart: number[] = []
  for (const mode of a.modes) {
    for (const scenario of a.scenarios) {
      const samples: Sample[] = []
      // One unrecorded warm-up per scenario and mode, so the file cache and Git's first start are not in the numbers.
      await repeat(m, scenario, mode, a.files)
      for (let i = 0; i < a.repeats; i++) samples.push(await repeat(m, scenario, mode, a.files))
      ;(results[scenario] ??= {})[mode] = summarize(samples, mode)
      process.stderr.write(`${scenario} ${mode}: median ${(results[scenario]![mode] as { wallMs: { median: number } }).wallMs.median} ms\n`)
    }
  }
  if (a.modes.includes('desktop-process')) {
    // What the desktop path adds per operation before Git starts: a Node process parsing the whole built script.
    // The request is refused by its identity check, before any Git runs.
    const env: NodeJS.ProcessEnv = { ...process.env, MANGO_WORKSPACE_REQUEST: JSON.stringify({ op: 'preflight', run: '!', phase: '!' }) }
    delete env.NODE_OPTIONS
    for (let i = 0; i < a.repeats; i++) {
      const t = performance.now()
      const p = cp.spawnSync(process.execPath, ['--input-type=module', '-', '--workspace'], { cwd: tmpdir(), env, input: m.script, encoding: 'utf8', windowsHide: true })
      nodeStart.push(performance.now() - t)
      if (!/Invalid task identity/.test(p.stderr)) throw new Error('The built script did not answer the workspace request: ' + p.stderr.slice(0, 200))
    }
  }
  const cpu = cpus()
  const report = {
    kind: 'mango-orchestrator-git-benchmark',
    version: 1,
    measuredAt: new Date().toISOString(),
    source: { ref: a.source, commit, blobs: m.blobs },
    command: `node scripts/benchmark-worktrees.ts --source ${a.source} --repeats ${a.repeats} --files ${a.files} --modes ${a.modes.join(',')} --scenarios ${a.scenarios.join(',')}`,
    platform: { os: process.platform, release: release(), arch: process.arch, cpu: cpu[0]?.model.trim() ?? 'unknown', cores: cpu.length, node: process.version, git: git(ROOT, '--version').trim() },
    workload: {
      repeats: a.repeats, warmups: 1, trackedFiles: a.files + 1,
      repository: 'fresh per repeat in the OS temp folder, removed afterwards; setup and removal are not timed',
      scenarios: {
        'preflight': 'one preflight on a clean repository',
        'shared-lead': 'two lead turns in the shared folder: snapshot before and after, with a staged, an unstaged and an untracked file',
        'disjoint-3': 'preflight, three isolated workers on disjoint files (unstaged edit, staged edit in its worktree, new file), collected and integrated in order',
        'dependent': 'worker 1 integrated, then worker 2 opens with the integrated input transferred into its worktree, edits another file, integrates',
        'conflict-resolve': 'two workers edit the same file; the second integration is refused (overlap), a person combines the file, a snapshot, then integration accepts that exact tree',
        'restart-recovery': 'two workers collected, the driver restarts from the saved record (reopen + collect again), integrates one, restarts again and integrates it again (idempotent) and the other',
      },
    },
    measures: {
      real: ['wallMs', 'operations[].ms', 'gitSubprocesses', 'gitMs', 'gitBySubcommand', 'treeComputations', 'repeatedUnchangedTrees', 'nodeProcessStartMs'],
      counted: ['driverRequests', 'snapshotRequests', 'checkpoints.count', 'driverRefreshes.count'],
      mocked: {
        'checkpoints.mockedMs': 'one atomic temp-write + rename of the serialized run per checkpoint; the real desktop cost (SQLite save, remote flush) and the coordinator cost (lock, history) are not measured here',
        'driverRefreshes.proxyMs': 'desktop only, git status --porcelain=v2 --branch -z + rev-parse after successful open and integrate. Other UI refresh work is excluded.',
      },
      notMeasured: ['Rust exchange and Tauri IPC around run_workspace', 'SSH round trips for remote projects (env://)', 'the engine\'s own checkpoints outside workspaceSession', 'independent (alongside) phases'],
      units: 'milliseconds; stats are n, median, min, max, p25, p75 and mad (median absolute deviation)',
    },
    ...(nodeStart.length ? { nodeProcessStartMs: stats(nodeStart) } : {}),
    results,
  }
  const text = JSON.stringify(report, null, 2) + '\n'
  if (a.out) {
    const out = resolve(a.out)
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, text)
    process.stderr.write(`Wrote ${out}\n`)
  } else process.stdout.write(text)
}

main().catch(e => { process.stderr.write((e instanceof Error ? e.message : String(e)) + '\n'); process.exitCode = 1 })
