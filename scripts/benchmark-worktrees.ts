/**
 * Measure what the Orchestrator's worker workspaces cost in real Git, on disposable repositories.
 *
 *   node scripts/benchmark-worktrees.ts [--source <git ref>|worktree] [--repeats 7] [--files 200]
 *        [--modes in-process,desktop-process] [--scenarios a,b] [--run-bytes 200000]
 *        [--checkpoint-sizes 2000,20000,200000,2000000|none] [--checkpoint-puts 20] [--out file.json]
 *
 *   node scripts/benchmark-worktrees.ts --compare <git ref> [--candidate worktree|<git ref>] [same options]
 *
 * --source picks the code measured. A ref (default 4fd8f04, release v0.58.0) is read from Git's objects
 * (`git show <ref>:<path>`, read only: the checkout and its index are never touched) into a scratch folder, so
 * the measured copy is isolated from edits in this checkout. `worktree` measures the files as they are now.
 * The measured code is `app/coordinator/workspace.ts` (the Git protocol), `app/utils/workerWorktrees.ts` (the
 * session that decides when snapshots, opens, collects, integrations and checkpoints happen),
 * `app/coordinator/shared.ts` (the coordinator's run saves, `SharedFolders.put`) with the relative modules they
 * import, and, for the desktop mode, the built `src-tauri/resources/coordinator.mjs`.
 *
 * Standalone mode measures one source. Its absolute times depend on the machine's state at that moment: two
 * standalone reports, even of the same code, are not a speed comparison. Use them for counts.
 *
 * Paired mode (--compare) loads the reference and the candidate in one process, warms both, then runs rounds in
 * alternating order (ABBA, then BAAB, ...) on equivalent fresh repositories. Each round gives one paired ratio
 * (candidate / reference, geometric means of its two runs each), which cancels linear drift within the round. The
 * noise floor comes from the same session: how far two runs of the same code differed within a round (p90, at least
 * MIN_NOISE_FLOOR). A speed verdict (faster, slower) needs the ratios' interquartile range beyond the floor and a sign
 * test at p <= 0.05 (at least 6 rounds); `unchanged` needs the range inside the floor; anything else, or a floor above
 * MAX_NOISE_FLOOR, is `inconclusive` with the reason. Counts and validation are reported separately and never depend on
 * the timing.
 *
 * Two real paths are measured:
 * - in-process: the environment coordinator calls `workspaceOperation` in its own process (`coordinator/main.ts`).
 *   Every Git subprocess is counted and timed by wrapping `child_process.execFileSync` (`syncBuiltinESMExports`).
 *   Checkpoints are the coordinator's real save: the run serialized in its envelope (padded to --run-bytes with
 *   synthetic events) and `SharedFolders.put(..., checkpoint = true)` into a scratch home whose history is already at
 *   its cap, so every save takes the lock, copies the replaced file into the history and prunes it.
 * - desktop-process: the desktop (`coordinator.rs` `run_workspace`) starts `node --input-type=module - --workspace`
 *   per operation with the whole built script on stdin. Wall time per operation is real; the Git calls inside the
 *   child are the same code and are not counted again there (null). The Rust `exchange` and SSH are not included.
 *   Driver refreshes are counted as the desktop store would ask for them (`useGit().refresh` after successful open and
 *   integrate) and costed with a labelled proxy (`git status --porcelain=v2 --branch -z` + `rev-parse HEAD`, the core of
 *   `git_status`). Its checkpoints (SQLite, remote flush) are counted, not timed.
 *
 * Every repeat builds a fresh repository in the OS temp folder (setup is not timed) and removes it afterwards.
 */
import cp from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { createHash } from 'node:crypto'
import { cpus, release, tmpdir } from 'node:os'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'

