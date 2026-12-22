/**
 * The coordinator's ownership boundaries: a run another computer drives is never taken, nothing is written after the run
 * was lost, a transient busy save never strands an accepted answer, and a Stop during an ordinary push publishes nothing.
 *
 *   node --test tests/coordinatorOwnership.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentAdapter, AgentRunOptions } from '../app/agents/types.ts'
import type { Orchestration } from '../app/types/orchestration.ts'
import { newOrchestration, normalizeOrchestration, startRun } from '../app/utils/orchestration.ts'
import { mockTeamReply } from '../app/utils/mockTeam.ts'
import { runOutcome } from '../app/utils/runFacts.ts'
import type { CoordinatorStore } from '../app/coordinator/store.ts'
import { ENVIRONMENT, startCoordinator, type CoordinatorOptions } from '../app/coordinator/coordinator.ts'
import { SharedFolders, diskStore } from '../app/coordinator/shared.ts'
import { pushRun } from '../app/coordinator/tracker.ts'

const DIR = '/home/agent/work/shop'
const PATH = `env://@${DIR}`
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms))

function home(t: { after(fn: () => void): void }) {
  const h = mkdtempSync(join(tmpdir(), 'mango-own-'))
  t.after(() => rmSync(h, { recursive: true, force: true }))
  return h
}

function lead(): Orchestration {
  const o = newOrchestration(PATH, { agent: 'claude', model: 'haiku', effort: 'low', mode: 'auto' }, 1000)
  o.title = 'Shop'
  o.goal = 'A small shop'
  o.personas[0]!.id = 'lead'
  o.settings.reviewRounds = 1
  return o
}

function handOver(h: string, o: Orchestration, driver: string | null = ENVIRONMENT) {
  startRun(o, 1000)
  new SharedFolders(h).put('runs', o.id, 0, 1000, JSON.stringify({ mango: 'orchestration', v: 1, driver, run: o }))
}

/** Answers each job as the preview's team does; `before` runs right before the turn ends. */
function fake(opts: { seen?: AgentRunOptions[]; before?: () => void } = {}): AgentAdapter {
  return {
    id: 'claude',
    run(o) {
      opts.seen?.push(o)
      let over = false
      const end = (status: 'done' | 'stopped') => {
        if (over) return
        over = true
        if (status === 'done') {
          o.emit({ type: 'text', id: 'x', text: mockTeamReply(o.prompt) ?? 'ok' })
          opts.before?.()
        }
        o.emit({ type: 'turn-end', status })
      }
      void (async () => {
        if (o.spawn) await o.spawn(['-p'], { onLine() {} })
        o.emit({ type: 'session', sessionId: o.sessionId ?? 's-1' })
        setTimeout(() => end('done'), 1)
      })()
      return { respondApproval() {}, interrupt() { end('stopped') } }
    },
  }
}

function options(h: string, o: Orchestration, adapter: AgentAdapter, more: Partial<CoordinatorOptions> = {}): CoordinatorOptions & { lines: string[] } {
  const lines: string[] = []
  return {
    runId: o.id, dir: DIR, host: '@', store: diskStore(h, o.id), handoff: { v: 1, providers: {} },
    adapters: { claude: adapter, codex: adapter, opencode: adapter },
    spawnFor: () => async () => ({ async write() {}, async closeStdin() {}, async kill() {} }),
    log: l => lines.push(l), controlPollMs: 10, aliveMs: 20, beatMs: 60_000, chatSaveMs: 5,
    lines,
    ...more,
  }
}

const readRun = (h: string, id: string) => JSON.parse(readFileSync(join(h, '.local/share/mango/runs', `${id}.json`), 'utf8'))
const coordFile = (h: string, name: string) => join(h, '.local/share/mango/coordinator', name)

test('a delayed coordinator never takes a running run another desktop drives', async t => {
  const h = home(t)
  const o = lead()
  handOver(h, o, 'other-desktop')
  const before = readFileSync(join(h, '.local/share/mango/runs', `${o.id}.json`), 'utf8')
  const seen: AgentRunOptions[] = []
  const end = await startCoordinator(options(h, o, fake({ seen }))).done
  assert.equal(end.code, 2)
  assert.equal(seen.length, 0, 'no turn dispatched')
  assert.equal(readFileSync(join(h, '.local/share/mango/runs', `${o.id}.json`), 'utf8'), before, 'the copy there is untouched')
  assert.equal(readRun(h, o.id).driver, 'other-desktop')
})

test('handed over, legacy and released runs are still driven', async t => {
  for (const driver of [ENVIRONMENT, null]) {
    const h = home(t)
    const o = lead()
    handOver(h, o, driver)
    assert.equal((await startCoordinator(options(h, o, fake())).done).end, 'done', String(driver))
  }
  // A paused copy names nobody driving it now, whoever saved it last.
  const h = home(t)
  const o = lead()
  startRun(o, 1000)
  o.status = 'paused'
  new SharedFolders(h).put('runs', o.id, 0, 1000, JSON.stringify({ mango: 'orchestration', v: 1, driver: 'other-desktop', run: o }))
  assert.equal((await startCoordinator(options(h, o, fake())).done).end, 'done')
})

