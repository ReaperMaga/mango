/**
 * The coordinator (`app/coordinator/`) with fake adapters and a temporary folder as the agent user's home.
 *
 *   node --test tests/coordinator.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentAdapter, AgentRunOptions } from '../app/agents/types.ts'
import { screenServer } from '../app/agents/screen.ts'
import type { Orchestration } from '../app/types/orchestration.ts'
import { addMessage, newOrchestration, newPersona, nextJob, normalizeOrchestration, requestRecheck, resume, startRun } from '../app/utils/orchestration.ts'
import { createControl, drive } from '../app/utils/orchestrationEngine.ts'
import { runEnvelope, sharedRunView } from '../app/utils/sharedRuns.ts'
import { runOutcome } from '../app/utils/runFacts.ts'
import type { CoordinatorStore } from '../app/coordinator/store.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import { ENVIRONMENT, startCoordinator, type CoordinatorOptions } from '../app/coordinator/coordinator.ts'
import { SharedFolders, diskStore, diskTemp } from '../app/coordinator/shared.ts'
import { CLEARED, parseHandoff, providerSpawn } from '../app/coordinator/providers.ts'
import { ghTracker, issueThreadFrom, originRepo, pushRun } from '../app/coordinator/tracker.ts'
import { creationMarker } from '../app/utils/orchestrationTracker.ts'
import { reopens } from '../app/utils/runUnattended.ts'
import { startTurn } from '../app/coordinator/turn.ts'

const DIR = '/home/agent/work/shop'
const PATH = `env://@${DIR}`
const KEY = 'sk-secret-0123456789abcdef'

function home() {
  return mkdtempSync(join(tmpdir(), 'mango-coord-'))
}

test('scratch builds leave a memory-backed temp directory only when disk storage is available', t => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const dir = join(h, '.cache', 'mango', 'tmp')
  const ram = 0x01021994, disk = 0xef53
  assert.equal(diskTemp(h, '/custom', () => disk), undefined)
  assert.ok(!existsSync(dir))
  assert.equal(diskTemp(h, '/tmp', path => path === '/tmp' ? ram : disk), dir)
  assert.ok(existsSync(dir))
  assert.equal(diskTemp(h, '/tmp', () => ram), undefined)
  assert.equal(diskTemp(h, '/tmp', () => { throw Error('unavailable') }), undefined)
})

test('the coordinator copies a phase picture before its source changes and refuses non-images', async (t) => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const store = diskStore(h, 'run')
  const source = join(h, 'preview.png')
  const bytes = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(128 * 1024, 42)])
  writeFileSync(source, bytes)
  const file = await store.saveScreenshot!(h, 'preview.png')
  writeFileSync(source, 'unrelated text')
  await assert.rejects(store.saveScreenshot!(h, 'preview.png'))
  assert.deepEqual(readFileSync(file.path), bytes)
  assert.equal(file.mime, 'image/png')
  assert.equal(file.path, join(h, '.local', 'share', 'mango', 'attachments', file.id, 'phase.png'))
})

function team(workers = 1, reviewers = 1): Orchestration {
  const o = newOrchestration(PATH, { agent: 'claude', model: 'haiku', effort: 'low', mode: 'auto' }, 1000)
  o.title = 'Shop'
  o.goal = 'A small shop'
  o.personas[0]!.id = 'lead'
  for (let i = 0; i < workers; i++) o.personas.push({ ...newPersona('worker', { agent: 'codex', model: 'default' }, 'builder'), id: `w${i}`, name: `Worker ${i}` })
  for (let i = 0; i < reviewers; i++) o.personas.push({ ...newPersona('reviewer', { agent: 'claude', model: 'haiku' }), id: `r${i}`, name: `Reviewer ${i}` })
  o.settings.reviewRounds = 1
  return o
}

/** Puts the run where a desktop leaves it before starting the coordinator: running, driver `environment`. */
function handOver(h: string, o: Orchestration, driver = ENVIRONMENT, rev = 1000) {
  startRun(o, 1000)
  new SharedFolders(h).put('runs', o.id, 0, rev, JSON.stringify({ mango: 'orchestration', v: 1, driver, run: o }))
}

