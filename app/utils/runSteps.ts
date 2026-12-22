/**
 * A run as steps, for the graph in its tab, the timeline and the Run tool window: what each phase does, layer by layer
 * (side by side is at the same time, below is later), who does it and how it stands. Built from the run graph's own
 * projection (`runGraph.ts`), so a step is only ever what the record proves; nothing here is stored or fed back.
 * Bookkeeping the projection lists apart (handing out tasks, a commit, a passed check) belongs to the step it serves.
 * Plain TypeScript, runnable in Node.
 */

import type { Decision, Finding, Orchestration, Phase } from '../types/orchestration.ts'
import type { GraphLiveState, GraphNode, GraphNodeState, GraphReason, GraphStatus, RunGraph } from '../types/runGraph.ts'
import { findingsAddressed, graphTitle } from './runGraph.ts'
import { parseNodeId } from './runGraphInspector.ts'

/** `hold`: it could start but something keeps it; `rest`: begun, nobody is on it now (paused, stopped). */
export type StepState = 'done' | 'run' | 'wait' | 'fail' | 'hold' | 'plan' | 'rest' | 'skip'

export type StepKind =
  | 'plan' | 'phase' | 'split' | 'task' | 'join' | 'early' | 'review' | 'again' | 'fix' | 'checks' | 'repair'
  | 'question' | 'close' | 'steer' | 'publish' | 'goal' | 'wrap'

export interface StepFinding {
  id: string
  title: string
  severity: Finding['severity']
  status: Finding['status']
  /** The reviewer who raised it. */
  persona: string
  state: StepState
}

export interface Step {
  id: string
  /** The projection nodes it stands for, the one it is named after first: earlier tries and bookkeeping follow. */
  nodes: string[]
  kind: StepKind
  phase: string | null
  task: string | null
  decision: string | null
  /** The persona on it; null for Mango itself. */
  who: string | null
  /** Sanitized. Null: named by its kind. */
  title: string | null
  label: GraphNode['label'] | null
  /** A fix that puts the workers' fixes together. */
  joins?: boolean
  /** Counted from 1; 0 when it has no rounds. */
  round: number
  state: StepState
  status: GraphStatus | null
  reason: GraphReason | null
  operation: GraphNodeState['operation'] | null
  startedAt: number | null
  endedAt: number | null
  ms: number | null
  tokens: number | null
  cost: number | null
  /** A review: what it found, and how much of that is still open. */
  found: number
  open: number
  incomplete: boolean
  /** A fix: what it answers. */
  findings: StepFinding[]
  /** One of the lead's own steps, across the whole width; the team's share it. */
  wide: boolean
  /** Tries before this one. */
  earlier: number
}

export interface PhaseSteps {
  id: string
  index: number
  title: string
  /** The workflow stage it stands for. */
  stage?: string
  state: StepState
  /** One entry for each moment, each with the steps that go on at the same time. */
  layers: Step[][]
  /** From one step to the next, by step id. A step nothing leads to starts with the phase. */
  edges: [from: string, to: string][]
  ms: number | null
  tasks: number
  done: number
  rounds: number
}

export interface RunSteps {
  /** What came before the phases: the plan, a question about it. */
  before: Step[]
  phases: PhaseSteps[]
  /** Steps of the run itself that came after a phase (a check that added more, writing issues), by phase id. */
  after: Map<string, Step[]>
  /** The check against the goal and the last word. Null before there is a plan. */
  end: Step | null
  all: Map<string, Step>
  /** The step each projection node is part of. */
  of: Map<string, string>
}

const RUN = new Set<GraphStatus>(['running', 'integrating', 'reviewing', 'verifying'])
/** Reasons that wait for the person. */
const ASKS = new Set<GraphReason['code']>(['decision', 'approval', 'permission'])

export function stepState(s: GraphNodeState | undefined): StepState {
  if (!s) return 'plan'
  if (RUN.has(s.status)) return 'run'
  switch (s.status) {
    case 'finished': case 'unverified': case 'accepted-exception': case 'superseded': return 'done'
    case 'failed': case 'incomplete': return 'fail'
    case 'stopped': case 'interrupted': case 'paused': return 'rest'
    case 'waiting': case 'blocked': return s.reason && ASKS.has(s.reason.code) ? 'wait' : 'hold'
    case 'skipped': return 'skip'
    default: return 'plan'
  }
}

