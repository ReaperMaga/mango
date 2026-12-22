import test from 'node:test'
import assert from 'node:assert/strict'
import type { Decision, Finding, Orchestration, Persona, Phase, PhaseTask, RunAttempt } from '../app/types/orchestration.ts'
import { graphDetailLimits, graphEdge, graphNodeId } from '../app/types/runGraph.ts'
import type { GraphNodeKind, RunGraph } from '../app/types/runGraph.ts'
import { DEFAULT_SETTINGS, demoOrchestration } from '../app/utils/orchestration.ts'
import { attemptKey, attemptNodeIds, projectRun, runGraph, scrubText } from '../app/utils/runGraph.ts'
import { addMessage, applyCheck, applySteer, beginJob, failTask, nextJob, parallelWork, requestRecheck } from '../app/utils/orchestration.ts'
import type { RunLiveInput } from '../app/utils/runGraph.ts'
import { inspectRunNode, parseNodeId } from '../app/utils/runGraphInspector.ts'
import { createLayoutCache } from '../app/utils/runGraphLayout.ts'
import { answerDecision, closureHolds, recordEvidence, taskQuestion } from '../app/utils/runDecisions.ts'

const T = 1_700_000_000_000
const local: RunLiveInput = { now: T + 60_000, freshness: 'local', observedAt: T + 60_000 }

const persona = (id: string, role: Persona['role'], strictness?: Persona['strictness']): Persona =>
  ({ id, name: id, role, focus: '', brief: '', agent: 'claude', model: 'sonnet', ...(strictness ? { strictness } : {}) })
const task = (id: string, extra: Partial<PhaseTask> = {}): PhaseTask =>
  ({ id, key: id, persona: '', title: 'Task ' + id, brief: 'Do ' + id, status: 'pending', dependsOn: [], writes: ['src/' + id + '.ts'], ...extra })
const phase = (id: string, extra: Partial<Phase> = {}): Phase =>
  ({ id, title: 'Phase ' + id, goal: 'Build ' + id, status: 'pending', rounds: [], ...extra })
const finding = (id: string, severity: Finding['severity'], extra: Partial<Finding> = {}): Finding =>
  ({ id, severity, title: 'Finding ' + id, detail: 'Detail ' + id, status: 'open', ...extra })

function run(extra: Partial<Orchestration> = {}): Orchestration {
  return {
    format: 2, id: 'run-1', projectPath: '/home/someone/project', title: 'Export', goal: 'Export a table', status: 'running',
    personas: [persona('lead', 'lead'), persona('w1', 'worker'), persona('w2', 'worker'), persona('r1', 'reviewer', 4), persona('r2', 'reviewer')],
    settings: { ...DEFAULT_SETTINGS, workspace: 'shared' }, phases: [], planned: true, checks: 0,
    chats: { lead: 'c-lead', w1: 'c-w1', r1: 'c-r1' }, events: [], createdAt: T, updatedAt: T, startedAt: T, activeMs: 0, runningSince: T,
    ...extra,
  }
}

const id = (kind: GraphNodeKind, phaseId: string | null = null, entity: string | null = null, attempt: string | null = null) =>
  graphNodeId(kind, phaseId, entity, attempt)
const round = (r: number) => attemptKey(null, r, null).id
const has = (g: RunGraph, from: string, to: string, kind?: string) =>
  g.edges.some(e => e.from === from && e.to === to && (!kind || e.kind === kind))

function wellFormed(g: RunGraph, live: ReturnType<typeof projectRun>['live']) {
  const ids = new Set(g.nodes.map(n => n.id))
  assert.equal(ids.size, g.nodes.length, 'node ids are unique')
  assert.deepEqual(new Set(live.nodes.keys()), ids, 'one live entry per node')
  assert.equal(new Set(g.edges.map(e => e.id)).size, g.edges.length, 'edge ids are unique')
  for (const e of g.edges) {
    assert.ok(ids.has(e.from) && ids.has(e.to), 'edges join nodes of the graph')
    assert.deepEqual(e, graphEdge(e.kind, e.from, e.to))
  }
  for (const n of g.nodes) {
    assert.equal(n.id, graphNodeId(n.kind, n.phaseId, parseNodeId(n.id)!.entity, n.attempt?.id ?? null))
    assert.ok(!n.title || n.title.length <= graphDetailLimits.titleChars)
  }
  // Directed and acyclic, so a layout can rank it.
  const out = new Map<string, string[]>()
  for (const e of g.edges) out.set(e.from, [...out.get(e.from) ?? [], e.to])
  const state = new Map<string, number>()
  const visit = (n: string): void => {
    assert.notEqual(state.get(n), 1, 'no cycle through ' + n)
    if (state.get(n) === 2) return
    state.set(n, 1)
    for (const m of out.get(n) ?? []) visit(m)
    state.set(n, 2)
  }
  for (const n of ids) visit(n)
}

test('a full run projects every relevant stage with stable ids and directed edges', () => {
  const plan = { revision: 2, approved: 2, history: [{ revision: 1, phases: [] }] }
  const decisions: Decision[] = [
    { id: 'd1', kind: 'plan', revision: 1, question: 'Approve?', at: T, status: 'answered', action: 'changes', answer: 'Split it' },
    { id: 'd2', kind: 'plan', revision: 2, question: 'Approve?', at: T, status: 'answered', action: 'approve', answer: '' },
  ]
  const p1 = phase('p1', {
    status: 'done', summary: 'Built', startedAt: T, endedAt: T + 1000,
    tasks: [
      task('a', { persona: 'w1', status: 'done', isolated: true, integration: 'integrated' }),
      task('b', { persona: 'w2', status: 'done', isolated: true, integration: 'integrated', dependsOn: ['a'] }),
      task('fx', { persona: 'w1', status: 'done', fix: { round: 0, findings: ['f1'], files: [] } }),
    ],
    rounds: [
      { reviews: [
        { persona: 'r1', verdict: 'changes', summary: 'Needs work', at: T + 10, findings: [finding('f1', 'major', { status: 'fixed', recheck: { at: T + 30, round: 1, note: 'ok' } })] },
        { persona: 'r2', verdict: 'approve', summary: 'Fine', at: T + 11, findings: [] },
      ], delegated: true, fixed: 'Fixed f1' },
      { reviews: [{ persona: 'r1', verdict: 'approve', summary: 'Good now', at: T + 30, findings: [] }] },
    ],
    delivery: { branch: 'feat/mango-p1', base: 'main', start: 'a'.repeat(40), head: 'b'.repeat(40), pushed: 'b'.repeat(40), ciPassedHead: 'b'.repeat(40) },
    criteria: [{ id: 'c1', description: 'pnpm test', method: 'test', required: true, result: 'passed' }],
    evidence: [{ id: 'e1', criterion: 'c1', actor: 'w1', at: T, source: 'tool', revision: 0, summary: 'tests pass', command: 'pnpm test', exit: 0 }],
  })
  const p2 = phase('p2', { status: 'pending', added: true, tasks: [task('c')] })
  const o = run({
    settings: { ...DEFAULT_SETTINGS, planFirst: true, workspace: 'isolated' }, plan, decisions,
    policy: { original: 'ci', issues: false, branches: true, pullRequests: false, merge: false, validation: false, ci: true, review: false, push: true },
    phases: [p1, p2], checks: 1, lastCheck: 'added',
  })
  const { graph: g, live } = projectRun(o, local)
  wellFormed(g, live)
  const kinds = new Set(g.nodes.map(n => n.kind))
  for (const k of ['goal', 'plan', 'approval', 'phase', 'task', 'integration', 'build', 'review', 'finding', 'fix', 'recheck',
    'verification', 'commit', 'ci', 'publication', 'completion', 'summary', 'outcome'] as GraphNodeKind[]) assert.ok(kinds.has(k), k)
  assert.ok(!kinds.has('assign'), 'a validated plan needs no assignment turn')
  assert.ok(!kinds.has('steer') && !kinds.has('earlyReview'), 'only stages the run has')

  // Plan revisions are distinct attempts; the older one is superseded.
  const plan1 = id('plan', null, null, attemptKey(1, null, null).id), plan2 = id('plan', null, null, attemptKey(2, null, null).id)
  assert.equal(live.nodes.get(plan1)?.status, 'superseded')
  assert.equal(live.nodes.get(plan2)?.status, 'finished')
  assert.ok(has(g, id('approval', null, null, attemptKey(2, null, null).id), id('task', 'p1', 'a'), 'dependency'))
  // Dependencies, integration, parallel reviewers, finding -> worker fix -> lead fix -> recheck.
  assert.ok(has(g, id('task', 'p1', 'a'), id('integration', 'p1', 'a'), 'dependency'))
  assert.ok(has(g, id('integration', 'p1', 'a'), id('task', 'p1', 'b'), 'dependency'))
  assert.ok(has(g, id('task', 'p1', 'b'), id('integration', 'p1', 'b'), 'dependency'))
  assert.ok(has(g, id('integration', 'p1', 'b'), id('build', 'p1'), 'dependency'))
  assert.ok(has(g, id('build', 'p1'), id('commit', 'p1', 'review', round(0)), 'dependency'))
  assert.ok(has(g, id('commit', 'p1', 'review', round(0)), id('verification', 'p1', 'review', round(0))))
  for (const r of ['r1', 'r2']) assert.ok(has(g, id('verification', 'p1', 'review', round(0)), id('review', 'p1', r, round(0)), 'dependency'))
  assert.ok(has(g, id('review', 'p1', 'r1', round(0)), id('finding', 'p1', 'f1'), 'history'))
  assert.ok(has(g, id('finding', 'p1', 'f1'), id('fix', 'p1', 'fx', round(0)), 'dependency'))
  assert.ok(has(g, id('fix', 'p1', 'fx', round(0)), id('fix', 'p1', null, round(0)), 'dependency'))
  assert.ok(has(g, id('fix', 'p1', null, round(0)), id('commit', 'p1', 'review', round(1))))
  assert.ok(has(g, id('verification', 'p1', 'review', round(1)), id('recheck', 'p1', 'r1', round(1)), 'dependency'))
  assert.ok(has(g, id('finding', 'p1', 'f1'), id('recheck', 'p1', 'r1', round(1))))
  assert.notEqual(id('review', 'p1', 'r1', round(0)), id('recheck', 'p1', 'r1', round(1)), 'rounds are distinct attempts')
  // Closure and delivery, then the check that added the next phase and the future steps after it.
  assert.ok(has(g, id('verification', 'p1'), id('ci', 'p1'), 'dependency'))
  assert.ok(has(g, id('ci', 'p1'), id('publication', 'p1'), 'dependency'))
  const check1 = id('completion', null, null, attemptKey(null, null, 1).id)
  assert.ok(has(g, id('publication', 'p1'), check1, 'dependency'))
  assert.ok(has(g, check1, id('task', 'p2', 'c'), 'dependency'))
  assert.equal(live.nodes.get(check1)?.status, 'incomplete', 'a check that added work is no success')
  const check2 = id('completion', null, null, attemptKey(null, null, 2).id)
  assert.ok(g.edges.some(e => e.to === check2 && live.plannedEdges.has(e.id)), 'future steps are planned edges')
  assert.equal(live.nodes.get(check2)?.status, 'planned')
  assert.equal(live.nodes.get(id('ci', 'p1'))?.status, 'finished')
  assert.equal(live.nodes.get(id('verification', 'p1'))?.status, 'finished')

  // Same record, same graph. Another projection never invents new ids.
  assert.deepEqual(runGraph(o), g)
  assert.deepEqual(projectRun(structuredClone(o), local).graph, g)
})

