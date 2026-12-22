import { layoutRun } from '../app/utils/runGraphLayout.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration, Persona, Phase, PhaseTask } from '../app/types/orchestration.ts'
import { graphNodeId } from '../app/types/runGraph.ts'
import type { GraphNodeKind, RunGraph } from '../app/types/runGraph.ts'
import { mockJobOf, mockTeamReply } from '../app/utils/mockTeam.ts'
import {
  addMessage, applySteer, DEFAULT_SETTINGS, newOrchestration, newPersona, nextJob, normalizeOrchestration, parallelWork, resume, startRun,
} from '../app/utils/orchestration.ts'
import { createControl, drive } from '../app/utils/orchestrationEngine.ts'
import { answerDecision } from '../app/utils/runDecisions.ts'
import type { TurnResult } from '../app/utils/orchestrationEngine.ts'
import { runOutcome } from '../app/utils/runFacts.ts'
import { attemptKey, projectRun } from '../app/utils/runGraph.ts'
import type { RunLiveInput } from '../app/utils/runGraph.ts'
import { ancestors, criticalPath, focusNodes } from '../app/utils/runGraphTraversal.ts'

/*
 * Recovery and history in the live graph: accepted repairs, resolved attempts, wait reasons from the phase exits, the
 * real overlap gate, early review inputs, replacement approvals and collapsed groups. Plain Node, no Vue.
 */

const T = 1_700_000_000_000
const local: RunLiveInput = { now: T + 60_000, freshness: 'local', observedAt: T + 60_000 }
const id = (kind: GraphNodeKind, phaseId: string | null = null, entity: string | null = null, attempt: string | null = null) =>
  graphNodeId(kind, phaseId, entity, attempt)
const round = (r: number) => attemptKey(null, r, null).id
const has = (g: RunGraph, from: string, to: string, kind?: string) =>
  g.edges.some(e => e.from === from && e.to === to && (!kind || e.kind === kind))
const into = (g: RunGraph, to: string, kind?: string) => g.edges.filter(e => e.to === to && (!kind || e.kind === kind)).map(e => e.from)

const persona = (pid: string, role: Persona['role']): Persona =>
  ({ id: pid, name: pid, role, focus: '', brief: '', agent: 'claude', model: 'sonnet' })
const task = (tid: string, extra: Partial<PhaseTask> = {}): PhaseTask =>
  ({ id: tid, key: tid, persona: '', title: 'Task ' + tid, brief: 'Do ' + tid, status: 'pending', dependsOn: [], writes: ['src/' + tid + '.ts'], ...extra })
const phase = (pid: string, extra: Partial<Phase> = {}): Phase =>
  ({ id: pid, title: 'Phase ' + pid, goal: 'Build ' + pid, status: 'pending', rounds: [], ...extra })

function record(extra: Partial<Orchestration> = {}): Orchestration {
  return {
    format: 2, id: 'run-r', projectPath: '/home/someone/project', title: 'Export', goal: 'Export a table', status: 'running',
    personas: [persona('lead', 'lead'), persona('w1', 'worker'), persona('w2', 'worker'), persona('r1', 'reviewer')],
    settings: { ...DEFAULT_SETTINGS, workspace: 'shared' }, phases: [], planned: true, checks: 0,
    chats: { lead: 'c-lead', w1: 'c-w1', w2: 'c-w2', r1: 'c-r1' }, events: [], createdAt: T, updatedAt: T, startedAt: T, activeMs: 0, runningSince: T,
    ...extra,
  }
}

/** A small team driven through the real engine with the preview's replies; `broken` replies are unreadable or fail. */
function team(reviewer = true) {
  const run = newOrchestration('/preview', { agent: 'claude', model: 'haiku', mode: 'auto' }, 1000)
  run.settings.planFirst = false
  run.settings.commit = false
  run.goal = 'Export accessible tables'
  if (reviewer) run.personas.push(newPersona('reviewer', { agent: 'claude', model: 'haiku' }, 'reviewer'))
  startRun(run, 1000)
  return run
}

