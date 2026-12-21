/**
 * Orchestrator runs driven by their environment's coordinator must never go backwards. Both incidents of 2026-12-19/20
 * (run o-mxu12k6m21af), reproduced with isolated fixtures:
 *
 * 1. After an update the desktop restarted with its saved copy of the run from the moment it handed the run over (a copy
 *    driven elsewhere was shown but never saved here), loaded it paused, and that copy went back to the environment with
 *    a base revision that passed the check: the coordinator's next save was refused, it stopped, and Resume started a new
 *    one from the old copy (phase 6 review round 2 back to phase 4).
 * 2. The same after recovering it: phase 7's seven finished assignments were replaced by the copy from phase 7's start.
 *
 * The desktop's rules (`utils/sharedRuns.ts`), the coordinator (`app/coordinator/`) and the environment's save script
 * for runs (`RUN_PUT` in `src-tauri/src/chats_remote.rs`, run with the local `sh` when there is one).
 *
 *   node --test tests/runRegression.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentAdapter } from '../app/agents/types.ts'
import type { Orchestration, OrchestrationEvent } from '../app/types/orchestration.ts'
import { AFTER_PHASES, addMessage, newOrchestration, newPersona, nextJob, normalizeOrchestration, resume, startRun } from '../app/utils/orchestration.ts'
import { mockTeamReply } from '../app/utils/mockTeam.ts'
import {
  ENVIRONMENT, RUN_STALE_MS, drivenElsewhere, finishedResult, historyTip, holdsTip, needsFetch, putDecision, runEnvelope,
  sharedOutcome, sharedRunView,
} from '../app/utils/sharedRuns.ts'
import { startCoordinator, type CoordinatorOptions } from '../app/coordinator/coordinator.ts'
import { CHECKPOINTS, SharedFolders, diskStore } from '../app/coordinator/shared.ts'

const DIR = '/home/agent/work/foodstall'
const PATH = `env://@${DIR}`
const ME = 'desktop-1'

function home() {
  return mkdtempSync(join(tmpdir(), 'mango-regress-'))
}

function team(): Orchestration {
  const o = newOrchestration(PATH, { agent: 'claude', model: 'haiku', effort: 'low', mode: 'auto' }, 1000)
  o.title = 'Food stall'
  o.goal = 'A register for a food stall'
  o.personas[0]!.id = 'lead'
  o.personas.push({ ...newPersona('worker', { agent: 'codex', model: 'default' }, 'builder'), id: 'w0', name: 'Worker' })
  o.personas.push({ ...newPersona('reviewer', { agent: 'claude', model: 'haiku' }), id: 'r0', name: 'Reviewer' })
  o.settings.reviewRounds = 2 // The simulated reviewer requests a fix, then rechecks it.
  o.settings.where = 'environment'
  return o
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const event = (at: number, kind: OrchestrationEvent['kind'], text: string, phase = 6): OrchestrationEvent => ({ at, kind, phase, text })

/** The coordinator's progress after the hand-over: phase 7's seven assignments, done. */
function progressed(handover: Orchestration): Orchestration {
  const o = clone(handover)
  let at = 2_000_000
  o.events.push(event(at++, 'assigned', '7 tasks'))
  for (let i = 1; i <= 7; i++) {
    o.events.push(event(at++, 'task-started', `Task ${i}`))
    o.events.push(event(at++, 'task-done', `Task ${i}`))
  }
  return o
}

// ---- The desktop's side: what it may send, and when it must read again.

