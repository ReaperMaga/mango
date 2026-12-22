/**
 * An integration answers the phase's changes itself, so the session reads the lead folder's tree once, not twice; what it
 * records is exactly what a snapshot right after would have recorded, and a crash anywhere around it integrates once.
 *
 *   node --test tests/workspaceIntegrate.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspaceOperation } from '../app/coordinator/workspace.ts'
import { workspaceSession, type WorkspaceRequest } from '../app/utils/workerWorktrees.ts'
import type { Orchestration, Phase, PhaseTask } from '../app/types/orchestration.ts'

function scratch(t: { after(f: () => void): void }) {
  const parent = mkdtempSync(join(tmpdir(), 'mango-integrate-'))
  t.after(() => rmSync(parent, { recursive: true, force: true, maxRetries: 3 }))
  const dir = join(parent, 'app')
  mkdirSync(dir)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true })
  git('init', '-q')
  git('config', 'core.autocrlf', 'false')
  writeFileSync(join(dir, 'a'), 'start\n')
  git('add', '--', 'a')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'test: prepare workspace')
  const metadata = () => {
    const common = join(dir, '.git', 'mango-runs')
    const [folder] = readdirSync(common)
    return Object.fromEntries(readdirSync(join(common, folder!)).filter(f => !f.endsWith('.tmp')).map(f => [f, readFileSync(join(common, folder!, f), 'utf8')]))
  }
  return { dir, git, metadata }
}

function run(phase: Phase) {
  return { id: 'run', status: 'running', format: 2, settings: { mode: 'auto', planFirst: false }, phases: [phase], personas: [], messages: [] } as unknown as Orchestration
}

async function integrateOnce(t: { after(f: () => void): void }, crash?: (r: WorkspaceRequest) => boolean) {
  const s = scratch(t)
  const task = { id: 'one', title: 'One', isolated: true, writes: ['b'], status: 'working', dispatch: 'd1' } as unknown as PhaseTask
  const phase = { id: 'phase', title: 'P', goal: 'g', status: 'working', rounds: [], revision: 0, tasks: [task] } as unknown as Phase
  const o = run(phase)
  const ops: string[] = []
  let checkpoints = 0
  const session = workspaceSession(o, async (r, authorize) => {
    ops.push(r.op)
    const answer = workspaceOperation(s.dir, r, authorize)
    if (crash?.(r)) throw new Error('crashed after ' + r.op)
    return answer
  }, async () => { checkpoints++ })
  await session.before(phase, task)
  writeFileSync(join(task.workspace!.path, 'b'), 'worker\n')
  await session.after(phase, task)
  task.status = 'done'
  task.integration = 'integrating'
  return { ...s, o, phase, task, ops, session, checkpoints: () => checkpoints }
}

test('the integration carries the phase changes: no second tree read, and the same record a snapshot would leave', async t => {
  const r = await integrateOnce(t)
  r.ops.length = 0
  await r.session.integrate(r.phase, r.task)
  assert.deepEqual(r.ops, ['integrate'], 'one workspace operation for the integration')
  assert.deepEqual(r.phase.changes!.files, ['b'])
  assert.equal(readFileSync(join(r.dir, 'b'), 'utf8'), 'worker\n')
  // A snapshot now (nothing changed since) answers the same and leaves every metadata file as it is.
  const before = r.metadata()
  const again = workspaceOperation(r.dir, { op: 'snapshot', run: 'run', phase: 'phase' })
  assert.deepEqual(again.changes, r.phase.changes)
  assert.deepEqual(r.metadata(), before)
})

test('a crash after the integration but before its answer was saved integrates exactly once on restart', async t => {
  let crashed = false
  const r = await integrateOnce(t, req => req.op === 'integrate' && !crashed && (crashed = true))
  await assert.rejects(r.session.integrate(r.phase, r.task), /crashed after integrate/)
  // The restart asks again with the same record: the change was applied once and is acknowledged, not applied twice.
  await r.session.integrate(r.phase, r.task)
  assert.equal(readFileSync(join(r.dir, 'b'), 'utf8'), 'worker\n')
  assert.deepEqual(r.phase.changes!.files, ['b'])
  assert.equal(r.git('diff', 'HEAD', '--stat').trim(), '', 'nothing tracked changed twice')
  assert.equal(r.git('status', '--porcelain').trim(), '?? b')
})

test('a driver without phase changes in its answer (an older one) still gets the snapshot after', async t => {
  const r = await integrateOnce(t)
  const ops: string[] = []
  const session = workspaceSession(r.o, async (req, authorize) => {
    ops.push(req.op)
    const answer = workspaceOperation(r.dir, req, authorize)
    if (req.op === 'integrate') delete answer.phase
    return answer
  }, async () => {})
  await session.integrate(r.phase, r.task)
  assert.deepEqual(ops, ['integrate', 'snapshot'])
  assert.deepEqual(r.phase.changes!.files, ['b'])
})

// ---------- Through the engine: the save after an integration is the engine's, on every path.

import { applyPlan, applyTasks, newOrchestration, normalizeOrchestration, parseTasks, resume, startRun } from '../app/utils/orchestration.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { createControl, drive, type EngineDeps } from '../app/utils/orchestrationEngine.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'

const block = (tag: string, value: unknown) => '```mango-' + tag + '\n' + JSON.stringify(value) + '\n```'

function planned(dir: string): Orchestration {
  const model = { agent: 'codex' as const, model: 'default' }
  const o = newOrchestration(dir, model)
  o.goal = 'Improve sign-in'
  assert.ok(setWorkerGroups(o, [{ ...model, count: 2, id: 'group' }]))
  o.settings.workspace = 'isolated'
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Phase', goal: 'Goal' }] })
  const tasks = ['x', 'y'].map(key => ({ key, title: key, brief: 'Do ' + key, writes: [key], dependsOn: [] }))
  applyTasks(o, 0, parseTasks(block('tasks', { tasks }), o)!)
  return o
}

/** Drives `o` against the real protocol in `dir`. `hang`: after this integration is performed, the process "dies" (never answers). */
function driveIn(dir: string, o: Orchestration, log: string[], disk: { copy?: string }, hang?: string) {
  const session = workspaceSession(o, async (r, authorize) => {
    const answer = workspaceOperation(dir, r, authorize)
    log.push('op ' + r.op + (r.task ? ':' + r.task : ''))
    if (r.op === 'integrate' && r.task === hang) return new Promise<never>(() => {})
    return answer
  }, async () => { disk.copy = JSON.stringify(o); log.push('checkpoint') })
  const deps: EngineDeps = {
    control: createControl(), save() {},
    checkpoint: async () => {
      disk.copy = JSON.stringify(o)
      log.push('checkpoint ' + (o.phases[0]?.tasks ?? []).map(t => t.integration ?? '-').join(','))
    },
    integrate: (phase, task, observe) => session.integrate(phase, task, observe),
    async runTurn(_persona, prompt, opts) {
      const workspace = await session.before(opts?.phase, opts?.task)
      if (workspace && opts?.task) writeFileSync(join(workspace.path, opts.task.writes![0]!), opts.task.writes![0] + '\n')
      const result = { status: 'done' as const, text: mockTeamReply(prompt)! }
      void mockJobOf
      await session.after(opts?.phase, opts?.task)
      return result
    },
  }
  return drive(o, deps)
}