type Op = 'preflight' | 'open' | 'collect' | 'integrate' | 'snapshot'
interface Request { op: Op; run: string; phase: string; task?: string; writes?: string[]; reads?: string[]; alongside?: string; expectedResult?: string; acceptCurrent?: string }
interface Result { workspace?: { result?: string; path: string }; changes?: { current: string; files: string[] } }
type Driver = (r: Request, authorize?: () => void) => Promise<Result>
interface Task { id: string; title: string; isolated?: boolean; writes?: string[]; reads?: string[]; workspace?: { result?: string; path: string }; changes?: unknown; resolvedTree?: string; status?: string; dispatch?: string; integration?: string }
interface Phase { id: string; status: string; tasks: Task[]; changes?: unknown; independent?: boolean }
interface Run { id: string; status: 'running'; format: number; settings: { mode: string; planFirst: boolean }; workflow?: unknown; phases: Phase[] }
interface Session {
  before(phase?: Phase, task?: Task): Promise<{ path: string } | undefined>
  after(phase?: Phase, task?: Task): Promise<void>
  integrate(phase: Phase, task: Task): Promise<void>
}
/** The part of `SharedFolders` (`app/coordinator/shared.ts`) a checkpoint uses. */
export interface Folders {
  put(kind: 'runs', id: string, base: number, rev: number, data: string, checkpoint?: boolean): string
  read(kind: 'runs', id: string): { text: string; rev: number } | null
  rev(kind: 'runs', id: string): number | null
  dir(kind: 'runs'): string
}
export type FoldersCtor = new (home: string) => Folders
interface Modules {
  workspaceOperation(folder: string, r: Request, authorize?: () => void): Result
  workspaceSession(o: Run, driver: Driver, checkpoint: () => Promise<void>): Session
  SharedFolders: FoldersCtor
  keep: number
  script: string
  blobs: Record<string, string>
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ENTRIES = ['app/coordinator/workspace.ts', 'app/utils/workerWorktrees.ts', 'app/coordinator/shared.ts']
const SCRIPT = 'src-tauri/resources/coordinator.mjs'
const SCENARIOS = ['preflight', 'shared-lead', 'disjoint-3', 'dependent', 'conflict-resolve', 'restart-recovery'] as const
type Scenario = typeof SCENARIOS[number]
type Mode = 'in-process' | 'desktop-process'
type Side = 'reference' | 'candidate'

/** Below this, identical code is never called "the same" more tightly: timer, cache and scheduler effects. */
export const MIN_NOISE_FLOOR = 0.05
/** Above this, identical code varied too much in the session for any timing verdict. */
export const MAX_NOISE_FLOOR = 0.25
/** Fewer rounds give no verdict at all. */
export const MIN_ROUNDS = 3
/** A speed claim needs a two-sided sign test at or below this. With no ties that takes at least 6 rounds. */
export const SIGN_ALPHA = 0.05

export function args(argv: string[]) {
  const get = (name: string) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : undefined }
  const num = (name: string, d: number) => { const v = Number(get(name) ?? d); if (!Number.isInteger(v) || v < 1) throw new Error(`--${name} needs a positive whole number`); return v }
  const list = <T extends string>(name: string, all: readonly T[], d: readonly T[]) => {
    const v = get(name)
    const picked = v ? v.split(',').map(s => s.trim()) : [...d]
    for (const p of picked) if (!all.includes(p as T)) throw new Error(`Unknown ${name}: ${p}`)
    return picked as T[]
  }
  const sizes = get('checkpoint-sizes') ?? '2000,20000,200000,2000000'
  const checkpointSizes = sizes === 'none' ? [] : sizes.split(',').map(s => {
    const v = Number(s.trim())
    if (!Number.isInteger(v) || v < 1) throw new Error('--checkpoint-sizes needs positive whole numbers of bytes, or none')
    return v
  })
  const compare = get('compare')
  if (argv.includes('--compare') && !compare) throw new Error('--compare needs the reference: a git ref such as 4fd8f04')
  if (compare && argv.includes('--source')) throw new Error('--source is for standalone mode; paired mode takes --compare <reference> and --candidate')
  if (!compare && argv.includes('--candidate')) throw new Error('--candidate needs --compare <reference>')
  return {
    source: get('source') ?? '4fd8f04',
    compare,
    candidate: get('candidate') ?? 'worktree',
    repeats: num('repeats', 7),
    files: num('files', 200),
    runBytes: num('run-bytes', 200_000),
    checkpointSizes,
    checkpointPuts: num('checkpoint-puts', 20),
    modes: list<Mode>('modes', ['in-process', 'desktop-process'], ['in-process', 'desktop-process']),
    scenarios: list<Scenario>('scenarios', SCENARIOS, SCENARIOS),
    out: get('out'),
  }
}

// --- Counting Git -----------------------------------------------------------------------------------------------

const originalExec = cp.execFileSync
interface GitCall { sub: string; cwd: string; ms: number; ok: boolean; out?: string }
let recording: GitCall[] | null = null

/**
 * Counts every `git` the measured code starts while `recording` is set. The wrapper changes nothing it passes on.
 * Called once by `main`, before the measured modules load, so importing this file (the tests) changes nothing.
 */
function instrument() {
  // Setup also runs Git, outside workspaceOperation's private index safeguards.
  // Ignore inherited repository paths, hooks, signing and user configuration in scratch repos.
  for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k]
  process.env.GIT_CONFIG_NOSYSTEM = '1'
  process.env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null'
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
}

/** Setup and proxy Git, never counted. */
function git(cwd: string, ...a: string[]) {
  return (originalExec as (...x: unknown[]) => unknown)('git', a, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }) as string
}

/** Every scratch folder this process makes, so `main` can say if one was left behind. */
const scratches = new Set<string>()
function scratch(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  scratches.add(dir)
  return dir
}

// --- The measured code ------------------------------------------------------------------------------------------

/** The relative modules a source imports for values (`import type` is erased and needs nothing). */
export function valueImports(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^'";]*?\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/gm)) out.push(m[1]!)
  for (const m of text.matchAll(/^\s*import\s+['"](\.{1,2}\/[^'"]+)['"]/gm)) out.push(m[1]!)
  return out
}

