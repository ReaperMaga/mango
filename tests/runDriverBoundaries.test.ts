/**
 * The drivers' mutation boundary. Every Git, GitHub and workspace mutation of a run is authorized again by the driver that
 * performs it: on the desktop inside the save wrapper, after any save it waited on and right before the command; in the
 * environment after the coordinator read its control file and inbox again and checked it still owns the run. A turn that
 * demonstrably never reached an agent says so (`notStarted`), so a manual recheck keeps the person's authorization, and an
 * uncertain one keeps it consumed.
 *
 * The desktop side loads the real Git store (`app/stores/git.ts`) with only IPC, Pinia and the files store replaced; that
 * files store wraps the real save wrapper (`utils/autoSave.ts`) exactly as `stores/files.ts` does. The coordinator runs
 * with synthetic adapters, providers and drivers in temporary folders.
 *
 *   node --test tests/runDriverBoundaries.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentAdapter } from '../app/agents/types.ts'
import type { Orchestration, Phase, PhaseTask } from '../app/types/orchestration.ts'
import { createAutoSave, saveTiming, type SaveFile } from '../app/utils/autoSave.ts'
import { submitReview, addMessage, applyPlan, applyTasks, newOrchestration, normalizeOrchestration, parseTasks, requestRecheck, resume, startRun } from '../app/utils/orchestration.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { createControl, drive, type EngineDeps, type TurnResult } from '../app/utils/orchestrationEngine.ts'
import type { Workflow, WorkflowAction } from '../app/utils/orchestrationWorkflow.ts'
import { previewWorkspace, workspaceSession, type WorkspaceDriver, type WorkspaceRequest } from '../app/utils/workerWorktrees.ts'
import { mockRepository } from '../app/utils/mockWorkflow.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { ENVIRONMENT, startCoordinator, type CoordinatorOptions } from '../app/coordinator/coordinator.ts'
import { SharedFolders, diskStore } from '../app/coordinator/shared.ts'
import { ghTracker, type GhExec } from '../app/coordinator/tracker.ts'

const SHA = 'a'.repeat(40)
const block = (tag: string, value: unknown) => '```mango-' + tag + '\n' + JSON.stringify(value) + '\n```'

// ---------- The desktop: the real Git store over the real save wrapper.

interface Doc extends SaveFile { path: string }

/** What the replaced modules reach: the IPC log, the open files and what happens during a save. */
const desk = {
  log: [] as string[],
  handle: (_command: string, _args: Record<string, unknown>): unknown => undefined,
  docs: [] as Doc[],
  /** Runs once inside the next save, after its write began: a Pause, a lost owner or a message arriving meanwhile. */
  duringSave: undefined as (() => void) | undefined,
  files: undefined as unknown,
}
const saver = createAutoSave<Doc>({
  on: () => true,
  open: () => desk.docs,
  timing: () => saveTiming(false, 0),
  lane: () => null,
  async write(f) {
    desk.log.push('save ' + f.path)
    // A real asynchronous save: the command waits a macrotask for it.
    await new Promise(resolve => setImmediate(resolve))
    const interfere = desk.duringSave
    desk.duringSave = undefined
    interfere?.()
    f.dirty = false
    return true
  },
})
// What `stores/files.ts` does: reads wait for saves; changes also hold saves until the disk was looked at again.
desk.files = {
  aroundRead: <T>(_paths: string[], work: () => Promise<T>) => saver.around(() => true, work),
  aroundChange: <T>(_paths: string[], work: () => Promise<T>) => saver.around(() => true, work, async () => {}),
}
Object.assign(globalThis, { driverBoundary: desk })

const stub = (code: string) => ({ shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(code) })
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'pinia') {
      return stub(`export function defineStore(id, def) {
        let s
        return () => {
          if (s) return s
          s = def.state()
          for (const [k, g] of Object.entries(def.getters ?? {})) Object.defineProperty(s, k, { get: () => g.call(s, s) })
          for (const [k, f] of Object.entries(def.actions ?? {})) s[k] = (...a) => f.apply(s, a)
          return s
        }
      }`)
    }
    if (name === 'vue') return stub('export const markRaw = x => x')
    if (name === '~/composables/useBackend') {
      return stub(`export const call = async (command, args) => {
        const d = globalThis.driverBoundary
        d.log.push(command + ' ' + (args?.action?.kind ?? args?.request?.op ?? ''))
        return d.handle(command, args)
      }`)
    }
    if (name === '~/stores/files') return stub('export const useFiles = () => globalThis.driverBoundary.files')
    if (name === '~/stores/workspace') return stub('export const useWorkspace = () => ({})')
    if (name === '~/i18n') return next(new URL('../app/i18n/index.ts', import.meta.url).href, context)
    if (name.startsWith('~/')) return next(new URL('../app/' + name.slice(2) + '.ts', import.meta.url).href, context)
    return next(name, context)
  },
})
const { useGit } = await import('../app/stores/git.ts')
hooks.deregister()
const git = useGit()
// The status read after a change is the backend's: nothing of it is under test here.
Object.assign(git, { refresh: async () => {} })