test('a strict reviewer approving over a major finding still blocks: finding, fix and recheck are shown', () => {
  const o = run({
    phases: [phase('p1', {
      status: 'reviewing', summary: 'Built', tasks: [],
      rounds: [{ reviews: [
        // Strictness 4 blocks majors; the parser's approve was turned into changes, a legacy record may still say approve.
        { persona: 'r1', verdict: 'approve', summary: 'Looks fine', at: T, findings: [finding('f1', 'major', { strictness: 4 })] },
        { persona: 'r2', verdict: 'approve', summary: 'Fine', at: T, findings: [finding('f2', 'minor', { strictness: 3 })] },
      ] }],
    })],
  })
  const { graph: g, live } = projectRun(o, local)
  wellFormed(g, live)
  const fix = id('fix', 'p1', null, round(0))
  assert.ok(g.nodes.some(n => n.id === fix), 'a fix round is due')
  assert.ok(live.plannedEdges.has(graphEdge('dependency', id('finding', 'p1', 'f1'), fix).id))
  assert.ok(!has(g, id('finding', 'p1', 'f2'), fix), 'an advisory minor finding forces no fix')
  assert.equal(live.nodes.get(id('finding', 'p1', 'f1'))?.status, 'blocked')
  assert.deepEqual(live.nodes.get(id('finding', 'p1', 'f1'))?.reason, { code: 'prerequisite', nodeId: fix })
  assert.equal(live.nodes.get(id('finding', 'p1', 'f2'))?.status, 'waiting')
  assert.equal(live.nodes.get(fix)?.status, 'ready', 'the next job is ready, not running')
  assert.ok(g.nodes.some(n => n.id === id('recheck', 'p1', 'r1', round(1))), 'the owner rechecks it')
  assert.ok(!g.nodes.some(n => n.id === id('recheck', 'p1', 'r2', round(1))), 'an approving reviewer is not asked again')
  assert.equal(live.nodes.get(id('outcome'))?.status, 'planned')
})

test('incomplete checks never show success: no new phases, and the limit after added work', () => {
  const done = phase('p1', { status: 'done', summary: 'Built', tasks: [], endedAt: T + 10 })
  const stuck = run({
    status: 'paused', phases: [done], checks: 1, lastCheck: 'stuck', checkDetail: 'Export of dates is still missing.',
    outcome: { kind: 'incomplete', reason: 'noProgress', at: T + 20 }, settings: { ...DEFAULT_SETTINGS, reviewRounds: 0 },
  })
  const a = projectRun(stuck, local)
  wellFormed(a.graph, a.live)
  const check1 = id('completion', null, null, attemptKey(null, null, 1).id)
  assert.equal(a.live.nodes.get(check1)?.status, 'incomplete')
  assert.equal(a.live.nodes.get(id('outcome'))?.status, 'incomplete')
  assert.ok(!a.graph.nodes.some(n => n.kind === 'summary'), 'no summary is projected for an incomplete run')
  const why = inspectRunNode(stuck, a.graph, check1)!
  assert.ok(why.entries.some(e => e.kind === 'report' && e.text.includes('dates')))

  // Check 1 added p2, check 2 (the last allowed) added p3: nothing is left to verify p3.
  const limit = run({
    status: 'paused', checks: 2, lastCheck: 'added', settings: { ...DEFAULT_SETTINGS, reviewRounds: 0 },
    phases: [done, phase('p2', { status: 'done', summary: 'More', tasks: [], added: true }),
      phase('p3', { status: 'done', summary: 'Even more', tasks: [], added: true })],
    outcome: { kind: 'incomplete', reason: 'checkLimit', at: T + 30 },
    events: [{ at: T, kind: 'checked', text: '1 phase added' }, { at: T + 1, kind: 'checked', text: '1 phase added' }],
  })
  const b = projectRun(limit, local)
  wellFormed(b.graph, b.live)
  const check2 = id('completion', null, null, attemptKey(null, null, 2).id)
  assert.equal(b.live.nodes.get(check2)?.status, 'incomplete')
  assert.deepEqual(b.live.nodes.get(check2)?.reason, { code: 'limit' })
  assert.deepEqual(b.live.nodes.get(id('outcome'))?.reason, { code: 'limit' })
  assert.equal(b.live.nodes.get(id('outcome'))?.status, 'incomplete')
  assert.ok(!b.graph.nodes.some(n => n.id === id('completion', null, null, attemptKey(null, null, 3).id)), 'no check beyond the limit')
  // Each added phase hangs under the check that added it.
  assert.ok(has(b.graph, id('completion', null, null, attemptKey(null, null, 1).id), id('build', 'p2'), 'dependency'))
  assert.ok(has(b.graph, check2, id('build', 'p3'), 'dependency'))
  assert.ok(has(b.graph, id('build', 'p3'), id('outcome'), 'dependency'), 'p3 was never checked')

  // A legacy "done" after a negative check is not shown as finished either.
  const legacy = run({ status: 'done', checks: 1, lastCheck: 'stuck', phases: [done], summary: 'Done', endedAt: T + 40 })
  const c = projectRun(legacy, local)
  assert.equal(c.live.nodes.get(id('outcome'))?.status, 'incomplete')
})

test('live state needs observed activity, names concrete waits and halts truthfully', () => {
  const phases = [phase('p1', {
    status: 'working', startedAt: T,
    tasks: [
      task('a', { persona: 'w1', status: 'working', startedAt: T + 5, writes: ['src/shared.ts'] }),
      task('b', { writes: ['src/shared.ts/part.ts'] }),
      task('c', { dependsOn: ['a'], writes: ['src/c.ts'] }),
      task('d', { writes: ['src/d.ts'], resources: ['port:3000'] }),
      task('e', { persona: 'w2', status: 'working', startedAt: T + 6, writes: ['src/e.ts'], resources: ['port:3000'] }),
      task('q', { writes: ['src/q.ts'] }),
    ],
  })]
  const decisions: Decision[] = [{ id: 'dq', kind: 'question', phase: 'p1', task: 'q', persona: 'w1', revision: 1, question: 'Which format?', at: T, status: 'pending' }]
  const o = run({ phases, decisions })
  const scheduled = projectRun(o, local)
  wellFormed(scheduled.graph, scheduled.live)
  const state = (x: ReturnType<typeof projectRun>, task: string) => x.live.nodes.get(id('task', 'p1', task))!
  assert.equal(state(scheduled, 'a').status, 'ready', 'working in the record but no turn observed')
  assert.equal(state(scheduled, 'a').measurements?.startedAt, T + 5)
  assert.equal(state(scheduled, 'a').measurements?.endedAt, null)
  assert.deepEqual(state(scheduled, 'b').reason, { code: 'file', label: 'src/shared.ts/part.ts', heldByNodeId: id('task', 'p1', 'a') })
  assert.deepEqual(state(scheduled, 'c').reason, { code: 'prerequisite', nodeId: id('task', 'p1', 'a') })
  assert.deepEqual(state(scheduled, 'd').reason, { code: 'resource', label: 'port:3000', heldByNodeId: id('task', 'p1', 'e') })
  assert.deepEqual(state(scheduled, 'q').reason, { code: 'decision', nodeId: id('decision', 'p1', 'dq') })
  assert.equal(scheduled.live.nodes.get(id('decision', 'p1', 'dq'))?.status, 'waiting')
  assert.ok(has(scheduled.graph, id('decision', 'p1', 'dq'), id('task', 'p1', 'q'), 'dependency'))

  const observed = projectRun(o, { ...local, running: ['w1'] }, scheduled)
  assert.equal(state(observed, 'a').status, 'running')
  assert.equal(state(observed, 'e').status, 'ready')
  assert.equal(observed.live.nodes.get(id('phase', 'p1'))?.status, 'running')
  assert.equal(observed.graph, scheduled.graph, 'a chat starting changes no structure')
  const permit = projectRun(o, { ...local, running: ['w1'], permissions: ['w1'] }, observed)
  assert.equal(state(permit, 'a').status, 'waiting')
  assert.equal(state(permit, 'a').reason?.code, 'permission')

  const stale = projectRun(o, { ...local, running: ['w1'], freshness: 'remote-stale', observedAt: T }, scheduled)
  assert.equal(stale.live.freshness, 'remote-stale')
  assert.equal(state(stale, 'a').status, 'unknown', 'stale remote data claims nothing is running')
  assert.equal(state(stale, 'a').measurements?.wallMs, null)

  const paused = projectRun({ ...o, status: 'paused', noteCode: { code: 'closed' } }, local)
  assert.equal(state(paused, 'a').status, 'interrupted')
  const stopped = projectRun({ ...o, status: 'paused', noteCode: { code: 'stopped' } }, local)
  assert.equal(state(stopped, 'a').status, 'stopped')
  assert.equal(stopped.live.nodes.get(id('outcome'))?.status, 'stopped')
  const held = projectRun({ ...o, status: 'paused' }, local)
  assert.equal(state(held, 'a').status, 'paused')
  assert.equal(held.live.nodes.get(id('outcome'))?.status, 'paused')
})

