/**
 * The two drivers of a run, side by side, for `runParity.test.ts` and `runRecoveryMatrix.test.ts` (not a test file itself):
 * the local one (`drive` with the deps the store gives it, as far as plain Node allows: the workspace session, the
 * tracker, the workflow, checks read from the turn's tool rows) and the environment's (`startCoordinator` with fake CLIs).
 * Both get the same record, the same scripted team, the same simulated repository and GitHub, and the same workspace.
 *
 * A crash is the process gone: everything it held in memory is dropped, nothing it had started goes on (each driver
 * process has a generation; once it is dead, every call it makes into the world never answers), and what it saved is
 * what the next process reads.
 */
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentAdapter } from '../app/agents/types.ts'
import type { Message } from '../app/types/chat.ts'
import type { Orchestration } from '../app/types/orchestration.ts'
import { normalizeOrchestration } from '../app/utils/orchestration.ts'
import { createControl, drive, type Control, type EngineDeps, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import type { Workflow, WorkflowAction } from '../app/utils/orchestrationWorkflow.ts'
import { mockRepository } from '../app/utils/mockWorkflow.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { observedChecks } from '../app/utils/runInbox.ts'
import { observedResults } from '../app/utils/runEvidence.ts'
import { previewWorkspace, workspaceSession, type WorkspaceDriver, type WorkspaceRequest } from '../app/utils/workerWorktrees.ts'
import { ENVIRONMENT, startCoordinator } from '../app/coordinator/coordinator.ts'
import { SharedFolders, diskStore } from '../app/coordinator/shared.ts'
import { ghTracker, type GhExec } from '../app/coordinator/tracker.ts'

export const DIR = '/home/agent/work/shop'
export const PATH = `env://@${DIR}`
export const REPO = 'you/shop'

/** What a scripted team member answers: `null` for the preview team's own answer. `n` counts the job's turns so far (1 first). */
export type Script = (job: string, prompt: string, n: number) => string | null

const never = new Promise<never>(() => {})

/**
 * The world outside a driver: GitHub (issues through `gh`, delivery through the simulated repository), the workspace, and
 * a log of what each did. It outlives any one driver process.
 */
export function world(opts: { integrateFails?: (task: string) => boolean } = {}) {
  const repo = mockRepository()
  /** Every workflow command performed, and every workspace operation. */
  const actions: WorkflowAction['kind'][] = []
  const ops: string[] = []
  /** Issues created (titles). */
  const issues: string[] = []
  /** Each task's change applied to the lead folder; asked again for the same result, it is acknowledged (as the protocol does). */
  const applied = new Map<string, number>()
  let n = 0
  const gh: GhExec = async (args, input) => {
    if (args[1] === 'graphql') {
      const number = Number(args.find(a => a.startsWith('number='))?.slice(7))
      return JSON.stringify({ data: { repository: { issue: { number, url: `https://github.com/${REPO}/issues/` + number, title: 'Phase', body: '', state: 'OPEN' } } } })
    }
    const method = args[args.indexOf('--method') + 1]
    if (method !== 'POST' || !/\/issues$/.test(args[1] ?? '')) return ''
    issues.push(String(JSON.parse(input ?? '{}').title))
    return JSON.stringify({ number: ++n, html_url: `https://github.com/${REPO}/issues/` + n })
  }
  /** Run inside a command or operation, before its authorization (where a real driver waits on a save or a queue). */
  const hooks = {
    action: undefined as undefined | ((action: WorkflowAction) => void | Hit),
    op: undefined as undefined | ((request: WorkspaceRequest) => void | Hit),
    /** After a call a hook ended with 'crash-after' was performed, right before the process dies. */
    performed: undefined as undefined | (() => void),
  }
  const workflow: Workflow = async (r, action, authorize) => {
    authorize?.()
    actions.push(action.kind)
    return repo.run(r ?? null, action)
  }
  const workspace: WorkspaceDriver = async (request, authorize) => {
    authorize?.()
    ops.push(request.op + (request.task ? ':' + request.task : ''))
    if (request.op === 'integrate' && request.task && opts.integrateFails?.(request.task)) throw new Error('Worker changes overlap. Inspect both diffs and resolve the conflict.')
    if (request.op === 'integrate' && request.task && !applied.has(request.task)) applied.set(request.task, 1)
    return previewWorkspace(DIR, request)
  }
  return { repo, actions, ops, issues, applied, gh, workflow, workspace, hooks, generation: 0 }
}
export type World = ReturnType<typeof world>

/** Where a hook ends the process: right before the call acts, or right after it acted (before anyone hears the answer). */
export type Hit = 'crash' | 'crash-after'

/** One driver process's view of the world: once `kill()` ran, none of its calls answers again. */
function driverProcess(w: World) {
  const gen = ++w.generation
  const alive = () => w.generation === gen
  let crash!: () => void
  const died = new Promise<'crashed'>(r => { crash = () => r('crashed') })
  const kill = () => { if (alive()) w.generation++; crash() }
  /** After its files were taken: the dead process's calls fail, so it can end out of sight without touching the world. */
  let buried = false
  let bury!: () => void
  const grave = new Promise<never>((_, reject) => { bury = () => { buried = true; reject(new Error('The process is gone.')) } })
  grave.catch(() => {})
  const never = grave
  /** `hook` may say 'crash' right before the call: the process dies before it acts, after any save it made. */
  const gh: GhExec = (args, input) => alive() ? w.gh(args, input) : never
  const workflow: Workflow = async (r, action, authorize) => {
    if (!alive()) return never
    const hit = w.hooks.action?.(action)
    if (hit === 'crash') { kill(); return never }
    const out = await w.workflow(r, action, authorize)
    if (hit === 'crash-after') { w.hooks.performed?.(); kill() }
    return alive() ? out : never
  }
  const workspace: WorkspaceDriver = async (request, authorize) => {
    if (!alive()) return never
    const hit = w.hooks.op?.(request)
    if (hit === 'crash') { kill(); return never }
    const out = await w.workspace(request, authorize)
    if (hit === 'crash-after') { w.hooks.performed?.(); kill() }
    return alive() ? out : never
  }
  return { alive, kill, died, gh, workflow, workspace, bury, buried: () => buried }
}

/**
 * A wait's pause in no time, for a wait that has to end by what it reads: with a limit no slow machine reaches, its clock
 * never decides. Longer than `controlPollMs`, so a Pause or Stop written meanwhile is read first.
 */
export const soon = () => new Promise<void>(r => setTimeout(r, 50))
export const NO_HURRY_MS = 10 * 60_000

/** One turn as both drivers see it: the job, its phase line, and the agent's text. A build or a fix runs `pnpm test` once. */
export interface Turn { job: string; phase: string; text: string; tool: boolean }
function answer(w: World, script: Script | undefined, counts: Map<string, number>, prompt: string, commit: boolean): Turn {
  const job = mockJobOf(prompt) ?? 'unknown'
  const n = (counts.get(job) ?? 0) + 1
  counts.set(job, n)
  if (commit && (job === 'build' || job === 'fix' && !mockTeamReply(prompt)?.includes('mango-fixes'))) w.repo.commit()
  const text = script?.(job, prompt, n) ?? mockTeamReply(prompt) ?? 'ok'
  return { job, phase: /^Phase \d+ of \d+: .+$/m.exec(prompt)?.[0] ?? '', text, tool: job === 'build' || job === 'fix' }
}

export interface Run {
  /** `done`, `paused`, `stopped`, `failed`, or `crashed`. */
  end: string
  o: Orchestration
  turns: Turn[]
}
/** What `during` may do at a turn, after its prompt and before its reply: nothing, or crash the process. */
export type During = (turn: Turn, control: Control) => void | 'crash'

/**
 * The local driver: `drive` with the deps `stores/orchestrator.ts` gives it. `disk` receives each save and checkpoint
 * (the saved record, as JSON); after a crash, reload it with `reload`.
 */
export async function runLocal(o: Orchestration, w: World, opts: {
  script?: Script; commit?: boolean; sleep?: EngineDeps['sleep']; control?: Control; owns?: () => boolean; disk?: { saved?: string }; during?: During
} = {}): Promise<Run> {
  const p = driverProcess(w)
  const control = opts.control ?? createControl()
  const turns: Turn[] = []
  const counts = new Map<string, number>()
  const save = () => { if (p.alive() && opts.disk) opts.disk.saved = JSON.stringify(o) }
  const session = workspaceSession(o, p.workspace, async () => save(), () => control.stopping || control.pausing || !!opts.owns && !opts.owns())
  const deps: EngineDeps = {
    control, save, checkpoint: async () => save(), owns: opts.owns, sleep: opts.sleep,
    tracker: ghTracker(REPO, p.gh), workflow: p.workflow,
    integrate: (phase, task, observe) => session.integrate(phase, task, observe),
    async runTurn(_persona, prompt, topts) {
      await session.before(topts?.phase, topts?.task)
      if (!p.alive()) return never
      const turn = answer(w, opts.script, counts, prompt, !!opts.commit)
      turns.push(turn)
      if (opts.during?.(turn, control) === 'crash') { p.kill(); return never }
      await new Promise(r => setTimeout(r, 0))
      if (!p.alive()) return never
      const result: TurnResult = { status: 'done', text: turn.text }
      if (o.format && turn.tool) {
        // As the store reads them: the turn's tool rows, after the turn's last mutation.
        const messages = [{ id: 'm', role: 'agent', createdAt: 0, parts: [
          { type: 'tool', id: 'call_test', tool: 'bash', target: 'pnpm test', status: 'ok', exitCode: 0, final: true, durationMs: 1000 },
        ] }] as Message[]
        result.checks = observedChecks(topts?.phase, messages)
      }
      await session.after(topts?.phase, topts?.task)
      if (result.checks) result.checks = observedResults(result.checks, undefined)
      return result
    },
  }
  const end = await Promise.race([drive(o, deps).then(e => e.kind as string), p.died])
  return { end, o, turns }
}

/** What a process that starts after a crash reads: the last saved record, through the same loading as every computer. */
export function reload(disk: { saved?: string }): Orchestration {
  assert.ok(disk.saved, 'something was saved')
  return normalizeOrchestration(JSON.parse(disk.saved!))!
}

/** A scratch parent for the environment's HOME (and copies of it), removed by `t.after`. */
export function home(t: { after(f: () => void): void }) {
  const parent = mkdtempSync(join(tmpdir(), 'mango-drivers-'))
  t.after(() => rmSync(parent, { recursive: true, force: true, maxRetries: 3 }))
  const h = join(parent, 'h0')
  mkdirSync(h)
  return h
}
/** A desktop hands the run to its environment (Start, or Resume after a person's answer): over the revision there now. */
export function handOver(h: string, o: Orchestration) {
  const folders = new SharedFolders(h)
  const base = folders.rev('runs', o.id) ?? 0
  const put = folders.put('runs', o.id, base, Math.max(base + 1, 1000), JSON.stringify({ mango: 'orchestration', v: 1, driver: ENVIRONMENT, run: o }))
  assert.equal(put, 'ok', 'handed over')
}
export function readRun(h: string, id: string): Orchestration {
  return normalizeOrchestration(JSON.parse(readFileSync(join(h, '.local/share/mango/runs', `${id}.json`), 'utf8')).run)!
}
/** What the desktop's Pause and Stop write: the control file. */
export function control(h: string, id: string, word: 'pause' | 'stop') {
  const dir = join(h, '.local/share/mango/coordinator')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, id + '.control'), word)
}
/** What `coordinator_message` leaves for the coordinator, as the store sends it (the payload's kind as its text). */
export function inbox(h: string, id: string, message: { id: string; text?: string; payload?: { kind: string } & Record<string, unknown> }) {
  const dir = join(h, '.local/share/mango/coordinator', id + '.inbox')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, message.id + '.json'), JSON.stringify({ text: message.payload?.kind, ...message }))
}
/** Resolves once the run saved in `h` satisfies `ok` (the coordinator saves as it goes). */
export async function saved(h: string, id: string, ok: (o: Orchestration) => boolean, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 10))) {
    try { const o = readRun(h, id); if (ok(o)) return o } catch { /* being written */ }
  }
  assert.fail('the saved run never got there')
}
let copies = 0