/** A fake CLI: answers each job as the preview's simulated team does, after `delay` ms; `hold` keeps a turn open. */
function fake(opts: { delay?: number; hold?: (prompt: string) => boolean; seen?: AgentRunOptions[]; reply?: (prompt: string) => string | undefined } = {}): AgentAdapter {
  let n = 0
  return {
    id: 'claude',
    run(o) {
      opts.seen?.push(o)
      let over = false
      const end = (status: 'done' | 'stopped') => {
        if (over) return
        over = true
        if (status === 'done') {
          o.emit({ type: 'text', id: 'x', text: opts.reply?.(o.prompt) ?? mockTeamReply(o.prompt) ?? 'ok' })
          o.emit({ type: 'usage', usage: { input: 100, output: 10 } })
        }
        o.emit({ type: 'turn-end', status })
      }
      void (async () => {
        if (o.spawn) await o.spawn(['-p'], { onLine() {} })
        o.emit({ type: 'session', sessionId: o.sessionId ?? `s-${++n}` })
        o.emit({ type: 'tool-start', id: 't1', tool: 'read', target: 'src/app.ts' })
        o.emit({ type: 'tool-end', id: 't1', status: 'ok' })
        if (opts.hold?.(o.prompt)) return
        setTimeout(() => end('done'), opts.delay ?? 1)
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

test('the team gets the screenshot tool when the environment has one', async () => {
  for (const has of [true, false]) {
    const h = home()
    const o = team(0, 0)
    o.settings.where = 'environment'
    startRun(o)
    handOver(h, o)
    const seen: AgentRunOptions[] = []
    await startCoordinator(options(h, o, fake({ seen }), { hasScreen: () => has })).done
    assert.ok(seen.length)
    for (const run of seen) assert.deepEqual(run.mcpServers, has ? [screenServer()] : undefined)
  }
})

test('every checkpoint of a follow-up that adds work recovers locally and in the coordinator', async t => {
  const o = team(0, 0)
  o.settings.where = 'environment'
  startRun(o)
  const runTurn = async (_: string, prompt: string) => ({ status: 'done' as const, text: mockTeamReply(prompt)! })
  assert.equal((await drive(o, { runTurn, control: createControl(), save() {} })).kind, 'done')
  assert.equal(o.format, 2)
  o.outcome = { kind: 'complete', at: o.endedAt! }
  const count = o.phases.length
  const control = createControl()
  const snapshots = new Set<string>()
  function save() {
    snapshots.add(JSON.stringify(o))
    if (o.phases.length > count) control.pause()
  }
  assert.ok(addMessage(o, 'Add a phase for CSV export'))
  save()
  resume(o)
  save()
  assert.equal((await drive(o, { runTurn, control, save, async checkpoint() { save() } })).kind, 'paused')
  save()
  assert.equal(o.phases.length, count + 1)
  assert.equal(o.outcome, undefined)
  for (const json of snapshots) {
    const raw = JSON.parse(json)
    if (raw.phases.length > count) {
      assert.equal(raw.outcome, undefined)
      assert.equal(raw.lastCheck, undefined)
      assert.equal(raw.checks, 0)
      assert.equal(raw.summary, undefined)
    }
    for (const view of [normalizeOrchestration(raw), sharedRunView({ raw, driver: ENVIRONMENT }, true)]) {
      assert.ok(view)
      assert.deepEqual(nextJob(view), nextJob(raw))
    }
    const h = home()
    t.after(() => rmSync(h, { recursive: true, force: true }))
    new SharedFolders(h).put('runs', o.id, 0, 1000, runEnvelope(json, ENVIRONMENT, o.format))
    // No control is sent here, and the coordinator reads the control file at each checkpoint anyway: the 10 ms poll
    // and 20 ms heartbeat only added timer interleavings (and file writes) that this recovery does not depend on.
    const opts = options(h, o, fake(), { controlPollMs: 60_000, aliveMs: 60_000 })
    const result = await startCoordinator(opts).done
    // A failure names its cause: the saved note and the coordinator's log (a refused or failed save shows there).
    assert.equal(result.end, 'done', JSON.stringify({ note: readRun(h, o.id).run.note, code: readRun(h, o.id).run.noteCode, lines: opts.lines }))
    const finished = readRun(h, o.id).run
    assert.equal(finished.phases.length, count + 1)
    assert.equal(finished.checks, 1)
    assert.equal(finished.lastCheck, 'complete')
  }
})

test('a live coordinator waits read-only for a decision, rejects a stale answer and resumes once', { timeout: 12000 }, async t => {
  const h = home()
  const o = team(0, 0)
  o.personas[0]!.agent = 'codex'
  o.settings.planFirst = true
  o.settings.where = 'environment'
  handOver(h, o)
  const seen: AgentRunOptions[] = []
  const handle = startCoordinator(options(h, o, fake({ seen })))
  t.after(async () => { handle.terminate(); await handle.done; rmSync(h, { recursive: true, force: true }) })
  for (let i = 0; i < 250 && !readRun(h, o.id).run.waiting; i++) await tick()
  const proposal = readRun(h, o.id).run as Orchestration
  assert.equal(proposal.status, 'running')
  assert.equal(proposal.waiting, true)
  assert.deepEqual(seen.map(turn => turn.mode), ['plan'])
  const d = proposal.decisions!.find(d => d.status === 'pending')!
  const folder = coordFile(h, o.id + '.inbox')
  mkdirSync(folder, { recursive: true })
  const approve = (id: string, revision: number) => writeFileSync(join(folder, id + '.json'), JSON.stringify({
    id, text: 'answer', payload: { kind: 'answer', id: d.id, revision, answer: '', action: 'approve' },
  }))
  approve('stale', d.revision + 1)
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(seen.length, 1)
  approve('desktop', d.revision)
  approve('mobile', d.revision)
  for (let i = 0; i < 300 && readRun(h, o.id).run.status === 'running'; i++) await tick()
  const result = readRun(h, o.id).run as Orchestration
  assert.equal(result.status, 'done', result.note)
  assert.equal(result.plan?.approved, d.revision)
  assert.equal(result.decisions?.filter(d => d.status === 'answered').length, 1)
  assert.equal(result.receipts?.find(r => r.id === 'stale')?.accepted, false)
  assert.equal(result.receipts?.filter(r => r.accepted).length, 1)
  assert.equal(result.receipts?.length, 3)
  assert.equal(seen.filter(turn => turn.mode === 'plan').length, 1)
})
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms))

test('the coordinator gives every fresh conversation the goal files already in its environment', async (t) => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const o = team()
  o.settings.reviewRounds = 2 // The simulated reviewer requests a fix, then rechecks it.
  const path = '/home/agent/.local/share/mango/attachments/spec/brief.txt'
  o.goalAttachments = [{ id: 'spec', name: 'brief.txt', path, kind: 'file', mime: 'text/plain', size: 20 }]
  handOver(h, o)
  const seen: AgentRunOptions[] = []
  assert.equal((await startCoordinator(options(h, o, fake({ seen }))).done).end, 'done')
  assert.deepEqual(readRun(h, o.id).run.goalAttachments, o.goalAttachments)
  assert.ok(seen.some(turn => turn.sessionId))
  assert.ok(seen.filter(turn => !turn.sessionId).length > o.personas.length)
  for (const turn of seen) assert.equal(turn.prompt.includes(path), !turn.sessionId)
})

for (const event of ['noProgress', 'checkLimit', 'goal', 'stop'] as const) {
  test('the coordinator releases ownership at the check boundary for ' + event, { timeout: 8000 }, async t => {
    const h = home()
    const o = team(0, 0)
    handOver(h, o)
    const seen: AgentRunOptions[] = []
    let checks = 0
    const adapter = fake({ seen, reply(prompt) {
      if (mockJobOf(prompt) !== 'check') return
      checks++
      if (event === 'stop') {
        writeFileSync(coordFile(h, o.id + '.control'), 'stop')
        return 'malformed'
      }
      if (event === 'goal') {
        const inbox = coordFile(h, o.id + '.inbox')
        mkdirSync(inbox, { recursive: true })
        writeFileSync(join(inbox, 'msg-new.json'), JSON.stringify({ v: 1, id: 'msg-new', text: 'Replace the goal', goal: true }))
        return 'malformed'
      }
      const phases = event === 'checkLimit' ? [{ title: 'More ' + checks, goal: 'More work' }] : []
      return '```mango-check\n' + JSON.stringify({ complete: false, phases }) + '\n```'
    } })
    const opts = options(h, o, adapter, { controlPollMs: 60_000 })
    const handle = startCoordinator(opts)
    t.after(async () => { handle.terminate(); await handle.done; rmSync(h, { recursive: true, force: true }) })
    assert.equal((await handle.done).end, event === 'stop' ? 'stopped' : 'paused')
    const saved = readRun(h, o.id).run
    assert.equal(saved.status, 'paused')
    assert.equal(saved.waiting, undefined)
    assert.equal(saved.summary, undefined)
    assert.ok(!seen.some(turn => ['wrap', 'repair'].includes(mockJobOf(turn.prompt) ?? '')))
    if (event === 'goal' || event === 'stop') {
      assert.equal(saved.checks, 0)
      if (event === 'goal') {
        assert.equal(saved.goal, 'Replace the goal')
        assert.equal(saved.messages[0].answered, undefined)
      } else assert.equal(saved.noteCode.code, 'stopped')
    } else {
      assert.equal(saved.outcome.kind, 'incomplete')
      assert.equal(saved.outcome.reason, event)
      const count = seen.length
      assert.equal((await startCoordinator(opts).done).end, 'paused')
      assert.equal(seen.length, count)
      const held = normalizeOrchestration(readRun(h, o.id).run)!
      assert.equal(requestRecheck(held), event === 'noProgress')
      if (event === 'noProgress') {
        const folders = new SharedFolders(h)
        const rev = folders.rev('runs', o.id)!
        assert.equal(folders.put('runs', o.id, rev, rev + 1, runEnvelope(JSON.stringify(held), null, held.format)), 'ok')
        assert.equal((await startCoordinator(opts).done).end, 'paused')
        assert.deepEqual(seen.slice(count).map(turn => mockJobOf(turn.prompt)), ['check'])
        assert.equal(readRun(h, o.id).run.checks, 2)
        assert.equal((await startCoordinator(opts).done).end, 'paused')
        assert.equal(seen.length, count + 1)
      }
    }
  })
}

test('a follow-up arriving during wrap-up reaches the lead before the next inbox poll', async (t) => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const o = team(0, 0)
  handOver(h, o)
  const adapter = fake({ reply: prompt => mockJobOf(prompt) === 'check' ? '{"complete":true}' : undefined, hold(prompt) {
    if (/^The work is finished/m.test(prompt)) {
      const inbox = coordFile(h, `${o.id}.inbox`)
      mkdirSync(inbox, { recursive: true })
      writeFileSync(join(inbox, 'msg-last.json'), JSON.stringify({ v: 1, id: 'msg-last', text: 'What did you test?' }))
    }
    return false
  } })
  const opts = options(h, o, adapter, { controlPollMs: 60_000 })
  assert.equal((await startCoordinator(opts).done).end, 'done')
  const back = readRun(h, o.id).run
  assert.equal(back.messages[0].id, 'msg-last')
  assert.ok(back.messages[0].answered)
})

test('a whole run in the environment: the run and its chats are written as a desktop would, with rising revisions', async () => {
  const h = home()
  const o = team()
  o.settings.reviewRounds = 2
  handOver(h, o)
  const revs: number[] = []
  const folders = new SharedFolders(h)
  const opts = options(h, o, fake())
  const handle = startCoordinator(opts)
  const watch = setInterval(() => { const r = folders.rev('runs', o.id); if (r && r !== revs.at(-1)) revs.push(r) }, 2)
  const end = await handle.done
  clearInterval(watch)
  assert.deepEqual(end, { code: 0, end: 'done' })
  const env = readRun(h, o.id)
  assert.equal(env.mango, 'orchestration-v2')
  assert.equal(env.driver, ENVIRONMENT)
  const back = normalizeOrchestration(env.run)!
  assert.equal(back.status, 'done')
  assert.equal(back.projectPath, PATH)
  for (const phase of back.phases) {
    const fix = phase.tasks!.find(t => t.fix?.round === 0)!
    assert.equal(fix.persona, 'w0')
    assert.equal(fix.status, 'done')
    assert.ok(phase.rounds[0]!.delegated && phase.rounds[0]!.fixed)
    assert.equal(phase.rounds[1]!.reviews[0]!.verdict, 'approve')
  }
  assert.ok(revs.length > 3 && revs.every((r, i) => i === 0 || r > revs[i - 1]!), String(revs))
  // Each persona's chat, as the desktop keeps them.
  for (const p of back.personas) {
    const id = back.chats[p.id]!
    const t = JSON.parse(readFileSync(join(h, '.local/share/mango/chats', `${id}.json`), 'utf8'))
    assert.deepEqual(t.team, { run: o.id, persona: p.id })
    assert.equal(t.projectPath, PATH)
    assert.equal(t.mode, 'auto')
    assert.ok(t.sessionId)
    assert.ok(t.messages.some((m: any) => m.role === 'user' && m.fromAgent))
    const replies = t.messages.filter((m: any) => m.role === 'agent' && m.outcome)
    assert.ok(replies.length && replies.every((m: any) => m.outcome === 'done' && m.usage && m.elapsedMs >= 0))
    assert.ok(replies[0].parts.some((x: any) => x.type === 'tool' && x.status === 'ok'))
    assert.ok(/^\d+\n$/.test(readFileSync(join(h, '.local/share/mango/chats', `${id}.at`), 'utf8')))
    assert.equal(t.status, 'working')
  }
  // Fresh conversations per phase: the lead's chat says so.
  const lead = JSON.parse(readFileSync(join(h, '.local/share/mango/chats', `${back.chats.lead}.json`), 'utf8'))
  assert.ok(lead.messages.some((m: any) => m.parts.some((x: any) => x.type === 'notice' && /New conversation for phase 2/.test(x.text))))
  // Nothing left behind but the files desktops read.
  assert.ok(!existsSync(coordFile(h, `${o.id}.alive`)))
  assert.ok(!readdirSync(join(h, '.local/share/mango/runs')).some(f => f.endsWith('.tmp')))
  rmSync(h, { recursive: true })
})

test('pause through the control file lets the turn finish; stop interrupts it; both save a truthful status', async () => {
  for (const word of ['pause', 'stop'] as const) {
    const h = home()
    const o = team(0, 0)
    handOver(h, o)
    let release: (() => void) | null = null
    let planned = false
    const adapter = fake({ hold: p => /Plan the work/.test(p) && !planned })
    const base = adapter.run.bind(adapter)
    adapter.run = (opts) => {
      const r = base(opts)
      if (/Plan the work/.test(opts.prompt) && !planned) release = () => { planned = true; opts.emit({ type: 'text', id: 'x', text: mockTeamReply(opts.prompt)! }); opts.emit({ type: 'turn-end', status: 'done' }) }
      return r
    }
    const handle = startCoordinator(options(h, o, adapter))
    while (!release) await tick()
    assert.ok(existsSync(coordFile(h, `${o.id}.alive`)))
    writeFileSync(coordFile(h, `${o.id}.control`), `${word}\n`)
    if (word === 'pause') { while (existsSync(coordFile(h, `${o.id}.control`))) await tick(); release!() }
    const end = await handle.done
    const run = normalizeOrchestration(readRun(h, o.id).run)!
    assert.equal(run.status, 'paused')
    assert.ok(!existsSync(coordFile(h, `${o.id}.control`)), 'removed once acted on')
    assert.ok(!existsSync(coordFile(h, `${o.id}.alive`)))
    if (word === 'pause') {
      assert.deepEqual(end, { code: 0, end: 'paused' })
      assert.equal(run.planned, true, 'the plan in flight was applied')
    } else {
      assert.deepEqual(end, { code: 0, end: 'stopped' })
      assert.equal(run.noteCode?.code, 'stopped')
      assert.equal(run.planned, undefined, 'the stopped turn was dropped')
    }
    rmSync(h, { recursive: true })
  }
})

test('a desktop\'s newer save of the run wins: the coordinator stops and writes nothing more', async () => {
  const h = home()
  const o = team(0, 0)
  handOver(h, o)
  let hold = true
  const handle = startCoordinator(options(h, o, fake({ hold: () => hold }), { beatMs: 100 }))
  const folders = new SharedFolders(h)
  while (!readdirSync(join(h, '.local/share/mango/chats')).length) await tick()
  // Another computer took the run over (Resume there): its save is newer.
  const theirs = JSON.parse(JSON.stringify(o))
  theirs.title = 'Taken over'
  folders.put('runs', o.id, folders.rev('runs', o.id)!, Date.now() + 60_000, JSON.stringify({ mango: 'orchestration', v: 1, driver: 'other-computer', run: theirs }))
  hold = false
  // The next save the coordinator tries is refused.
  const end = await handle.done
  assert.deepEqual(end, { code: 0, end: 'lost' })
  const env = readRun(h, o.id)
  assert.equal(env.driver, 'other-computer')
  assert.equal(env.run.title, 'Taken over')
  rmSync(h, { recursive: true })
})

test('SIGTERM stops the team and saves the run paused; an unreadable run is left alone', async () => {
  const h = home()
  const o = team(0, 0)
  handOver(h, o)
  const handle = startCoordinator(options(h, o, fake({ hold: () => true })))
  while (!readdirSync(join(h, '.local/share/mango/chats')).length) await tick()
  handle.terminate()
  assert.deepEqual(await handle.done, { code: 0, end: 'stopped' })
  assert.equal(normalizeOrchestration(readRun(h, o.id).run)!.status, 'paused')
  assert.equal(readRun(h, o.id).run.noteCode.code, 'stopped')

  // An unattended one was not stopped by the person: a desktop that sees it starts it again.
  const down = home()
  const alone = team(0, 0)
  alone.settings.unattended = true
  handOver(down, alone)
  const going = startCoordinator(options(down, alone, fake({ hold: () => true })))
  while (!readdirSync(join(down, '.local/share/mango/chats')).length) await tick()
  going.terminate()
  await going.done
  const left = normalizeOrchestration(readRun(down, alone.id).run)!
  assert.deepEqual([left.status, left.noteCode?.code, reopens(left, Date.now())], ['paused', 'coordinatorGone', true])

  const bad = home()
  mkdirSync(join(bad, '.local/share/mango/runs'), { recursive: true })
  writeFileSync(join(bad, '.local/share/mango/runs', 'o-bad.json'), '{not json')
  const lines: string[] = []
  const end = await startCoordinator({ ...options(bad, { ...o, id: 'o-bad' }, fake()), store: diskStore(bad, 'o-bad'), log: l => lines.push(l) }).done
  assert.deepEqual(end, { code: 2, end: 'unreadable' })
  assert.equal(readFileSync(join(bad, '.local/share/mango/runs', 'o-bad.json'), 'utf8'), '{not json')
  // Another folder's run is not driven either.
  const other = home()
  handOver(other, o)
  assert.deepEqual(await startCoordinator({ ...options(other, o, fake()), dir: '/elsewhere' }).done, { code: 2, end: 'unreadable' })
  rmSync(h, { recursive: true }); rmSync(bad, { recursive: true }); rmSync(other, { recursive: true })
})

test('a failing turn pauses the run with its note; the run never stays running', async () => {
  const h = home()
  const o = team(0, 0)
  handOver(h, o)
  const broken: AgentAdapter = { id: 'claude', run(opts) { setTimeout(() => opts.emit({ type: 'turn-end', status: 'error', error: 'Not signed in' }), 1); return { respondApproval() {}, interrupt() {} } } }
  const end = await startCoordinator(options(h, o, broken)).done
  assert.deepEqual(end, { code: 0, end: 'paused' })
  const run = normalizeOrchestration(readRun(h, o.id).run)!
  assert.equal(run.status, 'paused')
  assert.equal(run.noteCode?.code, 'turnError')
  rmSync(h, { recursive: true })
})

test('a turn that hangs is stopped and sent again when the run decides for itself; otherwise it is left alone', async () => {
  for (const unattended of [true, undefined]) {
    const h = home()
    const o = team(1, 0)
    o.settings.unattended = unattended
    handOver(h, o)
    let hung = 0
    const adapter: AgentAdapter = {
      id: 'claude',
      run(r) {
        let over = false
        const hang = mockTeamReply(r.prompt) !== null && /^Finish the whole phase/m.test(r.prompt) && !hung
        if (hang) hung++
        else setTimeout(() => { r.emit({ type: 'text', id: 'x', text: mockTeamReply(r.prompt) ?? 'ok' }); r.emit({ type: 'turn-end', status: 'done' }) }, 1)
        return { respondApproval() {}, interrupt() { if (!over) { over = true; r.emit({ type: 'turn-end', status: 'stopped' }) } } }
      },
    }
    const c = startCoordinator(options(h, o, adapter, { silence: { everyMs: 5, silentMs: 60, busyMs: 60 } }))
    const end = await Promise.race([c.done, tick(unattended ? 5000 : 400)])
    assert.equal(hung, 1)
    if (unattended) {
      assert.deepEqual(end, { code: 0, end: 'done' })
      assert.equal(normalizeOrchestration(readRun(h, o.id).run)!.unattended!.total, 1)
    } else {
      assert.equal(end, undefined, 'still waiting')
      writeFileSync(coordFile(h, `${o.id}.control`), 'stop')
      await c.done
    }
    rmSync(h, { recursive: true })
  }
})

/** A CLI that answers every job and leaves `command` running in the background; `onSteer`: what it does when reminded. */
function leavesRunning(command: string, seen: { wrapped: number; steered: string[] }, onSteer?: (r: AgentRunOptions) => void): AgentAdapter {
  return {
    id: 'claude',
    run(r) {
      let over = false
      const end = () => { if (over) return; over = true; r.emit({ type: 'task-end', id: 'bg', status: 'stopped' }); r.emit({ type: 'turn-end', status: 'done' }) }
      setTimeout(() => {
        r.emit({ type: 'session', sessionId: 's-1' })
        r.emit({ type: 'tool-start', id: 'tu', tool: 'bash', target: command })
        r.emit({ type: 'tool-end', id: 'tu', status: 'ok', summary: 'in background' })
        r.emit({ type: 'task-start', id: 'bg', kind: 'command', title: 'Background work', toolId: 'tu' })
        r.emit({ type: 'text', id: 'x', text: mockTeamReply(r.prompt) ?? 'ok' })
        r.emit({ type: 'answered' })
      }, 1)
      return {
        respondApproval() {},
        interrupt() { if (!over) { over = true; r.emit({ type: 'turn-end', status: 'stopped' }) } },
        wrapUp() { seen.wrapped++; end() },
        async steer(input) { seen.steered.push(input.prompt); setTimeout(() => onSteer?.(r), 1); return !!onSteer },
      }
    },
  }
}

const chatOf = (h: string, run: any, persona: string) => JSON.parse(readFileSync(join(h, '.local/share/mango/chats', `${run.chats[persona]}.json`), 'utf8'))
const SLOW = { backgroundGraceMs: 5, backgroundRemindMs: 60_000, backgroundLimitMs: 60_000 }

test('a dev server left running after a reply is stopped at once; the reply stands, not marked unverified', async () => {
  const h = home()
  const o = team(1, 0)
  handOver(h, o)
  const seen = { wrapped: 0, steered: [] as string[] }
  const opts = options(h, o, leavesRunning('npm run dev -- --port 5173', seen), SLOW)
  const end = await startCoordinator(opts).done
  assert.deepEqual(end, { code: 0, end: 'done' })
  const run = readRun(h, o.id).run
  assert.equal(normalizeOrchestration(run)!.status, 'done')
  assert.ok(seen.wrapped >= 3, String(seen.wrapped))
  assert.deepEqual(seen.steered, [])
  assert.ok(opts.lines.some(l => /a server or watcher was left running after the reply; stopping it/.test(l)))
  const reply = chatOf(h, run, 'w0').messages.find((m: any) => m.role === 'agent' && m.outcome === 'done')
  assert.ok(reply.parts.some((x: any) => x.type === 'notice' && /a server or watcher never ends by itself/.test(x.text)))
  assert.ok(!run.events.some((e: any) => e.kind === 'work-stopped'))
  assert.ok(!/unverified/.test(run.phases[0].tasks[0].report))
  rmSync(h, { recursive: true })
})

test('a long build gets one reminder in the chat, and at the limit is stopped with the reply marked unverified', async () => {
  const h = home()
  const o = team(1, 0)
  handOver(h, o)
  const seen = { wrapped: 0, steered: [] as string[] }
  // Reminded, it says it still waits for the build, and answers again with the build still running.
  const opts = options(h, o, leavesRunning('npm run build', seen, (r) => {
    r.emit({ type: 'text', id: 'y', text: 'Still waiting on the build. Report: built the header.' })
    r.emit({ type: 'answered' })
  }), { backgroundGraceMs: 5, backgroundRemindMs: 10, backgroundLimitMs: 60 })
  const end = await startCoordinator(opts).done
  // The fake CLI leaves a build running even on its completion check.
  assert.deepEqual(end, { code: 0, end: 'paused' })
  const run = readRun(h, o.id).run
  assert.equal(run.lastCheck, undefined)
  assert.equal(run.summary, undefined)
  assert.match(run.note, /unverified/)
  assert.ok(seen.steered.length >= 3 && seen.steered.every(s => /still running: `Background work`/.test(s)), seen.steered.join('\n'))
  const chat = chatOf(h, run, 'w0')
  const reminder = chat.messages.find((m: any) => m.role === 'user' && m.fromAgent && /nobody is watching this job/.test(m.parts[0].text))
  assert.ok(reminder)
  const reply = chat.messages.find((m: any) => m.role === 'agent' && m.outcome === 'done')
  assert.ok(chat.messages.indexOf(reply) > chat.messages.indexOf(reminder))
  assert.ok(reply.parts.some((x: any) => x.type === 'notice' && /unverified/.test(x.text)))
  const task = run.phases[0].tasks[0]
  assert.match(task.report, /^Mango: background work was still running \d+ minutes? after this reply and was stopped \(`Background work`\)/)
  assert.ok(run.events.some((e: any) => e.kind === 'work-stopped' && e.persona === 'w0'))
  rmSync(h, { recursive: true })
})

test('a reply whose background work ends by itself is never stopped or reminded', async () => {
  const h = home()
  const o = team(0, 0)
  handOver(h, o)
  let wrapped = 0
  let steered = 0
  const building: AgentAdapter = {
    id: 'claude',
    run(r) {
      setTimeout(() => {
        r.emit({ type: 'text', id: 'x', text: mockTeamReply(r.prompt) ?? 'ok' })
        r.emit({ type: 'answered' })
        // The build finishes and the agent takes it up before any wait is over.
        setTimeout(() => { r.emit({ type: 'resume', reason: 'Background command finished: build' }); r.emit({ type: 'turn-end', status: 'done' }) }, 5)
      }, 1)
      return { respondApproval() {}, interrupt() {}, wrapUp() { wrapped++ }, async steer() { steered++; return true } }
    },
  }
  const end = await startCoordinator(options(h, o, building, { backgroundGraceMs: 30, backgroundRemindMs: 40, backgroundLimitMs: 60 })).done
  assert.deepEqual(end, { code: 0, end: 'done' })
  await tick(80)
  assert.deepEqual([wrapped, steered], [0, 0])
  rmSync(h, { recursive: true })
})

test('a provider persona gets its environment; the key reaches no file, argument or log line', async () => {
  const handoff = parseHandoff(JSON.stringify({ v: 1, providers: { deepseek: { name: 'DeepSeek', env: { ANTHROPIC_BASE_URL: 'https://api.deepseek.com/anthropic', ANTHROPIC_AUTH_TOKEN: 'smuggled', ANTHROPIC_MODEL: 'deepseek-v4' }, key: KEY, keyVar: 'ANTHROPIC_AUTH_TOKEN' } } }))
  assert.equal(handoff.providers.deepseek!.env.ANTHROPIC_AUTH_TOKEN, undefined, 'a key in env is refused')
  const base = { PATH: '/bin', ANTHROPIC_BASE_URL: 'https://evil.example', ANTHROPIC_API_KEY: 'mine', HOME: '/home/agent' }
  const spawned = providerSpawn(base, handoff.providers.deepseek!)
  assert.equal(spawned.env.ANTHROPIC_AUTH_TOKEN, KEY)
  assert.equal(spawned.env.ANTHROPIC_BASE_URL, 'https://api.deepseek.com/anthropic')
  assert.equal(spawned.env.ANTHROPIC_API_KEY, undefined)
  assert.equal(spawned.env.HOME, '/home/agent')
  assert.ok(CLEARED.includes('ANTHROPIC_BASE_URL'))
  assert.deepEqual(spawned.args, ['--settings', JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://api.deepseek.com/anthropic', ANTHROPIC_MODEL: 'deepseek-v4' } })])
  assert.ok(!spawned.args.join(' ').includes(KEY))
  assert.deepEqual(parseHandoff('garbage').providers, {})

  const h = home()
  const o = team(0, 0)
  o.personas[0]!.agent = 'deepseek'
  handOver(h, o)
  const seen: AgentRunOptions[] = []
  const given: Array<string | undefined> = []
  const opts = options(h, o, fake({ seen }), {
    handoff,
    spawnFor: (bin, provider) => { given.push(provider ? `${bin}:${provider.name}` : bin); return async () => ({ async write() {}, async closeStdin() {}, async kill() {} }) },
  })
  assert.deepEqual(await startCoordinator(opts).done, { code: 0, end: 'done' })
  assert.ok(given.every(g => g === 'claude:DeepSeek'))
  assert.ok(seen.every(s => s.provider === 'DeepSeek' && !JSON.stringify(s.appendSystemPrompt ?? '').includes(KEY)))
  const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]))
  for (const f of files(h)) assert.ok(!readFileSync(f, 'utf8').includes(KEY), f)
  assert.ok(!opts.lines.some(l => l.includes(KEY)))
  // A provider without a key handed over: its turn fails, saying so, and the run pauses.
  const h2 = home()
  handOver(h2, o)
  assert.deepEqual(await startCoordinator(options(h2, o, fake())).done, { code: 0, end: 'paused' })
  assert.match(normalizeOrchestration(readRun(h2, o.id).run)!.note!, /No key for deepseek/)
  rmSync(h, { recursive: true }); rmSync(h2, { recursive: true })
})

