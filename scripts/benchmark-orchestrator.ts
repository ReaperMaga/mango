/**
 * Simulated Orchestrator benchmark: drives the frozen workloads of `tests/fixtures/orchestratorWorkloads.ts` through the
 * real `drive` of a chosen source, with scripted turns and a virtual clock, and writes machine-readable results.
 *
 *   node scripts/benchmark-orchestrator.ts                       # replays the 4fd8f04 baseline, prints a summary, writes nothing
 *   node scripts/benchmark-orchestrator.ts --out docs/benchmarks/orchestrator-simulated-before.json   # rewrites the release baseline
 *   node scripts/benchmark-orchestrator.ts --source worktree --out /tmp/after.json
 *   node scripts/benchmark-orchestrator.ts --source <git-ref> --compare docs/benchmarks/orchestrator-simulated-before.json
 *   node scripts/benchmark-orchestrator.ts --set extra --source <ref|worktree> --out <file>   # the additional workloads
 *   options: --only <workload-id>[,<id>...]  --stdout  --set frozen|extra
 *
 * Two sets: `frozen` (default) is the six frozen workloads and three diagnostics of `tests/fixtures/orchestratorWorkloads.ts`
 * against the committed release baseline; `extra` is `tests/fixtures/orchestratorWorkloadsExtra.ts`, added later for
 * overlapping phases, early review beside integration and uneven tasks. It has no committed baseline: run it on both sources.
 *
 * A git ref is read straight from the object database (`git cat-file --batch`) into a scratch folder outside the repo,
 * so the baseline is the untouched commit whatever the working tree holds. `worktree` imports the files as they are.
 *
 * How time works: every turn and every service call (integration, a workflow action, a GitHub call) is a timed event on
 * a virtual clock. When the engine has nothing left to do but wait, the earliest event ends and the clock jumps to it
 * (ties in start order). `Date.now` and `Math.random` are replaced while a workload runs (seeded), so ids, timestamps
 * and results are the same on every run and machine. No model is called and nothing is spent.
 *
 * What is measured is simulated: turn counts per job, wall time, active (any turn running) time, summed agent time
 * (simulated parallel time), idle intervals and why workers waited, reviewer coverage, findings and verification.
 * The `environment` section (host, Node, real milliseconds) is the only part that differs between runs.
 *
 * Nothing is written without an explicit `--out`. A verified completion needs the source's own classifier when it has one
 * (`runOutcome` in `app/utils/runFacts.ts` must say `complete`; its answer is `end.classified`). A source without it, such
 * as the 4fd8f04 release, is classified `unavailable` and judged by the release gates alone (`source.classifier`). A
 * classifier that exists but fails to load or throws stops the benchmark: it never falls back to the release gates.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { cpus, platform, release, arch, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Orchestration } from '../app/types/orchestration.ts'
import type { EngineDeps } from '../app/utils/orchestrationEngine.ts'
import type { IssueThread, TrackerDeps } from '../app/utils/orchestrationTracker.ts'
import {
  buildRun, DURATIONS, replyFor, SERVICE_MS, WORKLOAD_VERSION, WORKLOADS,
  type AcceptanceResult, type BenchApi, type JobKind, type Observed, type TurnContext, type Workload,
} from '../tests/fixtures/orchestratorWorkloads.ts'
import { EXTRA_WORKLOAD_VERSION, EXTRA_WORKLOADS, type ExtraWorkload } from '../tests/fixtures/orchestratorWorkloadsExtra.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE_REF = '4fd8f04'
const SNAPSHOT_DIRS = ['app/utils', 'app/types', 'app/agents']
const T0 = Date.UTC(2026, 0, 1)
const SEED = 0x5eed
const MAX_EVENTS = 20_000

// ---------------------------------------------------------------------------------------------------------
// Arguments

const argv = process.argv.slice(2)
const opt = (name: string) => {
  const i = argv.indexOf('--' + name)
  return i >= 0 ? argv[i + 1] : undefined
}
const source = opt('source') ?? BASELINE_REF
const only = opt('only')?.split(',').filter(Boolean)
const toStdout = argv.includes('--stdout')
const compareTo = opt('compare')
const out = opt('out')
const set = opt('set') ?? 'frozen'
if (set !== 'frozen' && set !== 'extra') throw new Error('--set is frozen or extra.')
const SET = set === 'extra'
  ? { workloads: EXTRA_WORKLOADS as ExtraWorkload[], version: `extra-${EXTRA_WORKLOAD_VERSION}`, file: 'tests/fixtures/orchestratorWorkloadsExtra.ts' }
  : { workloads: WORKLOADS as ExtraWorkload[], version: WORKLOAD_VERSION, file: 'tests/fixtures/orchestratorWorkloads.ts' }
if (out && compareTo && resolve(ROOT, out) === resolve(ROOT, compareTo)) throw new Error('Use a separate output for comparisons.')
if (argv.includes('--help')) {
  console.log('node scripts/benchmark-orchestrator.ts [--source <git-ref>|worktree] [--out <file>] [--compare <file>] [--only <ids>] [--stdout]')
  process.exit(0)
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }).trim()

// ---------------------------------------------------------------------------------------------------------
// The source under test

interface Source {
  label: string
  commit: string
  kind: 'git-ref' | 'worktree'
  /** sha256 over the snapshot's paths and blob ids (git refs), or over the files read (worktree). */
  fingerprint: string
  files: number
  dirty?: number
  root: string
}