test('engine: every integration is followed by the engine\'s own checkpoint holding it, with nothing between', { timeout: 60_000 }, async t => {
  const s = scratch(t)
  const o = planned(s.dir)
  const log: string[] = []
  const end = await driveIn(s.dir, o, log, {})
  assert.equal(end.kind, 'done', o.note)
  const integrations = log.flatMap((l, i) => l.startsWith('op integrate') ? [i] : [])
  assert.equal(integrations.length, 2, log.join('\n'))
  for (const i of integrations) assert.match(log[i + 1]!, /^checkpoint (integrated|.*integrated)/, 'the next thing after an integration is the engine\'s checkpoint: ' + log.slice(i, i + 3).join(' | '))
  assert.deepEqual(o.phases[0]!.changes!.files.filter(f => f === 'x' || f === 'y').sort(), ['x', 'y'])
})

test('engine: a crash right after an integration resumes from the last checkpoint and integrates it exactly once', { timeout: 60_000 }, async t => {
  const s = scratch(t)
  const o = planned(s.dir)
  const disk: { copy?: string } = {}
  const log: string[] = []
  const first = o.phases[0]!.tasks![0]!.id
  void driveIn(s.dir, o, log, disk, first)
  // Wait until the integration was performed and the process stopped answering.
  for (let i = 0; i < 600 && !log.includes('op integrate:' + first); i++) await new Promise(r => setTimeout(r, 50))
  assert.ok(log.includes('op integrate:' + first), log.join('\n'))
  const back = normalizeOrchestration(JSON.parse(disk.copy!))!
  assert.equal(back.phases[0]!.tasks!.find(t => t.id === first)!.integration, 'integrating', 'the last checkpoint predates the answer')
  // As a person's Resume after the restart: the record loads paused.
  resume(back)
  const again: string[] = []
  const end = await driveIn(s.dir, back, again, {})
  assert.equal(end.kind, 'done', back.note)
  assert.equal(again.filter(l => l === 'op integrate:' + first).length, 1, 'asked once more, acknowledged without applying again')
  assert.ok(back.phases[0]!.tasks!.every(t => t.integration === 'integrated'))
  assert.equal(readFileSync(join(s.dir, 'x'), 'utf8'), 'x\n')
  assert.equal(readFileSync(join(s.dir, 'y'), 'utf8'), 'y\n')
  assert.deepEqual(back.phases[0]!.changes!.files.filter(f => f === 'x' || f === 'y').sort(), ['x', 'y'])
})