type Script = (kind: ReturnType<typeof mockJobOf>, prompt: string) => TurnResult | undefined
async function driveWith(run: Orchestration, clock: { now: number }, script: Script = () => undefined) {
  await drive(run, {
    control: createControl(), now: () => ++clock.now, save() {},
    async runTurn(_persona, prompt, _opts, _current, observer) {
      observer!.started('simulation')
      return script(mockJobOf(prompt), prompt) ?? { status: 'done', text: mockTeamReply(prompt) ?? 'ok' }
    },
  })
}
const reload = (run: Orchestration) => normalizeOrchestration(JSON.parse(JSON.stringify(run)))!

test('a repaired review and completion check resolve to the accepted reply; the malformed try stays history (f-mxx1d0gds0k1, f-mxx1h860ge14)', async () => {
  const run = team()
  const clock = { now: 1000 }
  const broken = new Set(['review', 'check'])
  await driveWith(run, clock, kind => {
    if (!kind || !broken.has(kind)) return
    broken.delete(kind)
    return { status: 'done', text: 'not a fenced reply' }
  })
  assert.equal(runOutcome(run), 'complete')
  assert.equal(nextJob(run).kind, 'done')
  const malformed = run.attempts!.filter(a => a.status === 'unverified')
  assert.deepEqual(malformed.map(a => a.kind).sort(), ['check', 'review'])
  const { graph, live } = projectRun(run, { now: clock.now, freshness: 'local', observedAt: clock.now })
  for (const row of malformed) {
    const logical = live.attemptNodes.get(row.id)!
    assert.equal(live.nodes.get(logical)?.status, 'finished', 'the accepted repair decides ' + row.kind)
    const repair = run.attempts!.find(a => a.kind === 'repair' && a.dispatch === row.id)!
    const node = live.attemptNodes.get(repair.id)!
    assert.notEqual(node, logical, 'the repair stays a node of its own')
    assert.equal(live.nodes.get(node)?.status, 'finished')
    assert.ok(has(graph, logical, node, 'history'))
  }
  const review = live.attemptNodes.get(malformed.find(a => a.kind === 'review')!.id)!
  const group = id('phase', graph.nodes.find(n => n.id === review)!.phaseId)
  const reason = live.nodes.get(group)!.reason
  assert.ok(!reason || !('nodeId' in reason) || reason.nodeId !== review, 'the phase is not held by the repaired review')
  assert.deepEqual(focusNodes(graph, live, 'blocked'), [])
})

test('a repair that ended with stopped checks keeps the step unverified', () => {
  const p = phase('p1', { status: 'done', summary: 'Built', startedAt: T, endedAt: T + 900,
    rounds: [{ reviews: [{ persona: 'r1', verdict: 'approve', summary: 'Fine', at: T + 500, findings: [] }] }] })
  const o = record({ phases: [p], status: 'done', checks: 1, lastCheck: 'complete', summary: 'Done', endedAt: T + 1000,
    attempts: [
      { id: 'a0', kind: 'build', phase: 'p1', persona: 'lead', startedAt: T + 10, endedAt: T + 400, status: 'finished' },
      { id: 'a1', kind: 'review', phase: 'p1', round: 0, persona: 'r1', startedAt: T + 410, endedAt: T + 450, status: 'unverified' },
      { id: 'a2', kind: 'repair', phase: 'p1', round: 0, persona: 'r1', dispatch: 'a1', startedAt: T + 451, endedAt: T + 500, status: 'unverified' },
    ], attemptSequence: 3 })
  const { live } = projectRun(o, local)
  assert.equal(live.nodes.get(id('review', 'p1', 'r1', round(0)))?.status, 'unverified')
  assert.equal(live.nodes.get(id('phase', 'p1'))?.status, 'unverified')
  // A failed repair of the current attempt is current, not history.
  o.attempts![2]!.status = 'failed'
  o.status = 'paused'
  const failed = projectRun(o, local)
  const repair = failed.live.attemptNodes.get('a2')!
  assert.equal(failed.live.nodes.get(repair)?.replaced, undefined)
  assert.ok(focusNodes(failed.graph, failed.live, 'blocked').includes(repair))
})