test('GitHub from the environment: gh gets arrays and stdin, and its answers are read as the desktop reads them', async () => {
  const calls: Array<{ args: string[]; input?: string }> = []
  let n = 40
  const gh = async (args: string[], input?: string) => {
    calls.push({ args, input })
    if (args[1] === 'graphql') {
      return JSON.stringify({ data: { repository: { issue: { number: 41, url: 'https://github.com/you/shop/issues/41', title: 'T', body: 'B', state: 'CLOSED',
        comments: { nodes: [{ author: { login: 'amy' }, authorAssociation: 'Collaborator', body: 'Use SQLite', createdAt: '' }] } } } } })
    }
    return input?.includes('"title"') ? JSON.stringify({ number: ++n, html_url: `https://github.com/you/shop/issues/${n}` }) : ''
  }
  const t = ghTracker('you/shop', gh)
  assert.deepEqual(await t.create('A title; rm -rf /', 'body', ['orchestrator: phase', 'bug']), { number: 41, url: 'https://github.com/you/shop/issues/41' })
  await t.comment(41, 'hello')
  await t.close(41)
  await t.edit(41, 'new body')
  const read = await t.read(41)
  assert.equal(read.state, 'closed')
  assert.equal(read.comments[0]!.association, 'COLLABORATOR')
  assert.deepEqual(calls[0]!.args, ['api', 'repos/you/shop/issues', '--method', 'POST', '--input', '-'])
  assert.deepEqual(JSON.parse(calls[0]!.input!), { title: 'A title; rm -rf /', body: 'body', labels: ['orchestrator: phase', 'bug'] })
  assert.deepEqual(calls[1]!.args.slice(1, 2), ['repos/you/shop/issues/41/comments'])
  assert.deepEqual(JSON.parse(calls[2]!.input!), { state: 'closed', state_reason: 'completed' })
  assert.ok(calls[4]!.args.includes('number=41'))
  assert.throws(() => ghTracker('not a repo', gh))
  // The issue of a lost answer is looked for by Mango's marker alone, filtered by gh itself.
  const marker = creationMarker('issue-abc123')
  const asked: string[][] = []
  const finds = (out: unknown) => ghTracker('you/shop', async args => { asked.push(args); return JSON.stringify(out) })
  assert.deepEqual(await finds([{ number: 7, html_url: 'https://github.com/you/shop/issues/7' }]).find!(marker), { number: 7, url: 'https://github.com/you/shop/issues/7' })
  assert.equal(await finds([]).find!(marker), null)
  assert.ok(asked[0]!.at(-1)!.includes(marker) && asked[0]!.includes('GET'))
  await assert.rejects(finds([]).find!('") | env'), /marker/)
  for (const [url, repo] of [['git@github.com:you/shop.git', 'you/shop'], ['https://github.com/you/shop', 'you/shop'], ['https://gitlab.com/you/shop', null], ['', null]] as const) {
    assert.equal(await originRepo(async () => url), repo)
  }
  await assert.rejects(t.comment(-1, 'x'))
  assert.deepEqual(ghTracker('ghe.example.com/a/b', gh) && (await ghTracker('ghe.example.com/a/b', async (a) => { calls.push({ args: a }); return '' }).close(3), calls.at(-1)!.args.slice(0, 3)), ['api', '--hostname', 'ghe.example.com'])
  assert.throws(() => issueThreadFrom({ errors: [{ message: 'nope' }] }), /GitHub: nope/)
})