function editing(path = '/p/src/app.ts'): Doc {
  const doc: Doc = { path, dirty: true, loading: false, conflict: false, closing: false, error: null, binary: false, tooLarge: false, disk: '' }
  desk.docs = [doc]
  desk.log = []
  return doc
}

const MUTATIONS: Array<[string, (authorize?: () => void) => Promise<unknown>, string]> = [
  ['checkout', a => git.workflow('/p', 'you/shop', { kind: 'checkout', branch: 'feat/mango-1', base: 'main', start: SHA, fetch: false }, a), 'gh_run_workflow checkout'],
  ['publish', a => git.workflow('/p', 'you/shop', { kind: 'publish', branch: 'feat/mango-1', head: SHA }, a), 'gh_run_workflow publish'],
  ['open PR', a => git.workflow('/p', 'you/shop', { kind: 'open', branch: 'feat/mango-1', base: 'main', title: 'Phase', body: 'Refs #1' }, a), 'gh_run_workflow open'],
  ['merge', a => git.workflow('/p', 'you/shop', { kind: 'merge', number: 1, head: SHA }, a), 'gh_run_workflow merge'],
  ['workspace open', a => git.runWorkspace('/p', ['/p'], { op: 'open', run: 'r', phase: 'p', task: 't', writes: ['a'] }, a), 'run_workspace open'],
  ['integration', a => git.runWorkspace('/p', ['/p', '/w'], { op: 'integrate', run: 'r', phase: 'p', task: 't', writes: ['a'], expectedResult: SHA }, a), 'run_workspace integrate'],
]

test('desktop: every mutation is authorized after the save it waited on, right before its command', async () => {
  desk.handle = () => ({})
  for (const [what, run, command] of MUTATIONS) {
    const doc = editing()
    const seen: boolean[] = []
    await run(() => { seen.push(doc.dirty) })
    assert.deepEqual(desk.log, ['save /p/src/app.ts', command], what)
    assert.deepEqual(seen, [false], what + ': authorized once, after the file was saved')

    editing()
    let allowed = true
    desk.duringSave = () => { allowed = false }
    await assert.rejects(run(() => { if (!allowed) throw new Error('Paused') }), /Paused/, what)
    assert.deepEqual(desk.log, ['save /p/src/app.ts'], what + ': refused during the save, nothing ran')

    editing()
    await assert.rejects(run(), /needs its authorization/, what)
    assert.ok(!desk.log.some(l => l === command), what + ': never without an authorization')
  }
  // Reads need none and never call one.
  editing()
  await git.workflow('/p', 'you/shop', { kind: 'inspect' })
  await git.runWorkspace('/p', ['/p'], { op: 'collect', run: 'r', phase: 'p', task: 't' })
  assert.deepEqual(desk.log, ['save /p/src/app.ts', 'gh_run_workflow inspect', 'run_workspace collect'])
})

test('desktop: authorizations of different runs are not serialized behind each other', async () => {
  desk.handle = () => ({})
  desk.docs = []
  desk.log = []
  let release!: () => void
  const slow = new Promise<void>(resolve => (release = resolve))
  desk.handle = (command, args) => (args.path === '/slow' ? slow.then(() => ({})) : {})
  const first = git.workflow('/slow', 'you/shop', { kind: 'publish', branch: 'feat/mango-1', head: SHA }, () => {})
  await git.workflow('/p', 'you/shop', { kind: 'publish', branch: 'feat/mango-2', head: SHA }, () => {})
  assert.equal(desk.log.length, 2, 'the second publish ran while the first one waited')
  release()
  await first
})