test('incident 1 and 2, desktop: a restart with an older saved copy never sends it over the coordinator\'s', () => {
  const draft = team()
  startRun(draft, 1000)
  const handover = clone(draft) // what the desktop saved when it handed the run over
  const theirs = progressed(handover) // what the coordinator saved since, and the desktop was shown
  const meta = { driver: ENVIRONMENT, running: true }
  const tip = historyTip(theirs)
  // After the restart: the old copy, loaded paused ("Mango closed").
  const loaded = normalizeOrchestration(clone(handover))!
  assert.equal(loaded.status, 'paused')
  assert.ok(!holdsTip(loaded, tip))
  // The load-time save of that paused copy is not sent: it lacks the coordinator's work.
  assert.equal(putDecision(loaded, { driving: false, handing: false, meta, tip, me: ME }), 'behind')
  // Nor without the tip (state from before this fix): the coordinator drives the copy there.
  assert.equal(putDecision(loaded, { driving: false, handing: false, meta, tip: undefined, me: ME }), 'foreign')
  // Resume hands it over: refused too, the newer copy is read instead.
  resume(loaded, 3_000_000)
  assert.equal(putDecision(loaded, { driving: false, handing: true, meta, tip, me: ME }), 'behind')
  // The listing says the same revision this computer remembers, yet the copy here lacks the tip: it is fetched.
  assert.equal(needsFetch(loaded, 5000, 5000, tip), true)
  assert.equal(needsFetch(theirs, 5000, 5000, tip), false)
})

test('a copy kept up to date here hands over; one only shown here is never sent', () => {
  const draft = team()
  startRun(draft, 1000)
  const theirs = progressed(draft)
  const meta = { driver: ENVIRONMENT, running: true }
  const tip = historyTip(theirs)
  const loaded = normalizeOrchestration(clone(theirs))!
  assert.equal(putDecision(loaded, { driving: false, handing: false, meta, tip, me: ME }), 'foreign')
  resume(loaded, 3_000_000)
  assert.equal(putDecision(loaded, { driving: false, handing: true, meta, tip, me: ME }), 'send')
  // A run this computer drives always sends (its copy wins; `lostTo` covers a takeover).
  assert.equal(putDecision(normalizeOrchestration(clone(draft))!, { driving: true, handing: false, meta, tip, me: ME }), 'send')
  // Nobody drives it: last writer wins, as before.
  assert.equal(putDecision(loaded, { driving: false, handing: false, meta: { driver: null, running: false }, tip, me: ME }), 'send')
})

test('a run the coordinator drives is never taken over by the revision bound, only another computer\'s is', () => {
  const now = 10 * RUN_STALE_MS
  const quiet = { rev: 1, at: now - 3 * RUN_STALE_MS }
  assert.equal(drivenElsewhere({ driver: ENVIRONMENT, running: true }, quiet, ME, now), true)
  assert.equal(drivenElsewhere({ driver: 'other-computer', running: true }, quiet, ME, now), false)
  assert.equal(drivenElsewhere({ driver: ENVIRONMENT, running: false }, quiet, ME, now), false)
})

test('a crash after the last phase pauses the run with the queued message intact, until a coordinator returns', () => {
  const o = team()
  delete o.format // legacy run
  startRun(o, 1000)
  o.planned = true
  o.phases = [{ id: 'phase', title: 'Last phase', goal: 'Complete it', status: 'done', rounds: [], summary: 'Finished' }]
  const message = addMessage(o, 'push everything', {}, 2000)!
  const meta = { driver: ENVIRONMENT, running: true }
  const shared = { raw: JSON.parse(JSON.stringify(o)), driver: ENVIRONMENT }
  const view = (gone: boolean) => sharedRunView(shared, drivenElsewhere(meta, undefined, ME, 5000, gone))!
  assert.equal(view(false).status, 'running')
  const paused = view(true)
  assert.equal(paused.status, 'paused')
  assert.equal(paused.noteCode?.code, 'coordinatorGone')
  assert.equal(historyTip(paused), historyTip(o))
  assert.equal(putDecision(paused, { driving: false, handing: false, meta, tip: historyTip(o), me: ME }), 'foreign')
  resume(paused, 6000)
  assert.equal(paused.phases[0]!.status, 'done')
  assert.deepEqual(nextJob(paused), { kind: 'steer', at: AFTER_PHASES, messages: [message.id] })
  assert.equal(view(false).status, 'running')
  shared.raw.status = 'done'
  assert.equal(sharedRunView(shared, false)!.status, 'done')
})