/**
 * The environment's driver on the run handed over in `h`. After a crash, `h` is a copy of the environment's files as the
 * process left them (the dead process is then ended out of sight, on its own copy): start the next one there.
 */
export async function runCoordinator(h: string, id: string, w: World, opts: {
  script?: Script; commit?: boolean; sleep?: EngineDeps['sleep']
  /** 'crash-after-tool': the CLI printed its check's tool rows, then the process died. */
  during?: (turn: Turn) => void | 'crash' | 'crash-after-tool'
  /** While it runs: called every 10 ms with the run as saved (the person answering through the inbox). */
  watch?: (o: Orchestration, h: string) => void
} = {}): Promise<Run & { h: string }> {
  const p = driverProcess(w)
  const turns: Turn[] = []
  const counts = new Map<string, number>()
  const adapter: AgentAdapter = {
    id: 'claude',
    run(r) {
      let ended = false
      const end = (status: 'done' | 'stopped') => {
        if (ended || !p.alive() && !p.buried()) return
        ended = true
        r.emit({ type: 'turn-end', status })
      }
      void (async () => {
        await r.spawn(['-p'], { onLine() {} })
        if (!p.alive()) return
        r.emit({ type: 'session', sessionId: r.sessionId ?? 's-1' })
        const turn = answer(w, opts.script, counts, r.prompt, !!opts.commit)
        turns.push(turn)
        const hit = opts.during?.(turn)
        if (hit === 'crash') { p.kill(); return }
        if (turn.tool) {
          r.emit({ type: 'tool-start', id: 'call_test', tool: 'bash', target: 'pnpm test' })
          r.emit({ type: 'tool-end', id: 'call_test', status: 'ok', exitCode: 0, final: true, durationMs: 1000 })
        }
        if (hit === 'crash-after-tool') {
          // The chat's save of those rows may land; the process is gone before its reply.
          await new Promise(res => setTimeout(res, 20))
          p.kill()
          return
        }
        setTimeout(() => {
          if (ended || !p.alive()) return
          r.emit({ type: 'text', id: 'x', text: turn.text })
          end('done')
        }, 1)
      })()
      return { respondApproval() {}, interrupt() { end('stopped') } }
    },
  }
  const handle = startCoordinator({
    runId: id, dir: DIR, host: '@', store: diskStore(h, id), handoff: { v: 1, providers: {} },
    adapters: { claude: adapter, codex: adapter, opencode: adapter },
    spawnFor: () => async () => ({ async write() {}, async closeStdin() {}, async kill() {} }),
    workspace: p.workspace, gh: p.gh, workflow: p.workflow,
    push: async () => assert.fail('Unexpected HEAD push'),
    log() {}, sleep: opts.sleep, controlPollMs: 20, aliveMs: 60_000, beatMs: 60_000, chatSaveMs: 5,
  })
  const watching = opts.watch && setInterval(() => {
    try { if (p.alive()) opts.watch!(readRun(h, id), h) } catch { /* being written */ }
  }, 10)
  const first = await Promise.race([handle.done, p.died]).finally(() => clearInterval(watching))
  if (first !== 'crashed') return { end: first.end, o: readRun(h, id), turns, h }
  // The files as the process left them; it then ends on the old copy, which nobody reads again.
  const next = join(h, '..', 'h' + ++copies)
  cpSync(h, next, { recursive: true })
  // The dead process's pid is in its claim, as after a real crash: no live process holds it.
  const owner = join(next, '.local/share/mango/coordinator', id + '.owner')
  if (existsSync(owner)) writeFileSync(owner, '2147483646\n')
  p.bury()
  handle.terminate()
  await handle.done
  return { end: 'crashed', o: readRun(next, id), turns, h: next }
}