/** A managed run on the desktop: the engine, its workflow and the real Git store, with a delayed save before each command. */
async function desktopDelivery(target?: WorkflowAction['kind'], interfere?: 'pause' | 'owner' | 'stop' | 'feedback') {
  const o = newOrchestration('/p', { agent: 'claude', model: 'haiku', effort: 'low', mode: 'auto' }, 1000)
  if (interfere === 'feedback') o.format = 2
  o.goal = ['Always create PRs.', 'Commit and push all changes.', 'Automatically merge the PRs'].join('\n')
  o.tracker = { kind: 'github', repo: 'you/shop' }
  o.personas[0]!.id = 'lead'
  startRun(o, 1000)
  const repo = mockRepository()
  const turns: string[] = []
  const actions: string[] = []
  let owned = true
  let n = 0
  let fired = false
  const gh: GhExec = async (args, input) => {
    if (args[1] === 'graphql') {
      const number = Number(args.find(a => a.startsWith('number='))?.slice(7))
      return JSON.stringify({ data: { repository: { issue: { number, url: 'https://github.com/you/shop/issues/' + number, title: 'Phase', body: '', state: 'OPEN' } } } })
    }
    if (!input?.includes('"title"')) return ''
    return JSON.stringify({ number: ++n, html_url: 'https://github.com/you/shop/issues/' + n })
  }
  desk.handle = (command, args) => {
    if (command !== 'gh_run_workflow') return undefined
    const action = args.action as WorkflowAction
    actions.push(action.kind)
    return repo.run(args.repo as string, action)
  }
  const once = async (control = createControl()) => {
    const deps: EngineDeps = {
      control, save() {}, checkpoint: async () => {},
      owns: () => owned,
      tracker: ghTracker('you/shop', gh),
      workflow: (r, action, authorize) => {
        // The person edits a file of the project while the run works: the command waits for its save.
        editing()
        if (action.kind === target && !fired) {
          fired = true
          desk.duringSave = () => {
            if (interfere === 'feedback') {
              assert.ok(submitReview(o, [{ id: 'human', priority: 'high', text: 'Correct the invoice', status: 'open' }]))
            } else if (interfere === 'owner') owned = false
            else if (interfere === 'stop') control.stop()
            else control.pause()
          }
        }
        return git.workflow('/p', r ?? null, action, authorize)
      },
      async runTurn(persona, prompt) {
        const job = mockJobOf(prompt) ?? 'unknown'
        turns.push(job)
        if (job === 'build') repo.commit()
        return { status: 'done', text: mockTeamReply(prompt) ?? 'ok' } as TurnResult
      },
    }
    return drive(o, deps)
  }
  const first = await once()
  return { o, first, turns, actions, repo, again: async () => { owned = true; resume(o, 2000); return once() } }
}

test('desktop: high priority feedback while autosaving vetoes publication, PR creation and merge', async () => {
  for (const target of ['publish', 'open', 'merge'] as const) {
    const run = await desktopDelivery(target, 'feedback')
    assert.ok(run.o.batches?.some(b => b.items.some(i => i.id === 'human')), run.o.note)
    assert.equal(run.first.kind, 'paused')
    assert.equal(run.actions.includes(target), false)
  }
})

test('desktop: a Pause, Stop or lost ownership during the save before publish, open or merge changes nothing; Resume publishes the same revision once', { timeout: 30_000 }, async () => {
  const baseline = await desktopDelivery()
  assert.equal(baseline.first.kind, 'done', baseline.o.note)
  const delivered = baseline.o.phases.map(p => p.delivery!)
  assert.ok(delivered.length && delivered.every(d => d.pushed === d.head && d.pull && d.merged), 'the baseline publishes, opens and merges')
  for (const target of ['checkout', 'publish', 'open', 'merge'] as const) {
    assert.ok(baseline.actions.includes(target), target + ' happens in the baseline')
    for (const interfere of ['pause', 'owner', 'stop'] as const) {
      const run = await desktopDelivery(target, interfere)
      const what = `${interfere} before ${target}`
      assert.notEqual(run.first.kind, 'done', what)
      assert.equal(run.actions.filter(a => a === target).length, 0, what + ': the refused command never ran')
      const end = await run.again()
      assert.equal(end.kind, 'done', what + ': ' + run.o.note)
      // No paid turn is replayed: the same turns as the run nobody interrupted.
      assert.deepEqual(run.turns, baseline.turns, what)
      assert.equal(run.actions.filter(a => a === target).length, baseline.actions.filter(a => a === target).length, what)
      // Exactly the revisions the baseline published, and nothing else.
      assert.deepEqual(run.o.phases.map(p => [p.delivery?.head, p.delivery?.pushed, p.delivery?.pull?.number, p.delivery?.merged]),
        delivered.map(d => [d.head, d.pushed, d.pull?.number, d.merged]), what)
    }
  }
})