test('history tips name a copy by its newest event, and an empty history holds anything', () => {
  const a = team()
  assert.equal(historyTip(a), undefined)
  assert.ok(holdsTip(a, undefined) && holdsTip(a, null))
  startRun(a, 1000)
  const tip = historyTip(a)!
  const b = progressed(a)
  assert.ok(holdsTip(b, tip) && !holdsTip(a, historyTip(b)))
  // Through JSON and `normalizeOrchestration`, as every copy travels.
  assert.ok(holdsTip(normalizeOrchestration(clone(b))!, historyTip(b)))
})

// ---- The environment's side: the coordinator.

function fake(hold: () => boolean = () => false): AgentAdapter {
  let n = 0
  return {
    id: 'claude',
    run(o) {
      let over = false
      const end = (status: 'done' | 'stopped') => {
        if (over) return
        over = true
        if (status === 'done') o.emit({ type: 'text', id: 'x', text: mockTeamReply(o.prompt) ?? 'ok' })
        o.emit({ type: 'turn-end', status })
      }
      void (async () => {
        o.emit({ type: 'session', sessionId: o.sessionId ?? `s-${++n}` })
        if (hold()) return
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

const runsDir = (h: string) => join(h, '.local/share/mango/runs')
const readRun = (h: string, id: string) => JSON.parse(readFileSync(join(runsDir(h), `${id}.json`), 'utf8'))
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms))

/** A desktop hands the run over: running, driver `environment` (what `_handOver` writes). */
function handOver(h: string, o: Orchestration, base = 0, rev = 1000) {
  return new SharedFolders(h).put('runs', o.id, base, rev, runEnvelope(JSON.stringify(o), ENVIRONMENT, o.format))
}

/** Lets a coordinator work until it has finished `tasks` task turns, then stops it. Returns the run as it saved it. */
async function workThenStop(h: string, o: Orchestration, tasks: number): Promise<Orchestration> {
  let done = 0
  let hold = false
  const handle = startCoordinator(options(h, o, fake(() => hold)))
  for (let i = 0; i < 2000 && done < tasks; i++) {
    await tick()
    done = (normalizeOrchestration(readRun(h, o.id).run)?.events ?? []).filter(e => e.kind === 'task-done' || e.kind === 'reviewed').length
    if (done >= tasks) hold = true
  }
  handle.terminate()
  await handle.done
  return normalizeOrchestration(readRun(h, o.id).run)!
}

test('incident 2, environment: a coordinator handed the older copy puts the newer one back instead of redoing the work', async (t) => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const o = team()
  startRun(o, 1000)
  const handover = clone(o)
  handOver(h, o)
  const worked = await workThenStop(h, o, 1)
  const finished = worked.events.filter(e => e.kind === 'task-done' || e.kind === 'reviewed').length
  assert.ok(finished >= 1, 'the first coordinator did some work')
  const tip = historyTip(worked)
  assert.equal(readFileSync(join(runsDir(h), `${o.id}.tip`), 'utf8').trim(), tip)

  // What an older desktop did: its old copy, resumed, written over the newer one with a base that passed the check.
  const stale = clone(handover)
  resume(stale, 5_000_000)
  stale.messages = [{ id: 'msg-late', text: 'Also print the date on receipts', at: 5_000_001 }]
  const rev = new SharedFolders(h).rev('runs', o.id)!
  assert.equal(handOver(h, stale, rev, rev + 1), 'ok')
  // The coordinator's copy it replaced is kept (it was the coordinator's).
  const kept = readdirSync(join(runsDir(h), `${o.id}.history`))
  assert.ok(kept.includes(`${rev}.json`), kept.join(','))

  const second = options(h, o, fake())
  const end = await startCoordinator(second).done
  assert.deepEqual(end, { code: 2, end: 'behind' })
  const back = normalizeOrchestration(readRun(h, o.id).run)!
  assert.equal(back.status, 'paused')
  assert.match(back.note ?? '', /put the newer one back/)
  // Nothing of the first coordinator's work is lost, and the person's message from the older copy is kept.
  assert.ok(holdsTip(back, tip))
  assert.equal(back.events.filter(e => e.kind === 'task-done' || e.kind === 'reviewed').length, finished)
  assert.deepEqual(back.phases.map(p => [p.status, p.tasks?.length ?? 0]), worked.phases.map(p => [p.status, p.tasks?.length ?? 0]))
  assert.ok(back.messages?.some(m => m.id === 'msg-late'))
  // No agent turn ran for the older copy.
  assert.ok(!second.lines.some(l => l.startsWith('Driving')), second.lines.join('\n'))

  // Resume from the restored copy drives it again.
  const resumed = clone(back)
  resume(resumed, 6_000_000)
  const now = new SharedFolders(h).rev('runs', o.id)!
  assert.equal(handOver(h, resumed, now, now + 1), 'ok')
  const third = options(h, o, fake())
  assert.equal((await startCoordinator(third).done).end, 'done')
})

test('a coordinator started on a copy that ended incomplete drives nothing, and every computer still reads it incomplete', async (t) => {
  for (const legacy of [false, true]) {
    const h = home()
    t.after(() => rmSync(h, { recursive: true, force: true }))
    const o = team()
    if (legacy) delete o.format
    startRun(o, 1000)
    o.planned = true
    o.phases = [{ id: 'phase', title: 'Register', goal: 'Take orders', status: 'done', rounds: [], summary: 'Partly done' }]
    o.status = 'done'
    o.checks = 1
    o.lastCheck = 'stuck'
    o.summary = 'The register takes orders; receipts are missing.'
    if (!legacy) o.outcome = { kind: 'incomplete', at: 4000, reason: 'noProgress', detail: 'Receipts are still missing.' }
    o.events.push(event(4000, 'done', 'not complete, no phases left to add'))
    // Saved done by the last driver, with no driver named: a stray start (a restart, an adopting computer) finds it.
    assert.equal(new SharedFolders(h).put('runs', o.id, 0, 1000, runEnvelope(JSON.stringify(o), null, o.format)), 'ok')
    const before = readFileSync(join(runsDir(h), `${o.id}.json`), 'utf8')
    const turns: string[] = []
    const adapter = fake()
    const counted: AgentAdapter = { ...adapter, run(x) { turns.push(x.prompt); return adapter.run(x) } }
    const opts = options(h, o, counted)
    assert.deepEqual(await startCoordinator(opts).done, { code: 0, end: 'not-running' })
    assert.deepEqual(turns, [])
    assert.equal(readFileSync(join(runsDir(h), `${o.id}.json`), 'utf8'), before)
    // Read back as a desktop adopts it: incomplete, with the recorded reason, never finished.
    const shared = { raw: readRun(h, o.id).run, driver: null }
    const view = sharedRunView(shared, false)!
    const seen = sharedOutcome(view)
    assert.equal(seen.result, 'incomplete')
    assert.ok(!finishedResult(seen.result))
    if (!legacy) assert.equal(seen.detail, 'Receipts are still missing.')
    assert.equal(nextJob(view).kind, 'hold')
    assert.equal(putDecision(view, { driving: false, handing: false, meta: { driver: null, running: false }, tip: historyTip(o), me: ME }), 'send')
  }
})

test('incident 1, environment: with no checkpoint left, the older copy is paused with a note once, then resumable', async (t) => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const o = team()
  startRun(o, 1000)
  const handover = clone(o)
  handOver(h, o)
  await workThenStop(h, o, 1)
  const stale = clone(handover)
  resume(stale, 5_000_000)
  const rev = new SharedFolders(h).rev('runs', o.id)!
  handOver(h, stale, rev, rev + 1)
  rmSync(join(runsDir(h), `${o.id}.history`), { recursive: true, force: true })

  assert.deepEqual(await startCoordinator(options(h, o, fake())).done, { code: 2, end: 'behind' })
  const back = normalizeOrchestration(readRun(h, o.id).run)!
  assert.equal(back.status, 'paused')
  assert.match(back.note ?? '', /older than the one the coordinator in the environment saved last/)
  assert.ok(!existsSync(join(runsDir(h), `${o.id}.tip`)))
  // The person read it and resumes: it is driven from that copy.
  resume(back, 6_000_000)
  const now = new SharedFolders(h).rev('runs', o.id)!
  handOver(h, back, now, now + 1)
  assert.equal((await startCoordinator(options(h, o, fake())).done).end, 'done')
})

test('one coordinator per run: a second one finds the run claimed by a live process and leaves it alone', async (t) => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const o = team()
  startRun(o, 1000)
  handOver(h, o)
  const owner = join(h, '.local/share/mango/coordinator', `${o.id}.owner`)
  mkdirSync(join(h, '.local/share/mango/coordinator'), { recursive: true })
  writeFileSync(owner, `${process.ppid}\n`)
  const before = readFileSync(join(runsDir(h), `${o.id}.json`), 'utf8')
  assert.deepEqual(await startCoordinator(options(h, o, fake())).done, { code: 2, end: 'owned' })
  assert.equal(readFileSync(join(runsDir(h), `${o.id}.json`), 'utf8'), before)
  assert.equal(readFileSync(owner, 'utf8').trim(), String(process.ppid))
  // A claim left by a coordinator that died is taken over, and given up at the end.
  writeFileSync(owner, '2147483646\n')
  assert.equal((await startCoordinator(options(h, o, fake())).done).end, 'done')
  assert.ok(!existsSync(owner))
})