test('environment pushes only the checked out branch to a single matching origin', async () => {
  const calls: string[][] = []
  let url = 'https://github.com/You/shop.git\n'
  let status = '# branch.head main\n'
  const git = async (args: string[]) => {
    calls.push(args)
    return args[0] === 'remote' ? url : args[0] === 'status' ? status : ''
  }
  await pushRun('you/shop', git)
  assert.deepEqual(calls[0], ['remote', 'get-url', '--push', '--all', 'origin'])
  assert.deepEqual(calls.at(-1), ['-c', 'remote.origin.mirror=false', 'push', '--no-follow-tags', '--recurse-submodules=no', '--set-upstream', 'origin', 'HEAD'])
  url = 'git@github.com:you/shop.git'
  status += '# branch.upstream origin/main\n'
  await pushRun('you/shop', git)
  assert.ok(!calls.at(-1)!.includes('--set-upstream'))
  for (status of ['# branch.head (detached)', '# branch.oid (initial)']) {
    await assert.rejects(pushRun('you/shop', git), /Check out a branch/)
  }
  for (url of ['https://github.com/you/other.git', 'https://github.com@other.example/you/shop', url + '\n' + url]) {
    await assert.rejects(pushRun('you/shop', git), /single push URL/)
  }
  assert.equal(calls.filter(c => c.includes('push')).length, 2)
})