test('retries and handoffs are distinct attempts linked by history', () => {
  const attempts: RunAttempt[] = [
    { id: 'a0', kind: 'work', phase: 'p1', task: 'a', persona: 'w1', startedAt: T, endedAt: T + 100, status: 'failed', model: 'sonnet' },
    { id: 'a1', kind: 'work', phase: 'p1', task: 'a', persona: 'w1', startedAt: T + 200, status: 'running', model: 'opus', tokensIn: 10, tokensOut: 5 },
  ]
  const o = run({
    attempts, attemptSequence: 2,
    phases: [phase('p1', { status: 'working', tasks: [
      task('a', { persona: 'w1', status: 'working', startedAt: T }),
      task('h', { persona: 'lead', status: 'pending', handoff: { persona: 'w2', report: 'Could not reach the API', at: T } }),
    ] })],
  })
  const { graph: g, live } = projectRun(o, local)
  wellFormed(g, live)
  const retry = id('task', 'p1', 'a', 'a0')
  assert.ok(has(g, retry, id('task', 'p1', 'a'), 'history'))
  assert.equal(live.nodes.get(retry)?.status, 'failed')
  assert.equal(live.nodes.get(retry)?.model, 'sonnet')
  assert.equal(live.nodes.get(retry)?.measurements?.wallMs, 100)
  const main = live.nodes.get(id('task', 'p1', 'a'))!
  assert.equal(main.model, 'opus')
  assert.equal(main.measurements?.tokens, 15)
  assert.equal(main.measurements?.wallMs, 60_000 - 200)
  assert.equal(main.measurements?.activeMs, null, 'unsupported metrics stay unknown')
  assert.equal(main.measurements?.agentMs, null)
  assert.equal(attemptNodeIds(o).get('a0'), retry)
  assert.equal(attemptNodeIds(o).get('a1'), id('task', 'p1', 'a'))
  const handoff = id('task', 'p1', 'h', attemptKey(null, null, 1).id)
  assert.ok(has(g, handoff, id('task', 'p1', 'h'), 'history'))
  assert.equal(live.nodes.get(handoff)?.status, 'failed')
  assert.equal(live.nodes.get(handoff)?.personaId, 'w2')
  const report = inspectRunNode(o, g, handoff)!
  assert.ok(report.entries.some(e => e.kind === 'report' && e.text === 'Could not reach the API'))
})

test('steering, plan approval and missing history are explicit', () => {
  const o = run({
    phases: [phase('p1', { tasks: [task('a')] })],
    messages: [
      { id: 'm1', text: 'Use CSV', at: T, answered: T + 5, answer: 'Will do' },
      { id: 'm2', text: 'Private to w1', at: T, recipient: 'w1' },
      { id: 'm3', text: 'Also JSON', at: T + 10 },
    ],
  })
  const { graph: g, live } = projectRun(o, local)
  wellFormed(g, live)
  assert.ok(g.nodes.some(n => n.id === id('steer', null, 'm1')))
  assert.ok(g.nodes.some(n => n.id === id('steer', null, 'm3')))
  assert.ok(!g.nodes.some(n => n.kind === 'steer' && n.id.includes('m2')), 'direct messages are not steering')
  assert.equal(live.nodes.get(id('steer', null, 'm3'))?.status, 'ready', 'steering goes before new work')
  assert.equal(live.nodes.get(id('steer', null, 'm1'))?.status, 'finished')
  assert.deepEqual(live.nodes.get(id('task', 'p1', 'a'))?.reason, { code: 'steering' })
  assert.equal(projectRun(run({ planned: undefined }), local).live.nodes.get(id('plan'))?.status, 'ready')
  assert.equal(projectRun(run({ planned: undefined }), { ...local, running: ['lead'] }).live.nodes.get(id('plan'))?.status, 'running')
  const steer = inspectRunNode(o, g, id('steer', null, 'm1'))!
  assert.ok(!JSON.stringify(steer).includes('Private'))

  const approval = run({
    settings: { ...DEFAULT_SETTINGS, planFirst: true }, plan: { revision: 1, history: [] },
    decisions: [{ id: 'dp', kind: 'plan', revision: 1, question: 'Approve the plan?', at: T, status: 'pending' }],
    phases: [phase('p1', { tasks: [task('a')] })],
  })
  const x = projectRun(approval, local)
  const node = id('approval', null, null, attemptKey(1, null, null).id)
  assert.equal(x.live.nodes.get(node)?.status, 'waiting')
  assert.deepEqual(x.live.nodes.get(node)?.reason, { code: 'approval', nodeId: node })
  assert.deepEqual(x.live.nodes.get(id('task', 'p1', 'a'))?.reason, { code: 'approval', nodeId: node })

  const legacy = demoOrchestration('/tmp/demo', T)
  delete legacy.format
  assert.equal(projectRun(legacy, local).live.history, 'unknown')
  const truncated = { ...run(), attemptsTruncated: true as const }
  assert.equal(projectRun(truncated, local).live.history, 'partial')
  const historical = projectRun({ ...run(), status: 'done', endedAt: T + 500, activeMs: 400 }, { now: null, freshness: 'local', observedAt: null })
  assert.equal(historical.live.measurements?.wallMs, 500)
  assert.equal(historical.live.measurements?.activeMs, 400)
  assert.equal(historical.live.measurements?.agentMs, null)
  assert.equal(historical.live.criticalPath, null)
})

test('the inspector is bounded, sanitized and only links within the run', () => {
  const secret = 'ghp_' + 'x'.repeat(36)
  const p1 = phase('p1', {
    status: 'working', summary: 'Built in /home/someone/project/src with token=' + secret,
    tasks: [task('a', {
      persona: 'w1', status: 'done', report: 'Done. Logs at C:\\Users\\someone\\log.txt and Authorization: Bearer abc.def ' + 'long '.repeat(400),
      writes: ['src/a.ts', '/etc/passwd', '.env'], isolated: true, integration: 'integrated',
      workspace: { key: 'k', branch: 'b', path: '/home/someone/.mango/worktrees/run-1/a', head: 'h', base: 'b' },
      changes: { base: 'b', current: 'c', files: Array.from({ length: 40 }, (_, k) => `src/f${k}.ts`), patch: 'diff --git SECRET_PATCH' },
    })],
  })
  const o = run({ phases: [p1] })
  const { graph: g } = projectRun(o, local)
  const node = id('task', 'p1', 'a')
  const x = inspectRunNode(o, g, node)!
  const json = JSON.stringify(x)
  for (const leak of [secret, '/home/someone', 'C:\\\\Users', 'abc.def', 'SECRET_PATCH', '/etc/passwd', '.mango/worktrees']) {
    assert.ok(!json.includes(leak), 'no ' + leak)
  }
  assert.ok(!x.entries.some(e => e.text === '.env'))
  assert.ok(x.entries.length <= graphDetailLimits.entries)
  assert.ok(x.entries.every(e => e.text.length <= graphDetailLimits.excerptChars))
  assert.ok(x.truncated)
  assert.ok(x.destinations.length <= graphDetailLimits.destinations)
  assert.deepEqual(x.destinations.slice(0, 2), [{ view: 'tasks', phase: 'p1', task: 'a' }, { view: 'chat', personaId: 'w1' }])
  assert.ok(x.destinations.some(d => d.view === 'changes'))
  const build = JSON.stringify(inspectRunNode(o, g, id('build', 'p1')))
  assert.ok(!build.includes(secret) && !build.includes('/home/someone'))
  // No chat link for a persona without a chat, and nothing for nodes outside the graph.
  const w2 = run({ phases: [phase('p1', { status: 'working', tasks: [task('b', { persona: 'w2', status: 'working' })] })] })
  const y = inspectRunNode(w2, runGraph(w2), id('task', 'p1', 'b'))!
  assert.ok(!y.destinations.some(d => d.view === 'chat'))
  assert.equal(inspectRunNode(o, g, id('task', 'p1', 'nope')), null)
  assert.equal(inspectRunNode({ ...o, id: 'other' }, g, node), null)
})