test('checkpoints: every ten minutes of revisions, always over the coordinator\'s copy, the newest forty kept', () => {
  const h = home()
  try {
    const f = new SharedFolders(h)
    const o = team()
    const put = (base: number, rev: number, driver: string | null) => f.put('runs', o.id, base, rev, runEnvelope(JSON.stringify(o), driver, o.format))
    const history = () => readdirSync(join(runsDir(h), `${o.id}.history`)).sort((a, b) => parseInt(a) - parseInt(b))
    assert.equal(put(0, 1000, 'desktop-1'), 'ok')
    assert.equal(put(1000, 2000, 'desktop-1'), 'ok')
    assert.deepEqual(history(), ['1000.json'])
    // Less than ten minutes on: not kept again.
    assert.equal(put(2000, 3000, ENVIRONMENT), 'ok')
    assert.deepEqual(history(), ['1000.json'])
    // Over the coordinator's copy: always.
    assert.equal(put(3000, 4000, 'desktop-1'), 'ok')
    assert.deepEqual(history(), ['1000.json', '3000.json'])
    // Ten minutes after the newest checkpoint: kept.
    assert.equal(put(4000, 3000 + 600_000, 'desktop-1'), 'ok')
    assert.deepEqual(history(), ['1000.json', '3000.json'])
    let rev = 3000 + 600_000
    for (let i = 0; i < 60; i++) { assert.equal(put(rev, rev + 600_000, 'desktop-1'), 'ok'); rev += 600_000 }
    assert.equal(history().length, CHECKPOINTS)
    // A stale save is refused and keeps nothing.
    const n = history().length
    assert.equal(put(1, rev + 1, 'desktop-1'), 'stale')
    assert.equal(history().length, n)
    // A save held up by another writer's lock past the wait is refused as busy, never written half way.
    mkdirSync(join(runsDir(h), `.${o.id}.lock`))
    assert.equal(put(rev, rev + 1, 'desktop-1'), 'busy')
  } finally {
    rmSync(h, { recursive: true, force: true })
  }
})