/** One phase, two isolated tasks for two workers (as `tests/workspaceGuards.test.ts`). */
function planned(path = '/p'): Orchestration {
  const model = { agent: 'codex' as const, model: 'default' }
  const o = newOrchestration(path, model)
  o.goal = 'Improve sign-in'
  assert.ok(setWorkerGroups(o, [{ ...model, count: 2, id: 'group' }]))
  o.settings.workspace = 'isolated'
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Phase', goal: 'Goal' }] })
  const tasks = ['a', 'b'].map(key => ({ key, title: key, brief: 'Do ' + key, writes: [key], dependsOn: [] }))
  applyTasks(o, 0, parseTasks(block('tasks', { tasks }), o)!)
  return o
}

/** The desktop's workspace driver as `stores/orchestrator.ts` wires it: the session, then the real Git store. */
async function desktopWorkspace(target?: 'open' | 'integrate', interfere?: 'pause' | 'owner' | 'message') {
  const o = planned()
  const control = createControl()
  const turns: string[] = []
  const ops: string[] = []
  let owned = true
  let fired = false
  desk.handle = (command, args) => {
    if (command !== 'run_workspace') return undefined
    const request = args.request as WorkspaceRequest
    ops.push(request.op + (request.task ? ':' + request.task : ''))
    return previewWorkspace('/p', request)
  }
  const driver: WorkspaceDriver = (request, authorize) => {
    // The person edits a file of the project while the run works: the command waits for its save.
    editing()
    if (request.op === target && !fired) {
      fired = true
      desk.duringSave = () => {
        if (interfere === 'owner') owned = false
        else if (interfere === 'message') addMessage(o, 'Use the other table')
        else control.pause()
      }
    }
    return git.runWorkspace('/p', ['/p'], request, authorize)
  }
  // As the store wires it for each drive: Pause, Stop and the window's ownership are read by the session's own guard.
  const deps = (c: typeof control): EngineDeps => {
    const session = workspaceSession(o, driver, async () => {}, () => c.stopping || c.pausing || !owned)
    return {
      control: c, save() {}, checkpoint: async () => {}, owns: () => owned,
      integrate: (phase: Phase, task: PhaseTask) => session.integrate(phase, task),
      async runTurn(_persona, prompt, opts) {
        await session.before(opts?.phase, opts?.task)
        turns.push((mockJobOf(prompt) ?? 'unknown') + (opts?.task ? ':' + opts.task.key : ''))
        const result = { status: 'done' as const, text: mockTeamReply(prompt)! }
        await session.after(opts?.phase, opts?.task)
        return result
      },
    }
  }
  const first = await drive(o, deps(control))
  return { o, first, turns, ops, again: async () => { owned = true; resume(o); return drive(o, deps(createControl())) } }
}

test('desktop: a task workspace is not opened, nor a change integrated, when the run changed during the save before it', { timeout: 30_000 }, async () => {
  for (const target of ['open', 'integrate'] as const) {
    for (const interfere of ['pause', 'owner', ...(target === 'integrate' ? ['message' as const] : [])] as const) {
      const what = `${interfere} before ${target}`
      const run = await desktopWorkspace(target, interfere)
      const tasks = run.o.phases[0]!.tasks!
      const count = (op: string) => run.ops.filter(x => x.startsWith(op + ':')).length
      if (interfere === 'message') {
        // The lead answers the person first; nothing was integrated before that.
        assert.equal(run.first.kind, 'done', what + ': ' + run.o.note)
        assert.ok(run.o.messages?.[0]?.answered, what)
      } else {
        assert.notEqual(run.first.kind, 'done', what)
        if (target === 'open') assert.equal(count('open'), 0, what + ': neither folder opened after the run changed')
        else assert.equal(count('integrate'), 0, what + ': nothing integrated after the run changed')
        const end = await run.again()
        assert.equal(end.kind, 'done', what + ': ' + run.o.note)
      }
      assert.ok(tasks.every(t => t.integration === 'integrated'), what + ': both changes integrated in the end')
      assert.equal(count('open'), 2, what + ': each folder opened once')
      assert.equal(count('integrate'), 2, what + ': each change integrated once')
      // A launch refused before its folder opened never reached its agent: each task worked exactly once.
      assert.deepEqual(run.turns.filter(t => t.startsWith('work')).sort(), ['work:a', 'work:b'], what)
    }
  }
})