test('resolved repairs and earlier completion checks leave blocked focus once later work succeeds (f-mxx6gjpsiww7)', async () => {
  // Planning: an unreadable reply, a failed repair, a restart and a successful retry.
  let run = team(false)
  const clock = { now: 1000 }
  let plans = 0
  await driveWith(run, clock, kind => {
    if (kind !== 'plan' && kind !== 'repair') return
    plans++
    if (plans === 1) return { status: 'done', text: 'not a plan' }
    if (plans === 2) return { status: 'error', text: '', error: 'Offline' }
  })
  assert.equal(run.status, 'paused')
  run = reload(run)
  const repair = run.attempts!.find(a => a.kind === 'repair')!
  assert.equal(repair.status, 'failed')
  const paused = projectRun(run, { now: clock.now, freshness: 'local', observedAt: clock.now })
  assert.ok(focusNodes(paused.graph, paused.live, 'blocked').includes(paused.live.attemptNodes.get(repair.id)!))
  resume(run, ++clock.now)
  await driveWith(run, clock)
  assert.equal(runOutcome(run), 'complete')
  assert.equal(nextJob(run).kind, 'done')
  const after = projectRun(run, { now: clock.now, freshness: 'local', observedAt: clock.now })
  const node = after.live.attemptNodes.get(repair.id)!
  assert.equal(after.live.nodes.get(node)?.status, 'failed', 'the failed repair stays visible as history')
  assert.equal(after.live.nodes.get(node)?.replaced, true)
  assert.deepEqual(focusNodes(after.graph, after.live, 'blocked'), [])

  // Completion: a first check adds work, a second check confirms the goal.
  const added = team(false)
  const time = { now: 1000 }
  let checks = 0
  await driveWith(added, time, (kind) => {
    if (kind !== 'check' || checks++) return
    return { status: 'done', text: '```mango-check\n' + JSON.stringify({ complete: false, phases: [{ title: 'Follow-up', goal: 'Cover the gap the check found.' }] }) + '\n```' }
  })
  assert.equal(added.checks, 2)
  assert.equal(runOutcome(added), 'complete')
  assert.equal(nextJob(added).kind, 'done')
  const done = projectRun(added, { now: time.now, freshness: 'local', observedAt: time.now })
  const first = done.graph.nodes.find(n => n.kind === 'completion' && n.attempt?.tryNumber === 1)!
  const second = done.graph.nodes.find(n => n.kind === 'completion' && n.attempt?.tryNumber === 2)!
  assert.equal(done.live.nodes.get(first.id)?.status, 'incomplete', 'the earlier check keeps its result')
  assert.equal(done.live.nodes.get(first.id)?.replaced, true)
  assert.equal(done.live.nodes.get(second.id)?.status, 'finished')
  assert.deepEqual(focusNodes(done.graph, done.live, 'blocked'), [])
})

test('a later phase waits on the phase exits, never on an obsolete failed try (f-mxx1d0gdv0up)', () => {
  const o = record({
    settings: { ...DEFAULT_SETTINGS, workspace: 'shared', reviewRounds: 0 },
    phases: [
      phase('p1', { status: 'working', startedAt: T, tasks: [
        task('a', { persona: 'lead', status: 'working', dispatch: 'd2', startedAt: T + 20, handoff: { persona: 'w1', report: 'Broke', at: T + 10 } }),
        task('b', { persona: 'w1', dependsOn: ['a'] }),
      ] }),
      phase('p2', { tasks: [task('c')] }),
    ],
    attempts: [
      { id: 'a0', kind: 'work', phase: 'p1', task: 'a', persona: 'w1', dispatch: 'd1', startedAt: T + 1, endedAt: T + 10, status: 'failed' },
      { id: 'a1', kind: 'work', phase: 'p1', task: 'a', persona: 'lead', dispatch: 'd2', startedAt: T + 20, status: 'running' },
    ],
    attemptSequence: 2,
  })
  const { graph, live } = projectRun(o, local)
  const failed = live.attemptNodes.get('a0')!
  assert.equal(live.nodes.get(failed)?.status, 'failed')
  assert.equal(live.nodes.get(failed)?.replaced, true)
  assert.equal(live.nodes.get(id('task', 'p1', 'a'))?.status, 'running')
  const exit = id('build', 'p1')
  assert.ok(has(graph, exit, id('task', 'p2', 'c'), 'dependency'))
  for (const node of [id('phase', 'p2'), id('task', 'p2', 'c')]) {
    assert.deepEqual(live.nodes.get(node)?.reason, { code: 'prerequisite', nodeId: exit }, node)
  }
  assert.ok(!focusNodes(graph, live, 'blocked').includes(failed))
})