function snapshot(ref: string): Source {
  const commit = git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`)
  const listing = git('ls-tree', '-r', commit, '--', ...SNAPSHOT_DIRS).split('\n').filter(Boolean)
    .map(l => { const [meta, path] = l.split('\t'); return { blob: meta!.split(' ')[2]!, path: path! } })
    .filter(f => /\.(ts|json)$/.test(f.path))
  const fingerprint = createHash('sha256').update(listing.map(f => f.path + ' ' + f.blob).join('\n')).digest('hex')
  // Never import a cached copy from a predictable, shared temp path.
  const dir = mkdtempSync(join(tmpdir(), 'mango-orchestrator-bench-'))
  process.once('exit', () => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  // Read every blob in one Git process: `<sha> blob <size>\n<bytes>\n` per object.
  const raw = execFileSync('git', ['cat-file', '--batch'], { cwd: ROOT, input: listing.map(f => f.blob).join('\n') + '\n', maxBuffer: 256 << 20 })
  let at = 0
  for (const f of listing) {
    const nl = raw.indexOf(10, at)
    const [sha, type, size] = raw.subarray(at, nl).toString('utf8').split(' ')
    if (sha !== f.blob || type !== 'blob') throw new Error(`git cat-file: unexpected object for ${f.path}`)
    const body = raw.subarray(nl + 1, nl + 1 + Number(size))
    at = nl + 1 + Number(size) + 1
    const file = join(dir, f.path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, body)
  }
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module', private: true }) + '\n')
  return { label: ref, commit, kind: 'git-ref', fingerprint, files: listing.length, root: dir }
}

function worktree(): Source {
  const commit = git('rev-parse', 'HEAD')
  const files = git('ls-files', '--cached', '--others', '--exclude-standard', '--', ...SNAPSHOT_DIRS).split('\n').filter(f => /\.(ts|json)$/.test(f))
  const h = createHash('sha256')
  for (const f of files.sort()) if (existsSync(join(ROOT, f))) h.update(f + '\0').update(readFileSync(join(ROOT, f)))
  const dirty = git('status', '--porcelain', '--', ...SNAPSHOT_DIRS).split('\n').filter(Boolean).length
  return { label: 'worktree', commit, kind: 'worktree', fingerprint: h.digest('hex'), files: files.length, dirty, root: ROOT }
}

type OrchestrationModule = typeof import('../app/utils/orchestration.ts')
type EngineModule = typeof import('../app/utils/orchestrationEngine.ts')
type MockTeamModule = typeof import('../app/utils/mockTeam.ts')
type MockWorkflowModule = typeof import('../app/utils/mockWorkflow.ts')
type RunWorkflowModule = typeof import('../app/utils/runWorkflow.ts')
/** What `runOutcome` answers, or `unavailable` for a source without `runFacts.ts`. */
type Classified = string
type Classify = (o: Orchestration) => Classified
const UNAVAILABLE = 'unavailable'
const RUN_FACTS = 'app/utils/runFacts.ts'

interface Loaded {
  orchestration: OrchestrationModule
  engine: EngineModule
  mockTeam: MockTeamModule
  mockWorkflow: MockWorkflowModule
  runWorkflow: RunWorkflowModule
  runDecisions: typeof import('../app/utils/runDecisions.ts')
  /** The source's own outcome classifier, absent only when the source has no `runFacts.ts`. */
  classify?: Classify
}

async function load(root: string): Promise<Loaded> {
  const url = (p: string) => pathToFileURL(join(root, p)).href
  return {
    orchestration: await import(url('app/utils/orchestration.ts')),
    engine: await import(url('app/utils/orchestrationEngine.ts')),
    mockTeam: await import(url('app/utils/mockTeam.ts')),
    mockWorkflow: await import(url('app/utils/mockWorkflow.ts')),
    runWorkflow: await import(url('app/utils/runWorkflow.ts')),
    runDecisions: await import(url('app/utils/runDecisions.ts')),
    classify: await loadClassifier(root),
  }
}

/** Absent file: the release gates apply. Present but broken: an error, never a silent fallback. */
async function loadClassifier(root: string): Promise<Classify | undefined> {
  const file = join(root, RUN_FACTS)
  if (!existsSync(file)) return undefined
  let runFacts: { runOutcome?: unknown }
  try { runFacts = await import(pathToFileURL(file).href) } catch (e) {
    throw new Error(`${RUN_FACTS} exists in the source but failed to load: ${e instanceof Error ? e.message : String(e)}`)
  }
  const runOutcome = runFacts.runOutcome
  if (typeof runOutcome !== 'function') throw new Error(`${RUN_FACTS} exists in the source but has no runOutcome function.`)
  return o => {
    const result: unknown = runOutcome(o)
    if (typeof result !== 'string' || !result || result === UNAVAILABLE) throw new Error(`runOutcome returned ${JSON.stringify(result)}, not an outcome.`)
    return result
  }
}

// ---------------------------------------------------------------------------------------------------------
// The virtual clock

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Pending { at: number; seq: number; resolve: () => void }

class Clock {
  now = T0
  activity = 0
  events = 0
  private seq = 0
  private queue: Pending[] = []
  /** Resolves after `ms` of simulated time. */
  wait(ms: number): Promise<void> {
    this.activity++
    return new Promise(resolve => this.queue.push({ at: this.now + ms, seq: this.seq++, resolve }))
  }
  touch() { this.activity++ }
  get pending() { return this.queue.length }
  /** Ends the earliest event: the clock jumps to it. */
  advance() {
    this.queue.sort((a, b) => a.at - b.at || a.seq - b.seq)
    const next = this.queue.shift()!
    this.now = Math.max(this.now, next.at)
    this.events++
    next.resolve()
  }
}

const macrotask = () => new Promise<void>(r => setImmediate(r))

/** Waits until the engine has stopped reacting: no new turn, wait or save over several macrotasks. */
async function quiesce(clock: Clock) {
  for (;;) {
    const before = clock.activity
    for (let i = 0; i < 4; i++) await macrotask()
    if (before === clock.activity) return
  }
}

// ---------------------------------------------------------------------------------------------------------
// One workload

interface TurnRecord { persona: string; role: string; job: JobKind; phaseIndex: number; task?: string; start: number; end: number }
interface ServiceRecord { kind: 'integrate' | 'workflow' | 'tracker'; what: string; start: number; end: number }

function fakeGithub(clock: Clock, services: ServiceRecord[]) {
  const issues = new Map<number, IssueThread>()
  let next = 1
  const timed = async <T>(what: string, f: () => T): Promise<T> => {
    const start = clock.now
    await clock.wait(SERVICE_MS.tracker)
    services.push({ kind: 'tracker', what, start, end: clock.now })
    return f()
  }
  const deps: TrackerDeps = {
    create: (title, body) => timed('create', () => {
      const number = next++
      const url = `https://github.com/bench/app/issues/${number}`
      issues.set(number, { number, url, title, body, state: 'open', comments: [] })
      return { number, url }
    }),
    comment: (n, body) => timed('comment', () => { issues.get(n)!.comments.push({ author: 'bench', association: 'OWNER', body, createdAt: '' }) }),
    close: n => timed('close', () => { issues.get(n)!.state = 'closed' }),
    edit: (n, body) => timed('edit', () => { issues.get(n)!.body = body }),
    read: n => timed('read', () => structuredClone(issues.get(n)!)),
  }
  return { issues, deps }
}