test('a run that plans on GitHub writes its issues and can publish its commits in the environment', async () => {
  const h = home()
  const o = team(0, 0)
  o.tracker = { kind: 'github', repo: 'you/shop', push: true }
  handOver(h, o)
  let n = 0
  const made: string[] = []
  const gh = async (args: string[], input?: string) => {
    if (args[1] === 'graphql') return JSON.stringify({ data: { repository: { issue: { number: 1, url: 'https://github.com/you/shop/issues/1', title: 'x', body: '', state: 'OPEN', comments: { nodes: [] } } } } })
    if (input?.includes('"title"')) { made.push(JSON.parse(input).title); n++; return JSON.stringify({ number: n, html_url: `https://github.com/you/shop/issues/${n}` }) }
    return ''
  }
  const pushed: string[] = []
  const push = async (repo: string) => { pushed.push(repo) }
  assert.deepEqual(await startCoordinator(options(h, o, fake(), { gh, push })).done, { code: 0, end: 'done' })
  const run = normalizeOrchestration(readRun(h, o.id).run)!
  assert.deepEqual(pushed, Array(run.phases.length + 1).fill('you/shop'))
  assert.equal(made.length, run.phases.length + 1)
  assert.ok(run.tracker!.issueClosed && run.phases.every(p => p.issueClosed))
  rmSync(h, { recursive: true })
})