test('a collapsed closed phase shows its publication under way until it settles (f-mxx1h8608qhz)', () => {
  const closed = (pid: string) => phase(pid, { status: 'done', summary: 'Built', startedAt: T, endedAt: T + 100, issue: { number: 10, url: 'https://github.com/someone/project/issues/10' },
    criteria: [{ id: 'c-' + pid, description: 'pnpm test', method: 'test', required: true, result: 'passed' }],
    evidence: [{ id: 'e-' + pid, criterion: 'c-' + pid, actor: 'lead', at: T + 90, source: 'tool', revision: 0, summary: 'tests pass', command: 'pnpm test', exit: 0 }] })
  const ids = ['p1', 'p2', 'p3', 'p4']
  const o = record({
    settings: { ...DEFAULT_SETTINGS, workspace: 'shared', reviewRounds: 0 },
    tracker: { kind: 'github', repo: 'someone/project', issue: { number: 1, url: 'https://github.com/someone/project/issues/1' } }, phases: ids.map(closed), checks: 1, lastCheck: 'complete', summary: 'Done',
    attempts: ids.map((pid, k) => ({ id: 'a' + k, kind: 'publication' as const, operation: 'close' as const, phase: pid,
      startedAt: T + 200 + k, status: 'running' as const })),
    attemptSequence: 4,
  })
  const { graph, live } = projectRun(o, local)
  for (const [k, pid] of ids.entries()) {
    const child = live.attemptNodes.get('a' + k)!
    assert.equal(graph.nodes.find(n => n.id === child)?.phaseId, pid)
    assert.equal(live.nodes.get(child)?.status, 'running')
    assert.equal(live.nodes.get(id('phase', pid))?.status, 'running', pid + ' is not finished while publishing')
  }
  for (const row of o.attempts!) {
    row.status = 'finished'
    row.endedAt = T + 300
  }
  const settled = projectRun(o, local)
  for (const pid of ids) assert.equal(settled.live.nodes.get(id('phase', pid))?.status, 'finished')
})

test('a replacement approval during a phase keeps its executed work before the proposal and gates the rest (f-mxwzv2dllnr3)', () => {
  const o = record({
    settings: { ...DEFAULT_SETTINGS, workspace: 'shared', planFirst: true },
    plan: { revision: 1, approved: 1, history: [] },
    decisions: [{ id: 'd1', kind: 'plan', revision: 1, question: 'Approve?', at: T, status: 'answered', action: 'approve', answer: '', answeredAt: T + 1 }],
    phases: [
      phase('p1', { goal: 'First goal', status: 'working', startedAt: T + 2, assignmentRevision: 1, tasks: [
        task('a', { persona: 'w1', status: 'done', startedAt: T + 3, endedAt: T + 10, report: 'Done' }),
        task('b', { persona: 'w2', dependsOn: ['a'] }),
      ] }),
      phase('p2', { assignmentRevision: 1, tasks: [task('c', { persona: 'w1' })] }),
    ],
    attempts: [
      { id: 'a0', kind: 'plan', persona: 'lead', revision: 1, startedAt: T, endedAt: T + 1, status: 'finished' },
      { id: 'a1', kind: 'work', phase: 'p1', task: 'a', persona: 'w1', startedAt: T + 3, endedAt: T + 10, status: 'finished' },
    ],
    attemptSequence: 2,
  })
  addMessage(o, 'Change the first goal', {}, T + 20)
  const steer = nextJob(o)
  assert.equal(steer.kind, 'steer')
  applySteer(o, steer as Extract<typeof steer, { kind: 'steer' }>, { change: true, phases: [{ title: 'Phase p1', goal: 'First goal, changed' }, { title: 'Phase p2', goal: 'Build p2' }] }, 'Revised', T + 30)
  assert.equal(o.plan?.revision, 2)
  assert.deepEqual(nextJob(o), { kind: 'hold', phase: -1, reason: 'Awaiting plan approval.' })
  const { graph, live } = projectRun(o, local)
  const plan2 = id('plan', null, null, attemptKey(2, null, null).id)
  const approval2 = id('approval', null, null, attemptKey(2, null, null).id)
  const executed = id('task', 'p1', 'a'), remaining = id('task', 'p1', 'b'), build = id('build', 'p1')
  const layout = layoutRun(graph, ['p1'])
  const x = (id: string) => layout.nodes.get(id)!.x
  assert.ok(x(executed) < x(plan2) && x(plan2) < x(approval2) && x(approval2) < x(remaining))
  assert.ok(has(graph, executed, plan2, 'dependency'), 'executed work precedes the proposal')
  assert.ok(has(graph, plan2, approval2, 'dependency'))
  assert.ok(has(graph, approval2, build, 'dependency'), 'the build waits for the new approval')
  assert.ok(has(graph, approval2, remaining, 'dependency'), 'remaining tasks wait for it too')
  assert.ok(!has(graph, executed, build), 'executed work reaches the build only through the approval')
  assert.ok(!into(graph, plan2).includes(id('review', 'p1', 'r1', round(0))), 'the proposal does not follow work still to come')
  assert.ok(!ancestors(graph, executed).has(approval2))
  assert.ok(ancestors(graph, build).has(approval2) && ancestors(graph, id('task', 'p2', 'c')).has(approval2))
  assert.equal(live.nodes.get(executed)?.status, 'finished')
  assert.equal(live.nodes.get(approval2)?.status, 'waiting')
  for (const node of [remaining, id('task', 'p2', 'c')]) {
    assert.deepEqual(live.nodes.get(node)?.reason, { code: 'approval', nodeId: approval2 }, node)
  }
  assert.deepEqual(live.nodes.get(build)?.reason, { code: 'prerequisite', nodeId: remaining })
  // Approving keeps every identity and edge: history does not move.
  const pending = o.decisions!.find(d => d.status === 'pending')!
  assert.ok(answerDecision(o, pending.id, 2, '', 'approve'))
  const approved = projectRun(o, local, { graph, live, timings: projectRun(o, local).timings })
  assert.deepEqual(approved.graph.edges.map(e => e.id).sort(), graph.edges.map(e => e.id).sort())
  assert.equal(approved.live.nodes.get(approval2)?.status, 'finished')
})