// ---------- The coordinator.

const DIR = '/home/agent/work/shop'
const PATH = `env://@${DIR}`

function home() {
  return mkdtempSync(join(tmpdir(), 'mango-boundary-'))
}
const coordFile = (h: string, name: string) => join(h, '.local/share/mango/coordinator', name)
const readRun = (h: string, id: string) => JSON.parse(readFileSync(join(h, '.local/share/mango/runs', `${id}.json`), 'utf8'))

function handOver(h: string, o: Orchestration, rev = 1000) {
  new SharedFolders(h).put('runs', o.id, 0, rev, JSON.stringify({ mango: 'orchestration', v: 1, driver: ENVIRONMENT, run: o }))
}

/** A synthetic CLI: answers as the preview's team does; `fail` ends a turn with an error after its process started. */
function adapter(seen: string[], fail?: (prompt: string) => boolean): AgentAdapter {
  return {
    id: 'claude',
    run(r) {
      seen.push(mockJobOf(r.prompt) ?? 'unknown')
      let over = false
      const end = (status: 'done' | 'stopped' | 'error') => {
        if (over) return
        over = true
        if (status === 'done') r.emit({ type: 'text', id: 'x', text: mockTeamReply(r.prompt) ?? 'ok' })
        r.emit({ type: 'turn-end', status, ...(status === 'error' ? { error: 'The CLI crashed' } : {}) })
      }
      void (async () => {
        try {
          await r.spawn(['-p'], { onLine() {} })
        } catch (e) {
          over = true
          r.emit({ type: 'turn-end', status: 'error', error: e instanceof Error ? e.message : String(e) })
          return
        }
        r.emit({ type: 'session', sessionId: r.sessionId ?? 's-1' })
        setTimeout(() => end(fail?.(r.prompt) ? 'error' : 'done'), 1)
      })()
      return { respondApproval() {}, interrupt() { end('stopped') } }
    },
  }
}

function coordinator(h: string, o: Orchestration, more: Partial<CoordinatorOptions> = {}, seen: string[] = []): CoordinatorOptions {
  const fake = adapter(seen)
  return {
    runId: o.id, dir: DIR, host: '@', store: diskStore(h, o.id), handoff: { v: 1, providers: {} },
    adapters: { claude: fake, codex: fake, opencode: fake },
    spawnFor: () => async () => ({ async write() {}, async closeStdin() {}, async kill() {} }),
    // Polls never run in these tests: what is read is read by a checkpoint or an authorization.
    log() {}, controlPollMs: 60_000, aliveMs: 60_000, beatMs: 60_000, chatSaveMs: 5,
    ...more,
  }
}

/** The environment's workspace driver: performs `open` and `integrate` only after calling the authorization it was handed. */
function environmentWorkspace(performed: string[], before?: (request: WorkspaceRequest) => void): WorkspaceDriver {
  return async (request, authorize) => {
    if (request.op === 'open' || request.op === 'integrate') {
      assert.equal(typeof authorize, 'function', 'a mutation carries its authorization')
      // The driver's own wait (a lock, a queue) is where the control file, a message or another computer arrives.
      before?.(request)
      authorize!()
    }
    performed.push(request.op + (request.task ? ':' + request.task : ''))
    return previewWorkspace(DIR, request)
  }
}

test('coordinator: the control file written while the driver waited stops the workspace open and the integration; restart resumes once', { timeout: 30_000 }, async () => {
  for (const target of ['open', 'integrate'] as const) {
    const h = home()
    try {
      const o = planned(PATH)
      handOver(h, o)
      const performed: string[] = []
      const seen: string[] = []
      let fired = false
      const workspace = environmentWorkspace(performed, (request) => {
        if (request.op !== target || fired) return
        fired = true
        mkdirSync(coordFile(h, ''), { recursive: true })
        writeFileSync(coordFile(h, o.id + '.control'), 'pause')
      })
      const first = await startCoordinator(coordinator(h, o, { workspace }, seen)).done
      assert.equal(first.end, 'paused', target)
      assert.equal(performed.filter(p => p.startsWith(target + ':')).length, 0, target + ': nothing changed after the Pause was read')
      const second = await startCoordinator(coordinator(h, o, { workspace }, seen)).done
      assert.equal(second.end, 'done', target + ': ' + readRun(h, o.id).run.note)
      const back = normalizeOrchestration(readRun(h, o.id).run)!
      assert.ok(back.phases[0]!.tasks!.every(t => t.integration === 'integrated'), target)
      assert.equal(performed.filter(p => p.startsWith('open:')).length, 2, target + ': each folder opened once')
      assert.equal(performed.filter(p => p.startsWith('integrate:')).length, 2, target + ': each change integrated once')
      assert.equal(seen.filter(j => j === 'work').length, 2, target + ': no worker turn was replayed')
    } finally {
      rmSync(h, { recursive: true, force: true })
    }
  }
})

