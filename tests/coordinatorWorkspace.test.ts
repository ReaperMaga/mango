/**
 * The coordinator's workspace operations off its event loop (`app/coordinator/workspaceRunner.ts`): a real worker thread
 * on a disposable repository, simulated workers for slow operations, refusals, crashes and serialization, and the
 * coordinator reading Pause, Stop, the inbox and its heartbeat while an operation runs.
 *
 *   node --test tests/coordinatorWorkspace.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { AgentAdapter } from '../app/agents/types.ts'
import type { Orchestration } from '../app/types/orchestration.ts'
import { applyPlan, applyTasks, newOrchestration, normalizeOrchestration, parseTasks, startRun } from '../app/utils/orchestration.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { IntegrationDeferred, previewWorkspace, type WorkspaceRequest, type WorkspaceResult } from '../app/utils/workerWorktrees.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { ENVIRONMENT, startCoordinator, type CoordinatorOptions } from '../app/coordinator/coordinator.ts'
import { SharedFolders, diskStore } from '../app/coordinator/shared.ts'
import { workspaceRunner, type StartWorkspaceWorker, type WorkspaceWorker } from '../app/coordinator/workspaceRunner.ts'

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms))

// ---------- A real worker thread, running the real Git protocol.

/** Starts the worker side from the source, as `main.ts` does from the built file. */
const realWorker: StartWorkspaceWorker = data => new Worker(`
  const { parentPort, workerData } = require('node:worker_threads')
  Promise.all([import(${JSON.stringify(new URL('../app/coordinator/workspaceRunner.ts', import.meta.url).href)}),
    import(${JSON.stringify(new URL('../app/coordinator/workspace.ts', import.meta.url).href)})])
    .then(([runner, ws]) => runner.workspaceWorker({ data: workerData, post: m => parentPort.postMessage(m), operation: ws.workspaceOperation }))
`, { eval: true, workerData: data })

function repository(t: { after(f: () => void): void }) {
  const parent = mkdtempSync(join(tmpdir(), 'mango-wsrun-'))
  t.after(() => rmSync(parent, { recursive: true, force: true, maxRetries: 3 }))
  const dir = join(parent, 'app')
  mkdirSync(dir)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true })
  git('init', '-q')
  git('config', 'core.autocrlf', 'false')
  writeFileSync(join(dir, 'a'), 'start\n')
  git('add', '--', 'a')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'test: prepare workspace')
  return { dir, git }
}

test('a real worker thread opens, collects and integrates while the event loop keeps running', { timeout: 60_000 }, async t => {
  const { dir, git } = repository(t)
  const run = workspaceRunner(dir, realWorker)
  const base = { run: 'run', phase: 'phase', task: 'one', writes: ['a'] }
  let ticks = 0
  const timer = setInterval(() => { ticks++ }, 1)
  t.after(() => clearInterval(timer))
  let asked = 0
  const opened = await run({ ...base, op: 'open' }, () => { asked++ })
  assert.ok(asked >= 1, 'the authorization was asked in this thread')
  writeFileSync(join(opened.workspace!.path, 'a'), 'worker\n')
  const collected = await run({ ...base, op: 'collect' })
  assert.deepEqual(collected.changes!.files, ['a'])
  ticks = 0
  const integrated = await run({ ...base, op: 'integrate', expectedResult: collected.workspace!.result }, () => { asked++ })
  assert.equal(integrated.workspace!.result, collected.workspace!.result)
  assert.ok(ticks > 0, 'timers ran while Git worked')
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'worker\n')
  assert.equal(git('diff', '--cached'), '', 'the person\'s index is untouched')
})

test('a refusal in the coordinator\'s thread stops the real worker before it changes anything, with the same error', { timeout: 60_000 }, async t => {
  const { dir } = repository(t)
  const run = workspaceRunner(dir, realWorker)
  const base = { run: 'run', phase: 'phase', task: 'one', writes: ['a'] }
  const path = (await run({ ...base, op: 'open' }, () => {})).workspace!.path
  writeFileSync(join(path, 'a'), 'worker\n')
  const collected = await run({ ...base, op: 'collect' })
  const deferred = new IntegrationDeferred('the run was paused')
  await assert.rejects(run({ ...base, op: 'integrate', expectedResult: collected.workspace!.result }, () => { throw deferred }), e => e === deferred)
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'start\n')
  // Without an authorization a mutation is refused too.
  await assert.rejects(run({ ...base, op: 'integrate', expectedResult: collected.workspace!.result }), /authorization/)
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'start\n')
})