test('projection is read-only: a frozen record projects and nothing changes', () => {
  const o = demoOrchestration('/tmp/demo', T)
  const before = JSON.stringify(o)
  const freeze = (x: unknown): void => {
    if (x && typeof x === 'object' && !Object.isFrozen(x)) {
      Object.freeze(x)
      for (const v of Object.values(x)) freeze(v)
    }
  }
  freeze(o)
  const { graph: g, live } = projectRun(o, { ...local, running: ['p-lead'] })
  for (const n of g.nodes) inspectRunNode(o, g, n.id)
  wellFormed(g, live)
  assert.equal(JSON.stringify(o), before)
})

/** Twenty phases of eight tasks, two rounds of four reviewers with findings, fixes and delivery. */
function large(): Orchestration {
  const reviewers = ['r1', 'r2', 'r3', 'r4']
  const phases = Array.from({ length: 20 }, (_, k): Phase => {
    const done = k < 19
    const tasks = Array.from({ length: 8 }, (_, t) => task(`t${k}-${t}`, {
      persona: t % 2 ? 'w1' : 'w2', status: done ? 'done' : t < 4 ? 'working' : 'pending',
      dependsOn: t ? [`t${k}-${t - 1}`] : [], startedAt: T + k * 1000 + t, ...(done ? { endedAt: T + k * 1000 + t + 10 } : {}),
    }))
    const findings = (r: string) => [finding(`f${k}-${r}-1`, 'major', { status: done ? 'fixed' : 'open', ...(done ? { recheck: { at: T, round: 1, note: 'ok' } } : {}) }),
      finding(`f${k}-${r}-2`, 'minor', { status: done ? 'deferred' : 'open' })]
    return phase(`p${k}`, {
      status: done ? 'done' : 'working', tasks, startedAt: T + k * 1000, ...(done ? { endedAt: T + k * 1000 + 900, summary: 'Built' } : {}),
      rounds: done ? [
        { reviews: reviewers.map(r => ({ persona: r, verdict: 'changes' as const, summary: 's', at: T + k * 1000 + 50, findings: findings(r) })), fixed: 'f' },
        { reviews: reviewers.map(r => ({ persona: r, verdict: 'approve' as const, summary: 's', at: T + k * 1000 + 60, findings: [] })) },
      ] : [],
      delivery: { branch: `feat/mango-p${k}`, base: 'main', start: 'a'.repeat(40), ...(done ? { head: 'b'.repeat(40) } : {}) },
      criteria: [{ id: `c${k}`, description: 'pnpm test', method: 'test', required: false, result: done ? 'passed' : 'pending' }],
    })
  })
  const attempts: RunAttempt[] = phases.flatMap((p, k) => (p.tasks ?? []).filter(t => t.status !== 'pending').map((t, n): RunAttempt => ({
    id: `a${k * 8 + n}`, kind: 'work', phase: p.id, task: t.id, persona: t.persona, startedAt: t.startedAt!,
    ...(t.endedAt ? { endedAt: t.endedAt, status: 'finished' } : { status: 'running' }), tokensIn: 100, tokensOut: 50,
  })))
  return run({
    personas: [persona('lead', 'lead'), persona('w1', 'worker'), persona('w2', 'worker'), ...reviewers.map(r => persona(r, 'reviewer', 4))],
    phases, attempts, attemptSequence: attempts.length,
  })
}

test('a 500-node run keeps identity and its graph object through clock, token and activity updates', () => {
  const o = large()
  const first = projectRun(o, local)
  wellFormed(first.graph, first.live)
  assert.ok(first.graph.nodes.length >= 500, `${first.graph.nodes.length} nodes`)

  const started = performance.now()
  const cache = createLayoutCache()
  const expanded = o.phases.map(p => p.id)
  const layout = cache.layout(first.graph, expanded)
  let previous = first
  for (let tick = 1; tick <= 20; tick++) {
    const rows = o.attempts!.map(a => a.endedAt ? a : { ...a, tokensIn: 100 + tick * 10 })
    const next = projectRun({ ...o, attempts: rows }, { ...local, now: local.now! + tick * 1000, running: tick % 2 ? ['w1'] : ['w2'] }, previous)
    assert.equal(next.graph, first.graph, 'no structural change, no relayout')
    assert.equal(cache.layout(next.graph, expanded), layout)
    previous = next
  }
  const perTick = (performance.now() - started) / 20
  assert.equal(cache.runs, 1)
  console.log(first.graph.nodes.length + ' nodes, ' + cache.runs + ' layout, 20 updates at ' + perTick.toFixed(2) + ' ms/update')
  assert.ok(perTick < 250, `projection took ${perTick.toFixed(1)} ms per tick`)
  const running = previous.live.nodes.get(id('task', 'p19', 't19-0'))!
  assert.equal(running.status, 'running')
  assert.equal(running.measurements?.tokens, 100 + 20 * 10 + 50)

  const active = o.phases.at(-1)!
  const last = id('task', active.id, 't19-7')
  const build = id('build', active.id)
  const edge = graphEdge('dependency', last, build)
  assert.ok(first.live.plannedEdges.has(edge.id))
  for (const [k, persona] of ['lead', 'r1', 'r2'].entries()) {
    const row: RunAttempt = { id: 'start' + k, kind: k ? 'review' : 'build', persona, phase: active.id, round: 0,
      startedAt: T + 30_000 + k, status: 'running' }
    o.attempts!.push(row)
    if (k) active.summary = 'Built'
    const next = projectRun(o, local, previous)
    assert.equal(next.graph, first.graph, 'observing a planned job preserves topology')
    assert.ok(!next.live.plannedEdges.has(edge.id))
    assert.equal(next.live.attemptNodes.get(row.id), k ? id('review', active.id, persona, round(0)) : build)
    assert.equal(cache.layout(next.graph, expanded), layout)
    previous = next
  }
  assert.equal(cache.runs, 1)

  // A real structural change (a task finishing in the record) produces a new graph with the same surviving ids.
  const changed = structuredClone(o)
  changed.phases[19]!.tasks!.push(task('extra', { dependsOn: ['t19-7'] }))
  const after = projectRun(changed, local, previous)
  assert.notEqual(after.graph, first.graph)
  const ids = new Set(after.graph.nodes.map(n => n.id))
  for (const n of first.graph.nodes.filter(n => n.phaseId !== 'p19' || n.kind === 'task')) assert.ok(ids.has(n.id), n.id)
})

test('operations need a confirmed start, no open chat, and freeze when the remote clock is stale', () => {
  for (const kind of ['integration', 'verification', 'ci', 'publication'] as const) {
    const p = phase('p1', { status: 'working', tasks: [task('a', { isolated: true, status: 'done', integration: 'integrating' })],
      delivery: { branch: 'feat/mango-p1', base: 'main', start: 'a', head: 'b' } })
    const o = run({ phases: [p] })
    assert.equal(projectRun(o, local).live.nodes.get(id('integration', 'p1', 'a'))?.status, 'waiting')
    o.attempts = [{ id: 'a0', kind, phase: p.id, startedAt: T + 10, status: 'running' }]
    const live = projectRun(o, { ...local, freshness: 'remote-current' })
    const node = live.live.attemptNodes.get('a0')!
    const state = live.live.nodes.get(node)!
    assert.equal(state.status, kind === 'integration' ? 'integrating' : kind === 'publication' ? 'running' : 'verifying')
    assert.equal(state.measurements?.turns, null)
    assert.equal(live.timings.agentMs, null)
    assert.equal(live.timings.turns, null)
    for (const now of [T + 100, T + 10000]) {
      const stale = projectRun(o, { now, freshness: 'remote-stale', observedAt: T + 40 }, live)
      assert.equal(stale.graph, live.graph)
      assert.equal(stale.live.nodes.get(node)?.status, 'unknown')
      assert.equal(stale.live.nodes.get(node)?.measurements?.wallMs, 30)
      assert.equal(stale.timings.wallMs, 40)
    }
  }
})

test('parallel repair and decision intervals link to their own parent exactly once', () => {
  const o = run({ phases: [phase('p1', { status: 'reviewing', summary: 'Built', tasks: [], rounds: [{ reviews: [] }] })],
    decisions: [{ id: 'q', phase: 'p1', kind: 'question', revision: 1, question: 'Choose?', at: T, status: 'answered', answeredAt: T + 5 }],
    attempts: [
      { id: 'a0', kind: 'review', phase: 'p1', persona: 'r1', round: 0, startedAt: T, endedAt: T + 1, status: 'unverified' },
      { id: 'a1', kind: 'review', phase: 'p1', persona: 'r2', round: 0, startedAt: T, status: 'running' },
      { id: 'a2', kind: 'repair', phase: 'p1', persona: 'r1', round: 0, dispatch: 'a0', startedAt: T + 2, status: 'running' },
      { id: 'a3', kind: 'decision', phase: 'p1', dispatch: 'q', wait: 'decision', startedAt: T, status: 'finished', endedAt: T + 5 },
    ] })
  const { graph, live, timings } = projectRun(o, local)
  wellFormed(graph, live)
  const node = (a: string) => live.attemptNodes.get(a)!
  assert.ok(has(graph, node('a0'), node('a2'), 'history'))
  assert.ok(!has(graph, node('a1'), node('a2')))
  assert.equal(live.nodes.get(node('a2'))?.personaId, 'r1')
  assert.equal(timings.intervals.length, 4)
  assert.equal(timings.waits.decision, 5)
  assert.equal(node('a3'), id('decision', 'p1', 'q'))
})