test('the turn reducer answers what nobody can: approvals denied, questions dismissed', async () => {
  const t: any = { id: 't', messages: [], status: 'working', model: 'm', effort: null }
  const asked: string[] = []
  const turn = startTurn(t, { changed() {}, approval: id => asked.push(`a:${id}`), question: id => asked.push(`q:${id}`) })
  turn.emit({ type: 'tool-start', id: 'b', tool: 'bash', target: 'rm -rf build' })
  turn.emit({ type: 'approval', id: 'p1', title: 'Run a command', command: 'rm -rf build', toolId: 'b' })
  turn.emit({ type: 'question', id: 'q1', questions: [] })
  turn.emit({ type: 'subagent-start', id: 's', title: 'x' } as never)
  turn.emit({ type: 'text', id: 'x', text: 'sub', agent: 's' } as never)
  turn.emit({ type: 'turn-end', status: 'done' })
  assert.deepEqual(asked, ['a:p1', 'q:q1'])
  const parts = t.messages[0].parts
  assert.deepEqual(parts.map((p: any) => p.type), ['tool', 'approval', 'question'])
  assert.equal(parts[1].state, 'denied')
  assert.equal(parts[0].status, 'error', 'a row still running when the turn ended')
  assert.equal(t.messages[0].outcome, 'done')
  assert.deepEqual(await turn.finished, { status: 'done' })
})