const RANK: Record<StepState, number> = { wait: 7, run: 6, fail: 5, hold: 4, rest: 3, done: 2, plan: 1, skip: 0 }
export const strongest = (states: readonly StepState[]): StepState =>
  states.reduce<StepState>((a, b) => (RANK[b] > RANK[a] ? b : a), 'skip')

const KINDS: Partial<Record<GraphNode['kind'], StepKind>> = {
  plan: 'plan', approval: 'question', phase: 'phase', assign: 'split', task: 'task', decision: 'question', steer: 'steer', build: 'join',
  integration: 'join', verification: 'checks', earlyReview: 'early', review: 'review', fix: 'fix', recheck: 'again', repair: 'repair',
  commit: 'close', ci: 'close', publication: 'publish', completion: 'goal', summary: 'wrap', outcome: 'goal',
}
/** Several of these can go on side by side. */
const SHARED = new Set<StepKind>(['task', 'review', 'again'])

export const closeId = (phase: string) => `close:${phase}`
export const phaseStepId = (phase: string) => `phase:${phase}`

export function runSteps(o: Orchestration, graph: RunGraph, live: GraphLiveState): RunSteps {
  const all = new Map<string, Step>()
  const of = new Map<string, string>()
  const phaseOf = new Map(o.phases.map(p => [p.id, p]))
  const pending = (o.decisions ?? []).filter(d => d.status === 'pending')

  function make(n: GraphNode, over: Partial<Step> = {}): Step {
    const s = live.nodes.get(n.id)
    const id = parseNodeId(n.id)
    const m = s?.measurements ?? null
    const kind = KINDS[n.kind] ?? 'close'
    const p = n.phaseId ? phaseOf.get(n.phaseId) : undefined
    const task = n.kind === 'task' ? id?.entity ?? null : null
    const row = task ? p?.tasks?.find(t => t.id === task) : undefined
    const decision = n.kind === 'decision' ? id?.entity ?? null : n.kind === 'approval' ? o.decisions?.findLast(d => d.kind === 'plan')?.id ?? null : null
    const startedAt = m?.startedAt ?? row?.startedAt ?? null
    const endedAt = m?.endedAt ?? row?.endedAt ?? null
    const step: Step = {
      id: n.id, nodes: [n.id], kind, phase: n.phaseId, task, decision,
      who: s?.personaId ?? null, title: n.title, label: n.label ?? null,
      round: n.attempt?.round != null ? n.attempt.round + 1 : ['review', 'fix'].includes(kind) ? 1 : 0,
      state: stepState(s), status: s?.status ?? null, reason: s?.reason ?? null, operation: s?.operation ?? null,
      startedAt, endedAt, ms: m?.wallMs ?? (startedAt !== null && endedAt !== null ? Math.max(0, endedAt - startedAt) : null),
      tokens: m?.tokens ?? null, cost: m?.costUsd ?? null,
      found: 0, open: 0, incomplete: false, findings: [], wide: !SHARED.has(kind), earlier: 0, ...over,
    }
    if (p && (kind === 'review' || kind === 'again')) review(step, p)
    if (p && kind === 'fix') fix(step, p, (n.attempt?.round ?? 0))
    return step
  }
  function review(s: Step, p: Phase) {
    const saved = p.rounds[s.round - 1]?.reviews.find(r => r.persona === s.who)
    if (!saved || s.state === 'run') return
    s.found = saved.findings.length
    s.open = saved.findings.filter(f => f.status === 'open').length
    s.incomplete = saved.verdict === 'incomplete'
    if (s.state !== 'done') return
    if (s.incomplete) s.state = 'rest'
    // What an approving reviewer still noted does not hold the phase.
    else if (s.open && saved.verdict === 'changes' && p.status !== 'done') s.state = 'fail'
  }
  function fix(s: Step, p: Phase, round: number) {
    const by = new Map(p.rounds.flatMap(r => r.reviews.flatMap(v => v.findings.map(f => [f.id, v.persona] as const))))
    s.findings = findingsAddressed(o, p, round).map(f => ({
      id: f.id, title: graphTitle(f.title), severity: f.severity, status: f.status, persona: by.get(f.id) ?? '',
      state: f.status === 'fixed' ? 'done' : f.status === 'deferred' ? 'wait' : s.state === 'run' ? 'run' : 'plan',
    }))
  }
  function keep(s: Step) {
    all.set(s.id, s)
    for (const n of s.nodes) of.set(n, s.id)
    return s
  }

  /* An earlier try of a step is part of the try that replaced it. */
  const nodes = graph.nodes.filter(n => n.kind !== 'finding' && n.kind !== 'phase' && n.kind !== 'goal')
  const identity = (n: GraphNode) => { const id = parseNodeId(n.id); return JSON.stringify([n.kind, n.phaseId, id?.entity, n.attempt?.round ?? null]) }
  const latest = new Map<string, GraphNode>()
  for (const n of nodes) if (!live.nodes.get(n.id)?.replaced) latest.set(identity(n), n)
  const tries = new Map<string, string[]>()
  const shown = nodes.filter(n => {
    if (!live.nodes.get(n.id)?.replaced) return true
    const next = latest.get(identity(n))
    if (!next) return true
    if (!tries.has(next.id)) tries.set(next.id, [])
    tries.get(next.id)!.push(n.id)
    return false
  })
  const withTries = (n: GraphNode, over: Partial<Step> = {}) => {
    const before = tries.get(n.id) ?? []
    return make(n, { nodes: [n.id, ...before], earlier: before.length, ...over })
  }

  const phases = o.phases.map((p, index): PhaseSteps => {
    const mine = shown.filter(n => n.phaseId === p.id)
    const closing: GraphNode[] = []
    const hidden = new Set<string>()
    const steps = new Map<string, Step>()
    const joins: Step[] = []
    for (const n of mine) {
      const s = withTries(n)
      const busy = !['done', 'plan', 'skip'].includes(s.state)
      if (['commit', 'ci', 'publication'].includes(n.kind) || n.kind === 'decision' && !s.task && !o.decisions?.find(d => d.id === s.decision)?.task) {
        // A question for the person stands on its own while it is open; answered, it is part of the phase's end.
        if (n.kind === 'decision' && busy) steps.set(n.id, s)
        else closing.push(n)
        continue
      }
      // Said by the steps they serve once they went well.
      if (['assign', 'verification', 'repair', 'integration', 'decision'].includes(n.kind) && !busy || n.kind === 'decision') { hidden.add(n.id); continue }
      steps.set(n.id, s)
      if (s.kind === 'join') joins.push(s)
    }
    for (const c of closing) hidden.add(c.id)

    /* What leads to what, past the steps not shown. */
    const from = new Map<string, string[]>()
    for (const e of graph.edges) {
      if (!from.has(e.to)) from.set(e.to, [])
      from.get(e.to)!.push(e.from)
    }
    const inside = new Set(graph.nodes.filter(n => n.phaseId === p.id && n.kind !== 'phase').map(n => n.id))
    function before(id: string, seen = new Set<string>()): string[] {
      const out: string[] = []
      for (const f of from.get(id) ?? []) {
        if (seen.has(f) || !inside.has(f)) continue
        seen.add(f)
        if (steps.has(f)) out.push(f)
        else out.push(...before(f, seen))
      }
      return [...new Set(out)]
    }
    const edges: [string, string][] = []
    for (const id of steps.keys()) for (const f of before(id)) edges.push([f, id])
    // A fix answers a review it already follows: the line past the review in between says nothing more.
    const depth = new Map<string, number>()
    const walking = new Set<string>()
    function depthOf(id: string): number {
      const known = depth.get(id)
      if (known !== undefined) return known
      if (walking.has(id)) return 0
      walking.add(id)
      const d = Math.max(-1, ...edges.filter(e => e[1] === id).map(e => depthOf(e[0]))) + 1
      walking.delete(id)
      depth.set(id, d)
      return d
    }
    // The workers' fixes, then the lead's turn that puts them together: the findings are listed once.
    for (const [a, b] of edges) {
      const first = steps.get(a)!
      const s = steps.get(b)!
      if (first.kind === 'fix' && s.kind === 'fix' && first.round === s.round) { s.joins = true; s.findings = [] }
    }
    const layers: Step[][] = []
    const deepest = Math.max(-1, ...[...steps.keys()].map(depthOf))
    for (let d = 0; d <= deepest; d++) {
      const row = [...steps.values()].filter(s => depthOf(s.id) === d)
      for (const kind of SHARED) {
        const side = row.filter(s => s.kind === kind)
        if (side.length) layers.push(side)
      }
      for (const s of row) if (s.wide) layers.push([s])
    }

    /* The phase's end: its checks and its commit, always there so a plan says what it closes with. */
    const node = graph.nodes.find(n => n.kind === 'phase' && n.phaseId === p.id)
    const state: StepState = p.skipped ? 'skip' : p.status === 'done' ? 'done' : p.status === 'pending' ? 'plan'
      : (s => (s === 'run' || s === 'wait' ? s : 'rest'))(strongest([...steps.values(), ...closing.map(n => make(n))].map(s => s.state)))
    if (!p.skipped) {
      const members = closing.map(n => make(n))
      const lead = members.filter(m => !['plan', 'skip', 'done'].includes(m.state)).sort((a, b) => RANK[b.state] - RANK[a.state])[0]
      const times = members.filter(m => m.startedAt !== null)
      const end: Step = {
        ...(lead ?? make(node ?? { id: closeId(p.id), kind: 'commit', phaseId: p.id, attempt: null, title: null })),
        id: closeId(p.id), nodes: [...members.flatMap(m => m.nodes), ...[...hidden].filter(id => mine.some(n => n.id === id && n.kind === 'verification'))],
        kind: 'close', title: null, label: null, wide: true, phase: p.id, task: null, round: 0, earlier: 0, findings: [],
        state: p.status === 'done' ? 'done' : lead?.state ?? 'plan',
        ...(lead ? {} : { status: null, reason: null, operation: null, who: null, tokens: null, cost: null }),
        startedAt: times.length ? Math.min(...times.map(m => m.startedAt!)) : null,
        endedAt: times.length && times.every(m => m.endedAt !== null) ? Math.max(...times.map(m => m.endedAt!)) : null,
        ms: times.length ? times.reduce((n, m) => n + (m.ms ?? 0), 0) || null : null,
      }
      const open = [...steps.keys()].filter(id => !edges.some(e => e[0] === id))
      steps.set(end.id, end)
      for (const id of open) edges.push([id, end.id])
      layers.push([end])
    }

    /* A question about a task is that task waiting for an answer. */
    for (const d of pending) {
      if (d.phase !== p.id || !d.task) continue
      const s = [...steps.values()].find(x => x.task === d.task)
      if (s) Object.assign(s, { state: 'wait', decision: d.id } satisfies Partial<Step>)
    }
    for (const id of hidden) if (!of.has(id)) of.set(id, serves(id, mine, joins, p.id))
    for (const s of steps.values()) keep(s)

    const m = node ? live.nodes.get(node.id)?.measurements : null
    if (node) of.set(node.id, phaseStepId(p.id))
    const tasks = (p.tasks ?? []).filter(x => !x.fix)
    const out: PhaseSteps = {
      id: p.id, index, title: graphTitle(p.title), ...(p.stage ? { stage: p.stage } : {}), state: pending.some(d => d.phase === p.id) ? 'wait' : state, layers, edges,
      ms: m?.wallMs ?? (p.startedAt && p.endedAt ? Math.max(0, p.endedAt - p.startedAt) : null),
      tasks: tasks.length, done: tasks.filter(x => x.status === 'done').length, rounds: p.rounds.length,
    }
    return out
  })

  /* The run's own steps, each where it came: after the last phase it follows. */
  const before: Step[] = []
  const after = new Map<string, Step[]>()
  const own = shown.filter(n => n.phaseId === null)
  const place = new Map(graph.nodes.map(n => [n.id, n]))
  const lastPhase = (id: string, seen = new Set<string>()): number => {
    let at = -1
    for (const e of graph.edges) {
      if (e.to !== id || seen.has(e.from)) continue
      seen.add(e.from)
      const n = place.get(e.from)
      if (!n) continue
      at = Math.max(at, n.phaseId ? o.phases.findIndex(p => p.id === n.phaseId) : lastPhase(n.id, seen))
    }
    return at
  }
  const ends = own.filter(n => ['completion', 'summary', 'outcome'].includes(n.kind))
  const check = ends.findLast(n => n.kind === 'completion')
  const checkAt = check ? lastPhase(check.id) : -1
  let end: Step | null = null
  if (ends.length) {
    const tail = ends.filter(n => n.kind !== 'completion' || n === check)
    // A run that failed on its way never got to the goal: the step that failed says so, not this one.
    const members = tail.map(n => withTries(n, n.kind === 'outcome' && live.nodes.get(n.id)?.status === 'failed' ? { state: 'plan' } : {}))
    const lead = members.filter(m => !['plan', 'skip', 'done'].includes(m.state)).sort((a, b) => RANK[b.state] - RANK[a.state])[0]
    const base = lead ?? members.find(m => m.nodes[0] === check?.id) ?? members[0]!
    end = keep({
      ...base, id: 'end', nodes: members.flatMap(m => m.nodes), kind: 'goal', title: null, phase: null, wide: true,
      state: lead?.state ?? (members.every(m => m.state === 'done' || m.state === 'skip') || o.status === 'done' ? 'done' : 'plan'),
    })
  }
  for (const n of own) {
    if (of.has(n.id) || n.kind === 'approval') continue
    const s = withTries(n)
    if (n.kind === 'plan') { before.push(keep(s)); continue }
    // Said by the message it answered, or by the phase's end, unless something is going on.
    if (['steer', 'publication', 'decision'].includes(n.kind) && ['done', 'plan', 'skip'].includes(s.state)) { keep(s); continue }
    const at = n.kind === 'completion' ? Math.min(checkAt, lastPhase(n.id)) : lastPhase(n.id)
    const p = o.phases[at]
    keep(s)
    if (!p) before.push(s)
    else after.set(p.id, [...after.get(p.id) ?? [], s])
  }
  for (const n of own) if (n.kind === 'approval') of.set(n.id, before[0]?.id ?? n.id)
  // A finding is read at the review that raised it.
  for (const n of graph.nodes) {
    if (n.kind !== 'finding') continue
    const source = graph.edges.find(e => e.to === n.id && place.get(e.from)?.kind !== 'finding')?.from
    if (source && of.has(source)) of.set(n.id, of.get(source)!)
  }
  return { before, phases, after, end, all, of }
}