// ---------- Simulated workers.

/** A worker that takes `ms`, asks for authorization when it has one, then answers with `perform` (or crashes). */
function simulated(opts: { ms?: number; perform?: (r: WorkspaceRequest) => WorkspaceResult; crash?: 'exit' | 'error'; log?: string[] } = {}): StartWorkspaceWorker {
  return data => {
    const on: Record<string, Array<(v: unknown) => void>> = { message: [], error: [], exit: [] }
    const emit = (event: string, value: unknown) => { for (const f of on[event]!) f(value) }
    const op = data.request.op + (data.request.task ? ':' + data.request.task : '')
    opts.log?.push('start ' + op)
    setTimeout(() => {
      opts.log?.push('end ' + op)
      if (opts.crash === 'exit') return emit('exit', 1)
      if (opts.crash === 'error') { emit('error', new Error('out of memory')); return emit('exit', 1) }
      const flag = new Int32Array(data.signal)
      try {
        if (data.authorize) {
          emit('message', { authorize: true })
          if (Atomics.load(flag, 0) !== 1) throw new Error('refused')
        }
        emit('message', { result: (opts.perform ?? (r => previewWorkspace('/w', r)))(data.request) })
      } catch (e) {
        emit('message', { error: e instanceof Error ? e.message : String(e) })
      }
      emit('exit', 0)
    }, opts.ms ?? 1)
    return { on(event: string, f: (v: unknown) => void) { on[event]!.push(f) } } as WorkspaceWorker
  }
}

test('a worker that ends without answering, or fails, rejects; the next operation still runs', async () => {
  for (const crash of ['exit', 'error'] as const) {
    const run = workspaceRunner('/w', simulated({ crash }))
    await assert.rejects(run({ op: 'collect', run: 'r', phase: 'p', task: 't' }), crash === 'exit' ? /stopped before it answered/ : /out of memory/)
  }
  let n = 0
  const flaky: StartWorkspaceWorker = data => (n++ === 0 ? simulated({ crash: 'exit' }) : simulated())(data)
  const run = workspaceRunner('/w', flaky)
  await assert.rejects(run({ op: 'collect', run: 'r', phase: 'p', task: 't' }))
  assert.ok((await run({ op: 'collect', run: 'r', phase: 'p', task: 't' })).workspace)
  await assert.rejects(workspaceRunner('/w', () => { throw new Error('no threads') })({ op: 'snapshot', run: 'r', phase: 'p' }), /Could not start/)
})

test('operations run one at a time, in the order asked', async () => {
  const log: string[] = []
  const run = workspaceRunner('/w', simulated({ ms: 20, log }))
  await Promise.all([
    run({ op: 'integrate', run: 'r', phase: 'p', task: 'a' }, () => {}),
    run({ op: 'collect', run: 'r', phase: 'p', task: 'b' }),
    run({ op: 'integrate', run: 'r', phase: 'p', task: 'c' }, () => {}),
  ])
  assert.deepEqual(log, ['start integrate:a', 'end integrate:a', 'start collect:b', 'end collect:b', 'start integrate:c', 'end integrate:c'])
})

// ---------- The coordinator while an operation runs.

const DIR = '/home/agent/work/shop'
const PATH = `env://@${DIR}`
const block = (tag: string, value: unknown) => '```mango-' + tag + '\n' + JSON.stringify(value) + '\n```'
const coordFile = (h: string, name: string) => join(h, '.local/share/mango/coordinator', name)
const readRun = (h: string, id: string) => JSON.parse(readFileSync(join(h, '.local/share/mango/runs', `${id}.json`), 'utf8'))

function planned(): Orchestration {
  const model = { agent: 'codex' as const, model: 'default' }
  const o = newOrchestration(PATH, model)
  o.goal = 'Improve sign-in'
  assert.ok(setWorkerGroups(o, [{ ...model, count: 2, id: 'group' }]))
  o.settings.workspace = 'isolated'
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Phase', goal: 'Goal' }] })
  const tasks = ['a', 'b'].map(key => ({ key, title: key, brief: 'Do ' + key, writes: [key], dependsOn: [] }))
  applyTasks(o, 0, parseTasks(block('tasks', { tasks }), o)!)
  return o
}