test('issue edits, submission, CI and merge are separate even when push and CI finish in one tick', () => {
  const o = run({ phases: [phase('p1', { status: 'done', summary: 'Built', tasks: [],
    delivery: { branch: 'feat/mango-p1', base: 'main', start: 'a', head: 'b', pushed: 'b', ciPassedHead: 'b' } })],
    attempts: ['create', 'publish', 'open', 'ci', 'merge', 'comment', 'close'].map((op, i) => ({
      id: 'a' + i, phase: 'p1', kind: op === 'ci' ? 'ci' : 'publication',
      operation: op === 'ci' ? undefined : op as RunAttempt['operation'], startedAt: T, endedAt: T + 1, status: 'finished',
    })) })
  const { graph, live, timings } = projectRun(o, local)
  wellFormed(graph, live)
  const node = (i: number) => live.attemptNodes.get('a' + i)!
  assert.equal(new Set(timings.intervals.map(t => t.nodeId)).size, 7)
  assert.equal(timings.turns, null)
  assert.equal(live.nodes.get(node(0))?.operation, 'create')
  assert.ok(has(graph, node(1), node(2)))
  assert.ok(has(graph, node(2), node(3)))
  assert.ok(has(graph, node(3), node(4)))
  assert.ok(has(graph, node(5), node(6)))
})

test('the graph and closure agree about a different command, interrupted tools and unsupported reports', () => {
  const p = phase('p1', { status: 'done', summary: 'OK', tasks: [],
    criteria: [{ id: 'c', description: 'pnpm test', method: 'test', required: true, result: 'passed' }] })
  const o = run({ phases: [p] })
  for (const source of ['wrong', 'interrupted', 'agent', 'stale'] as const) {
    p.evidence = [{ id: 'e', criterion: 'c', actor: 'lead', at: T, revision: 0,
      source: source === 'agent' ? 'agent' : 'tool', command: source === 'wrong' ? 'go test' : 'pnpm test',
      summary: 'private tool output', exit: 0, stale: source === 'stale',
      observation: source === 'interrupted' ? { attempt: 'a1', state: 'interrupted' } : undefined }]
    assert.ok(closureHolds(o, p).length)
    const { graph, live } = projectRun(o, local)
    const verification = id('verification', 'p1')
    assert.equal(live.nodes.get(verification)?.status, 'unverified')
    const details = inspectRunNode(o, graph, verification)!
    assert.doesNotMatch(JSON.stringify(details), /observed-pass|private tool output/)
  }
})

test('verification reflects the last observed exit, including commands outside criteria', () => {
  const p = phase('p1', { status: 'done', summary: 'Built', evidence: [] })
  const o = run({ phases: [p] })
  for (const exit of [0, 1, undefined, 0]) {
    p.evidence!.push({ id: 'e' + p.evidence!.length, actor: 'lead', at: T, revision: 0,
      source: 'tool', command: 'pnpm test', exit, summary: 'raw tool output' })
    const { graph, live } = projectRun(o, local)
    const node = id('verification', 'p1')
    assert.equal(live.nodes.get(node)?.status, exit === 0 ? 'finished' : exit === 1 ? 'failed' : 'unverified')
    const details = JSON.stringify(inspectRunNode(o, graph, node))
    assert.doesNotMatch(details, /raw tool output/)
    assert.equal(details.includes('observed-pass'), exit === 0)
  }
})

// ---------------------------------------------------------------------------------------------------------
// Round 1 review findings: privacy and truthful evidence states.

function deepFreeze<T>(x: T): T {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x)
    for (const v of Object.values(x)) deepFreeze(v)
  }
  return x
}

test('scrubText removes complete credentials and paths but keeps safe text (f-mxwzv2dlqzyv, f-mxwzw5mcmu4z)', () => {
  const B = String.fromCharCode(92)
  const cases: [string, string[], string[]][] = [
    ['Ran curl -u service:syntheticSecret https://example.invalid then done', ['syntheticSecret', 'service:'], ['Ran curl', 'then done']],
    ['curl --user "service:two words" -s ok', ['two words', 'service'], ['ok']],
    ['curl -uagent:syntheticSecret -o result', ['agent', 'syntheticSecret'], ['result']],
    ['curl -u service:"two words" done', ['service', 'two', 'words'], ['done']],
    ['password "multi word value" done', ['multi', 'word value'], ['done']],
    ['--password "' + 'a '.repeat(250) + 'private-tail" done', ['private-tail'], ['done']],
    ['aws_secret_access_key alphabeticSecret ok', ['alphabeticSecret'], ['ok']],
    ['login --password "correct horse battery staple" ok', ['correct', 'horse', 'battery', 'staple'], ['login', 'ok']],
    ["deploy --token='abc def ghi' now", ['abc', 'def', 'ghi'], ['deploy']],
    ['curl -H "Authorization: Bearer abc.def ghi" -o out.json', ['abc.def', 'ghi'], ['curl']],
    ['password = "multi word secret value"', ['multi', 'word', 'secret value'], []],
    [`Logs at C:${B}Users${B}John Doe${B}secret${B}log.txt and more`, ['John', 'Doe', 'secret', 'log.txt'], ['Logs at', 'and more']],
    [`Opened "C:${B}Program Files${B}My App" here`, ['Program Files', 'My App'], ['Opened', 'here']],
    [`See ~${B}AppData${B}x and %USERPROFILE%${B}proj and %AppData%${B}y`, ['AppData', 'USERPROFILE', 'proj'], ['See', 'and']],
    ['Use $HOME/x, ${HOME}/y and $env:USERPROFILE' + B + 'z here', ['HOME', 'USERPROFILE', '/x', '/y'], ['Use', 'here']],
    ['/home/John Doe/project/a.ts failed', ['John', 'Doe/project'], ['failed']],
    ['aws_secret_access_key wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY trailing', ['wJalrXUtnFEMI', 'EXAMPLEKEY'], ['trailing']],
    ['google AIzaSyA1234567890abcdefghijklmnopqrstuv and npm npm_abcdefghijklmnopqrstuvwxyz0123456789 done',
      ['AIzaSy', 'npm_abc'], ['google', 'done']],
    ['clone user:hunter22@git.example.com ok', ['hunter22'], ['clone', 'ok']],
  ]
  for (const [input, leaks, kept] of cases) {
    const out = scrubText(input, 600)
    for (const leak of leaks) assert.ok(!out.includes(leak), `${JSON.stringify(out)} leaks ${leak}`)
    for (const k of kept) assert.ok(out.includes(k), `${JSON.stringify(out)} keeps ${k}`)
  }
  // Useful text stays as it was.
  for (const safe of ['Fix src/a.ts and run pnpm test', 'mkdir -p dist; sort -u list.txt', 'Use ${count} items, 50% done, ~5/10 tests',
    'The token was refreshed']) assert.equal(scrubText(safe, 600), safe)
  // Bounded: a long hostile input finishes quickly and is cut to the limit.
  const hostile = 'C:' + B + ('a b c d ' + B).repeat(5000) + ' --password "' + 'x '.repeat(5000)
  const started = performance.now()
  assert.ok(scrubText(hostile, 120).length <= 120)
  assert.ok(performance.now() - started < 1000, 'linear enough on hostile input')
})

test('the inspector shows no credential or private path from any agent-written field (f-mxwzv2dlqzyv, f-mxwzw5mcmu4z)', () => {
  const B = String.fromCharCode(92)
  const report = 'Ran curl -u service:syntheticSecret https://example.invalid and login --password "correct horse battery" then ' +
    `wrote C:${B}Users${B}John Doe${B}out.txt, ~${B}AppData${B}cache and %USERPROFILE%${B}proj; aws_secret_access_key wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY`
  const leaks = ['syntheticSecret', 'horse', 'battery', 'John Doe', 'AppData', 'USERPROFILE', 'wJalr', 'AIzaSy', 'npm_abc']
  const p1 = phase('p1', {
    status: 'working', summary: report, goal: report,
    tasks: [task('a', { persona: 'w1', status: 'done', title: 'Use AIzaSyA1234567890abcdefghijklmnopqrstuv', report, brief: report,
      resources: ['npm_abcdefghijklmnopqrstuvwxyz0123456789'], writes: ['src/a.ts', '%USERPROFILE%' + B + 'x', '$HOME/x'] })],
    rounds: [{ reviews: [{ persona: 'r1', verdict: 'changes', summary: report, at: T,
      findings: [finding('f1', 'major', { title: 'Token npm_abcdefghijklmnopqrstuvwxyz0123456789 leaked', detail: report })] }] }],
  })
  const decisions: Decision[] = [{ id: 'd1', kind: 'closure', phase: 'p1', question: report, at: T, status: 'answered', action: 'accept', answer: report }]
  const o = deepFreeze(run({ phases: [p1], decisions, summary: report }))
  const { graph: g } = projectRun(o, local)
  const titles = JSON.stringify(g.nodes.map(n => n.title))
  for (const leak of leaks) assert.ok(!titles.includes(leak), 'title leaks ' + leak)
  for (const n of g.nodes) {
    const json = JSON.stringify(inspectRunNode(o, g, n.id))
    for (const leak of leaks) assert.ok(!json.includes(leak), `${n.id} leaks ${leak}`)
  }
  const details = inspectRunNode(o, g, id('task', 'p1', 'a'))!
  assert.ok(details.entries.some(e => e.kind === 'report' && e.text.startsWith('Ran curl')), 'safe text of the report stays')
  assert.ok(details.entries.some(e => e.kind === 'scope' && e.text === 'src/a.ts'))
})