// ---- The environment's save script for runs, run by the local `sh` (Git's on Windows) against a scratch HOME.

const SH = spawnSync('sh', ['-c', 'stat -c %Y . >/dev/null && echo yes'], { encoding: 'utf8' }).stdout?.trim() === 'yes'

test('a run listing detects a dead coordinator on an unchanged revision and respects startup and live processes', { skip: !SH && 'no POSIX sh here' }, t => {
  const h = home()
  t.after(() => rmSync(h, { recursive: true, force: true }))
  const rust = readFileSync(new URL('../src-tauri/src/chats_remote.rs', import.meta.url), 'utf8')
  const script = /const RUN_LIST: &str = r#"([\s\S]*?)"#;/.exec(rust)![1]!.replaceAll('\r\n', '\n')
  const list = (prefix = '') => {
    const r = spawnSync('sh', ['-c', prefix + script], { encoding: 'utf8', env: { ...process.env, HOME: h } })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout.trim()
  }
  const c = join(h, '.local/share/mango/coordinator')
  mkdirSync(c, { recursive: true })
  mkdirSync(runsDir(h), { recursive: true })
  const at = join(runsDir(h), 'o-1.at'), alive = join(c, 'o-1.alive')
  writeFileSync(at, '123\n')
  assert.equal(list(), 'o-1 123')
  utimesSync(at, 1000, 1000)
  assert.equal(list(), 'o-1 123 gone')
  writeFileSync(alive, '1\n')
  assert.equal(list(), 'o-1 123')
  utimesSync(alive, 1000, 1000)
  writeFileSync(join(c, 'o-1.owner'), '99999999\n')
  assert.equal(list(), 'o-1 123 gone')
  assert.equal(list('echo $$ > "$HOME/.local/share/mango/coordinator/o-1.owner"\n'), 'o-1 123')
})