/** The shown step a piece of bookkeeping belongs to: a check or an integration to putting the work together, else the phase. */
function serves(id: string, mine: readonly GraphNode[], joins: readonly Step[], phase: string) {
  const kind = mine.find(n => n.id === id)?.kind
  return kind === 'integration' && joins[0] ? joins[0].id : kind === 'verification' ? closeId(phase) : phaseStepId(phase)
}

/** Every step in reading order: what the arrow keys walk. */
export function stepOrder(r: RunSteps, open: ReadonlySet<string>): string[] {
  const out = r.before.map(s => s.id)
  for (const p of r.phases) {
    out.push(phaseStepId(p.id))
    if (open.has(p.id)) out.push(...p.layers.flat().map(s => s.id))
    out.push(...(r.after.get(p.id) ?? []).map(s => s.id))
  }
  if (r.end) out.push(r.end.id)
  return out
}

/** The step above or below in the grid: the nearest one of the next layer that is as far along its row. */
export function stepBeside(p: PhaseSteps, id: string, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): string | null {
  const row = p.layers.findIndex(l => l.some(s => s.id === id))
  if (row < 0) return null
  const at = p.layers[row]!.findIndex(s => s.id === id)
  if (key === 'ArrowLeft' || key === 'ArrowRight') return p.layers[row]![at + (key === 'ArrowLeft' ? -1 : 1)]?.id ?? null
  const next = p.layers[row + (key === 'ArrowUp' ? -1 : 1)]
  if (!next) return null
  const along = p.layers[row]!.length > 1 ? at / (p.layers[row]!.length - 1) : 0
  return next[Math.round(along * (next.length - 1))]?.id ?? null
}