test('a tool row never inherits another command’s pass; displaced and mismatched rows are not passes (f-mxwzv2dloyww)', () => {
  const tool = (eid: string, command: string, exit: number, extra: Record<string, unknown> = {}) =>
    ({ id: eid, criterion: 'c1', task: 'a', actor: 'w1', at: T, source: 'tool' as const, revision: 0, summary: 's', command, exit, ...extra })
  const results = (evidence: NonNullable<Phase['evidence']>) => {
    const p = phase('p1', { status: 'working', summary: 'Built', tasks: [task('a', { persona: 'w1', status: 'done' })],
      criteria: [{ id: 'c1', description: 'pnpm test', method: 'test', required: true, result: 'passed' }], evidence })
    const o = deepFreeze(run({ phases: [p] }))
    const { graph: g } = projectRun(o, local)
    return inspectRunNode(o, g, id('task', 'p1', 'a'))!.entries.filter(e => e.kind === 'evidence')
      .map(e => [e.text, e.kind === 'evidence' ? e.result : null])
  }
  // A failing specific command followed by the passing criterion command: only the exact passing row is a pass.
  assert.deepEqual(results([tool('e1', 'pnpm test unit', 1), tool('e2', 'pnpm test', 0)]),
    [['pnpm test unit', 'stale'], ['pnpm test', 'observed-pass']])
  // The newest row fails: the earlier pass of the same command is displaced.
  const displaced = results([tool('e1', 'pnpm test', 0), tool('e2', 'pnpm test', 1)])
  assert.ok(!displaced.some(([, r]) => r === 'observed-pass'), 'a displaced pass is not a pass')
  assert.ok(displaced.some(([, r]) => r === 'observed-fail'))
  // A different command that exited 0 does not prove a command-shaped criterion.
  assert.deepEqual(results([tool('e1', 'pnpm test unit', 0)]), [['pnpm test unit', 'unknown']])
  // A row linked to a missing criterion, an interrupted run or an unfinished run is never a pass.
  assert.deepEqual(results([tool('e1', 'pnpm test', 0, { criterion: 'gone' })]), [['pnpm test', 'unknown']])
  assert.deepEqual(results([tool('e1', 'pnpm test', 0, { observation: { attempt: 'a1', state: 'interrupted' } })]), [['pnpm test', 'interrupted']])
  assert.deepEqual(results([tool('e1', 'pnpm test', undefined as unknown as number)]), [['pnpm test', 'unknown']])
  // A newer manual note displaces the tool pass for that criterion.
  assert.deepEqual(results([tool('e1', 'pnpm test', 0), { id: 'e2', criterion: 'c1', task: 'a', actor: 'lead', at: T, source: 'agent', revision: 0, summary: 'Looks fine' }]),
    [['pnpm test', 'stale'], ['Looks fine', 'reported']])
})

test('a lead fix lists only the findings raised by then and still open, not a later recheck’s (f-mxwzv2dlqdnq)', () => {
  const p1 = phase('p1', {
    status: 'reviewing', summary: 'Built', tasks: [],
    rounds: [
      { reviews: [{ persona: 'r1', verdict: 'changes', summary: 'One', at: T,
        findings: [finding('f1', 'blocker', { status: 'fixed', recheck: { at: T + 20, round: 1, note: 'ok' } })] }], fixed: 'Fixed f1' },
      { reviews: [{ persona: 'r1', verdict: 'changes', summary: 'Two', at: T + 20,
        findings: [finding('f2', 'blocker', { status: 'fixed', recheck: { at: T + 40, round: 2, note: 'ok' } })] }], fixed: 'Fixed f2' },
      { reviews: [{ persona: 'r1', verdict: 'approve', summary: 'Good', at: T + 40, findings: [] }] },
    ],
  })
  const o = deepFreeze(run({ phases: [p1], settings: { ...DEFAULT_SETTINGS, workspace: 'shared', reviewRounds: 3 } }))
  const { graph: g } = projectRun(o, local)
  const titles = (r: number) => inspectRunNode(o, g, id('fix', 'p1', null, round(r)))!.entries.filter(e => e.kind === 'finding').map(e => e.text)
  assert.deepEqual(titles(0), ['Finding f1'])
  assert.deepEqual(titles(1), ['Finding f2'])
  // The graph agrees: each fix answers only its own round's finding.
  assert.ok(has(g, id('finding', 'p1', 'f1'), id('fix', 'p1', null, round(0))))
  assert.ok(!has(g, id('finding', 'p1', 'f2'), id('fix', 'p1', null, round(0))))
})

test('an unverified worker attempt stays visible after the task and the run finish (f-mxwzv2dlqy2w, f-mxwzvrskfcxc)', () => {
  const p1 = phase('p1', { status: 'done', summary: 'Built', startedAt: T, endedAt: T + 100,
    tasks: [task('a', { persona: 'w1', status: 'done', startedAt: T, endedAt: T + 50, report: 'Done; the background test was stopped' })] })
  const attempts: RunAttempt[] = [{ id: 'a1', kind: 'work', phase: 'p1', task: 'a', persona: 'w1', startedAt: T, endedAt: T + 50, status: 'unverified' }]
  const o = deepFreeze(run({ status: 'done', phases: [p1], attempts, attemptSequence: 1, checks: 1, lastCheck: 'complete', summary: 'All done' }))
  const { graph: g, live } = projectRun(o, local)
  wellFormed(g, live)
  assert.equal(live.nodes.get(id('task', 'p1', 'a'))?.status, 'unverified')
  assert.deepEqual(live.nodes.get(id('task', 'p1', 'a'))?.reason, { code: 'unverified' })
  assert.equal(live.nodes.get(id('phase', 'p1'))?.status, 'unverified', 'the collapsed group does not read finished')
  // A later verified retry finishes the task; the earlier try keeps its own unverified state.
  const retried = deepFreeze(run({ status: 'done', phases: [p1], checks: 1, lastCheck: 'complete', summary: 'All done', attemptSequence: 2,
    attempts: [attempts[0]!, { id: 'a2', kind: 'work', phase: 'p1', task: 'a', persona: 'w1', startedAt: T + 60, endedAt: T + 90, status: 'finished' }] }))
  const second = projectRun(retried, local)
  assert.equal(second.live.nodes.get(id('task', 'p1', 'a'))?.status, 'finished')
  const earlier = second.live.attemptNodes.get('a1')!
  assert.notEqual(earlier, id('task', 'p1', 'a'))
  assert.equal(second.live.nodes.get(earlier)?.status, 'unverified')
})

test('eligible speculative work shows ready; without speculation the real gate is named (f-mxwzvrskw2iq)', () => {
  const make = (workspace: 'isolated' | 'shared') => deepFreeze(run({
    settings: { ...DEFAULT_SETTINGS, planFirst: true, workspace },
    plan: { revision: 1, approved: 1, history: [] },
    phases: [
      phase('p1', { status: 'working', startedAt: T, tasks: [task('a', { persona: 'w1', status: 'working', startedAt: T }), task('b', { persona: 'w2' })] }),
      phase('p2', { independent: true, tasks: [task('c', { writes: ['lib/c.ts'] })] }),
    ],
  }))
  const o = make('isolated')
  assert.deepEqual(parallelWork(o)?.tasks, ['c'], 'the driver would hand it out now')
  const { live } = projectRun(o, local)
  assert.equal(live.nodes.get(id('task', 'p2', 'c'))?.status, 'ready')
  assert.equal(live.nodes.get(id('task', 'p2', 'c'))?.reason, null)
  assert.equal(live.nodes.get(id('phase', 'p2'))?.status, 'ready')
  // A shared checkout cannot overlap phases: the task waits for the first phase.
  const shared = make('shared')
  assert.equal(parallelWork(shared), undefined)
  const s = projectRun(shared, local).live.nodes.get(id('task', 'p2', 'c'))
  assert.notEqual(s?.status, 'ready')
  assert.equal(s?.reason?.code, 'prerequisite')
  // Paused: nothing is handed out, nothing reads ready.
  const paused = deepFreeze({ ...make('isolated'), status: 'paused' as const })
  assert.notEqual(projectRun(paused, local).live.nodes.get(id('task', 'p2', 'c'))?.status, 'ready')
})