test('cross-phase edges follow the real overlap gate: conflicting writes wait, overlap reaches only the next phase (f-mxx1h860ramv)', () => {
  const o = record({
    settings: { ...DEFAULT_SETTINGS, workspace: 'isolated', planFirst: true },
    plan: { revision: 1, approved: 1, history: [] },
    decisions: [{ id: 'd1', kind: 'plan', revision: 1, question: 'Approve?', at: T, status: 'answered', action: 'approve', answer: '', answeredAt: T + 1 }],
    phases: [
      phase('p1', { status: 'working', startedAt: T + 2, tasks: [task('a', { persona: 'w1', status: 'working', startedAt: T + 3, dispatch: 'd', writes: ['src/shared.ts'] })] }),
      phase('p2', { independent: true, tasks: [task('b', { writes: ['src/shared.ts'] })] }),
      phase('p3', { independent: true, tasks: [task('c', { writes: ['src/c.ts'] })] }),
      phase('p4', { independent: true, tasks: [task('d', { writes: ['src/d.ts'] })] }),
    ],
  })
  assert.equal(parallelWork(o), undefined, 'the driver withholds the conflicting phase')
  const { graph, live } = projectRun(o, local)
  const approval = id('approval', null, null, attemptKey(1, null, null).id)
  assert.ok(!into(graph, id('task', 'p2', 'b')).includes(approval), 'a conflicting phase does not start from the approval')
  assert.ok(ancestors(graph, id('task', 'p2', 'b')).has(id('task', 'p1', 'a')))
  // p3 may overlap only p2, so it still follows p1 rather than the approval.
  assert.ok(!into(graph, id('task', 'p3', 'c')).includes(approval))
  assert.ok(ancestors(graph, id('task', 'p3', 'c')).has(id('build', 'p1')))
  assert.ok(!ancestors(graph, id('task', 'p3', 'c')).has(id('task', 'p2', 'b')), 'p3 is disjoint from p2 and may run beside it')
  assert.ok(ancestors(graph, id('task', 'p4', 'd')).has(id('build', 'p2')))
  assert.equal(live.nodes.get(id('task', 'p2', 'b'))?.status, 'queued')
  const path = criticalPath(graph, live)
  assert.ok(path)
  // Disjoint work right after the current phase starts from the same point as that phase.
  const free = record({ ...o, phases: [o.phases[0]!, phase('p2', { independent: true, tasks: [task('b', { writes: ['src/b.ts'] })] })] })
  const overlap = projectRun(free, local)
  assert.deepEqual(parallelWork(free)?.phase, 1)
  assert.ok(has(overlap.graph, approval, id('task', 'p2', 'b'), 'dependency'))
  assert.equal(overlap.live.nodes.get(id('task', 'p2', 'b'))?.status, 'ready')
  assert.ok(ancestors(overlap.graph, id('integration', 'p2', 'b')).has(id('build', 'p1')), 'integration still follows the earlier phase')
  assert.ok(ancestors(overlap.graph, id('build', 'p2')).has(id('build', 'p1')))
})