async function load(source: string): Promise<Modules> {
  const dir = scratch('mango-bench-src-')
  try {
    return await loadSource(dir, source)
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function loadSource(dir: string, source: string): Promise<Modules> {
  const blobs: Record<string, string> = {}
  const read = (path: string) => {
    const text = source === 'worktree' ? readFileSync(join(ROOT, path), 'utf8') : git(ROOT, 'show', `${source}:${path}`)
    blobs[path] = source === 'worktree'
      ? 'worktree:' + createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex')
      : git(ROOT, 'rev-parse', `${source}:${path}`).trim()
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
    return text
  }
  // The entries and every relative module they import for values, from the same source.
  const queue = [...ENTRIES]
  while (queue.length) {
    const path = queue.shift()!
    if (path in blobs) continue
    for (const rel of valueImports(read(path))) queue.push(posix.normalize(posix.join(posix.dirname(path), rel)))
  }
  const script = read(SCRIPT)
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n')
  const ws = await import(pathToFileURL(join(dir, 'app/coordinator/workspace.ts')).href)
  const ww = await import(pathToFileURL(join(dir, 'app/utils/workerWorktrees.ts')).href)
  const sh = await import(pathToFileURL(join(dir, 'app/coordinator/shared.ts')).href)
  return { workspaceOperation: ws.workspaceOperation, workspaceSession: ww.workspaceSession, SharedFolders: sh.SharedFolders, keep: sh.CHECKPOINTS ?? 40, script, blobs }
}

// --- The coordinator's checkpoint -------------------------------------------------------------------------------

/** Synthetic run events, about `bytes` once serialized: many small objects, as a long run's record holds. */
export function runPadding(bytes: number): { at: number; kind: string; persona: string; text: string }[] {
  const events: { at: number; kind: string; persona: string; text: string }[] = []
  let size = 0
  for (let i = 0; size < bytes; i++) {
    const e = { at: 1_766_000_000_000 + i * 1000, kind: i % 3 ? 'report' : 'review', persona: `p-${i % 7}`, text: `Event ${i}: ${'checked the change and the tests '.repeat(4)}` }
    events.push(e)
    size += JSON.stringify(e).length + 1
  }
  return events
}

/** The coordinator's envelope (`runEnvelope` in `utils/sharedRuns.ts`), driven in the environment. */
export const envelope = (json: string) => `{"mango":"orchestration-v2","v":2,"driver":"environment","run":${json}}`

/**
 * A run's saves into the shared folders of a scratch `home`, as the coordinator's `saveRun` makes them: serialize, then
 * `SharedFolders.put('runs', ..., checkpoint = true)`. `seed` saves first, untimed, until the history is at its cap,
 * so each timed save also prunes one.
 */
export function checkpointer(Shared: FoldersCtor, home: string, id: string, keep: number) {
  const folders = new Shared(home)
  let rev = 1_766_000_000_000
  const save = (record: unknown, padding: unknown[]) => {
    const t = performance.now()
    const data = envelope(JSON.stringify({ ...(record as object), events: padding }))
    const s = performance.now()
    const answer = folders.put('runs', id, rev, rev + 1, data, true)
    const e = performance.now()
    if (answer !== 'ok') throw new Error(`The checkpoint was refused: ${answer}`)
    rev++
    return { serializeMs: s - t, putMs: e - s, ms: e - t, bytes: data.length }
  }
  const history = () => {
    try { return readdirSync(join(folders.dir('runs'), `${id}.history`)).filter(n => /^\d+\.json$/.test(n)).length } catch { return 0 }
  }
  return {
    folders, save, history,
    get rev() { return rev },
    seed(record: unknown, padding: unknown[]) { for (let i = 0; i <= keep; i++) save(record, padding) },
  }
}

/** Times `puts` checkpoints of a run of about `bytes` into a scratch home, with the history at its cap. */
export function measureCheckpoints(Shared: FoldersCtor, keep: number, bytes: number, puts: number) {
  const home = scratch('mango-bench-home-')
  try {
    const padding = runPadding(bytes)
    const run = { id: 'bench-run', format: 2, revision: 0, phases: [] as unknown[] }
    const c = checkpointer(Shared, home, run.id, keep)
    c.seed(run, padding)
    const samples: ReturnType<typeof c.save>[] = []
    for (let i = 0; i < puts; i++) { run.revision++; samples.push(c.save(run, padding)) }
    // A checkpoint that lost the run, its revision or the history's cap must not look fast.
    const saved = c.folders.read('runs', run.id)
    assert.ok(saved && saved.text.includes(`"revision":${run.revision}`), 'The last checkpoint is not the saved run.')
    assert.equal(c.folders.rev('runs', run.id), c.rev)
    assert.equal(c.history(), keep)
    return { bytes: samples[0]!.bytes, samples, historyKept: c.history() }
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

// --- One measured repeat ----------------------------------------------------------------------------------------

interface OpSample { op: Op; label: string; ms: number; git: number | null; gitMs: number | null; ok: boolean; error?: string }
interface Sample {
  ms: number
  ops: OpSample[]
  git: GitCall[] | null
  checkpoints: { count: number; ms: number | null; putMs: number | null; bytes: number | null }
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

export function sampleRun(id: string, phases: Phase[]): Run {
  return { id, status: 'running', format: 2, settings: { mode: 'auto', planFirst: false }, phases }
}

/** Reproduce the engine transitions around the session without weakening its real guards. */
export function workerLifecycle(session: Session): Session {
  return {
    before(phase, task) {
      if (task) {
        task.status = 'working'
        task.dispatch ??= 'dispatch-' + task.id
      }
      return session.before(phase, task)
    },
    after: (phase, task) => session.after(phase, task),
    integrate(phase, task) {
      task.status = 'done'
      task.integration = 'integrating'
      return session.integrate(phase, task)
    },
  }
}
const task = (id: string, writes: string[], reads: string[] = []): Task => ({ id, title: id, isolated: true, writes, reads })
const edit = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }

async function repeat(m: Modules, scenario: Scenario, mode: Mode, files: number, padding: unknown[]): Promise<Sample> {
  const parent = scratch('mango-bench-')
  try {
    const dir = repository(parent, files)
    const result = await measure(m, scenario, mode, parent, dir, padding)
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
    // Worktrees and the scratch home are siblings of the repository inside the scratch parent.
    rmSync(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

async function measure(m: Modules, scenario: Scenario, mode: Mode, parent: string, dir: string, padding: unknown[]): Promise<Sample> {
  const calls: GitCall[] = []
  const ops: OpSample[] = []
  const coordinator = mode === 'in-process'
  const checkpoints = { count: 0, ms: coordinator ? 0 : null, putMs: coordinator ? 0 : null, bytes: null } as Sample['checkpoints']
  const refreshes = { count: 0, proxyMs: 0 }
  let label = ''
  let record: Run | undefined
  // The coordinator's checkpoint is its real save (serialize + SharedFolders.put with the history at its cap), seeded
  // untimed when the first session starts. The desktop's (SQLite, remote flush) is counted only.
  const saves = coordinator ? checkpointer(m.SharedFolders, join(parent, 'home'), 'run', m.keep) : null
  let seeded = false
  const checkpoint = async () => {
    checkpoints.count++
    if (!saves) return
    const s = saves.save(record ?? {}, padding)
    checkpoints.ms! += s.ms
    checkpoints.putMs! += s.putMs
    checkpoints.bytes = s.bytes
  }
  const operate = (r: Request, authorize?: () => void): Result => {
    authorize?.()
    if (mode === 'in-process') return m.workspaceOperation(dir, r, authorize)
    const env: NodeJS.ProcessEnv = { ...process.env, MANGO_WORKSPACE_REQUEST: JSON.stringify(r) }
    delete env.NODE_OPTIONS
    const p = cp.spawnSync(process.execPath, ['--input-type=module', '-', '--workspace'], { cwd: dir, env, input: m.script, encoding: 'utf8', windowsHide: true, timeout: 180000 })
    if (p.status !== 0) throw new Error(String(p.stderr || p.error?.message || 'workspace failed').trim().slice(0, 300))
    return JSON.parse(p.stdout.trim())
  }
  const driver: Driver = async (r, authorize) => {
    const before = calls.length
    const t = performance.now()
    recording = mode === 'in-process' ? calls : null
    try {
      const out = operate(r, authorize)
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
  // Seeding the history happens in the first session() call and is taken out of the wall time.
  let seedMs = 0
  const session = (o: Run) => {
    record = o
    if (saves && !seeded) {
      const t = performance.now()
      saves.seed(o, padding)
      seeded = true
      seedMs = performance.now() - t
    }
    return workerLifecycle(m.workspaceSession(o, driver, checkpoint))
  }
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
    const phase: Phase = { id: 'p1', status: 'working', tasks: [] }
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
    const phase: Phase = { id: 'p1', status: 'working', tasks }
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
    const phase: Phase = { id: 'p1', status: 'working', tasks: [one, two] }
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
    const phase: Phase = { id: 'p1', status: 'working', tasks: [one, two] }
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
    const phase: Phase = { id: 'p1', status: 'working', tasks }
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
  if (saves) assert.ok(checkpoints.count === 0 || saves.history() === m.keep, 'The coordinator history is not at its cap.')
  return { ms: performance.now() - start - seedMs, ops, git: mode === 'in-process' ? calls : null, checkpoints, refreshes }
}

// --- Statistics -------------------------------------------------------------------------------------------------

const round = (v: number) => Math.round(v * 10) / 10
const round3 = (v: number) => Math.round(v * 1000) / 1000
function quantile(sorted: number[], q: number) {
  const i = (sorted.length - 1) * q
  const lo = Math.floor(i)
  return sorted[lo]! + (sorted[Math.ceil(i)]! - sorted[lo]!) * (i - lo)
}
export function stats(values: number[]) {
  const s = [...values].sort((a, b) => a - b)
  const median = quantile(s, 0.5)
  const d = s.map(v => Math.abs(v - median)).sort((a, b) => a - b)
  const j = (d.length - 1) / 2
  const mad = (d[Math.floor(j)]! + d[Math.ceil(j)]!) / 2
  return { n: s.length, median: round(median), min: round(s[0]!), max: round(s[s.length - 1]!), p25: round(quantile(s, 0.25)), p75: round(quantile(s, 0.75)), mad: round(mad) }
}

/** The order of a round's four runs: ABBA, then BAAB, alternating, so neither side always goes first or last. */
export function roundOrder(i: number): Side[] {
  return i % 2 === 0 ? ['reference', 'candidate', 'candidate', 'reference'] : ['candidate', 'reference', 'reference', 'candidate']
}

/** Two-sided exact binomial sign test, ties dropped. */
export function signTest(above: number, below: number): number {
  const n = above + below
  if (!n) return 1
  const k = Math.min(above, below)
  let tail = 0
  let c = 1
  for (let i = 0; i <= k; i++) { tail += c; c = c * (n - i) / (i + 1) }
  return Math.min(1, 2 * tail / 2 ** n)
}

export interface Round { reference: number[]; candidate: number[] }
export type Verdict = 'faster' | 'slower' | 'unchanged' | 'inconclusive'

/**
 * The paired comparison of rounds of the same workload. Each round holds two timed runs per side. Its ratio is
 * candidate / reference (geometric means), so < 1 is faster. The noise floor is the p90 of how far the two runs of the
 * same code differed within a round, in this session, never below MIN_NOISE_FLOOR. Pure: the tests drive it.
 */
export function compareRounds(rounds: Round[]) {
  const geo = (v: number[]) => Math.exp(v.reduce((n, x) => n + Math.log(x), 0) / v.length)
  const usable = rounds.filter(r => r.reference.length >= 2 && r.candidate.length >= 2 && [...r.reference, ...r.candidate].every(v => Number.isFinite(v) && v > 0))
  const ratios = usable.map(r => geo(r.candidate) / geo(r.reference))
  const same = usable.flatMap(r => [r.reference, r.candidate].map(v => Math.exp(Math.abs(Math.log(v[v.length - 1]! / v[0]!))) - 1))
  const sorted = [...ratios].sort((a, b) => a - b)
  const sameSorted = [...same].sort((a, b) => a - b)
  const observedNoise = sameSorted.length ? quantile(sameSorted, 0.9) : Infinity
  const noiseFloor = Math.max(MIN_NOISE_FLOOR, observedNoise)
  const faster = ratios.filter(r => r < 1).length
  const slower = ratios.filter(r => r > 1).length
  const p = signTest(slower, faster)
  const base = {
    rounds: usable.length,
    droppedRounds: rounds.length - usable.length,
    ratio: sorted.length
      ? { median: round3(quantile(sorted, 0.5)), p25: round3(quantile(sorted, 0.25)), p75: round3(quantile(sorted, 0.75)), min: round3(sorted[0]!), max: round3(sorted[sorted.length - 1]!) }
      : null,
    changePct: sorted.length ? round((quantile(sorted, 0.5) - 1) * 100) : null,
    noiseFloorPct: Number.isFinite(noiseFloor) ? round(noiseFloor * 100) : null,
    sameCodeSpreadPct: sameSorted.length ? { median: round(quantile(sameSorted, 0.5) * 100), p90: round(observedNoise * 100), max: round(sameSorted[sameSorted.length - 1]! * 100) } : null,
    candidateFasterRounds: faster,
    candidateSlowerRounds: slower,
    signTestP: round3(p),
  }
  const result = (verdict: Verdict, reason: string) => ({ ...base, verdict, reason })
  if (usable.length < MIN_ROUNDS) return result('inconclusive', `Only ${usable.length} usable rounds; a verdict needs at least ${MIN_ROUNDS}.`)
  if (noiseFloor > MAX_NOISE_FLOOR) {
    return result('inconclusive', `Timing is unreliable: the same code differed by up to ${round(observedNoise * 100)}% (p90) within rounds of this session, above the ${MAX_NOISE_FLOOR * 100}% limit.`)
  }
  const lo = quantile(sorted, 0.25)
  const hi = quantile(sorted, 0.75)
  const floorPct = round(noiseFloor * 100)
  const range = `ratios p25-p75 ${round3(lo)}-${round3(hi)}`
  if (hi < 1 - noiseFloor || lo > 1 + noiseFloor) {
    const dir: Verdict = hi < 1 ? 'faster' : 'slower'
    if (p <= SIGN_ALPHA) return result(dir, `${range}, beyond the ${floorPct}% noise floor; ${dir === 'faster' ? faster : slower} of ${usable.length} rounds agree (sign test p=${round3(p)}).`)
    return result('inconclusive', `${range} looks ${dir}, but ${dir === 'faster' ? faster : slower} of ${usable.length} rounds is not enough (sign test p=${round3(p)} > ${SIGN_ALPHA}; needs at least 6 consistent rounds).`)
  }
  if (lo >= 1 - noiseFloor && hi <= 1 + noiseFloor) return result('unchanged', `${range}, inside the ${floorPct}% noise floor.`)
  return result('inconclusive', `${range} crosses the ${floorPct}% noise floor.`)
}

type Counts = Record<string, unknown>
/** What a repeat did, apart from time. Identical code on an equivalent repository gives identical counts. */
function countsOf(s: Sample, mode: Mode): Counts {
  const requests: Record<string, number> = {}
  for (const o of s.ops) requests[o.op] = (requests[o.op] ?? 0) + 1
  return {
    driverRequests: requests,
    snapshotRequests: s.ops.filter(o => o.op === 'snapshot').length,
    refusedRequests: s.ops.filter(o => !o.ok).length,
    checkpoints: s.checkpoints.count,
    driverRefreshes: s.refreshes.count,
    ...(mode === 'in-process' ? {
      gitSubprocesses: s.git!.length,
      gitBySubcommand: Object.fromEntries([...new Set(s.git!.map(c => c.sub))].sort().map(sub => [sub, s.git!.filter(c => c.sub === sub).length])),
      treeComputations: s.git!.filter(c => c.sub === 'write-tree').length,
      repeatedUnchangedTrees: repeatedTrees(s.git!),
      failedGitCalls: s.git!.filter(c => !c.ok).length,
    } : {}),
  }
}

/** Same tree as the last snapshot in this folder. This does not prove that no edits intervened. */
function repeatedTrees(calls: GitCall[]) {
  const last = new Map<string, string>()
  let n = 0
  for (const c of calls) {
    if (c.sub !== 'write-tree' || !c.out) continue
    if (last.get(c.cwd) === c.out) n++
    last.set(c.cwd, c.out)
  }
  return n
}

/**
 * Counts compared exactly, side by side; `stable` says whether every repeat of a side counted the same. Independent of
 * any timing.
 */
export function compareCounts(reference: Counts[], candidate: Counts[]) {
  const stable = (list: Counts[]) => list.every(c => JSON.stringify(c) === JSON.stringify(list[0]))
  const a = reference[0] ?? {}
  const b = candidate[0] ?? {}
  const differences = [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    .map(field => ({ field, reference: a[field] ?? null, candidate: b[field] ?? null }))
  const consistency = { reference: stable(reference), candidate: stable(candidate) }
  const equal = !!reference.length && !!candidate.length && consistency.reference && consistency.candidate && !differences.length
  return { reference: a, candidate: b, stable: consistency, equal, differences }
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
    checkpoints: checkpointSummary(samples, mode),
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
    Object.assign(out, {
      gitSubprocesses: { median: stats(counts).median, min: Math.min(...counts), max: Math.max(...counts) },
      gitMs: stats(samples.map(s => s.git!.reduce((n, c) => n + c.ms, 0))),
      gitShareOfWall: stats(samples.map(s => 100 * s.git!.reduce((n, c) => n + c.ms, 0) / s.ms)).median / 100,
      gitBySubcommand: bySub,
      treeComputations: first.git!.filter(c => c.sub === 'write-tree').length,
      repeatedUnchangedTrees: repeatedTrees(first.git!),
      failedGitCalls: first.git!.filter(c => !c.ok).length,
    })
  }
  return out
}

function checkpointSummary(samples: Sample[], mode: Mode) {
  const first = samples[0]!
  if (mode !== 'in-process') return { count: first.checkpoints.count, ms: null, measuredAs: 'not timed: the desktop saves to SQLite (and flushes remote runs), which this script does not run' }
  return {
    count: first.checkpoints.count,
    coordinatorMs: first.checkpoints.count ? stats(samples.map(s => s.checkpoints.ms!)) : null,
    coordinatorPutMs: first.checkpoints.count ? stats(samples.map(s => s.checkpoints.putMs!)) : null,
    runBytes: first.checkpoints.bytes,
    measuredAs: 'real: serialize the run envelope + SharedFolders.put(runs, checkpoint = true) in a scratch home with the history at its cap (lock, history copy, prune)',
  }
}

// --- Main -------------------------------------------------------------------------------------------------------

function resolveSource(source: string) {
  return { ref: source, commit: source === 'worktree' ? undefined : git(ROOT, 'rev-parse', '--verify', '--end-of-options', source + '^{commit}').trim() }
}

function platform() {
  const cpu = cpus()
  return { os: process.platform, release: release(), arch: process.arch, cpu: cpu[0]?.model.trim() ?? 'unknown', cores: cpu.length, node: process.version, git: git(ROOT, '--version').trim() }
}

const WORKLOAD = {
  repository: 'fresh per repeat in the OS temp folder, removed afterwards; setup, removal and seeding the checkpoint history are not timed',
  scenarios: {
    'preflight': 'one preflight on a clean repository',
    'shared-lead': 'two lead turns in the shared folder: snapshot before and after, with a staged, an unstaged and an untracked file',
    'disjoint-3': 'preflight, three isolated workers on disjoint files (unstaged edit, staged edit in its worktree, new file), collected and integrated in order',
    'dependent': 'worker 1 integrated, then worker 2 opens with the integrated input transferred into its worktree, edits another file, integrates',
    'conflict-resolve': 'two workers edit the same file; the second integration is refused (overlap), a person combines the file, a snapshot, then integration accepts that exact tree',
    'restart-recovery': 'two workers collected, the driver restarts from the saved record (reopen + collect again), integrates one, restarts again and integrates it again (idempotent) and the other',
  },
}

function nodeStart(script: string) {
  // What the desktop path adds per operation before Git starts: a Node process parsing the whole built script.
  // The request is refused by its identity check, before any Git runs.
  const env: NodeJS.ProcessEnv = { ...process.env, MANGO_WORKSPACE_REQUEST: JSON.stringify({ op: 'preflight', run: '!', phase: '!' }) }
  delete env.NODE_OPTIONS
  const t = performance.now()
  const p = cp.spawnSync(process.execPath, ['--input-type=module', '-', '--workspace'], { cwd: tmpdir(), env, input: script, encoding: 'utf8', windowsHide: true })
  if (!/Invalid task identity/.test(p.stderr)) throw new Error('The built script did not answer the workspace request: ' + p.stderr.slice(0, 200))
  return performance.now() - t
}

async function standalone(a: ReturnType<typeof args>) {
  const { commit } = resolveSource(a.source)
  const m = await load(commit ?? 'worktree')
  const padding = runPadding(a.runBytes)
  const results: Record<string, Record<string, unknown>> = {}
  for (const mode of a.modes) {
    for (const scenario of a.scenarios) {
      const samples: Sample[] = []
      // One unrecorded warm-up per scenario and mode, so the file cache and Git's first start are not in the numbers.
      await repeat(m, scenario, mode, a.files, padding)
      for (let i = 0; i < a.repeats; i++) samples.push(await repeat(m, scenario, mode, a.files, padding))
      ;(results[scenario] ??= {})[mode] = summarize(samples, mode)
      process.stderr.write(`${scenario} ${mode}: median ${(results[scenario]![mode] as { wallMs: { median: number } }).wallMs.median} ms\n`)
    }
  }
  const starts = a.modes.includes('desktop-process') ? Array.from({ length: a.repeats }, () => nodeStart(m.script)) : []
  const checkpointCost = a.checkpointSizes.map(bytes => {
    measureCheckpoints(m.SharedFolders, m.keep, bytes, 2)
    const r = measureCheckpoints(m.SharedFolders, m.keep, bytes, a.checkpointPuts)
    process.stderr.write(`checkpoint ${r.bytes} B: median ${stats(r.samples.map(s => s.ms)).median} ms\n`)
    return { requestedBytes: bytes, bytes: r.bytes, puts: a.checkpointPuts, historyKept: r.historyKept,
      ms: stats(r.samples.map(s => s.ms)), putMs: stats(r.samples.map(s => s.putMs)), serializeMs: stats(r.samples.map(s => s.serializeMs)) }
  })
  return {
    kind: 'mango-orchestrator-git-benchmark',
    version: 2,
    measuredAt: new Date().toISOString(),
    source: { ref: a.source, commit, blobs: m.blobs },
    command: `node scripts/benchmark-worktrees.ts --source ${a.source} --repeats ${a.repeats} --files ${a.files} --modes ${a.modes.join(',')} --scenarios ${a.scenarios.join(',')} --run-bytes ${a.runBytes} --checkpoint-sizes ${a.checkpointSizes.join(',') || 'none'} --checkpoint-puts ${a.checkpointPuts}`,
    platform: platform(),
    workload: { repeats: a.repeats, warmups: 1, trackedFiles: a.files + 1, runBytes: a.runBytes, ...WORKLOAD },
    comparable: 'Counts are comparable across reports. Times are not: compare speed only with --compare (one session, interleaved).',
    measures: {
      real: ['wallMs', 'operations[].ms', 'gitSubprocesses', 'gitMs', 'gitBySubcommand', 'treeComputations', 'repeatedUnchangedTrees', 'nodeProcessStartMs',
        'checkpoints.coordinatorMs (in-process)', 'checkpointCost'],
      counted: ['driverRequests', 'snapshotRequests', 'checkpoints.count', 'driverRefreshes.count'],
      proxy: { 'driverRefreshes.proxyMs': 'desktop only, git status --porcelain=v2 --branch -z + rev-parse after successful open and integrate. Other UI refresh work is excluded.' },
      notMeasured: ['Rust exchange and Tauri IPC around run_workspace', 'SSH round trips for remote projects (env://)', 'the desktop\'s checkpoints (SQLite save, remote flush)',
        'the engine\'s own checkpoints outside workspaceSession', 'the coordinator\'s tip file and chat saves beside a checkpoint', 'independent (alongside) phases'],
      units: 'milliseconds; stats are n, median, min, max, p25, p75 and mad (median absolute deviation)',
    },
    ...(starts.length ? { nodeProcessStartMs: stats(starts) } : {}),
    checkpointCost,
    results,
  }
}

/** Runs `unit` for both sides, warmed, in rounds of alternating order. A unit returns its time in ms. */
async function paired(rounds: number, unit: (side: Side) => Promise<number>): Promise<Round[]> {
  await unit('reference')
  await unit('candidate')
  const out: Round[] = []
  for (let i = 0; i < rounds; i++) {
    const r: Round = { reference: [], candidate: [] }
    for (const side of roundOrder(i)) r[side].push(await unit(side))
    out.push(r)
  }
  return out
}

async function comparison(a: ReturnType<typeof args>) {
  const ref = resolveSource(a.compare!)
  const cand = resolveSource(a.candidate)
  const m: Record<Side, Modules> = { reference: await load(ref.commit ?? 'worktree'), candidate: await load(cand.commit ?? 'worktree') }
  const padding = runPadding(a.runBytes)
  const results: Record<string, Record<string, unknown>> = {}
  for (const mode of a.modes) {
    for (const scenario of a.scenarios) {
      const samples: Record<Side, Sample[]> = { reference: [], candidate: [] }
      const validation: Record<Side, { runs: number; passed: boolean; error?: string }> = { reference: { runs: 0, passed: true }, candidate: { runs: 0, passed: true } }
      let rounds: Round[] = []
      try {
        rounds = await paired(a.repeats, async side => {
          try {
            const s = await repeat(m[side], scenario, mode, a.files, padding)
            validation[side].runs++
            samples[side].push(s)
            return s.ms
          } catch (e) {
            validation[side].runs++
            validation[side].passed = false
            validation[side].error = (e instanceof Error ? e.message : String(e)).slice(0, 300)
            throw e
          }
        })
      } catch { /* recorded in validation; no timing without valid runs on both sides */ }
      const valid = validation.reference.passed && validation.candidate.passed
      if (!valid) process.exitCode = 1
      // Warm-up samples are the first of each side; counts include them, the timing does not.
      const counts = compareCounts(samples.reference.map(s => countsOf(s, mode)), samples.candidate.map(s => countsOf(s, mode)))
      const timed = (side: Side) => samples[side].slice(1)
      results[scenario] ??= {}
      results[scenario]![mode] = {
        validation,
        counts,
        timing: valid
          ? { ...compareRounds(rounds), referenceMs: stats(timed('reference').map(s => s.ms)), candidateMs: stats(timed('candidate').map(s => s.ms)) }
          : { verdict: 'not-compared', reason: 'A run failed validation; its time is not a measurement.' },
        checkpoints: valid ? { reference: checkpointSummary(timed('reference'), mode), candidate: checkpointSummary(timed('candidate'), mode) } : null,
      }
      const t = results[scenario]![mode] as { timing: { verdict: string; changePct?: number | null } }
      process.stderr.write(`${scenario} ${mode}: ${t.timing.verdict}${t.timing.changePct != null ? ` (${t.timing.changePct}%)` : ''}${counts.equal ? '' : ', counts differ'}${valid ? '' : ', validation failed'}\n`)
    }
  }
  const checkpointCost = []
  for (const bytes of a.checkpointSizes) {
    // One seeded scratch home per side for the whole size; each unit is a batch of saves, timed per save.
    const homes: Record<Side, string> = { reference: scratch('mango-bench-home-'), candidate: scratch('mango-bench-home-') }
    try {
      const runs = {
        reference: { id: 'bench-run', format: 2, revision: 0, phases: [] },
        candidate: { id: 'bench-run', format: 2, revision: 0, phases: [] },
      }
      const pad = runPadding(bytes)
      const c = { reference: checkpointer(m.reference.SharedFolders, homes.reference, runs.reference.id, m.reference.keep),
        candidate: checkpointer(m.candidate.SharedFolders, homes.candidate, runs.candidate.id, m.candidate.keep) }
      c.reference.seed(runs.reference, pad)
      c.candidate.seed(runs.candidate, pad)
      const rounds = await paired(a.repeats, async side => {
        const run = runs[side]
        const t = performance.now()
        for (let i = 0; i < a.checkpointPuts; i++) { run.revision++; c[side].save(run, pad) }
        return (performance.now() - t) / a.checkpointPuts
      })
      const kept = { reference: c.reference.history(), candidate: c.candidate.history() }
      for (const side of ['reference', 'candidate'] as const) {
        const saved = c[side].folders.read('runs', runs[side].id)
        assert.equal(saved?.rev, c[side].rev)
        assert.equal(JSON.parse(saved!.text).run.revision, runs[side].revision)
        assert.equal(kept[side], m[side].keep)
      }
      checkpointCost.push({ requestedBytes: bytes, bytes: envelope(JSON.stringify({ ...runs.reference, events: pad })).length, putsPerUnit: a.checkpointPuts,
        historyKept: kept, validation: { reference: kept.reference === m.reference.keep, candidate: kept.candidate === m.candidate.keep },
        timing: { ...compareRounds(rounds), referenceMs: stats(rounds.flatMap(r => r.reference)), candidateMs: stats(rounds.flatMap(r => r.candidate)) } })
      process.stderr.write(`checkpoint ${bytes} B: ${checkpointCost.at(-1)!.timing.verdict}\n`)
    } finally {
      for (const h of Object.values(homes)) rmSync(h, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
  return {
    kind: 'mango-orchestrator-git-comparison',
    version: 1,
    measuredAt: new Date().toISOString(),
    reference: { ...ref, blobs: m.reference.blobs },
    candidate: { ...cand, blobs: m.candidate.blobs },
    command: `node scripts/benchmark-worktrees.ts --compare ${a.compare} --candidate ${a.candidate} --repeats ${a.repeats} --files ${a.files} --modes ${a.modes.join(',')} --scenarios ${a.scenarios.join(',')} --run-bytes ${a.runBytes} --checkpoint-sizes ${a.checkpointSizes.join(',') || 'none'} --checkpoint-puts ${a.checkpointPuts}`,
    platform: platform(),
    workload: { rounds: a.repeats, runsPerRound: 4, warmups: 1, trackedFiles: a.files + 1, runBytes: a.runBytes, ...WORKLOAD },
    method: {
      order: 'one warm-up per side, then rounds in alternating order ABBA, BAAB, ... (A reference, B candidate), each run on a fresh equivalent repository',
      ratio: 'per round: geometric mean of the candidate\'s two runs / the reference\'s two; < 1 is faster',
      noiseFloor: `p90 of how far two runs of the same code differed within a round, this session, at least ${MIN_NOISE_FLOOR * 100}%`,
      verdicts: {
        faster: 'ratios p25-p75 all below 1 - noise floor, and a two-sided sign test p <= 0.05 (at least 6 rounds)',
        slower: 'ratios p25-p75 all above 1 + noise floor, and the same sign test',
        unchanged: 'ratios p25-p75 inside 1 +/- noise floor',
        inconclusive: `anything else, fewer than ${MIN_ROUNDS} rounds, or a noise floor above ${MAX_NOISE_FLOOR * 100}% (timing unreliable)`,
        'not-compared': 'a run failed validation on either side',
      },
      independent: 'counts and validation are exact and reported apart from timing; no verdict changes them',
      checkpoints: 'in-process scenarios and checkpointCost time the coordinator\'s real save (SharedFolders.put, checkpoint = true, history at its cap); desktop-process checkpoints are counted only, and its refresh cost is a labelled proxy',
    },
    results,
    checkpointCost,
  }
}

export async function main(argv = process.argv.slice(2)) {
  const a = args(argv)
  if (+process.versions.node.split('.')[0]! < 22) throw new Error('Run with Node 22 or newer (TypeScript is loaded directly).')
  instrument()
  const report = a.compare ? await comparison(a) : await standalone(a)
  const leftover = [...scratches].filter(d => existsSync(d))
  const text = JSON.stringify(report, null, 2) + '\n'
  if (a.out) {
    const out = resolve(a.out)
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, text)
    process.stderr.write(`Wrote ${out}\n`)
  } else process.stdout.write(text)
  if (leftover.length) {
    process.stderr.write(`Scratch folders left behind: ${leftover.join(', ')}\n`)
    process.exitCode = 1
  } else process.stderr.write(`Removed all ${scratches.size} scratch folders.\n`)
}

const self = process.argv[1] ? resolve(process.argv[1]) : ''
const here = fileURLToPath(import.meta.url)
if (process.platform === 'win32' ? self.toLowerCase() === here.toLowerCase() : self === here) {
  main().catch(e => { process.stderr.write((e instanceof Error ? e.message : String(e)) + '\n'); process.exitCode = 1 })
}