/** What both drivers must agree on, without ids, times or anything only one of them keeps. */
export function essence(o: Orchestration) {
  const r = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  return {
    status: r.status,
    note: r.note,
    phases: r.phases.map(p => ({
      title: p.title, status: p.status, skipped: !!p.skipped,
      rounds: (p.rounds ?? []).map(x => ({
        reviews: x.reviews.map(v => [v.verdict, v.findings.map(f => [f.severity, f.status, f.title])]),
        fixed: x.fixed !== undefined,
      })),
      criteria: (p.criteria ?? []).map(c => [c.method, c.required, c.result]),
      evidence: (p.evidence ?? []).map(e => [e.source, e.command, e.exit, e.stale ?? false, e.observation?.state, e.observation?.durationMs]),
      tasks: (p.tasks ?? []).map(t => [t.title, t.status, t.integration]),
      delivery: p.delivery && {
        pushed: !!p.delivery.pushed, pull: p.delivery.pull?.number, merged: !!p.delivery.merged,
        ci: p.delivery.ci?.state, ciPassed: p.delivery.ciPassedHead === p.delivery.head && !!p.delivery.head,
      },
    })),
    decisions: (r.decisions ?? []).map(d => [d.kind, d.status]),
    messages: (r.messages ?? []).map(m => [m.text, !!m.answered]),
    checks: r.checks,
    summary: r.summary !== undefined,
  }
}

export { createControl, mockJobOf }