test('early review links the reports it was given, not workers still running (f-mxx1h860lxan)', () => {
  const o = record({
    settings: { ...DEFAULT_SETTINGS, workspace: 'shared', earlyReview: true },
    phases: [phase('p1', { status: 'working', startedAt: T, earlyReview: { at: T + 20 }, tasks: [
      task('fast', { persona: 'w1', status: 'done', startedAt: T + 1, endedAt: T + 10, report: 'Fast report' }),
      task('next', { persona: 'w1', status: 'working', startedAt: T + 21, dependsOn: ['fast'] }),
      task('slow', { persona: 'w2', status: 'working', startedAt: T + 1 }),
    ] })],
    attempts: [{ id: 'a0', kind: 'earlyReview', phase: 'p1', persona: 'lead', startedAt: T + 20, status: 'running' }],
    attemptSequence: 1,
  })
  const { graph } = projectRun(o, local)
  const early = id('earlyReview', 'p1')
  assert.deepEqual(into(graph, early, 'dependency'), [id('task', 'p1', 'fast')])
  assert.deepEqual(into(graph, early, 'history'), [])
  assert.ok(!into(graph, early).includes(id('task', 'p1', 'slow')) && !into(graph, early).includes(id('task', 'p1', 'next')))
  assert.ok(!into(graph, early).includes(id('plan')), 'not only plan approval')
  assert.ok(has(graph, early, id('build', 'p1'), 'history'), 'advice does not gate the build')
  // Without a known dispatch time nothing is guessed: it hangs where the phase starts.
  delete o.phases[0]!.tasks![0]!.endedAt
  assert.deepEqual(into(projectRun(o, local).graph, early), [id('plan')])
})

test('a revision after the build keeps the executed build before the proposal and rebuilds after its approval', () => {
  const o = record({
    personas: [persona('lead', 'lead'), persona('r1', 'reviewer')],
    settings: { ...DEFAULT_SETTINGS, workspace: 'shared', planFirst: true },
    plan: { revision: 1, approved: 1, history: [] },
    decisions: [{ id: 'd1', kind: 'plan', revision: 1, question: 'Approve?', at: T, status: 'answered', action: 'approve', answer: '', answeredAt: T + 1 }],
    phases: [phase('p1', { status: 'reviewing', startedAt: T + 2, summary: 'Built', tasks: [] })],
    attempts: [{ id: 'a0', kind: 'build', phase: 'p1', persona: 'lead', startedAt: T + 3, endedAt: T + 10, status: 'finished' }],
    attemptSequence: 1,
  })
  addMessage(o, 'Change the goal', {}, T + 20)
  const steer = nextJob(o)
  applySteer(o, steer as Extract<typeof steer, { kind: 'steer' }>, { change: true, phases: [{ title: 'Phase p1', goal: 'Changed' }] }, 'Revised', T + 30)
  assert.equal(o.phases[0]!.summary, undefined, 'the revision invalidated the build')
  const { graph, live } = projectRun(o, local)
  const plan2 = id('plan', null, null, attemptKey(2, null, null).id), approval2 = id('approval', null, null, attemptKey(2, null, null).id)
  const executed = live.attemptNodes.get('a0')!
  assert.notEqual(executed, id('build', 'p1'))
  assert.equal(live.nodes.get(executed)?.status, 'finished')
  assert.equal(live.nodes.get(executed)?.replaced, true)
  assert.ok(has(graph, executed, plan2, 'history'), 'the build that ran precedes the proposal')
  assert.ok(has(graph, approval2, id('build', 'p1'), 'dependency'), 'the rebuild waits for the approval')
  assert.ok(ancestors(graph, id('review', 'p1', 'r1', round(0))).has(approval2))
  assert.deepEqual(live.nodes.get(id('build', 'p1'))?.reason, { code: 'approval', nodeId: approval2 })
  // The rebuild after approval keeps every identity.
  const pending = o.decisions!.find(d => d.status === 'pending')!
  assert.ok(answerDecision(o, pending.id, 2, '', 'approve'))
  o.attempts!.push({ id: 'a1', kind: 'build', phase: 'p1', persona: 'lead', startedAt: Date.now(), status: 'running' })
  o.attemptSequence = 2
  const rebuilding = projectRun(o, local)
  assert.equal(rebuilding.live.attemptNodes.get('a0'), executed)
  assert.equal(rebuilding.live.attemptNodes.get('a1'), id('build', 'p1'))
  assert.equal(rebuilding.live.nodes.get(id('build', 'p1'))?.status, 'running')
})