function runPutScript(): string {
  const rust = readFileSync(new URL('../src-tauri/src/chats_remote.rs', import.meta.url), 'utf8')
  const m = /const RUN_PUT: &str = r#"([\s\S]*?)"#;/.exec(rust)
  assert.ok(m, 'RUN_PUT is in chats_remote.rs')
  return m[1]!
}

function shPut(h: string, id: string, base: number, rev: number, data: string): string {
  const r = spawnSync('sh', ['-c', runPutScript(), 'sh', id, String(base), String(rev)], { input: data, encoding: 'utf8', env: { ...process.env, HOME: h } })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

test('the environment refuses a desktop\'s save while the run\'s coordinator is alive', { skip: !SH && 'no POSIX sh here' }, async (t) => {
  const h = home()
  // A process standing in for the coordinator, with a pid `sh` can check.
  const sleeper = spawn('sh', ['-c', 'echo $$; exec sleep 8'], { stdio: ['ignore', 'pipe', 'ignore'] })
  t.after(() => { sleeper.kill(); rmSync(h, { recursive: true, force: true }) })
  const pid = await new Promise<string>(resolve => sleeper.stdout!.once('data', d => resolve(String(d).trim())))
  const o = team()
  const env = (driver: string | null, title: string) => runEnvelope(JSON.stringify({ ...o, title }), driver, o.format)
  assert.equal(shPut(h, o.id, 0, 1000, env(ENVIRONMENT, 'handed over')), 'ok')
  const coord = join(h, '.local/share/mango/coordinator')
  mkdirSync(coord, { recursive: true })
  // Its claim, with a live pid: busy, nothing written.
  writeFileSync(join(coord, `${o.id}.owner`), `${pid}\n`)
  assert.equal(shPut(h, o.id, 1000, 2000, env(null, 'stale desktop')), 'busy')
  assert.equal(readRun(h, o.id).run.title, 'handed over')
  rmSync(join(coord, `${o.id}.owner`))
  // A fresh `.alive` alone (a coordinator from before claims): busy too.
  writeFileSync(join(coord, `${o.id}.alive`), '1\n')
  assert.equal(shPut(h, o.id, 1000, 2000, env(null, 'stale desktop')), 'busy')
  rmSync(join(coord, `${o.id}.alive`))
  // Gone: saved, and the coordinator's copy it replaced is kept.
  assert.equal(shPut(h, o.id, 1000, 2000, env(null, 'resumed')), 'ok')
  assert.equal(readRun(h, o.id).run.title, 'resumed')
  assert.deepEqual(readdirSync(join(runsDir(h), `${o.id}.history`)), ['1000.json'])
  assert.equal(JSON.parse(readFileSync(join(runsDir(h), `${o.id}.history`, '1000.json'), 'utf8')).run.title, 'handed over')
  // As before: a base older than the copy there is stale; a lock left by a writer that died is waited out.
  assert.equal(shPut(h, o.id, 1000, 3000, env(null, 'older')), 'stale')
  assert.ok(!existsSync(join(runsDir(h), `.${o.id}.lock`)))
})