for (const how of ['owner', 'revision'] as const) {
  test(`no chat is saved after the run was lost (${how})`, async t => {
    const h = home(t)
    const o = lead()
    handOver(h, o)
    const disk = diskStore(h, o.id)
    let owned = true
    const after: string[] = []
    const store: CoordinatorStore = {
      ...disk,
      owns: () => owned && (disk.owns?.() ?? true),
      put(kind, id, base, rev, data, checkpoint) {
        if (!owned || lostRev) after.push(kind)
        return disk.put(kind, id, base, rev, data, checkpoint)
      },
    }
    let lostRev = false
    const adapter = fake({
      before() {
        if (how === 'owner') { owned = false; return }
        // Another computer saved the run since: its copy stands.
        const raw = readRun(h, o.id)
        new SharedFolders(h).put('runs', o.id, disk.rev('runs', o.id)!, Date.now() + 60_000, JSON.stringify({ ...raw, driver: 'other' }))
        lostRev = true
      },
    })
    const end = await startCoordinator(options(h, o, adapter, { store, controlPollMs: 60_000, aliveMs: 60_000 })).done
    assert.equal(end.end, 'lost')
    assert.deepEqual(after, [], 'nothing written after the loss')
  })
}

test('an accepted answer whose save was busy is retried and wakes the run exactly once', { timeout: 15000 }, async t => {
  const h = home(t)
  const o = lead()
  o.personas[0]!.agent = 'codex'
  o.settings.planFirst = true
  o.settings.where = 'environment'
  handOver(h, o)
  const disk = diskStore(h, o.id)
  let busy = 0
  let armed = false
  const store: CoordinatorStore = {
    ...disk,
    put(kind, id, base, rev, data, checkpoint) {
      if (armed && kind === 'runs' && JSON.parse(data).run.decisions?.some((d: { status: string }) => d.status === 'answered')) {
        armed = false
        busy++
        return 'busy'
      }
      return disk.put(kind, id, base, rev, data, checkpoint)
    },
  }
  const seen: AgentRunOptions[] = []
  const handle = startCoordinator(options(h, o, fake({ seen }), { store }))
  t.after(async () => { handle.terminate(); await handle.done })
  for (let i = 0; i < 300 && !readRun(h, o.id).run.waiting; i++) await tick()
  const asleep = readRun(h, o.id).run as Orchestration
  assert.equal(asleep.waiting, true)
  const d = asleep.decisions!.find(x => x.status === 'pending')!
  armed = true
  const inbox = coordFile(h, o.id + '.inbox')
  mkdirSync(inbox, { recursive: true })
  writeFileSync(join(inbox, 'approve.json'), JSON.stringify({ id: 'approve', text: 'answer',
    payload: { kind: 'answer', id: d.id, revision: d.revision, answer: '', action: 'approve' } }))
  for (let i = 0; i < 400 && readRun(h, o.id).run.status === 'running'; i++) await tick()
  assert.equal(busy, 1)
  const result = readRun(h, o.id).run as Orchestration
  assert.equal(result.status, 'done', result.note)
  assert.equal(result.plan?.approved, d.revision)
  assert.equal(seen.filter(x => x.mode === 'plan').length, 1, 'one plan turn')
  assert.equal(seen.filter(x => x.mode !== 'plan').length > 0, true, 'the build ran')
})

test('a Stop during the ordinary push\'s status read publishes nothing and keeps the push owed', { timeout: 15000 }, async t => {
  const h = home(t)
  const o = lead()
  o.tracker = { kind: 'github', repo: 'you/shop', push: true }
  handOver(h, o)
  let n = 0
  const gh = async (args: string[], input?: string) => {
    if (args[1] === 'graphql') return JSON.stringify({ data: { repository: { issue: { number: 1, url: 'https://github.com/you/shop/issues/1', title: 'x', body: '', state: 'OPEN', comments: { nodes: [] } } } } })
    if (input?.includes('"title"')) { n++; return JSON.stringify({ number: n, html_url: `https://github.com/you/shop/issues/${n}` }) }
    return ''
  }
  const pushes: string[][] = []
  const lines: string[] = []
  const git = async (args: string[]) => {
    if (args[0] === 'remote') return 'https://github.com/you/shop.git\n'
    if (args[0] === 'status') {
      mkdirSync(coordFile(h, ''), { recursive: true })
      writeFileSync(coordFile(h, o.id + '.control'), 'stop')
      // The coordinator reads the control file while the status read is under way.
      for (let i = 0; i < 100 && !lines.includes('Asked to stop.'); i++) await tick()
      assert.ok(lines.includes('Asked to stop.'))
      return '# branch.head main\n# branch.upstream origin/main\n'
    }
    if (args.includes('push')) pushes.push(args)
    return ''
  }
  const opts = options(h, o, fake(), { gh, push: (repo, authorize) => pushRun(repo, git, authorize) })
  opts.log = l => lines.push(l)
  const end = await startCoordinator(opts).done
  assert.deepEqual(pushes, [], 'no push after the Stop')
  assert.equal(end.end, 'stopped')
  const saved = normalizeOrchestration(readRun(h, o.id).run)!
  assert.equal(saved.status, 'paused')
  assert.equal(saved.tracker!.pushPending, true)
  assert.equal(runOutcome(saved), 'stopped')
})

test('pushRun calls the authorization right before the push, after its reads', async () => {
  const calls: string[] = []
  const git = async (args: string[]) => {
    calls.push(args[0] === '-c' ? 'push' : args[0]!)
    return args[0] === 'remote' ? 'https://github.com/you/shop.git\n' : args[0] === 'status' ? '# branch.head main\n' : ''
  }
  await pushRun('you/shop', git, () => { calls.push('authorize') })
  assert.deepEqual(calls, ['remote', 'status', 'authorize', 'push'])
  calls.length = 0
  await assert.rejects(pushRun('you/shop', git, () => { throw new Error('Stopped') }), /Stopped/)
  assert.deepEqual(calls, ['remote', 'status'])
})