test('hundreds of nodes with repairs, retries and checks keep stable ids and only current blockers', () => {
  const phases: Phase[] = []
  const attempts: NonNullable<Orchestration['attempts']> = []
  let n = 0
  const at = (k: number) => T + 1000 * k
  for (let k = 0; k < 60; k++) {
    const pid = 'p' + k
    phases.push(phase(pid, { status: 'done', summary: 'Built', startedAt: at(k), endedAt: at(k) + 900,
      tasks: [task('a' + k, { persona: 'w1', status: 'done', startedAt: at(k) + 1, endedAt: at(k) + 100, report: 'Done' }),
        task('b' + k, { persona: 'w2', status: 'done', dependsOn: ['a' + k], startedAt: at(k) + 101, endedAt: at(k) + 200, report: 'Done' })],
      rounds: [{ reviews: [{ persona: 'r1', verdict: 'approve', summary: 'Fine', at: at(k) + 500, findings: [] }] }] }))
    // A failed worker try, then the accepted one; a malformed review repaired.
    attempts.push({ id: 'a' + n++, kind: 'work', phase: pid, task: 'a' + k, persona: 'w1', startedAt: at(k) + 1, endedAt: at(k) + 50, status: 'failed' })
    attempts.push({ id: 'a' + n++, kind: 'work', phase: pid, task: 'a' + k, persona: 'w1', startedAt: at(k) + 51, endedAt: at(k) + 100, status: 'finished' })
    attempts.push({ id: 'a' + n++, kind: 'work', phase: pid, task: 'b' + k, persona: 'w2', startedAt: at(k) + 101, endedAt: at(k) + 200, status: 'finished' })
    attempts.push({ id: 'a' + n++, kind: 'build', phase: pid, persona: 'lead', startedAt: at(k) + 201, endedAt: at(k) + 400, status: 'finished' })
    attempts.push({ id: 'a' + n, kind: 'review', phase: pid, round: 0, persona: 'r1', startedAt: at(k) + 401, endedAt: at(k) + 450, status: 'unverified' })
    attempts.push({ id: 'a' + (n + 1), kind: 'repair', phase: pid, round: 0, persona: 'r1', dispatch: 'a' + n, startedAt: at(k) + 451, endedAt: at(k) + 500, status: 'finished' })
    n += 2
  }
  attempts.push({ id: 'a' + n++, kind: 'check', revision: 1, persona: 'lead', startedAt: at(61), endedAt: at(61) + 10, status: 'finished' })
  attempts.push({ id: 'a' + n++, kind: 'check', revision: 2, persona: 'lead', startedAt: at(62), endedAt: at(62) + 10, status: 'finished' })
  const o = record({ phases, attempts, attemptSequence: n, checks: 2, lastCheck: 'complete', status: 'done', summary: 'Done', endedAt: at(63),
    checkHistory: [{ cycle: 0, n: 1, after: 60, result: 'added' }] })
  const started = performance.now()
  const first = projectRun(o, local)
  const again = projectRun(o, local, first)
  const ms = performance.now() - started
  assert.ok(first.graph.nodes.length > 400, String(first.graph.nodes.length))
  assert.equal(again.graph, first.graph, 'an unchanged record keeps its graph object')
  assert.ok(ms < 3000, 'projected twice in ' + Math.round(ms) + ' ms')
  for (const k of [0, 59]) {
    assert.equal(first.live.nodes.get(id('review', 'p' + k, 'r1', round(0)))?.status, 'finished')
    assert.equal(first.live.nodes.get(id('task', 'p' + k, 'a' + k))?.status, 'finished')
  }
  assert.equal(first.graph.nodes.filter(n => n.kind === 'repair').length, 60)
  assert.deepEqual(focusNodes(first.graph, first.live, 'blocked'), [], 'resolved tries and earlier checks are history')
  const earlier = first.graph.nodes.find(n => n.kind === 'completion' && n.attempt?.tryNumber === 1)!
  assert.equal(first.live.nodes.get(earlier.id)?.replaced, true)
})

