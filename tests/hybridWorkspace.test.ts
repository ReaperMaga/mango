/**
 * Hybrid workspaces: shared-folder turns and task worktrees in one phase, through the engine and the real Git protocol.
 * What the team itself left in the project folder, committed or not, never counts as someone else's edit; what the person
 * changed while nothing ran there still does.
 *
 *   node --test tests/hybridWorkspace.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Orchestration, PhaseTask } from '../app/types/orchestration.ts'
import { workspaceOperation } from '../app/coordinator/workspace.ts'
import { workspaceSession } from '../app/utils/workerWorktrees.ts'
import { applyPlan, applyTasks, newOrchestration, normalizeOrchestration, parseTasks, resume, startRun } from '../app/utils/orchestration.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { createControl, drive, type EngineDeps } from '../app/utils/orchestrationEngine.ts'
import { placements } from '../app/utils/runTasks.ts'
import { taskWait } from '../app/utils/runGraph.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'

type T = { after(f: () => void): void }
const model = { agent: 'codex' as const, model: 'default' }
const block = (tag: string, value: unknown) => '```mango-' + tag + '\n' + JSON.stringify(value) + '\n```'
const tick = (ms: number) => new Promise(r => setTimeout(r, ms))

function scratch(t: T) {
  const parent = mkdtempSync(join(tmpdir(), 'mango-hybrid-'))
  t.after(() => rmSync(parent, { recursive: true, force: true, maxRetries: 3 }))
  const dir = join(parent, 'app')
  mkdirSync(dir)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true })
  git('init', '-q')
  git('config', 'core.autocrlf', 'false')
  for (const f of ['gpu', 'render', 'scene']) writeFileSync(join(dir, f), 'start\n')
  git('add', '-A')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'test: prepare workspace')
  return { dir, git, read: (f: string) => readFileSync(join(dir, f), 'utf8') }
}

interface Wanted { key: string; writes?: string[]; reads?: string[]; dependsOn?: string[] }
function planned(dir: string, tasks: Wanted[], opts: { workspace?: 'hybrid' | 'isolated'; phases?: number } = {}): Orchestration {
  const o = newOrchestration(dir, model)
  o.goal = 'Improve rendering'
  assert.ok(setWorkerGroups(o, [{ ...model, count: 3, id: 'group' }]))
  o.settings.workspace = opts.workspace ?? 'hybrid'
  o.settings.unattended = false
  startRun(o)
  applyPlan(o, { phases: Array.from({ length: opts.phases ?? 1 }, (_, i) => ({ title: 'Phase ' + i, goal: 'Goal' })) })
  assign(o, (opts.phases ?? 1) - 1, tasks)
  return o
}
function assign(o: Orchestration, phase: number, tasks: Wanted[]) {
  applyTasks(o, phase, parseTasks(block('tasks', { tasks: tasks.map(x => ({ title: x.key, brief: 'Do ' + x.key, dependsOn: [], ...x })) }), o)!)
}
const taskOf = (o: Orchestration, key: string) => o.phases.flatMap(p => p.tasks ?? []).find(t => t.key === key)!

/**
 * Drives `o` in `dir`, wired as both drivers wire it. `work` stands in for a turn: it writes into the folder it is given.
 * `ahead` runs before each turn's workspace is asked for.
 */
function driveIn(dir: string, o: Orchestration, work: (folder: string, task: PhaseTask | undefined, job: string | undefined) => void | Promise<void>, ahead?: () => void, sleep?: EngineDeps['sleep']) {
  const session = workspaceSession(o, async (r, authorize) => workspaceOperation(dir, r, authorize), async () => {})
  const deps: EngineDeps = {
    control: createControl(), save() {}, checkpoint: async () => {}, ...(sleep ? { sleep } : {}),
    integrate: (phase, task, observe) => session.integrate(phase, task, observe),
    async runTurn(_persona, prompt, opts) {
      ahead?.()
      const workspace = await session.before(opts?.phase, opts?.task)
      await work(workspace?.path ?? dir, opts?.task, mockJobOf(prompt))
      const result = { status: 'done' as const, text: mockTeamReply(prompt)! }
      await session.after(opts?.phase, opts?.task)
      return result
    },
  }
  return drive(o, deps)
}
const append = (folder: string, file: string, line: string) => {
  const at = join(folder, file)
  let text = ''
  try { text = readFileSync(at, 'utf8') } catch { /* new */ }
  writeFileSync(at, text + line + '\n')
}