test('a closed phase group shows a failed check or an open blocking finding, never finished (f-mxwzw5mcupmg)', () => {
  // The last observed pnpm test exited 1.
  const failing = deepFreeze(run({ phases: [phase('p1', { status: 'done', summary: 'Built', tasks: [],
    evidence: [
      { id: 'e1', actor: 'lead', at: T, revision: 0, source: 'tool', command: 'pnpm test', exit: 0, summary: 's' },
      { id: 'e2', actor: 'lead', at: T + 1, revision: 0, source: 'tool', command: 'pnpm test', exit: 1, summary: 's' },
    ] })] }))
  const a = projectRun(failing, local).live
  assert.equal(a.nodes.get(id('verification', 'p1'))?.status, 'failed')
  assert.equal(a.nodes.get(id('phase', 'p1'))?.status, 'failed')
  assert.deepEqual(a.nodes.get(id('phase', 'p1'))?.reason, { code: 'prerequisite', nodeId: id('verification', 'p1') })
  // A legacy record: a Strict reviewer approved over an open major finding.
  const legacy = deepFreeze(run({ format: undefined, phases: [phase('p1', { status: 'done', summary: 'Built', tasks: [],
    rounds: [{ reviews: [{ persona: 'r1', verdict: 'approve', summary: 'ok', at: T, findings: [finding('f1', 'major', { strictness: 3 })] }] }] })] }))
  const b = projectRun(legacy, local).live
  assert.equal(b.nodes.get(id('finding', 'p1', 'f1'))?.status, 'blocked')
  assert.equal(b.nodes.get(id('phase', 'p1'))?.status, 'incomplete')
  assert.deepEqual(b.nodes.get(id('phase', 'p1'))?.reason, { code: 'prerequisite', nodeId: id('finding', 'p1', 'f1') })
  // An incomplete review is not a finished phase either.
  const partial = deepFreeze(run({ phases: [phase('p1', { status: 'done', summary: 'Built', tasks: [],
    rounds: [{ reviews: [{ persona: 'r1', verdict: 'incomplete', summary: 'cut short', at: T, findings: [] }] }] })] }))
  assert.equal(projectRun(partial, local).live.nodes.get(id('phase', 'p1'))?.status, 'incomplete')
  // An exception accepted at the current revision covers the open finding; a clean phase is finished.
  const excepted = deepFreeze(run({ phases: [phase('p1', { status: 'done', summary: 'Built', tasks: [], closure: { revision: 0, exception: 'Accepted' },
    rounds: [{ reviews: [{ persona: 'r1', verdict: 'approve', summary: 'ok', at: T, findings: [finding('f1', 'major')] }] }] })] }))
  assert.equal(projectRun(excepted, local).live.nodes.get(id('phase', 'p1'))?.status, 'accepted-exception')
  const clean = deepFreeze(run({ phases: [phase('p1', { status: 'done', summary: 'Built', tasks: [],
    evidence: [{ id: 'e1', actor: 'lead', at: T, revision: 0, source: 'tool', command: 'pnpm test', exit: 0, summary: 's' }] })] }))
  assert.equal(projectRun(clean, local).live.nodes.get(id('phase', 'p1'))?.status, 'finished')
})

test('planned prerequisites reach the outcome, even before the first task starts', () => {
  const o = run({ phases: [phase('p', { tasks: ['a', 'b', 'c', 'd'].map((key, i, all) =>
    task(key, { dependsOn: i ? [all[i - 1]!] : [] })) })] })
  const { graph, live } = projectRun(o, local)
  const kinds = live.criticalPath?.nodeIds.map(id => graph.nodes.find(n => n.id === id)?.kind)
  assert.deepEqual(kinds?.slice(-9), ['task', 'task', 'task', 'task', 'build', 'review', 'completion', 'summary', 'outcome'])
  assert.equal(live.criticalPath?.durationMs, null)
})

test('cross-phase speculative assignments integrate in order and release only their own dependents', () => {
  const isolated = (key: string, parent?: string) => task(key, { isolated: true, status: 'done',
    integration: 'integrated', dependsOn: parent ? [parent] : [], changes: { base: 'a', current: 'b', patch: '', files: [key + '.ts'] } })
  const o = run({ settings: { ...DEFAULT_SETTINGS, planFirst: true, workspace: 'isolated', reviewRounds: 0 },
    plan: { revision: 1, approved: 1, history: [] },
    phases: [phase('one', { status: 'done', summary: 'OK', tasks: [isolated('a')] }),
      phase('two', { independent: true, status: 'working', tasks: [isolated('b'), isolated('c', 'b')] })],
    attempts: ['a', 'b', 'c'].map((task, k) => ({ id: 'a' + k, kind: 'integration', task,
      phase: k ? 'two' : 'one', startedAt: T + k, endedAt: T + k + 1, status: 'finished' })) })
  const { graph, live } = projectRun(o, local)
  wellFormed(graph, live)
  const b = live.attemptNodes.get('a1')!, c = live.attemptNodes.get('a2')!
  assert.equal(b, id('integration', 'two', 'b'))
  assert.ok(has(graph, id('build', 'one'), b))
  assert.ok(!has(graph, id('build', 'one'), id('task', 'two', 'b')))
  assert.ok(has(graph, b, id('task', 'two', 'c')))
  assert.ok(has(graph, id('task', 'two', 'c'), c))
  assert.ok(has(graph, c, id('build', 'two')))
  assert.doesNotMatch(JSON.stringify(inspectRunNode(o, graph, b)), /c\.ts/)
})

test('a failed attempt is history as soon as the lead reserves its handoff', () => {
  const p = phase('p', { status: 'working', tasks: [task('a', { persona: 'w1', dispatch: 'old', status: 'working' }),
    task('b', { dependsOn: ['a'] })] })
  const o = run({ phases: [p], attempts: [{ id: 'a0', kind: 'work', task: 'a', phase: 'p', persona: 'w1',
    dispatch: 'old', startedAt: T, endedAt: T + 1, status: 'failed' }] })
  failTask(o, 0, 'a', 'failure', T + 1)
  beginJob(o, nextJob(o), T + 2)
  const { graph, live } = projectRun(o, local)
  wellFormed(graph, live)
  const lead = live.nodes.get(id('task', 'p', 'a'))!
  assert.equal(lead.personaId, 'lead')
  assert.equal(lead.status, 'ready')
  assert.equal(live.nodes.get(id('phase', 'p'))?.status, 'ready')
  assert.equal(live.nodes.get(live.attemptNodes.get('a0')!)?.status, 'failed')
})

test('optional advice cannot replace a question or precede the worker that asked it', () => {
  const t = task('a', { persona: 'w1', dispatch: 'asked', status: 'working' })
  const p = phase('p', { status: 'working', tasks: [t] })
  const o = run({ phases: [p], settings: { ...DEFAULT_SETTINGS, extraTurns: 1 } })
  assert.ok(taskQuestion(o, p, t, { question: 'Choose?', recipient: 'w2' }, T + 2))
  const d = o.decisions![0]!
  o.attempts = [
    { id: 'a0', kind: 'work', task: t.id, phase: p.id, dispatch: 'asked', persona: 'w1', startedAt: T, endedAt: T + 1, status: 'finished' },
    { id: 'a1', kind: 'decision', task: t.id, phase: p.id, dispatch: d.id, persona: 'w2', startedAt: T + 3, endedAt: T + 4, status: 'failed' },
  ]
  const pending = projectRun(o, local)
  const decision = id('decision', p.id, d.id)
  assert.equal(pending.live.nodes.get(decision)?.status, 'waiting')
  assert.equal(pending.live.nodes.get(decision)?.reason?.code, 'decision')
  assert.equal(pending.live.nodes.get(pending.live.attemptNodes.get('a1')!)?.status, 'failed')
  assert.ok(answerDecision(o, d.id, d.revision, 'Blue', 'answer'))
  t.status = 'working'
  t.dispatch = 'new'
  o.attempts.push({ id: 'a2', kind: 'work', task: t.id, phase: p.id, persona: 'w1', dispatch: 'new',
    startedAt: d.answeredAt!, status: 'running' })
  const { live, graph } = projectRun(o, local)
  wellFormed(graph, live)
  assert.ok(has(graph, live.attemptNodes.get('a0')!, decision))
  assert.ok(has(graph, decision, live.attemptNodes.get('a2')!))
  assert.ok(!has(graph, decision, live.attemptNodes.get('a0')!))
})

test('an answered change request leaves approval and a check can propose only future work', () => {
  const approval = (n: number) => id('approval', null, null, attemptKey(n, null, null).id)
  const proposal = (n: number) => id('plan', null, null, attemptKey(n, null, null).id)
  for (const action of ['changes', 'clarify', 'approve'] as const) {
    const p = phase('p', { tasks: [] })
    const o = run({ phases: [p], settings: { ...DEFAULT_SETTINGS, planFirst: true, reviewRounds: 0 },
      plan: { revision: 1, history: [] }, decisions: [{ id: 'd', kind: 'plan', revision: 1, question: 'Approve?', status: 'pending', at: T }] })
    assert.ok(answerDecision(o, 'd', 1, 'Answer', action))
    if (action !== 'approve') {
      const { live } = projectRun(o, local)
      assert.equal(live.nodes.get(approval(1))?.status, 'superseded')
      assert.equal(live.nodes.get(proposal(2))?.status, 'ready')
      continue
    }
    p.status = 'done'
    p.summary = 'Done'
    applyCheck(o, { complete: false, phases: [{ title: 'Follow-up', goal: 'More work' }] }, T + 5)
    const { graph, live } = projectRun(o, local)
    wellFormed(graph, live)
    const check = id('completion', null, null, attemptKey(null, null, 1).id)
    assert.ok(has(graph, approval(1), id('build', 'p')))
    assert.ok(has(graph, id('build', 'p'), check))
    assert.ok(has(graph, check, proposal(2)))
    assert.ok(has(graph, approval(2), id('build', o.phases[1]!.id)))
    assert.equal(live.nodes.get(approval(2))?.status, 'waiting')
    assert.equal(live.nodes.get(approval(1))?.status, 'finished')
  }
})