test('each replacement plan during a phase splits only the work still to come at its own revision (f-mxxsrn312bo8)', () => {
  const o = record({
    settings: { ...DEFAULT_SETTINGS, workspace: 'shared', planFirst: true },
    plan: { revision: 1, approved: 1, history: [] },
    decisions: [{ id: 'd1', kind: 'plan', revision: 1, question: 'Approve?', at: T, status: 'answered', action: 'approve', answer: '', answeredAt: T + 1 }],
    phases: [
      phase('p1', { goal: 'First goal', status: 'working', startedAt: T + 2, assignmentRevision: 1, tasks: [
        task('a', { persona: 'w1', status: 'done', startedAt: T + 3, endedAt: T + 10, report: 'Done' }),
        task('b', { persona: 'w2', dependsOn: ['a'] }),
        task('c', { persona: 'w1', dependsOn: ['b'] }),
      ] }),
    ],
    attempts: [
      { id: 'a0', kind: 'plan', persona: 'lead', revision: 1, startedAt: T, endedAt: T + 1, status: 'finished' },
      { id: 'a1', kind: 'work', phase: 'p1', task: 'a', persona: 'w1', startedAt: T + 3, endedAt: T + 10, status: 'finished' },
    ],
    attemptSequence: 2,
  })
  const steer = (text: string, at: number) => {
    addMessage(o, text, {}, at)
    const job = nextJob(o)
    assert.equal(job.kind, 'steer')
    applySteer(o, job as Extract<typeof job, { kind: 'steer' }>, { change: true, phases: [{ title: 'Phase p1', goal: text }] }, 'Revised', at + 5)
  }
  steer('Change once', T + 20)
  assert.equal(o.plan?.revision, 2)
  assert.ok(answerDecision(o, o.decisions!.find(d => d.status === 'pending')!.id, 2, '', 'approve'))
  const b = o.phases[0]!.tasks!.find(t => t.id === 'b')!
  Object.assign(b, { status: 'done', startedAt: T + 40, endedAt: T + 50, report: 'Done' })
  o.attempts!.push({ id: 'a2', kind: 'work', phase: 'p1', task: 'b', persona: 'w2', startedAt: T + 40, endedAt: T + 50, status: 'finished' })
  o.attemptSequence = 3
  steer('Change twice', T + 60)
  assert.equal(o.plan?.revision, 3)
  const { graph, live } = projectRun(o, local)
  const plan = (n: number) => id('plan', null, null, attemptKey(n, null, null).id)
  const approval = (n: number) => id('approval', null, null, attemptKey(n, null, null).id)
  const [ta, tb, tc] = ['a', 'b', 'c'].map(k => id('task', 'p1', k)) as [string, string, string]
  assert.ok(has(graph, ta, plan(2)), 'A precedes plan 2')
  assert.ok(has(graph, approval(2), tb), 'B waited for approval 2')
  assert.ok(has(graph, tb, plan(3)), 'B precedes plan 3')
  assert.ok(has(graph, approval(3), tc), 'only C waits for approval 3')
  assert.ok(!ancestors(graph, tb).has(approval(3)), 'finished B does not follow the pending approval')
  assert.ok(ancestors(graph, plan(3)).has(approval(2)))
  assert.ok(ancestors(graph, id('build', 'p1')).has(approval(3)))
  const layout = layoutRun(graph, ['p1'])
  const x = (n: string) => layout.nodes.get(n)!.x
  assert.ok(x(ta) < x(plan(2)) && x(approval(2)) < x(tb) && x(tb) < x(plan(3)) && x(approval(3)) < x(tc))
  assert.equal(live.nodes.get(tb)?.status, 'finished')
  assert.equal(live.nodes.get(approval(3))?.status, 'waiting')
  assert.deepEqual(live.nodes.get(tc)?.reason, { code: 'approval', nodeId: approval(3) })
})