/** The phase that paused a real run (o-mxyvpm9jw2y9): `occlusion` writes what `cache`, still at work in the folder, reads. */
const REAL: Wanted[] = [
  { key: 'gpu', writes: ['gpu'] },
  { key: 'scene', writes: ['scene'] },
  { key: 'cache', writes: ['cache'], reads: ['render'] },
  { key: 'occlusion', writes: ['render'], reads: ['gpu'], dependsOn: ['gpu'] },
  { key: 'shadows', writes: ['render', 'cache'], dependsOn: ['occlusion', 'cache'] },
]

test('a phase that mixes shared work with overlapping tasks finishes without a pause', { timeout: 60_000 }, async t => {
  const s = scratch(t)
  const o = planned(s.dir, REAL)
  const end = await driveIn(s.dir, o, async (folder, task) => {
    if (task?.key === 'scene' || task?.key === 'cache') await tick(1500)
    if (task) append(folder, task.writes![0]!, task.key!)
  })
  assert.equal(end.kind, 'done', o.note)
  assert.equal(taskOf(o, 'occlusion').isolated, false, 'it waited for the one reading its files, then shared the folder')
  assert.equal(s.read('render'), 'start\nocclusion\nshadows\n')
  assert.equal(s.read('cache'), 'cache\n')
})

test('beside a worker in the folder, hybrid shares it or waits; worktrees are for rivals that start from a folder at rest', () => {
  const o = planned('/app', [
    { key: 'scene', writes: ['scene'] },
    { key: 'left', writes: ['render'] },
    { key: 'right', writes: ['docs'], reads: ['render'] },
    { key: 'open' },
  ])
  const p = o.phases[0]!
  const [scene, left, right, open] = ['scene', 'left', 'right', 'open'].map(k => taskOf(o, k)) as [PhaseTask, PhaseTask, PhaseTask, PhaseTask]
  const place = () => placements(o, p, p.tasks!.filter(x => x !== open))
  assert.deepEqual([left, right].map(x => place().reservations.get(x.id)?.isolated), [true, true], 'nobody is at work: a worktree each')
  Object.assign(scene, { status: 'working', persona: o.personas.find(x => x.role === 'worker')!.id, isolated: false })
  const beside = place()
  assert.equal(beside.reservations.get(left.id)?.isolated, false, 'disjoint from the one at work')
  assert.equal(beside.waits.get(right.id), 'waitFiles')
  assert.equal(beside.holders.get(right.id), left.id)
  const unknown = placements(o, p, [open])
  assert.equal(unknown.waits.get(open.id), 'waitFiles', 'its worktree would copy unfinished edits')
  assert.equal(unknown.holders.get(open.id), scene.id)
  // A worktree chosen earlier (a saved run) waits for the folder as well, whoever is at work there.
  left.isolated = true
  assert.equal(placements(o, p, [left]).holders.get(left.id), scene.id)
  assert.equal(taskWait(o, p, left)?.holder?.task, scene.id, 'the interface names the same one')
  scene.status = 'done'
  assert.equal(placements(o, p, [left]).reservations.get(left.id)?.isolated, true)
  assert.equal(placements(o, p, [open]).reservations.get(open.id)?.isolated, true)
})