test('coordinator: a message in the inbox while the integration waited defers it; a run taken over meanwhile changes nothing', { timeout: 30_000 }, async () => {
  const h = home()
  try {
    const o = planned(PATH)
    handOver(h, o)
    const performed: string[] = []
    let fired = false
    const workspace = environmentWorkspace(performed, (request) => {
      if (request.op !== 'integrate' || fired) return
      fired = true
      mkdirSync(coordFile(h, o.id + '.inbox'), { recursive: true })
      writeFileSync(join(coordFile(h, o.id + '.inbox'), 'msg-c1.json'), JSON.stringify({ v: 1, id: 'msg-c1', text: 'Use the other table', goal: false, steer: false }))
    })
    const end = await startCoordinator(coordinator(h, o, { workspace })).done
    assert.equal(end.end, 'done')
    const back = normalizeOrchestration(readRun(h, o.id).run)!
    // The message was taken right before the first integration, which waited for the lead's answer.
    const first = performed.indexOf('integrate:' + back.phases[0]!.tasks![0]!.id)
    assert.ok(first > 0)
    assert.ok(back.messages?.[0]?.answered, 'the lead answered the message before anything was integrated')
    assert.ok(back.phases[0]!.tasks!.every(t => t.integration === 'integrated'))
    assert.equal(performed.filter(p => p.startsWith('integrate:')).length, 2)
  } finally {
    rmSync(h, { recursive: true, force: true })
  }

  const h2 = home()
  try {
    const o = planned(PATH)
    handOver(h2, o)
    const performed: string[] = []
    let fired = false
    const workspace = environmentWorkspace(performed, (request) => {
      if (request.op !== 'open' || fired) return
      fired = true
      // Resume on a desktop: it saved the run since, and the person's message makes the coordinator save too.
      const shared = new SharedFolders(h2)
      const now = shared.read('runs', o.id)!
      shared.put('runs', o.id, now.rev, now.rev + 10, JSON.stringify({ mango: 'orchestration', v: 1, driver: 'desktop-2', run: JSON.parse(now.text).run }))
      mkdirSync(coordFile(h2, o.id + '.inbox'), { recursive: true })
      writeFileSync(join(coordFile(h2, o.id + '.inbox'), 'msg-c2.json'), JSON.stringify({ v: 1, id: 'msg-c2', text: 'Mine now', goal: false, steer: false }))
    })
    const end = await startCoordinator(coordinator(h2, o, { workspace })).done
    assert.equal(end.end, 'lost')
    assert.equal(performed.filter(p => p.startsWith('open:')).length, 0, 'nothing opened once another computer drives the run')
  } finally {
    rmSync(h2, { recursive: true, force: true })
  }
})

for (const takeover of ['revision', 'owner']) test('coordinator: a silent change of ' + takeover + ' vetoes workspace dispatch without inbox traffic', async t => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const o = planned(PATH)
  handOver(h, o)
  const performed: string[] = []
  let replaced = false
  const workspace = environmentWorkspace(performed, request => {
    if (replaced || request.op !== 'open') return
    replaced = true
    if (takeover === 'owner') {
      writeFileSync(coordFile(h, o.id + '.owner'), '123456789\n')
      writeFileSync(coordFile(h, o.id + '.alive'), 'new owner')
    } else {
      const folders = new SharedFolders(h)
      const now = folders.read('runs', o.id)!
      assert.equal(folders.put('runs', o.id, now.rev, now.rev + 10, JSON.stringify({ ...JSON.parse(now.text), driver: 'desktop-2' })), 'ok')
    }
  })
  const end = await startCoordinator(coordinator(h, o, { workspace })).done
  assert.ok(replaced)
  assert.equal(performed.filter(p => p.startsWith('open:')).length, 0)
  assert.equal(end.end, 'lost')
  if (takeover === 'owner') assert.equal(readFileSync(coordFile(h, o.id + '.alive'), 'utf8'), 'new owner')
  else assert.equal(readRun(h, o.id).driver, 'desktop-2')
})