test('an incomplete check keeps its result and timing after a recheck or steering', () => {
  for (const steer of [false, true]) {
    const o = run({ phases: [phase('p', { status: 'done', summary: 'Built', tasks: [] })],
      settings: { ...DEFAULT_SETTINGS, reviewRounds: 0 },
      attempts: [{ id: 'a0', kind: 'check', persona: 'lead', revision: 1, startedAt: T, endedAt: T + 5, status: 'finished' }] })
    applyCheck(o, { complete: false, phases: [] }, T + 5)
    const original = projectRun(o, local).live.attemptNodes.get('a0')!
    if (steer) {
      addMessage(o, 'Please add export', {}, T + 6)
      const job = nextJob(o)
      assert.ok(job.kind === 'steer')
      applySteer(o, job, { change: true, phases: [{ title: 'Export', goal: 'Allow export' }] }, 'Added', T + 7)
    } else {
      o.status = 'paused'
      assert.ok(requestRecheck(o))
      o.status = 'running'
      applyCheck(o, { complete: true, phases: [] }, T + 6)
    }
    const { live, graph } = projectRun(o, local)
    wellFormed(graph, live)
    assert.equal(live.attemptNodes.get('a0'), original)
    assert.equal(live.nodes.get(original)?.status, 'incomplete')
    assert.equal(live.nodes.get(original)?.measurements?.wallMs, 5)
    const fresh = graph.nodes.find(n => n.kind === 'completion' && n.id !== original)!
    assert.equal(live.nodes.get(fresh.id)?.measurements, null)
    if (steer) {
      const build = id('build', o.phases[1]!.id)
      const assign = id('assign', o.phases[1]!.id)
      assert.ok(has(graph, original, assign))
      assert.ok(has(graph, assign, build))
      assert.ok(has(graph, build, fresh.id))
    } else assert.equal(live.nodes.get(fresh.id)?.status, 'finished')
  }
})

test('known background and non-executing receipts cannot pass closure, verification or the inspector', () => {
  for (const [command, summary] of [['pnpm test', 'in background'], ['vitest run --passWithNoTests', 'ok']] as const) {
    const p = phase('p', { status: 'done', summary: 'Built', criteria: [
      { id: 'c', description: command, required: true, method: 'test', result: 'pending' },
    ] })
    const o = run({ phases: [p] })
    recordEvidence(p, { actor: 'lead', source: 'tool', command, exit: 0, criterion: 'c', at: T, summary })
    assert.deepEqual(closureHolds(o, p), [command])
    const { graph, live } = projectRun(o, local)
    const check = id('verification', 'p')
    assert.equal(live.nodes.get(check)?.status, 'unverified')
    assert.doesNotMatch(JSON.stringify(inspectRunNode(o, graph, check)), /observed-pass/)
  }
})

test('findings covered by an accepted exception keep their history but leave blocked-work focus (f-mxxsrn31eifr)', async () => {
  const { focusNodes } = await import('../app/utils/runGraphTraversal.ts')
  const deferred = (k: number) => finding('f' + k, 'major', { status: 'deferred' })
  const rounds = [0, 1, 2, 3, 4].map(k => ({ reviews: [{ persona: 'r1', verdict: 'changes' as const, summary: 'More', at: T + k, findings: k === 4 ? [0, 1, 2, 3, 4].map(deferred) : [] }], fixed: k < 4 ? T + k : undefined }))
  const make = (closure?: Phase['closure']) => deepFreeze(run({
    personas: [persona('lead', 'lead'), persona('r1', 'reviewer', 4)],
    settings: { ...DEFAULT_SETTINGS, workspace: 'shared', reviewRounds: 5 },
    status: 'done', checks: 1, lastCheck: 'complete', outcome: closure ? { kind: 'exceptions' } : undefined,
    phases: [phase('p1', { status: 'done', summary: 'Built', tasks: [], rounds, closure })],
  }))
  const held = projectRun(make(), local)
  const ids = [0, 1, 2, 3, 4].map(k => id('finding', 'p1', 'f' + k))
  for (const n of ids) assert.equal(held.live.nodes.get(n)?.status, 'incomplete')
  assert.ok(ids.every(n => focusNodes(held.graph, held.live, 'blocked').includes(n)))
  const excepted = projectRun(make({ revision: 0, at: T + 9, exception: 'Documented: accepted for this release' }), local)
  for (const n of ids) {
    assert.ok(excepted.graph.nodes.some(x => x.id === n), 'the finding stays in the graph')
    assert.equal(excepted.live.nodes.get(n)?.status, 'accepted-exception')
    assert.equal(excepted.live.nodes.get(n)?.reason, null)
  }
  assert.deepEqual(focusNodes(excepted.graph, excepted.live, 'blocked').filter(n => ids.includes(n)), [])
  // An exception for an earlier revision does not cover the current one.
  const stale = projectRun(make({ revision: 3, at: T + 9, exception: 'Old' }), local)
  assert.equal(stale.live.nodes.get(ids[0]!)?.status, 'incomplete')
})

test('an orphaned interrupted observation keeps verification unverified and shows in the inspector (f-mxxsrn31qt4r)', async () => {
  const { normalizeOrchestration } = await import('../app/utils/orchestration.ts')
  const o = normalizeOrchestration(JSON.parse(JSON.stringify(run({
    settings: { ...DEFAULT_SETTINGS, workspace: 'shared', requireTests: false, reviewRounds: 0 },
    status: 'done', checks: 1, lastCheck: 'complete',
    phases: [phase('p1', { status: 'done', summary: 'Built', tasks: [], criteria: [], evidence: [
      { id: 'e1', actor: 'lead', at: T, revision: 0, source: 'tool', command: 'pnpm test', summary: 'Interrupted', criterion: 'gone',
        observation: { attempt: 'a0', state: 'interrupted' } },
    ] })],
  }))))!
  assert.equal(o.phases[0]!.evidence?.length, 1, 'the row survives normalization')
  const { graph, live } = projectRun(o, local)
  const verification = id('verification', 'p1')
  assert.notEqual(live.nodes.get(verification)?.status, 'finished')
  assert.equal(live.nodes.get(verification)?.status, 'unverified')
  const entries = inspectRunNode(o, graph, verification)!.entries
  assert.ok(entries.some(e => e.kind === 'evidence' && e.text === 'pnpm test' && e.result === 'interrupted'), JSON.stringify(entries))
  assert.notEqual(live.nodes.get(id('phase', 'p1'))?.status, 'finished')
})

test('an orphaned tool pass is shown but never makes verification finished', () => {
  const o = run({ phases: [phase('p1', { status: 'done', summary: 'Built', tasks: [], criteria: [], evidence: [
    { id: 'e1', actor: 'lead', at: T, revision: 0, source: 'tool', command: 'pnpm test', exit: 0, summary: 'OK', criterion: 'gone' },
  ] })] })
  const { graph, live } = projectRun(o, local)
  assert.equal(live.nodes.get(id('verification', 'p1'))?.status, 'unverified')
  const entries = inspectRunNode(o, graph, id('verification', 'p1'))!.entries
  assert.ok(entries.some(e => e.kind === 'evidence' && e.text === 'pnpm test' && e.result === 'unknown'))
})

test('the inspector tells reused, manual and measured evidence apart and links a reused source', () => {
  const FP = 'b'.repeat(64)
  const p0 = phase('p0', { status: 'done', summary: 'Built', tasks: [], evidence: [
    { id: 'src', actor: 'lead', at: T, revision: 0, source: 'tool', command: 'pnpm test', exit: 0, summary: 'OK', observation: { attempt: 'a1', state: 'exited', durationMs: 4200, fingerprint: FP } },
  ] })
  const p1 = phase('p1', { status: 'done', summary: 'Built', tasks: [],
    criteria: [{ id: 'c', description: 'pnpm test', method: 'test', required: true, result: 'passed' },
      { id: 'm', description: 'Looks right', method: 'manual', required: false, result: 'passed' }],
    evidence: [
      { id: 'copy', criterion: 'c', actor: 'lead', at: T + 1, revision: 0, source: 'tool', command: 'pnpm test', exit: 0, summary: 'OK', observation: { attempt: 'a2', state: 'exited', fingerprint: FP, reusedFrom: 'src' } },
      { id: 'hand', criterion: 'm', actor: 'lead', at: T + 2, revision: 0, source: 'manual', summary: 'Checked' },
      { id: 'lint', actor: 'lead', at: T + 3, revision: 0, source: 'tool', command: 'pnpm lint', exit: 1, summary: 'Failed', observation: { attempt: 'a3', state: 'exited', durationMs: 900 } },
    ] })
  const o = run({ phases: [p0, p1] })
  const { graph } = projectRun(o, local)
  const entries = inspectRunNode(o, graph, id('verification', 'p1'))!.entries.filter(e => e.kind === 'evidence')
  const results = entries.map(e => e.kind === 'evidence' ? e.result : null)
  assert.ok(results.includes('reused') && results.includes('manual') && results.includes('observed-fail'), JSON.stringify(entries))
  const lint = entries.find(e => e.text === 'pnpm lint')
  assert.ok(lint && lint.kind === 'evidence' && lint.exit === 1 && lint.durationMs === 900)
  const p0Entries = inspectRunNode(o, graph, id('verification', 'p0'))!.entries
  const src = p0Entries.find(e => e.kind === 'evidence')
  assert.ok(src && src.kind === 'evidence' && src.durationMs === 4200 && src.result === 'observed-pass')
  // The criterion proven by the reused run links to the results holding its source.
  const criterion = entries.find(e => e.text === 'pnpm test')
  assert.ok(criterion && criterion.kind === 'evidence' && criterion.result === 'reused')
  assert.deepEqual(criterion.source, { view: 'results', phase: 'p0' })
  const manual = entries.find(e => e.text === 'Looks right')
  assert.ok(manual && manual.kind === 'evidence' && manual.result === 'manual')
})