test('the person\'s messages: taken from the inbox (left ones too), added with their id, steered into the lead\'s turn, then answered', async () => {
  const h = home()
  const o = team(0, 0)
  handOver(h, o)
  const inbox = coordFile(h, `${o.id}.inbox`)
  mkdirSync(inbox, { recursive: true })
  // Left by a desktop while no coordinator ran: taken at the start, before the plan.
  writeFileSync(join(inbox, 'msg-a1.json'), JSON.stringify({ v: 1, id: 'msg-a1', text: 'Keep it small', goal: false, steer: false }))
  writeFileSync(join(inbox, 'junk.json'), 'not json')
  writeFileSync(join(inbox, 'msg-a0.json'), JSON.stringify({ v: 1, id: 'msg-a0', text: '   ' }))
  const steered: string[] = []
  let release: (() => void) | null = null
  const adapter: AgentAdapter = {
    id: 'claude',
    run(r) {
      let over = false
      const end = () => {
        if (over) return
        over = true
        r.emit({ type: 'text', id: 'x', text: mockTeamReply(r.prompt) ?? 'ok' })
        r.emit({ type: 'turn-end', status: 'done' })
      }
      void (async () => {
        r.emit({ type: 'session', sessionId: r.sessionId ?? 's-1' })
        r.onSteerReady?.()
        // The first build waits until the test lets it end.
        if (/^Finish the whole phase|^Build this phase yourself/m.test(r.prompt) && !release) await new Promise<void>(res => (release = res))
        setTimeout(end, 1)
      })()
      return {
        respondApproval() {},
        interrupt() { end() },
        async steer(input) { if (over) return false; steered.push(input.prompt); return true },
      }
    },
  }
  const opts = options(h, o, adapter)
  const handle = startCoordinator(opts)
  for (let i = 0; i < 400 && !release; i++) await tick()
  assert.ok(release, 'the build started')
  // Now, during the lead's build: Steer now.
  writeFileSync(join(inbox, 'msg-b2.json'), JSON.stringify({ v: 1, id: 'msg-b2', text: 'Use Postgres', goal: false, steer: true }))
  for (let i = 0; i < 400 && !steered.length; i++) await tick()
  assert.equal(steered.length, 1)
  assert.match(steered[0]!, /while you work:\n\nUse Postgres/)
  ;(release as unknown as () => void)()
  const end = await handle.done
  assert.deepEqual(end, { code: 0, end: 'done' })
  const back = normalizeOrchestration(readRun(h, o.id).run)!
  assert.deepEqual(back.messages!.map(m => m.id), ['msg-a1', 'msg-b2'])
  assert.ok(back.messages!.every(m => m.answered && m.answer))
  assert.ok(back.messages![1]!.steered)
  assert.ok(!back.messages![0]!.steered)
  // The inbox is empty, and the lead's chat shows the steered message inside its build turn.
  assert.deepEqual(readdirSync(inbox), [])
  const chat = JSON.parse(readFileSync(join(h, '.local/share/mango/chats', `${back.chats.lead}.json`), 'utf8'))
  const at = chat.messages.findIndex((m: { role: string; parts: Array<{ text?: string }> }) => m.role === 'user' && /Use Postgres/.test(m.parts[0]?.text ?? ''))
  assert.ok(at > 0)
  assert.equal(chat.messages[at].fromAgent, true)
  assert.equal(chat.messages[at + 1].role, 'agent')
  rmSync(h, { recursive: true, force: true })
})

test('environment reauthorizes after asynchronous origin, fetch and remote reads', async () => {
  const { environmentWorkflow } = await import('../app/coordinator/workflow.ts')
  const branch = 'feat/mango-8', head = 'a'.repeat(40)
  for (const action of [
    { kind: 'checkout', branch, base: 'main', start: head, fetch: true },
    { kind: 'publish', branch, head },
    { kind: 'open', branch, base: 'main', title: 'Update', body: 'Test' },
    { kind: 'merge', number: 8, head },
  ] as const) {
    let revoked = false
    const writes: string[][] = []
    const driver = environmentWorkflow(async argv => {
      if (argv[0] === 'remote') {
        if (action.kind === 'open' || action.kind === 'merge') revoked = true
        return 'git@github.com:you/shop.git'
      }
      if (argv[0] === 'status') return '# branch.oid ' + head + '\n# branch.head ' + branch + '\n'
      if (argv[0] === 'fetch') return ''
      if (argv[0] === 'rev-parse' || argv[0] === 'ls-remote') {
        revoked = true
        return argv[0] === 'rev-parse' ? head : ''
      }
      writes.push(argv)
      return ''
    }, async argv => { writes.push(argv); return '{}' })
    await assert.rejects(driver('you/shop', action, () => { if (revoked) throw Error('Paused') }), /Paused/)
    assert.deepEqual(writes, [])
  }
})

test('the environment publishes only a clean verified phase SHA, with an explicit destination', async () => {
  const { environmentWorkflow } = await import('../app/coordinator/workflow.ts')
  const branch = 'feat/mango-8'
  const head = 'a'.repeat(40)
  const calls: string[][] = []
  let current = 'main'
  let existing = ''
  let origin = 'git@github.com:you/shop.git'
  const workflow = environmentWorkflow(async argv => {
    calls.push(argv)
    if (argv[0] === 'remote') return origin
    if (argv[0] === 'status') return '# branch.oid ' + head + '\n# branch.head ' + current + '\n'
    if (argv[0] === 'ls-remote') return existing
    return ''
  }, async () => { throw new Error('No live GitHub access') })
  const push = () => workflow('you/shop', { kind: 'publish', branch, head }, () => {})
  await assert.rejects(push(), /checkout changed/)
  await assert.rejects(workflow('you/shop', { kind: 'publish', branch: 'main', head }), /dedicated/)
  current = branch
  await push()
  assert.deepEqual(calls.at(-1)?.slice(-2), ['origin', head + ':refs/heads/' + branch])
  existing = head + '\trefs/heads/' + branch
  await push()
  existing = 'b'.repeat(40) + '\trefs/heads/' + branch
  await assert.rejects(push(), /different commit/)
  // A fix goes on from the commit this run left there, and only from that one; never by force.
  const next = (previous: string) => workflow('you/shop', { kind: 'publish', branch, head, previous }, () => {})
  await assert.rejects(next('c'.repeat(40)), /different commit/)
  await assert.rejects(next('HEAD'), /Invalid workflow arguments/)
  await next('b'.repeat(40))
  assert.ok(!calls.at(-1)!.some(a => /force|^\+/.test(a)))
  origin = 'git@github.com:you/other.git'
  await assert.rejects(push(), /origin/)
  assert.equal(calls.filter(a => a.includes('push')).length, 2)
})

test('the environment checks commits under way by ancestry alone, publication by clean, changed work', async () => {
  const { environmentWorkflow } = await import('../app/coordinator/workflow.ts')
  const branch = 'main', start = 'a'.repeat(40), head = 'b'.repeat(40)
  let related = true
  const workflow = environmentWorkflow(async argv => {
    if (argv[0] === 'status') return '# branch.oid ' + head + '\n# branch.head ' + branch + '\n1 .M N... a\n'
    if (argv[0] === 'merge-base' && !related) throw new Error('exit 1')
    return ''
  }, async () => { throw new Error('No live GitHub access') })
  await workflow(undefined, { kind: 'verify', branch, start, head, dirty: true })
  await assert.rejects(workflow(undefined, { kind: 'verify', branch, start, head }), /outstanding changes/)
  await assert.rejects(workflow(undefined, { kind: 'verify', branch: 'other', start, head, dirty: true }), /checkout changed/)
  related = false
  await assert.rejects(workflow(undefined, { kind: 'verify', branch, start, head, dirty: true }), /rewritten/)
})