const JOBS: JobKind[] = ['plan', 'assign', 'work', 'build', 'review', 'fix', 'check', 'wrap', 'steer', 'team', 'repair', 'earlyReview', 'other']

async function runWorkload(w: ExtraWorkload, src: Loaded) {
  const clock = new Clock()
  const realNow = Date.now
  const realRandom = Math.random
  Date.now = () => clock.now
  Math.random = mulberry32(SEED)
  const hostStart = performance.now()
  try {
    const api: BenchApi = {
      newOrchestration: src.orchestration.newOrchestration,
      newPersona: src.orchestration.newPersona,
      setWorkerGroups: src.runWorkflow.setWorkerGroups,
      startRun: src.orchestration.startRun,
    }
    const o = buildRun(w, api, clock.now)
    const turns: TurnRecord[] = []
    const services: ServiceRecord[] = []
    const reviewTurns = new Map<string, number>()
    const workflowActions: Record<string, number> = {}
    let saves = 0, checkpoints = 0
    const repo = w.github ? src.mockWorkflow.mockRepository() : null
    const gh = w.github ? fakeGithub(clock, services) : null

    const runTurn: EngineDeps['runTurn'] = async (personaId, prompt, opts) => {
      clock.touch()
      const persona = o.personas.find(p => p.id === personaId)!
      const job = src.mockTeam.mockJobOf(prompt) ?? 'other'
      let phaseIndex = opts?.phase ? o.phases.findIndex(p => p.id === opts.phase!.id) : -1
      if (phaseIndex < 0 && !['plan', 'check', 'wrap', 'steer', 'team'].includes(job)) phaseIndex = o.phases.findIndex(p => p.status !== 'done')
      const phase = o.phases[phaseIndex]
      const rkey = `${personaId}:${phase?.id ?? ''}`
      const reviewRound = job === 'review' ? reviewTurns.get(rkey) ?? 0 : 0
      if (job === 'review') reviewTurns.set(rkey, reviewRound + 1)
      const ctx: TurnContext = {
        job, persona, prompt, phaseIndex, phaseTitle: phase?.title ?? '',
        ...(opts?.task?.key ? { taskKey: opts.task.key } : {}), ...(opts?.task ? { taskTitle: opts.task.title } : {}),
        reviewRound, checks: o.checks, readOnly: !!opts?.readOnly,
      }
      const text = w.reply?.(ctx) ?? replyFor(w, ctx) ?? src.mockTeam.mockTeamReply(prompt) ?? 'ok'
      const start = clock.now
      await clock.wait(w.duration(ctx))
      // The diffs a workspace driver records (extra workloads only): the phase after the lead's build or fix, an
      // isolated task after its turn.
      const task = opts?.task && phase?.tasks?.find(t => t.id === opts.task!.id)
      if (w.changes && phase && persona.role === 'lead' && (job === 'build' || job === 'fix')) {
        const changes = w.changes(ctx, phase)
        if (changes) phase.changes = changes
      } else if (w.changes && phase && task?.isolated && job === 'work') {
        const changes = w.changes(ctx, phase, task)
        if (changes) task.changes = changes
      }
      turns.push({ persona: personaId, role: persona.role, job, phaseIndex, ...(opts?.task?.key ? { task: opts.task.key } : {}), start, end: clock.now })
      if (repo && (job === 'build' || job === 'fix' && !text.includes('mango-fixes')) && o.settings.commit) repo.commit()
      // Simulated completed tool events, independent of the persona's prose.
      const checks = job === 'build' || job === 'fix'
        ? [{ command: 'pnpm test', exit: 0, criterion: '', summary: 'Simulated test suite exited 0' }] : undefined
      return { status: 'done' as const, text, checks }
    }

    const deps: EngineDeps = {
      runTurn,
      save: () => { saves++; clock.touch() },
      checkpoint: async () => { checkpoints++; clock.touch() },
      integrate: async (_phase, task) => {
        const start = clock.now
        await clock.wait(SERVICE_MS.integrate)
        services.push({ kind: 'integrate', what: task.key ?? task.id, start, end: clock.now })
      },
      control: src.engine.createControl(),
      now: () => clock.now,
      tracker: gh?.deps,
      workflow: repo ? async (r, action) => {
        const start = clock.now
        workflowActions[action.kind] = (workflowActions[action.kind] ?? 0) + 1
        await clock.wait(SERVICE_MS.workflow)
        services.push({ kind: 'workflow', what: action.kind, start, end: clock.now })
        return repo.run(r ?? null, action)
      } : undefined,
    }

    let ended: Awaited<ReturnType<EngineModule['drive']>> | undefined
    let crashed: string | undefined
    // Plan first: the person approves the plan at once and the run resumes, as the store does after an answer.
    const driveAll = async () => {
      for (let n = 0; ; n++) {
        const end = await src.engine.drive(o, deps)
        const plan = o.decisions?.find(d => d.kind === 'plan' && d.status === 'pending')
        if (!w.approvePlan || n >= 3 || end.kind !== 'paused' || !plan) return end
        if (!src.runDecisions.answerDecision(o, plan.id, plan.revision, '', 'approve')) return end
        if (o.status === 'paused') src.orchestration.resume(o, clock.now)
      }
    }
    const driving = driveAll().then(e => { ended = e }, e => { crashed = e instanceof Error ? e.message : String(e) })
    while (!ended && !crashed) {
      await quiesce(clock)
      if (ended || crashed) break
      if (!clock.pending) { crashed = 'The engine waits on nothing the benchmark can end (deadlock).'; break }
      if (clock.events >= MAX_EVENTS) { crashed = `More than ${MAX_EVENTS} simulated events.`; break }
      clock.advance()
    }
    if (!crashed) await driving
    const end = ended ?? { kind: 'crashed' as const }
    const observed: Observed = { end: { kind: end.kind, ...('by' in end ? { by: end.by } : {}) }, turns, workflowActions }
    let classified: Classified = UNAVAILABLE
    if (src.classify) {
      try { classified = src.classify(o) } catch (e) {
        throw new Error(`${w.id}: runOutcome failed: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    const result = analyse(w, o, turns, services, observed, clock.now, { saves, checkpoints, crashed, gh: gh?.issues, classified })
    return { result, hostMs: Math.round(performance.now() - hostStart) }
  } finally {
    Date.now = realNow
    Math.random = realRandom
  }
}

// ---------------------------------------------------------------------------------------------------------
// What a run shows

const rel = (t: number) => t - T0

function union(intervals: Array<[number, number]>): Array<[number, number]> {
  const sorted = intervals.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  const out: Array<[number, number]> = []
  for (const [a, b] of sorted) {
    const last = out.at(-1)
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}
const length = (xs: Array<[number, number]>) => xs.reduce((n, [a, b]) => n + b - a, 0)

function analyse(w: ExtraWorkload, o: Orchestration, turns: TurnRecord[], services: ServiceRecord[], seen: Observed, endAt: number,
  extra: { saves: number; checkpoints: number; crashed?: string; gh?: Map<number, { state: string }>; classified: Classified }) {
  const wallMs = endAt - T0
  const agentMs = turns.reduce((n, t) => n + t.end - t.start, 0)
  const busy = union(turns.map(t => [t.start, t.end]))
  const activeMs = length(busy)
  const serviceMs = length(union(services.map(s => [s.start, s.end])))

  // Gaps with no turn running, and what Mango did meanwhile.
  const idle: Array<{ from: number; to: number; ms: number; during: string[] }> = []
  let cursor = T0
  for (const [a, b] of [...busy, [endAt, endAt] as [number, number]]) {
    if (a > cursor) {
      const during = [...new Set(services.filter(s => s.start < a && s.end > cursor).map(s => `${s.kind}:${s.what}`))]
      idle.push({ from: rel(cursor), to: rel(a), ms: a - cursor, during: during.length ? during : ['engine'] })
    }
    cursor = Math.max(cursor, b)
  }

  // Sweep: concurrency, and for each worker what was running while it had no turn.
  const points = [...new Set([T0, endAt, ...turns.flatMap(t => [t.start, t.end]), ...services.flatMap(s => [s.start, s.end])])].sort((a, b) => a - b)
  const workers = o.personas.filter(p => p.role === 'worker').map(p => p.id)
  const workerIdle: Record<string, Record<string, number>> = Object.fromEntries(workers.map(id => [id, { leadTurn: 0, reviewTurn: 0, otherWorkers: 0, service: 0, nothing: 0 }]))
  let peak = 0
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!, b = points[i + 1]!
    const running = turns.filter(t => t.start <= a && t.end >= b && t.end > t.start)
    peak = Math.max(peak, running.length)
    for (const id of workers) {
      if (running.some(t => t.persona === id)) continue
      const why = running.some(t => t.role === 'lead') ? 'leadTurn'
        : running.some(t => t.role === 'reviewer') ? 'reviewTurn'
          : running.length ? 'otherWorkers'
            : services.some(s => s.start <= a && s.end >= b) ? 'service' : 'nothing'
      workerIdle[id]![why]! += b - a
    }
  }

  const byJob = Object.fromEntries(JOBS.map(j => [j, turns.filter(t => t.job === j).length]).filter(([, n]) => n))
  const byRole = Object.fromEntries(['lead', 'worker', 'reviewer'].map(r => [r, turns.filter(t => t.role === r).length]))
  const personas = Object.fromEntries(o.personas.map(p => {
    const mine = turns.filter(t => t.persona === p.id)
    const ms = mine.reduce((n, t) => n + t.end - t.start, 0)
    return [p.id, { role: p.role, turns: mine.length, busyMs: ms, idleMs: wallMs - ms }]
  }))
  const firstOf = (jobs: JobKind[]) => {
    const t = turns.filter(t => jobs.includes(t.job)).sort((a, b) => a.start - b.start)[0]
    return t ? rel(t.start) : null
  }
  const planEnd = turns.filter(t => t.job === 'plan').map(t => t.end).sort((a, b) => b - a)[0]

  const reviewers = o.personas.filter(p => p.role === 'reviewer')
  const coverage = {
    reviewers: Object.fromEntries(reviewers.map(r => [r.id, {
      name: r.name, strictness: r.strictness ?? null,
      reviewTurns: turns.filter(t => t.persona === r.id && t.job === 'review').length,
      phasesReviewed: o.phases.filter(p => p.rounds.some(x => x.reviews.some(v => v.persona === r.id))).length,
    }])),
    phases: o.phases.map(p => ({
      title: p.title,
      rounds: p.rounds.map(r => ({ reviews: r.reviews.map(v => ({ persona: v.persona, verdict: v.verdict, findings: v.findings.length })), fixed: r.fixed !== undefined, delegated: !!r.delegated })),
    })),
  }
  const findings = o.phases.flatMap(p => p.rounds.flatMap(r => r.reviews.flatMap(v => v.findings)))
  const findingCounts: Record<string, Record<string, number>> = {}
  for (const f of findings) {
    findingCounts[f.severity] ??= {}
    findingCounts[f.severity]![f.status] = (findingCounts[f.severity]![f.status] ?? 0) + 1
  }
  const evidence = o.phases.flatMap(p => p.evidence ?? [])
  const expected = w.verifications
  const verifications = {
    completionChecks: o.checks,
    lastCheck: o.lastCheck ?? null,
    evidence: { agent: evidence.filter(e => e.source === 'agent').length, tool: evidence.filter(e => e.source === 'tool').length, stale: evidence.filter(e => e.stale).length },
    workflowActions: Object.fromEntries(Object.entries(seen.workflowActions).sort()),
    issues: extra.gh ? { total: extra.gh.size, closed: [...extra.gh.values()].filter(i => i.state === 'closed').length } : null,
    frozen: [
      ...w.reviewers.map(r => ({ id: 'review-turns:' + r.id, expected: expected.reviewTurns[r.id]!,
        observed: coverage.reviewers[r.id]?.reviewTurns ?? 0 })),
      { id: 'phases-with-current-simulated-tests', expected: w.phases.length,
        observed: o.phases.filter(p => p.evidence?.some(e => e.source === 'tool' && !e.stale &&
          e.revision === (p.revision ?? 0) && e.command === 'pnpm test' && e.exit === 0)).length },
      { id: 'scheduled-tasks-finished', expected: w.phases.flatMap(p => p.tasks ?? []).length,
        observed: w.phases.reduce((count, phase, i) => count + (phase.tasks ?? []).filter(t =>
          o.phases[i]?.tasks?.some(a => a.key === t.key && a.status === 'done' && (!a.isolated || a.integration === 'integrated'))).length, 0) },
      { id: 'phases-reviewed-by-all', expected: expected.reviewedPhases, observed: reviewers.length ? o.phases.filter(p => reviewers.every(r => p.rounds.some(x => x.reviews.some(v => v.persona === r.id)))).length : 0 },
      { id: 'completion-checks', expected: expected.completionChecks, observed: o.checks },
    ].map(v => ({ ...v, pass: v.observed >= v.expected })),
  }
  const acceptance: AcceptanceResult[] = w.acceptance.map(a => {
    try { return { id: a.id, description: a.description, ...a.check(o, seen) } } catch (e) { return { id: a.id, description: a.description, pass: false, detail: `check threw: ${String(e)}` } }
  })
  const done = seen.end.kind === 'done' && o.status === 'done'
  // With a classifier only its `complete` counts. Without one (the release), the release gates below are all there is.
  const classifiedComplete = extra.classified === UNAVAILABLE ? !o.outcome || o.outcome.kind === 'complete' : extra.classified === 'complete'
  const verified = !w.diagnostic && done && classifiedComplete && !turns.some(t => t.job === 'other') &&
    acceptance.every(a => a.pass) && verifications.frozen.every(v => v.pass)

  return {
    end: { drive: seen.end.kind, ...(seen.end.by ? { by: seen.end.by } : {}), status: o.status, outcome: o.outcome?.kind ?? null,
      note: o.note ?? null, noteCode: o.noteCode?.code ?? null, classified: extra.classified, ...(extra.crashed ? { crashed: extra.crashed } : {}) },
    timing: {
      wallMs,
      /** Wall time to the end, counted only when the run ended done, classified complete (where the source can) and passed every check. */
      verifiedCompletionMs: verified ? wallMs : null,
      activeMs,
      agentMs,
      serviceMs,
      parallelism: wallMs ? Math.round((agentMs / wallMs) * 1000) / 1000 : 0,
      peakConcurrency: peak,
      planDoneMs: planEnd ? rel(planEnd) : null,
      firstImplementationMs: firstOf(['work', 'build']),
      firstReviewMs: firstOf(['review']),
      idleIntervals: idle,
      workerIdleMs: workerIdle,
    },
    turns: { total: turns.length, byJob, byRole, repairs: turns.filter(t => t.job === 'repair').length, personas },
    timeline: turns.map(t => ({ persona: t.persona, job: t.job, phase: t.phaseIndex, ...(t.task ? { task: t.task } : {}), start: rel(t.start), end: rel(t.end) })),
    services: services.map(s => ({ kind: s.kind, what: s.what, start: rel(s.start), end: rel(s.end) })),
    phases: o.phases.map(p => ({
      title: p.title, status: p.status, added: !!p.added, tasks: p.tasks?.length ?? 0,
      startedAt: p.startedAt !== undefined ? rel(p.startedAt) : null, endedAt: p.endedAt !== undefined ? rel(p.endedAt) : null,
      rounds: p.rounds.length,
    })),
    reviewerCoverage: coverage,
    findings: findingCounts,
    verifications,
    record: { events: o.events.length, bytes: Buffer.byteLength(JSON.stringify(o)), saves: extra.saves, checkpoints: extra.checkpoints },
    acceptance,
    verified,
  }
}

// ---------------------------------------------------------------------------------------------------------
// Main

const src = source === 'worktree' ? worktree() : snapshot(source)
const modules = await load(src.root)
const selected = only ? SET.workloads.filter(w => only.includes(w.id)) : SET.workloads
if (only && selected.length !== only.length) throw new Error(`Unknown workload in --only: ${only.filter(id => !SET.workloads.some(w => w.id === id)).join(', ')}`)

const workloads = []
const hostTimings: Record<string, number> = {}
for (const w of selected) {
  const { result, hostMs } = await runWorkload(w, modules)
  hostTimings[w.id] = hostMs
  workloads.push({
    id: w.id, description: w.description, diagnostic: w.diagnostic,
    frozen: {
      lead: w.lead.agent, workers: w.workers, reviewers: w.reviewers, settings: w.settings, github: !!w.github,
      phases: w.phases.map(p => ({ title: p.title, ...(p.independent ? { independent: true } : {}), tasks: p.tasks?.map(t => ({ key: t.key, dependsOn: t.dependsOn ?? [], writes: t.writes, ms: t.ms ?? DURATIONS.work })) ?? [] })),
      acceptance: w.acceptance.map(a => a.id), verifications: w.verifications, ...(w.approvePlan ? { approvePlan: true } : {}),
    },
    result,
  })
}

const perf = workloads.filter(w => !w.diagnostic)
const report = {
  schema: 'mango.orchestrator-benchmark/1',
  kind: 'simulated',
  workloadVersion: SET.version,
  source: {
    label: src.label, kind: src.kind, commit: src.commit, fingerprint: src.fingerprint, files: src.files, ...(src.dirty !== undefined ? { dirtyFiles: src.dirty } : {}),
    /** Which gate decided `verified`: the source's runOutcome, or the release gates for a source without runFacts.ts. */
    classifier: modules.classify ? 'runOutcome' : UNAVAILABLE,
  },
  harness: {
    script: 'scripts/benchmark-orchestrator.ts',
    workloads: SET.file,
    workloadHash: createHash('sha256').update(readFileSync(join(ROOT, SET.file), 'utf8').replaceAll('\r\n', '\n')).digest('hex'),
    clock: 'virtual: turns and service calls are timed events; Date.now and Math.random replaced while a workload runs',
    seed: SEED,
    durationsMs: DURATIONS,
    serviceMs: SERVICE_MS,
    slowReviewer: 'r-tests reviews take 240000 ms',
    note: 'Simulated timing and checks. Each build and fix returns a scripted pnpm test exit 0 within its turn duration. Git only reads the source. No model or network calls.',
  },
  environment: {
    node: process.version, platform: platform(), release: release(), arch: arch(),
    cpu: cpus()[0]?.model.trim() ?? 'unknown', cpus: cpus().length,
    hostMs: hostTimings,
  },
  summary: {
    workloads: workloads.length,
    performance: perf.map(w => ({ id: w.id, wallMs: w.result.timing.wallMs, verifiedCompletionMs: w.result.timing.verifiedCompletionMs, turns: w.result.turns.total, agentMs: w.result.timing.agentMs, parallelism: w.result.timing.parallelism, accepted: w.result.acceptance.filter(a => a.pass).length + '/' + w.result.acceptance.length })),
    totalWallMs: perf.reduce((n, w) => n + w.result.timing.wallMs, 0),
    totalTurns: perf.reduce((n, w) => n + w.result.turns.total, 0),
    diagnostics: workloads.filter(w => w.diagnostic).map(w => ({ id: w.id, end: w.result.end.status, reproduced: w.result.acceptance.filter(a => !a.pass).map(a => `${a.id}: ${a.detail}`) })),
  },
  workloads,
}

const json = JSON.stringify(report, null, 2) + '\n'
if (toStdout) process.stdout.write(json)
if (out) {
  const file = resolve(ROOT, out)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, json)
  console.error(`wrote ${out}`)
} else if (!toStdout) console.error('nothing written: pass --out <file> to save the report')

if (!toStdout) {
  for (const w of workloads) {
    const t = w.result.timing
    console.error(`${w.id.padEnd(26)} ${w.result.end.status.padEnd(8)} ${w.result.end.classified.padEnd(11)} wall ${(t.wallMs / 60000).toFixed(1).padStart(6)} min  turns ${String(w.result.turns.total).padStart(3)}  parallelism ${t.parallelism.toFixed(2)}  accepted ${w.result.acceptance.filter(a => a.pass).length}/${w.result.acceptance.length}  ${w.diagnostic ? 'diagnostic' : w.result.verified ? 'verified' : 'UNVERIFIED'}`)
  }
}

if (compareTo) {
  const before = JSON.parse(readFileSync(resolve(ROOT, compareTo), 'utf8')) as typeof report
  if (before.workloadVersion !== report.workloadVersion) throw new Error(`Workload version ${before.workloadVersion} vs ${report.workloadVersion}: not comparable.`)
  if (before.schema !== report.schema || !isDeepStrictEqual(before.harness, report.harness)) throw new Error('Different workloads or simulation settings.')
  // Reports from before the classifier existed have no `classified`: compare everything else, and show the classifier apart.
  const beforeClassifier = (before.source as { classifier?: string }).classifier ?? 'absent (release gates)'
  console.error(`\ncompared with ${compareTo} (${before.source.label}); classifier ${beforeClassifier} -> ${report.source.classifier}`)
  let identical = true
  for (const w of workloads) {
    const b = before.workloads.find(x => x.id === w.id)
    if (!b || !isDeepStrictEqual(b.frozen, w.frozen)) throw new Error(`${w.id}: missing or different baseline workload`)
    const bEnd = b.result.end as Partial<typeof w.result.end>
    const comparable = 'classified' in bEnd ? w.result : { ...w.result, end: withoutClassified(w.result.end) }
    const same = JSON.stringify(b.result) === JSON.stringify(comparable)
    identical &&= same
    const pct = (a: number, z: number) => a ? `${(((z - a) / a) * 100).toFixed(1)}%` : 'n/a'
    const from = b.result.timing.verifiedCompletionMs, to = w.result.timing.verifiedCompletionMs
    const delta = !w.diagnostic && from !== null && to !== null ? pct(from, to) : 'n/a'
    console.error(`${w.id.padEnd(26)} verified time ${delta.padStart(7)}  turns ${b.result.turns.total} -> ${w.result.turns.total}  accepted ${b.result.acceptance.filter(a => a.pass).length} -> ${w.result.acceptance.filter(a => a.pass).length}  classified ${bEnd.classified ?? 'absent'} -> ${w.result.end.classified}${same ? '  (identical)' : ''}`)
  }
  console.error(identical ? 'results identical' : 'results differ')
}

function withoutClassified<T extends { classified: Classified }>(end: T): Omit<T, 'classified'> {
  const { classified: _, ...rest } = end
  return rest
}
if (perf.some(w => !w.result.verified) || workloads.some(w => w.result.end.crashed)) process.exitCode = 1