function adapter(seen: string[]): AgentAdapter {
  return {
    id: 'claude',
    run(r) {
      seen.push(mockJobOf(r.prompt) ?? 'unknown')
      let over = false
      const end = (status: 'done' | 'stopped') => {
        if (over) return
        over = true
        if (status === 'done') r.emit({ type: 'text', id: 'x', text: mockTeamReply(r.prompt) ?? 'ok' })
        r.emit({ type: 'turn-end', status })
      }
      void (async () => {
        await r.spawn(['-p'], { onLine() {} })
        r.emit({ type: 'session', sessionId: r.sessionId ?? 's-1' })
        setTimeout(() => end('done'), 1)
      })()
      return { respondApproval() {}, interrupt() { end('stopped') } }
    },
  }
}

function coordinator(h: string, o: Orchestration, more: Partial<CoordinatorOptions>, seen: string[], lines: string[]): CoordinatorOptions {
  const fake = adapter(seen)
  return {
    runId: o.id, dir: DIR, host: '@', store: diskStore(h, o.id), handoff: { v: 1, providers: {} },
    adapters: { claude: fake, codex: fake, opencode: fake },
    spawnFor: () => async () => ({ async write() {}, async closeStdin() {}, async kill() {} }),
    log: l => lines.push(l), controlPollMs: 10, aliveMs: 10, beatMs: 60_000, chatSaveMs: 5,
    ...more,
  }
}

for (const word of ['stop', 'pause'] as const) {
  test(`a ${word} during a slow integration is read while it runs; nothing is integrated, and Resume integrates once`, { timeout: 30_000 }, async t => {
    const h = mkdtempSync(join(tmpdir(), 'mango-wscoord-'))
    t.after(() => rmSync(h, { recursive: true, force: true }))
    const o = planned()
    new SharedFolders(h).put('runs', o.id, 0, 1000, JSON.stringify({ mango: 'orchestration', v: 1, driver: ENVIRONMENT, run: o }))
    const performed: string[] = []
    const lines: string[] = []
    const seen: string[] = []
    let slow = true
    let readDuring = false
    let aliveDuring = false
    const perform = (r: WorkspaceRequest) => {
      performed.push(r.op + (r.task ? ':' + r.task : ''))
      return previewWorkspace(DIR, r)
    }
    // Every operation is slow; the first integration gets the control word while its Git reads run.
    const start: StartWorkspaceWorker = data => {
      const first = slow && data.request.op === 'integrate'
      if (first) {
        slow = false
        mkdirSync(coordFile(h, ''), { recursive: true })
        writeFileSync(coordFile(h, o.id + '.control'), word)
        const alive = coordFile(h, o.id + '.alive')
        const before = statSync(alive).mtimeMs
        setTimeout(() => {
          readDuring = lines.some(l => l.startsWith(word === 'stop' ? 'Asked to stop' : 'Asked to pause'))
          aliveDuring = statSync(alive).mtimeMs > before
        }, 250)
      }
      return simulated({ ms: first ? 300 : 5, perform })(data)
    }
    const workspace = workspaceRunner(DIR, start)
    const first = await startCoordinator(coordinator(h, o, { workspace }, seen, lines)).done
    assert.ok(readDuring, 'the control file was read while the operation ran')
    assert.ok(aliveDuring, 'the heartbeat file was touched while the operation ran')
    assert.equal(first.end, word === 'stop' ? 'stopped' : 'paused')
    assert.equal(performed.filter(p => p.startsWith('integrate')).length, 0, 'the authorization refused the integration')
    const saved = normalizeOrchestration(readRun(h, o.id).run)!
    assert.equal(saved.status, 'paused')
    assert.ok(saved.phases[0]!.tasks!.every(x => x.integration !== 'integrated'))
    const second = await startCoordinator(coordinator(h, o, { workspace }, seen, lines)).done
    assert.equal(second.end, 'done', readRun(h, o.id).run.note)
    assert.equal(performed.filter(p => p.startsWith('integrate')).length, 2, 'each change integrated once')
    assert.equal(performed.filter(p => p.startsWith('open')).length, 2, 'each folder opened once')
  })
}