test('coordinator: publish, open and merge re-read the control file and inbox right before the command; Resume publishes the same revision once', { timeout: 60_000 }, async () => {
  const goal = ['Always create PRs.', 'Commit and push all changes.', 'Automatically merge the PRs'].join('\n')
  const deliver = async (target?: WorkflowAction['kind'], word?: 'pause' | 'stop') => {
    const h = home()
    const o = newOrchestration(PATH, { agent: 'claude', model: 'haiku', effort: 'low', mode: 'auto' }, 1000)
    o.goal = goal
    o.tracker = { kind: 'github', repo: 'you/shop' }
    o.personas[0]!.id = 'lead'
    startRun(o, 1000)
    handOver(h, o)
    const repo = mockRepository()
    const actions: string[] = []
    const seen: string[] = []
    let n = 0
    let fired = false
    const gh: GhExec = async (args, input) => {
      if (args[1] === 'graphql') {
        const number = Number(args.find(a => a.startsWith('number='))?.slice(7))
        return JSON.stringify({ data: { repository: { issue: { number, url: 'https://github.com/you/shop/issues/' + number, title: 'Phase', body: '', state: 'OPEN' } } } })
      }
      if (!input?.includes('"title"')) return ''
      return JSON.stringify({ number: ++n, html_url: 'https://github.com/you/shop/issues/' + n })
    }
    const workflow: Workflow = async (r, action, authorize) => {
      if (['checkout', 'publish', 'open', 'merge'].includes(action.kind)) {
        assert.equal(typeof authorize, 'function', action.kind + ' carries its authorization')
        if (action.kind === target && !fired) {
          fired = true
          mkdirSync(coordFile(h, ''), { recursive: true })
          writeFileSync(coordFile(h, o.id + '.control'), word ?? 'pause')
        }
        authorize!()
      }
      actions.push(action.kind)
      return repo.run(r ?? null, action)
    }
    const fake = adapter(seen)
    const committing: AgentAdapter = { id: 'claude', run(r) { if (mockJobOf(r.prompt) === 'build') repo.commit(); return fake.run(r) } }
    const opts = coordinator(h, o, { workflow, gh, push: async () => assert.fail('Unexpected HEAD push'), adapters: { claude: committing, codex: committing, opencode: committing } }, seen)
    const first = await startCoordinator(opts).done
    const again = async () => startCoordinator(opts).done
    return { h, o, first, actions, seen, again, saved: () => normalizeOrchestration(readRun(h, o.id).run)! }
  }
  const shape = (o: Orchestration) => o.phases.map(p => [p.delivery?.head, p.delivery?.pushed, p.delivery?.pull?.number, p.delivery?.merged])
  const baseline = await deliver()
  let published: unknown
  try {
    assert.equal(baseline.first.end, 'done', baseline.saved().note)
    assert.ok(baseline.saved().phases.every(p => p.delivery?.pushed && p.delivery.pull && p.delivery.merged))
    published = shape(baseline.saved())
  } finally {
    rmSync(baseline.h, { recursive: true, force: true })
  }
  for (const target of ['checkout', 'publish', 'open', 'merge'] as const) {
    for (const word of ['pause', 'stop'] as const) {
      const run = await deliver(target, word)
      const what = `${word} before ${target}`
      try {
        assert.equal(run.first.end, word === 'stop' ? 'stopped' : 'paused', what)
        assert.equal(run.actions.filter(a => a === target).length, 0, what + ': the command never ran')
        const end = await run.again()
        assert.equal(end.end, 'done', what + ': ' + run.saved().note)
        assert.deepEqual(run.seen, baseline.seen, what + ': no paid turn replayed')
        assert.equal(run.actions.filter(a => a === target).length, baseline.actions.filter(a => a === target).length, what)
        assert.deepEqual(shape(run.saved()), published, what + ': the same revisions published')
      } finally {
        rmSync(run.h, { recursive: true, force: true })
      }
    }
  }
})