test('worktrees integrate although a worker in the folder changed it meanwhile', { timeout: 60_000 }, async t => {
  const s = scratch(t)
  const o = planned(s.dir, [
    { key: 'left', writes: ['render'] },
    { key: 'right', writes: ['docs'], reads: ['render'] },
    { key: 'scene', writes: ['scene'] },
  ])
  const end = await driveIn(s.dir, o, async (folder, task) => {
    if (task) append(folder, task.writes![0]!, task.key!)
    if (task?.key !== 'scene') await tick(2000)
  })
  assert.equal(end.kind, 'done', o.note)
  assert.deepEqual(['left', 'right', 'scene'].map(k => taskOf(o, k).isolated), [true, true, false])
  assert.deepEqual(['left', 'right'].map(k => taskOf(o, k).integration), ['integrated', 'integrated'])
  assert.deepEqual([s.read('render'), s.read('docs'), s.read('scene')], ['start\nleft\n', 'right\n', 'start\nscene\n'])
  assert.equal(s.git('diff', '--cached'), '')
})

/** A run saved mid-phase: `cache` worked in the folder and ended as `status`, `occlusion` was given a worktree it never got. */
function saved(dir: string, status: 'done' | 'failed'): Orchestration {
  const o = planned(dir, [{ key: 'cache', writes: ['cache'], reads: ['render'] }, { key: 'occlusion', writes: ['render'] }])
  const [one, two] = o.personas.filter(x => x.role === 'worker')
  o.phases[0]!.status = 'working'
  Object.assign(taskOf(o, 'cache'), { status, persona: one!.id, isolated: false, startedAt: 1, endedAt: 2, dispatch: 'd1', report: 'Report.' })
  Object.assign(taskOf(o, 'occlusion'), { status: 'working', persona: two!.id, isolated: true, startedAt: 2, dispatch: 'd2' })
  return o
}

test('Resume opens the worktree an older build refused, on what the workers left in the folder', { timeout: 60_000 }, async t => {
  for (const status of ['done', 'failed'] as const) {
    const s = scratch(t)
    const old = saved(s.dir, status)
    workspaceOperation(s.dir, { op: 'snapshot', run: old.id, phase: old.phases[0]!.id })
    append(s.dir, 'cache', status === 'done' ? 'cache' : 'half')
    // As the older build recorded the end of a turn: the phase's changes, not that the folder's content is the run's.
    if (status === 'done') workspaceOperation(s.dir, { op: 'snapshot', run: old.id, phase: old.phases[0]!.id })
    old.status = 'paused'
    const o = normalizeOrchestration(JSON.parse(JSON.stringify(old)))!
    resume(o)
    let base = ''
    const end = await driveIn(s.dir, o, (folder, task) => {
      if (task?.key !== 'occlusion') return
      base = readFileSync(join(folder, 'cache'), 'utf8')
      append(folder, 'render', 'occlusion')
    })
    if (status === 'done') assert.equal(end.kind, 'done', o.note)
    assert.equal(taskOf(o, 'occlusion').integration, 'integrated', o.note)
    assert.equal(base, status === 'done' ? 'cache\n' : 'half\n')
    assert.equal(s.read('render'), 'start\nocclusion\n')
    assert.equal(s.read('cache'), base)
  }
})

test('the person\'s edits are still theirs: refused while no worker used the folder, never overwritten where one did', { timeout: 60_000 }, async t => {
  // Isolated: the person changes the folder between two phases, after the last turn there.
  const s = scratch(t)
  const o = planned(s.dir, [{ key: 'docs', writes: ['docs'] }], { workspace: 'isolated', phases: 2 })
  o.phases[0]!.tasks = []
  let mine = false
  const end = await driveIn(s.dir, o, (_, task, job) => {
    if (!task && job === 'build') append(s.dir, 'render', 'lead')
  }, () => {
    if (!mine && o.phases[1]!.status === 'working') { mine = true; append(s.dir, 'notes', 'mine') }
  })
  assert.equal(mine, true)
  assert.equal(end.kind, 'paused')
  assert.match(o.note!, /unrelated changes/)
  assert.equal(s.read('notes'), 'mine\n')

  // Hybrid: a file the worker changed too is a conflict, and stays as the person left it.
  const h = scratch(t)
  const run = saved(h.dir, 'done')
  const scope = { run: run.id, phase: run.phases[0]!.id }
  append(h.dir, 'cache', 'cache')
  workspaceOperation(h.dir, { op: 'snapshot', ...scope, turn: true })
  const w = workspaceOperation(h.dir, { op: 'open', ...scope, task: 'occlusion', shared: true }).workspace!
  append(w.path, 'render', 'occlusion')
  const expectedResult = workspaceOperation(h.dir, { op: 'collect', ...scope, task: 'occlusion' }).workspace!.result
  append(h.dir, 'render', 'mine')
  assert.throws(() => workspaceOperation(h.dir, { op: 'integrate', ...scope, task: 'occlusion', writes: ['render'], expectedResult, shared: true }), /overlap/)
  assert.equal(h.read('render'), 'start\nmine\n')
})