/** Where a message to the team belongs: after the phase that was going on when it was sent; null before the first. */
export function phaseAt(phases: readonly Pick<Phase, 'id' | 'startedAt'>[], at: number): string | null {
  return phases.findLast(p => p.startedAt !== undefined && p.startedAt <= at)?.id ?? null
}

/** The question the run waits with, the one that keeps most waiting first: the plan, then the oldest. */
export function firstQuestion(o: Pick<Orchestration, 'decisions'>): Decision | null {
  const open = (o.decisions ?? []).filter(d => d.status === 'pending')
  return open.find(d => d.kind === 'plan') ?? [...open].sort((a, b) => a.at - b.at)[0] ?? null
}

/** What `placeShots` needs of a picture. */
export interface PlacedShot { id: string; phase: string; task?: string; actor?: string; round?: number }
/** The step each picture was taken at: its task's, the fix's, else where the work was put together. */
export function placeShots<T extends PlacedShot>(r: RunSteps, shots: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const shot of shots) {
    const steps = r.phases.find(p => p.id === shot.phase)?.layers.flat() ?? []
    const step = (shot.task && steps.find(s => s.task === shot.task))
      || (shot.round && steps.find(s => s.kind === 'fix' && s.round === shot.round))
      || steps.find(s => s.kind === 'join') || steps.find(s => s.who !== null && s.who === shot.actor) || steps.at(-1)
    if (!step) continue
    if (!out.has(step.id)) out.set(step.id, [])
    out.get(step.id)!.push(shot)
  }
  return out
}