// ---------- Coalesced snapshots: requests waiting behind the same queue share one read; nothing jumps an operation.

test('snapshots waiting in the queue for the same phase are one read, with every check asked for; an operation between keeps them apart', async () => {
  const phase = { id: 'phase', status: 'working', rounds: [], revision: 0 } as unknown as Phase
  const other = { id: 'other', status: 'working', rounds: [], revision: 0 } as unknown as Phase
  const o = run(phase)
  o.phases.push(other)
  const calls: string[] = []
  let release!: () => void
  const gate = new Promise<void>(r => { release = r })
  const session = workspaceSession(o, async r => {
    calls.push(r.op + ':' + r.phase + (r.verify ? ':' + r.verify.join('+') : ''))
    if (calls.length === 1) await gate
    return { changes: { base: 'a'.repeat(40), current: 'a'.repeat(40), patch: '', files: [] },
      ...(r.verify ? { identities: Object.fromEntries(r.verify.map(c => [c, c.length.toString(16).padStart(64, '0')])) } : {}) }
  }, async () => {})
  const busy = session.after(phase)                       // in flight, holds the queue
  await new Promise(r => setImmediate(r))
  assert.equal(calls.length, 1, 'the first read started')
  const a = session.after(phase, undefined, ['pnpm test'])
  const b = session.verify(phase, ['cargo test'])
  const c = session.after(phase)
  const d = session.after(other)                          // another phase: its own read
  const e = session.after(phase)                          // behind another read: not merged across it
  release()
  const [, ia, ib, ic] = await Promise.all([busy, a, b, c, d, e])
  assert.deepEqual(calls, ['snapshot:phase', 'snapshot:phase:pnpm test+cargo test', 'snapshot:other', 'snapshot:phase'])
  assert.equal(ia!['pnpm test'], ib!['pnpm test'])
  assert.ok(ib!['cargo test'] && ic!['cargo test'], 'each caller gets the identities of the shared read')
})

test('a merged snapshot never asks more than ten checks: the eleventh waits for its own read', async () => {
  const phase = { id: 'phase', status: 'working', rounds: [], revision: 0 } as unknown as Phase
  const o = run(phase)
  const calls: number[] = []
  let release!: () => void
  const gate = new Promise<void>(r => { release = r })
  const session = workspaceSession(o, async r => {
    calls.push(r.verify?.length ?? 0)
    if (calls.length === 1) await gate
    return { changes: { base: 'a'.repeat(40), current: 'a'.repeat(40), patch: '', files: [] } }
  }, async () => {})
  const all = [session.after(phase)]
  await new Promise(r => setImmediate(r))
  for (let i = 0; i < 11; i++) all.push(session.verify(phase, ['pnpm test ' + i]))
  release()
  await Promise.all(all)
  assert.deepEqual(calls, [0, 10, 1])
})