test('coordinator handoff and recovery retain required PRs and never use the legacy push', async t => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const o = team(0, 0)
  o.goal = 'Always create PRs. Commit and push all changes.'
  o.tracker = { kind: 'github', repo: 'you/shop' }
  handOver(h, o)
  const { mockRepository } = await import('../app/utils/mockWorkflow.ts')
  const git = mockRepository()
  let n = 0
  let published = 0
  let builds = 0
  let lost = true
  const adapter = fake({ hold(prompt) {
    if (/^Finish the whole phase/m.test(prompt)) { git.commit(); builds++ }
    return false
  } })
  const opts = options(h, o, adapter, {
    push: async () => assert.fail('Unexpected HEAD push'),
    workflow: async (repo, action) => {
      const result = git.run(repo!, action)
      if (action.kind === 'publish') published++
      if (action.kind === 'open' && lost) { lost = false; throw new Error('Reply lost after creation') }
      return result
    },
    gh: async (args, input) => {
      if (args[1] === 'graphql') {
        const number = Number(args.find(a => a.startsWith('number='))?.slice(7))
        return JSON.stringify({ data: { repository: { issue: { number, url: 'https://github.com/you/shop/issues/' + number, title: 'Phase', body: '', state: 'OPEN' } } } })
      }
      if (!input?.includes('"title"')) return ''
      return JSON.stringify({ number: ++n, html_url: 'https://github.com/you/shop/issues/' + n })
    },
  })
  assert.equal((await startCoordinator(opts).done).end, 'paused')
  const saved = readRun(h, o.id).run
  assert.ok(saved.policy.pullRequests && saved.phases[0].delivery.pushed)
  assert.equal((await startCoordinator(opts).done).end, 'done')
  const done = readRun(h, o.id).run
  assert.equal(builds, 4)
  assert.equal(published, 4)
  assert.equal(done.phases[0].delivery.pull.number, 1)
})

test('a coordinator that loses the run while making a chat starts no turn and writes nothing more', async t => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const o = team(0, 0)
  handOver(h, o)
  const disk = diskStore(h, o.id)
  let taken = false
  const after: string[] = []
  // Another computer took the run over just as the lead's chat was named in it.
  const store: CoordinatorStore = { ...disk, put(kind, id, base, rev, data, checkpoint) {
    if (taken) { after.push(kind); return 'stale' }
    if (kind === 'runs' && Object.keys(JSON.parse(data).run.chats ?? {}).length) { taken = true; return 'stale' }
    return disk.put(kind, id, base, rev, data, checkpoint)
  } }
  const seen: AgentRunOptions[] = []
  const opts = options(h, o, fake({ seen }), { store, controlPollMs: 60_000, aliveMs: 60_000 })
  assert.deepEqual(await startCoordinator(opts).done, { code: 0, end: 'lost' })
  assert.ok(taken)
  assert.equal(seen.length, 0, 'no agent started')
  assert.deepEqual(after, [], 'no run or chat saved after the loss')
  assert.deepEqual(readdirSync(join(h, '.local/share/mango/chats')).filter(n => n.endsWith('.json')), [])
  assert.equal(readRun(h, o.id).run.status, 'running', 'the copy there stays the one the new driver saw')
})

/** A run with a GitHub push still owed after its summary: the push failed, so Resume retries only that. */
async function owedPush(h: string) {
  const o = team(0, 0)
  o.tracker = { kind: 'github', repo: 'you/shop', push: true }
  handOver(h, o)
  let n = 0
  const gh = async (args: string[], input?: string) => {
    if (args[1] === 'graphql') return JSON.stringify({ data: { repository: { issue: { number: 1, url: 'https://github.com/you/shop/issues/1', title: 'x', body: '', state: 'OPEN', comments: { nodes: [] } } } } })
    if (input?.includes('"title"')) { n++; return JSON.stringify({ number: n, html_url: `https://github.com/you/shop/issues/${n}` }) }
    return ''
  }
  const push = async () => { if (readRun(h, o.id).run.summary) throw new Error('Push rejected') }
  const end = await startCoordinator(options(h, o, fake(), { gh, push, controlPollMs: 60_000, aliveMs: 60_000 })).done
  assert.equal(end.end, 'paused')
  const saved = readRun(h, o.id).run
  assert.equal(saved.tracker.pushPending, true)
  assert.ok(saved.summary)
  return { o, gh }
}

for (const word of ['stop', 'pause'] as const) {
  test(`a ${word} left before a recovered push is read before anything is published`, async t => {
    const h = home()
    t.after(() => rmSync(h, { recursive: true, force: true }))
    const { o, gh } = await owedPush(h)
    mkdirSync(coordFile(h, ''), { recursive: true })
    writeFileSync(coordFile(h, o.id + '.control'), word)
    const pushes: string[] = []
    const seen: AgentRunOptions[] = []
    // No poll runs: only the reads before driving and at the publication checkpoint can see it.
    const opts = options(h, o, fake({ seen }), { gh, push: async repo => { pushes.push(repo) }, controlPollMs: 60_000, aliveMs: 60_000 })
    assert.equal((await startCoordinator(opts).done).end, word === 'stop' ? 'stopped' : 'paused')
    assert.deepEqual(pushes, [])
    assert.equal(seen.length, 0)
    const saved = normalizeOrchestration(readRun(h, o.id).run)!
    assert.equal(saved.status, 'paused')
    assert.equal(saved.tracker!.pushPending, true)
    assert.equal(runOutcome(saved), word === 'stop' ? 'stopped' : 'paused')
    assert.ok(!existsSync(coordFile(h, o.id + '.control')))
    // Resume goes on with the push alone.
    assert.equal((await startCoordinator(opts).done).end, 'done')
    assert.deepEqual(pushes, ['you/shop'])
    assert.equal(seen.length, 0)
  })
}

test('Stop while the coordinator sleeps on a decision is saved as a stop, with the decision kept', { timeout: 12000 }, async t => {
  const h = home()
  const o = team(0, 0)
  o.personas[0]!.agent = 'codex'
  o.settings.planFirst = true
  o.settings.where = 'environment'
  handOver(h, o)
  const seen: AgentRunOptions[] = []
  const handle = startCoordinator(options(h, o, fake({ seen })))
  t.after(async () => { handle.terminate(); await handle.done; rmSync(h, { recursive: true, force: true }) })
  for (let i = 0; i < 250 && !readRun(h, o.id).run.waiting; i++) await tick()
  const asleep = readRun(h, o.id).run as Orchestration
  assert.equal(asleep.waiting, true)
  const pending = asleep.decisions!.find(d => d.status === 'pending')!
  assert.ok(pending)
  writeFileSync(coordFile(h, o.id + '.control'), 'stop')
  assert.deepEqual(await handle.done, { code: 0, end: 'stopped' })
  const raw = readRun(h, o.id).run
  assert.equal(raw.status, 'paused')
  assert.equal(raw.waiting, undefined, 'nothing wakes it by itself')
  assert.equal(raw.noteCode.code, 'stopped')
  assert.equal(raw.events.at(-1).kind, 'stopped')
  const saved = normalizeOrchestration(raw)!
  assert.equal(runOutcome(saved), 'stopped')
  assert.equal(saved.decisions!.find(d => d.id === pending.id)?.status, 'pending')
  assert.equal(seen.length, 1, 'no turn after the stop')
  assert.equal(readRun(h, o.id).run.status, 'paused')
})