/**
 * A run whose completion check found it incomplete (`complete: false`, nothing added), with the person's one manual
 * recheck requested: the check is its next job. Then its lead becomes `agent`.
 */
async function recheckable(agent: Orchestration['personas'][number]['agent']) {
  const o = newOrchestration(PATH, { agent: 'claude', model: 'haiku', effort: 'low', mode: 'auto' }, 1000)
  o.goal = 'A small shop'
  o.personas[0]!.id = 'lead'
  startRun(o, 1000)
  const end = await drive(o, {
    control: createControl(), save() {},
    async runTurn(_p, prompt) {
      const text = mockJobOf(prompt) === 'check' ? block('check', { complete: false, phases: [] }) : mockTeamReply(prompt) ?? 'ok'
      return { status: 'done', text }
    },
  })
  assert.notEqual(end.kind, 'done')
  assert.equal(o.outcome?.kind, 'incomplete')
  assert.ok(requestRecheck(o), 'the person may ask for one more check')
  o.personas[0]!.agent = agent
  return o
}

test('coordinator: a check that never started keeps the recheck; one whose CLI started and failed consumes it', { timeout: 30_000 }, async () => {
  // A provider persona without its key in the handoff: refused before anything started.
  const h = home()
  try {
    const o = await recheckable('deepseek')
    const checks = o.checks
    handOver(h, o)
    const seen: string[] = []
    const end = await startCoordinator(coordinator(h, o, {}, seen)).done
    assert.equal(end.end, 'paused')
    assert.deepEqual(seen, [], 'no CLI ran')
    const back = normalizeOrchestration(readRun(h, o.id).run)!
    assert.match(back.note ?? '', /No key for deepseek/)
    assert.equal(back.recheckRequested, true, 'the person\'s authorization is kept for Resume')
    assert.equal(back.checks, checks)
    // The key arrives with the next start: the one check runs.
    const keyed = await startCoordinator(coordinator(h, back, {
      handoff: { v: 1, providers: { deepseek: { name: 'DeepSeek', env: {}, key: 'sk-test-0123456789', keyVar: 'ANTHROPIC_AUTH_TOKEN' } } },
    }, seen)).done
    assert.notEqual(keyed.end, 'failed')
    assert.deepEqual(seen.filter(j => j === 'check'), ['check'])
    assert.equal(normalizeOrchestration(readRun(h, o.id).run)!.recheckRequested, undefined)
  } finally {
    rmSync(h, { recursive: true, force: true })
  }

  // The provider's environment could not be prepared: every process start was refused.
  const h2 = home()
  try {
    const o = await recheckable('claude')
    handOver(h2, o)
    const seen: string[] = []
    const end = await startCoordinator(coordinator(h2, o, { spawnFor: () => async () => { throw new Error('The provider environment is incomplete') } }, seen)).done
    assert.equal(end.end, 'paused')
    assert.deepEqual(seen, ['check'], 'the adapter was entered, but no process started')
    assert.equal(normalizeOrchestration(readRun(h2, o.id).run)!.recheckRequested, true)
  } finally {
    rmSync(h2, { recursive: true, force: true })
  }

  // The CLI started and the turn failed: it may have run, so Resume never replays it.
  const h3 = home()
  try {
    const o = await recheckable('claude')
    handOver(h3, o)
    const seen: string[] = []
    const crashing = adapter(seen, prompt => mockJobOf(prompt) === 'check')
    const end = await startCoordinator(coordinator(h3, o, { adapters: { claude: crashing, codex: crashing, opencode: crashing } }, seen)).done
    assert.equal(end.end, 'paused')
    assert.deepEqual(seen, ['check'])
    const back = normalizeOrchestration(readRun(h3, o.id).run)!
    assert.equal(back.recheckRequested, undefined, 'the authorization was spent')
    assert.equal(back.recheckInFlight, undefined)
  } finally {
    rmSync(h3, { recursive: true, force: true })
  }
})

test('coordinator: a CLI the environment lacks is refused as never started', async () => {
  const h = home()
  try {
    const o = await recheckable('claude')
    handOver(h, o)
    const end = await startCoordinator(coordinator(h, o, { adapters: {} })).done
    assert.equal(end.end, 'paused')
    const back = normalizeOrchestration(readRun(h, o.id).run)!
    assert.match(back.note ?? '', /cannot run here/)
    assert.equal(back.recheckRequested, true)
  } finally {
    rmSync(h, { recursive: true, force: true })
  }
})