test('the uncommitted work a phase ended with is the base of the next phase\'s worktrees', { timeout: 60_000 }, async t => {
  const s = scratch(t)
  const o = planned(s.dir, [{ key: 'docs', writes: ['docs'] }], { workspace: 'isolated', phases: 2 })
  o.phases[0]!.tasks = []
  const end = await driveIn(s.dir, o, (folder, task, job) => {
    if (task) append(folder, task.writes![0]!, task.key! + ' on ' + readFileSync(join(folder, 'render'), 'utf8').trim().replace('\n', ' '))
    else if (job === 'build' && o.phases[0]!.status !== 'done') append(folder, 'render', 'lead')
  })
  assert.equal(end.kind, 'done', o.note)
  assert.equal(s.read('docs'), 'docs on start lead\n')
})

test('kept going, a worktree the project refuses becomes the lead\'s work in the project; the person\'s edits stay', { timeout: 60_000 }, async t => {
  const s = scratch(t)
  const o = planned(s.dir, [{ key: 'docs', writes: ['docs'] }, { key: 'guide', writes: ['guide'], dependsOn: ['docs'] }], { workspace: 'isolated', phases: 2 })
  o.settings.unattended = true
  o.phases[0]!.tasks = []
  let mine = false
  const where: Record<string, string> = {}
  const end = await driveIn(s.dir, o, (folder, task, job) => {
    if (task) { where[task.key!] = folder; append(folder, task.writes![0]!, task.key!) }
    else if (job === 'build') append(s.dir, 'render', 'lead')
  }, () => {
    if (!mine && o.phases[1]!.status === 'working') { mine = true; append(s.dir, 'notes', 'mine') }
  }, async () => {})
  assert.equal(end.kind, 'done', o.note)
  assert.equal(where.docs, s.dir)
  assert.match(taskOf(o, 'docs').handoff!.report, /unrelated changes[^]*out of your commits/)
  assert.deepEqual([s.read('docs'), s.read('guide'), s.read('notes')], ['docs\n', 'guide\n', 'mine\n'])
  // The record of a task that lost its worktree still reads back.
  assert.equal(normalizeOrchestration(JSON.parse(JSON.stringify(o)))!.phases[1]!.tasks!.length, 2)
})

test('kept going, a change that overlaps the project is finished by the lead in the project, not in the refused worktree', { timeout: 60_000 }, async t => {
  const s = scratch(t)
  const o = planned(s.dir, [{ key: 'draw', writes: ['render'] }, { key: 'docs', writes: ['docs'], dependsOn: ['draw'] }], { workspace: 'isolated' })
  o.settings.unattended = true
  const folders: string[] = []
  const end = await driveIn(s.dir, o, (folder, task) => {
    if (task?.key === 'draw') {
      folders.push(folder)
      append(folder, 'render', 'draw')
      if (folders.length === 1) append(s.dir, 'render', 'mine')
    } else if (task) append(folder, 'docs', 'docs')
  }, undefined, async () => {})
  assert.equal(end.kind, 'done', o.note)
  assert.equal(folders.length, 2)
  assert.notEqual(folders[0], s.dir)
  assert.equal(folders[1], s.dir)
  assert.equal(s.read('render'), 'start\nmine\ndraw\n')
})
