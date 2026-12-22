/**
 * The run-level graph: a pure, read-only projection of one saved run (`Orchestration`) into the shared `RunGraph`
 * contract (`types/runGraph.ts`). Structure comes from the record alone, so a clock tick, a token count or a chat
 * starting to stream changes only the live state, never the nodes, edges or their identities. Nothing here mutates
 * the run, reserves a slot or decides what runs next: `nextJob` and the saved record stay the authority.
 * Plain TypeScript, runnable in Node (tests) and shared with the phone app.
 */

import type { Decision, Finding, Orchestration, Phase, PhaseTask, RunAttempt } from '../types/orchestration.ts'
import type {
  GraphAttempt, GraphEdge, GraphLiveState, GraphMeasurements, GraphNode, GraphNodeKind, GraphNodeState,
  GraphReason, GraphStatus, RunGraph,
} from '../types/runGraph.ts'
import { graphDetailLimits, graphEdge, graphNodeId } from '../types/runGraph.ts'
import {
  assignmentDue, canOverlapPhases, clampRounds, dueReviewers, findingBlocks, leadOf, MAX_CHECKS, MAX_EVENTS, nextJob, parallelWork, reviewersOf,
  roundNeedsFix,
} from './orchestration.ts'
import type { Job } from './orchestration.ts'
import { automaticPush, managed } from './executionPolicy.ts'
import { checkSuperseded, ownPull, runOutcome } from './runFacts.ts'
import { redactCredentials } from './runRedaction.ts'
import { stageGuide } from './runWorkflow.ts'
import { closureHolds } from './runDecisions.ts'
import { conflicts, placements, taskComplete } from './runTasks.ts'
import { cleanExcerpt } from './orchestrationSource.ts'
import { agentTurn, decisionNodeId, runTimings, type RunTimings } from './runTimings.ts'
import { criticalPath } from './runGraphTraversal.ts'
import { criterionState, exitedRun, outdatedEvidence } from './criterionEvidence.ts'

// ---------------------------------------------------------------------------------------------------------
// Inputs

/** What the window observed outside the record. Optional fields are unknown, never assumed. */
export interface RunLiveInput {
  /** The clock for elapsed times. Null for a historical view: running intervals then have no wall time. */
  now: number | null
  freshness: GraphLiveState['freshness']
  /** When the record was last read from its driver. Null when unknown. */
  observedAt: number | null
  /** Confirmed job turns for drivers without observations. Never supply general chat activity. */
  running?: Iterable<string>
  /** Confirmed job turns waiting for tool permission in their original chat. */
  permissions?: Iterable<string>
  /** For drivers without observations: the job and phase each persona's confirmed turn was dispatched for. Only
   * personas in `running` count. Without a binding, the scheduler's next job stands in, as before. */
  dispatched?: ReadonlyMap<string, Pick<RunAttempt, 'kind' | 'phase' | 'task' | 'round'>>
  /** Measurements computed elsewhere (`attemptNodeIds` keys them), replacing the record's own fallback. */
  timing?: {
    nodes?: ReadonlyMap<string, GraphMeasurements | null>
    run?: GraphMeasurements | null
  }
  criticalPath?: GraphLiveState['criticalPath']
}

export interface RunProjection {
  graph: RunGraph
  live: GraphLiveState
  timings: RunTimings
}

// ---------------------------------------------------------------------------------------------------------
// Text

// A path segment may hold up to three spaces when another separator follows it (`C:\Users\John Doe\x`).
const SEGMENTS = String.raw`(?:[^\\/\s'"\x60<>|]+(?: [^\\/\s'"\x60<>|%$~][^\\/\s'"\x60<>|]*){0,3}[\\/])*[^\s'"\x60)\]>|]*`
const HOME_VARS = 'HOME|USERPROFILE|HOMEPATH|APPDATA|LOCALAPPDATA|TMPDIR|TEMP|TMP|PWD|OLDPWD'
const PATH_START = String.raw`(?:\b[A-Za-z]:[\\/]|\\\\|~(?:[A-Za-z_][\w.-]{0,31})?[\\/]|%[A-Za-z_]\w{0,40}%(?=[\\/])|%(?:${HOME_VARS})%|\$(?:env:)?[A-Za-z_]\w{0,40}(?=[\\/])|\$\{[A-Za-z_]\w{0,40}\}(?=[\\/])|\$(?:env:)?(?:${HOME_VARS})\b|\$\{(?:${HOME_VARS})\})`
/** A quoted absolute or home-relative path, which may hold spaces anywhere. */
const QUOTED_PATH = new RegExp(String.raw`(["'\x60])(?:${PATH_START}|\/)[^"'\x60\n]{0,400}?\1`, 'gi')
const ABSOLUTE = new RegExp(String.raw`(?:${PATH_START}${SEGMENTS}|(?:env|file):\/\/[^\s'"\x60)\]>]*|\/(?:home|Users|root|tmp|var|mnt|opt|etc|private|srv|usr|Volumes)\/${SEGMENTS})`, 'gi')

/**
 * Team-visible text only, without credentials, hidden comments, control characters or absolute paths. Bounded: the
 * input is cut before any pattern runs, including unterminated quoted credentials.
 */
export function scrubText(input: string | undefined | null, limit: number): string {
  if (typeof input !== 'string' || !input) return ''
  let text = redactCredentials(input)
  text = cleanExcerpt(text, 20000)
    .replace(/^(?:diff --git |@@ |--- (?:a\/|\/dev\/null)|\+\+\+ b\/)[\s\S]*/m, '[…]')
    .replace(/\b[a-z][\w+.-]*:\/\/[^\s]+/gi, '[…]')
    .replace(QUOTED_PATH, '[…]')
    .replace(ABSOLUTE, '[…]').replace(/(^|[\s"'(=])\/[^\s]+/g, '$1[…]')
    .replace(/\s+/g, ' ').trim()
  return text.length > limit ? text.slice(0, limit - 1).trimEnd() + '…' : text
}

/** Shared by graph nodes and the surrounding workspace, including accessible names. */
export function graphTitle(text: string | undefined | null): string {
  return scrubText(text, graphDetailLimits.titleChars)
}

/** A diagnostic shown beside the graph (an engine note, a tracker problem): masked like node text, the saved one unchanged. */
export function graphNote(text: string | undefined | null): string | null {
  return text ? scrubText(text, 2000) || null : null
}

const titleText = (s: string | undefined | null) => graphTitle(s) || null

/** Apply the same path rules to reservation labels, changed files and scopes. */
export function relativePath(path: string | undefined, limit = 300): string {
  if (!path || /^(?:[A-Za-z]:|[\\/~%$]|env:|file:)/.test(path) || /\.\.(?:[\\/]|$)/.test(path)) return ''
  if (/(?:^|[\\/])\.(?:env|mango|ssh|aws|npmrc|netrc)(?:\.|[\\/]|$)|secret|password|credential|\bid_[a-z0-9]+\b/i.test(path)) return ''
  return scrubText(path, limit)
}

// ---------------------------------------------------------------------------------------------------------
// Facts: what a node stands for in the record. Rebuilt on every projection, never kept with the graph.

type Fact =
  | { t: 'goal' }
  | { t: 'plan'; revision: number | null; latest: boolean }
  | { t: 'approval'; revision: number; decision?: Decision }
  | { t: 'steer'; ids: string[]; answered: number | null }
  | { t: 'phase'; p: Phase; i: number }
  | { t: 'assign'; p: Phase; i: number }
  | { t: 'task'; p: Phase; i: number; task: PhaseTask; retry?: RunAttempt | 'handoff' }
  | { t: 'fixTask'; p: Phase; i: number; task: PhaseTask; round: number | null }
  | { t: 'integration'; p: Phase; i: number; task: PhaseTask; source: string }
  | { t: 'earlyReview'; p: Phase; i: number }
  | { t: 'build'; p: Phase; i: number; after: number | null; last: boolean }
  | { t: 'review'; p: Phase; i: number; round: number; persona: string }
  | { t: 'finding'; p: Phase; i: number; f: Finding; persona: string; round: number }
  | { t: 'fix'; p: Phase; i: number; round: number }
  | { t: 'verification'; p: Phase; i: number }
  | { t: 'commitCheck'; p: Phase; i: number; round: number }
  | { t: 'decision'; d: Decision }
  | { t: 'commit' | 'ci' | 'publication'; p: Phase; i: number; round?: number }
  | { t: 'repair'; row: RunAttempt }
  | { t: 'retry'; row: RunAttempt; replaced?: boolean }
  | { t: 'completion'; n: number; cycle: number; result?: Orchestration['lastCheck'] }
  | { t: 'summary'; historical?: boolean }
  | { t: 'runPublication'; historical?: boolean }
  | { t: 'outcome' }

/** Where a proposal made during a phase splits it: before its build, a review round, or its closure. */
interface Cut { revision: number; stage: 'build' | 'round' | 'close'; round: number; snapshot: Phase }

interface Walk {
  nodes: GraphNode[]
  edges: GraphEdge[]
  facts: Map<string, Fact>
  /** Nodes the record does not hold yet: where the run is headed. Edges into them are `planned`. */
  projected: Set<string>
  /** Attempt row id -> the node it measures. */
  rows: Map<string, string>
  /** Phase id -> the nodes its successors depend on: where a later phase actually waits. */
  exits: Map<string, string[]>
}

/** One tuple for attempts without a saved id, like the fixture's `[revision, round, try]`. */
export function attemptKey(revision: number | null, round: number | null, tryNumber: number | null): GraphAttempt {
  return { id: JSON.stringify([revision, round, tryNumber]), revision, round, tryNumber }
}

export function cycleKey(cycle?: number) {
  return cycle ? 'cycle-' + cycle : null
}

function walk(o: Orchestration, job?: Job | null): Walk {
  const w: Walk = { nodes: [], edges: [], facts: new Map(), projected: new Set(), rows: new Map(), exits: new Map() }
  const raw: { kind: 'dependency' | 'history'; from: string; to: string }[] = []
  const edgeIds = new Set<string>()
  const taskNodes = new Map<string, string>()
  const produces = new Map<string, number>()
  const reviewers = reviewersOf(o).map(r => r.id)
  const maxRounds = clampRounds(o.settings.reviewRounds)
  const reviewing = maxRounds > 0 && reviewers.length > 0
  const active = o.status !== 'done' && o.status !== 'failed' && !o.archived
  const firstUnfinished = o.phases.findIndex(p => p.status !== 'done')

  function add(kind: GraphNodeKind, phaseId: string | null, entity: string | null, attempt: GraphAttempt | null,
    title: string | null, fact: Fact, projected = false, frame = phaseId): string {
    const id = graphNodeId(kind, phaseId, entity, attempt?.id ?? null)
    if (w.facts.has(id)) return id
    const stage = fact.t === 'build' ? stageGuide(o, fact.p) : undefined
    const label = stage?.kind === 'planning' ? 'plan' : stage?.kind === 'delivery' ? 'report' :
      stage?.kind === 'implementation' ? undefined : stage?.kind
    const proposal = kind === 'assign' && phaseId && produces.has(phaseId)
    w.nodes.push({ id, kind, phaseId: frame, attempt, title, ...(label ? { label } : {}), ...(proposal ? { proposal: true } : {}) })
    w.facts.set(id, fact)
    if (projected) w.projected.add(id)
    return id
  }
  function link(kind: 'dependency' | 'history', from: string | undefined, to: string | undefined) {
    if (!from || !to || from === to || !w.facts.has(from) || !w.facts.has(to)) return
    const key = JSON.stringify([from, to])
    if (edgeIds.has(key)) return
    edgeIds.add(key)
    raw.push({ kind, from, to })
  }
  const links = (kind: 'dependency' | 'history', from: readonly string[], to: readonly string[]) => {
    for (const a of from) for (const b of to) link(kind, a, b)
  }

  // Goal, plan revisions and their approvals.
  // Mask a complete token before the title length cap can leave an unrecognizable prefix.
  const heading = o.title.trim() || redactCredentials(o.goal).split('\n').find(line => line.trim())
  const goal = add('goal', null, null, null, titleText(heading), { t: 'goal' })
  let anchor = [goal]
  const pendingPlan = o.settings.planFirst && (!o.planned || o.plan?.request)
  const revisionNow = pendingPlan ? (o.plan?.revision ?? 0) + 1 : o.plan?.revision
  const revisions = revisionNow === undefined ? [] :
    [...new Set([...(o.plan?.history.map(h => h.revision) ?? []), ...(o.plan ? [o.plan.revision] : []), revisionNow])].sort((a, b) => a - b)
  let planAnchor = anchor
  const exitsByPhase = w.exits
  /** What each phase started after, and whether a proposal placed right before it gates it. */
  const starts: string[][] = []
  const gated: boolean[] = []
  // A proposal contains a snapshot of the preceding revision. Its locked
  // prefix was already underway before the new proposal existed.
  const proposals = new Map<number, number[]>()
  // A read-only split that produced a proposal precedes its approval. Keep
  // the assignment ID stable when the turn lands and the plan is saved.
  for (const p of o.phases) {
    const revision = o.plan?.refresh?.includes(p.id) ? o.plan.revision : p.assignmentRevision
    if (revision && revisions.includes(revision) && !(job?.kind === 'assign' && o.phases[job.phase] === p && !o.plan?.refresh)) {
      produces.set(p.id, revision)
    }
  }
  // A proposal made while a phase was under way splits that phase: what it had executed by then precedes the
  // proposal, and the rest of it waits for the approval (`Cut`, placed by `projectPhase`).
  const cuts = new Map<number, Cut[]>()
  for (const revision of revisions) {
    const snapshot = o.plan?.history.find(h => h.revision === revision - 1)?.phases ??
      (pendingPlan && revision === revisionNow ? o.phases : [])
    const first = o.phases.findIndex(p => produces.get(p.id) === revision)
    const locked = snapshot.filter((p, i) => p.status !== 'pending' && p.id === o.phases[i]?.id).length
    const after = first < 0 ? locked : Math.min(first, locked)
    const open = locked > 0 && after === locked ? snapshot[locked - 1] : undefined
    if (open && open.status !== 'done' && !open.skipped) {
      const r = open.rounds.length
      // A revision that invalidated the phase (`revisePhase`) makes it build again after the approval.
      const revised = (o.phases[locked - 1]!.revision ?? 0) > (open.revision ?? 0)
      const stage: Cut['stage'] = open.summary === undefined || open.revisionRequested || revised ? 'build' :
        r < clampRounds(o.settings.reviewRounds) && reviewers.length ? 'round' : 'close'
      cuts.set(locked - 1, [...cuts.get(locked - 1) ?? [], { revision, stage, round: r, snapshot: open }])
      continue
    }
    proposals.set(after, [...proposals.get(after) ?? [], revision])
  }
  /** Build node -> the build attempts that ended before a proposal made during its phase precede that proposal. */
  const splits = new Map<string, { at: number; from: string[]; to: string }>()
  /** The first node the last `propose` added. */
  let proposed: string | undefined
  /** A revision's replacement splits (when any), its plan and approval after `from`. Returns the new anchor. */
  function propose(revision: number, from: string[], frame: string | null = null): string[] {
    const latest = revision === revisionNow
    let at = from
    proposed = undefined
    for (const [k, p] of o.phases.entries()) {
      if (produces.get(p.id) !== revision) continue
      const id = add('assign', p.id, null, null, null, { t: 'assign', p, i: k }, !!o.plan?.refresh?.includes(p.id))
      proposed ??= id
      links('dependency', at, [id])
      at = [id]
    }
    const plan = add('plan', null, null, attemptKey(revision, null, null), null,
      { t: 'plan', revision, latest }, latest && !!(pendingPlan || o.plan?.refresh), frame)
    proposed ??= plan
    links('dependency', at, [plan])
    at = [plan]
    if (o.settings.planFirst) {
      const decision = o.decisions?.findLast(d => d.kind === 'plan' && d.revision === revision)
      const approval = add('approval', null, null, attemptKey(revision, null, null), null,
        { t: 'approval', revision, decision }, latest && o.plan?.approved !== revision && !decision, frame)
      link('dependency', plan, approval)
      at = [approval]
    }
    planAnchor = at
    return at
  }
  function proposalsAt(i: number) {
    if (!revisions.length && !i) {
      const plan = add('plan', null, null, null, null, { t: 'plan', revision: null, latest: true }, !o.planned)
      link('dependency', goal, plan)
      planAnchor = anchor = [plan]
    }
    for (const revision of proposals.get(i) ?? []) anchor = propose(revision, anchor)
  }

  // Check positions survive new completion cycles. Older runs can still
  // identify added phases and the most recent check via the saved log.
  const cycle = o.completionCycle ?? 0
  const history = o.checkHistory ?? []
  const checks: { cycle: number; n: number; after: number; result?: Orchestration['lastCheck']; summarized?: true }[] = history.filter(h => h.cycle < cycle)
  const events = o.events.filter(e => e.kind === 'checked').slice(-o.checks)
  const added = o.phases.flatMap((p, i) => p.added ? [i] : [])
  for (let n = 1; n <= Math.min(o.checks, MAX_CHECKS); n++) {
    const saved = history.find(h => h.cycle === cycle && h.n === n)
    if (saved) {
      checks.push(saved)
      continue
    }
    const text = events.length === o.checks ? events[n - 1]?.text : undefined
    const count = Number(/^(\d+) phases? added/.exec(text ?? '')?.[1] ?? 0)
    const result = n === o.checks && o.lastCheck || (count || !cycle && added.length && n < o.checks ? 'added' :
      text === 'not complete, no phase added' ? 'stuck' : undefined)
    const after = result === 'added' ? added[0] ?? o.phases.length : o.phases.length
    if (result === 'added') added.splice(0, count || 1)
    checks.push({ cycle, n, after, result })
  }
  const checkNode = (n: number, projected: boolean, generation = cycle, result?: Orchestration['lastCheck']) =>
    add('completion', null, cycleKey(generation), attemptKey(null, null, n), null, { t: 'completion', n, cycle: generation, result }, projected)
  for (let i = 0; i <= o.phases.length; i++) {
    for (const h of checks) {
      if (Math.min(h.after, o.phases.length) !== i) continue
      const id = checkNode(h.n, false, h.cycle, h.result)
      links('dependency', anchor, [id])
      anchor = [id]
      if (h.cycle < cycle && h.summarized) {
        const summary = add('summary', null, cycleKey(h.cycle), null, null, { t: 'summary', historical: true })
        link('dependency', id, summary)
        anchor = [summary]
        if (o.attempts?.some(a => a.operation === 'publish' && !a.phase && (a.cycle ?? 0) === h.cycle)) {
          const push = add('publication', null, cycleKey(h.cycle), null, null, { t: 'runPublication', historical: true })
          link('dependency', summary, push)
          anchor = [push]
        }
      }
    }
    const prior = anchor
    proposalsAt(i)
    const p = o.phases[i]
    if (!p) break
    starts.push(anchor)
    gated.push(anchor !== prior)
    const exits = projectPhase(p, i, anchor)
    exitsByPhase.set(p.id, exits)
    if (exits.length) anchor = exits
  }

  // After the phases: the next check (when one can still come), the summary, run publication and the outcome.
  const finished = o.status === 'done'
  const confirmed = o.lastCheck === 'complete' && o.checks > 0 && !checkSuperseded(o)
  if (o.planned && active && !confirmed && o.checks < MAX_CHECKS && !finished && o.outcome?.kind !== 'incomplete') {
    const id = checkNode(o.checks + 1, true)
    links('dependency', anchor, [id])
    anchor = [id]
  }
  if (o.summary?.trim() || (active && o.planned && o.outcome?.kind !== 'incomplete')) {
    const id = add('summary', null, cycleKey(cycle), null, null, { t: 'summary' }, !o.summary?.trim())
    links('dependency', anchor, [id])
    anchor = [id]
  }
  if (!managed(o) && o.tracker?.push && o.settings.commit) {
    const id = add('publication', null, cycleKey(cycle), null, null, { t: 'runPublication' }, !finished && !o.tracker.pushPending)
    links('dependency', anchor, [id])
    anchor = [id]
  }
  const outcome = add('outcome', null, null, null, null, { t: 'outcome' }, active && o.outcome === undefined)
  links('dependency', anchor, [outcome])

  // The person's messages to the team, by the turn that took them.
  const messages = (o.messages ?? []).filter(m => !m.recipient && !m.sender)
  const byTurn = new Map<string, { ids: string[]; answered: number | null; at: number }>()
  for (const m of messages) {
    const key = m.answered === undefined ? 'waiting' : String(m.answered)
    const group = byTurn.get(key) ?? { ids: [], answered: m.answered ?? null, at: m.answered ?? m.at }
    group.ids.push(m.id)
    byTurn.set(key, group)
  }
  for (const group of byTurn.values()) {
    const id = add('steer', null, group.ids[0]!, null, null, { t: 'steer', ids: group.ids, answered: group.answered },
      group.answered === null)
    // Hang it under the phase under way at the time, or under the plan.
    const started = o.phases.findLastIndex(p => p.startedAt !== undefined && p.startedAt <= group.at)
    const from = started >= 0 ? firstOf(started) : planAnchor
    links('history', from, [id])
  }

  // Run-wide decisions (publication intents) wait beside the outcome.
  for (const d of o.decisions ?? []) {
    if (d.kind === 'plan' || d.phase) continue
    const id = add('decision', null, d.id, null, titleText(d.question), { t: 'decision', d })
    link('dependency', id, outcome)
  }

  // Repairs of unreadable replies and failed attempts retried later: one node per saved attempt.
  attachAttempts()
  // A node with a saved attempt has started: it is no longer only where the run is headed.
  for (const id of w.rows.values()) w.projected.delete(id)
  for (const e of raw) w.edges.push(graphEdge(e.kind, e.from, e.to))
  return w

  /** Whether the driver may run this phase beside the one before it: `parallelWork`'s lasting gates, or it already did. */
  function overlaps(i: number) {
    const p = o.phases[i]!, prev = o.phases[i - 1]
    if (!p.independent || !prev || prev.skipped || !canOverlapPhases(o)) return false
    const a = prev.tasks?.filter(t => !t.fix) ?? [], b = p.tasks?.filter(t => !t.fix) ?? []
    if (b.some(t => t.startedAt !== undefined && (prev.endedAt === undefined || t.startedAt < prev.endedAt))) return true
    if (prev.signOff || !a.length || !b.length || [...a, ...b].some(t => !t.key || !t.writes?.length || t.isolated === false)) return false
    return !a.some(x => b.some(y => conflicts(x, y) || !!x.resources?.some(r => y.resources?.includes(r))))
  }

  function firstOf(i: number) {
    const p = o.phases[i]!
    return w.nodes.filter(n => n.phaseId === p.id && n.kind !== 'phase').slice(0, 1).map(n => n.id)
  }

  function projectPhase(p: Phase, i: number, before: string[]): string[] {
    const done = p.status === 'done'
    const live = active && !done && !p.skipped
    const group = add('phase', p.id, null, null, titleText(p.title), { t: 'phase', p, i })
    if (p.skipped) {
      links('history', before, [group])
      return [group]
    }
    const tasks = p.tasks?.filter(t => !t.fix) ?? []
    // The driver overlaps a phase only with the one right before it (`parallelWork`), so it still follows the phase
    // before that one; without the overlap it follows its predecessor.
    const earlier = i > 0 && !gated[i] && overlaps(i) ? starts[i - 1]! : null
    const independent = !!earlier
    const start = earlier ?? before
    let entry = start
    // Proposals made while this phase was under way, in order of revision.
    const pending = [...cuts.get(i) ?? []]
    let gate: string[] | null = null
    let head: { revision: number; node: string } | undefined
    const proposeAt = (stage: Cut['stage'], from: string[], r?: number) => {
      while (pending[0] && (pending[0].stage === stage && (r === undefined || pending[0].round === r) || stage === 'close')) {
        const revision = pending.shift()!.revision
        // A revision between executed and remaining work belongs inside this frame.
        // Its logical plan and decision IDs remain run-wide.
        from = propose(revision, from, p.id)
        if (!head && proposed) head = { revision, node: proposed }
        gate = from
      }
      return from
    }

    // The lead's assignment turn: only where tasks come from one (not a validated plan), or one is still due.
    const assigned = tasks.some(t => !t.key) || o.attempts?.some(a => a.phase === p.id && a.kind === 'assign')
    const known = job && 'phase' in job && job.phase === i && (job.kind === 'assign' || job.kind === 'work' || job.kind === 'build')
    const assignDue = live && (known ? job.kind === 'assign' : (p.tasks === undefined || i === firstUnfinished) && assignmentDue(o, p))
    if (!produces.has(p.id) && (assigned || assignDue)) {
      const id = add('assign', p.id, null, null, null, { t: 'assign', p, i }, assignDue)
      links('dependency', start, [id])
      entry = [id]
    }

    // Worker tasks and their dependencies. Failed tries before a handoff are their own nodes.
    const taskIds = new Map<string, string>()
    // Integration belongs to the individual result. Only the integrated
    // output can release a dependent assignment, including delegated fixes.
    const outputs = new Map<string, string>()
    function output(task: PhaseTask, source: string) {
      const isolated = task.isolated ?? (task.key && task.status === 'pending' && o.settings.workspace === 'isolated')
      if (!isolated && !task.workspace && !task.integration && !o.attempts?.some(a =>
        a.kind === 'integration' && a.phase === p.id && a.task === task.id)) return source
      const id = add('integration', p.id, task.id, null, titleText(task.title),
        { t: 'integration', p, i, task, source }, !task.integration)
      link('dependency', source, id)
      if (independent) links('dependency', before, [id])
      return id
    }
    for (const task of tasks) {
      const id = add('task', p.id, task.id, null, titleText(task.title), { t: 'task', p, i, task })
      taskIds.set(task.id, id)
      outputs.set(task.id, output(task, id))
      taskNodes.set(task.id, id)
      if (task.handoff && !o.attempts?.some(a => a.kind === 'work' && a.task === task.id)) {
        const retry = add('task', p.id, task.id, attemptKey(null, null, 1), titleText(task.title),
          { t: 'task', p, i, task, retry: 'handoff' })
        link('history', retry, id)
      }
    }
    // Each proposal made at the build splits the work at its own revision: the tasks its snapshot had seen started come
    // before it, the next ones wait for its approval, and so on; only what no snapshot saw started waits for the last.
    const atBuild: Cut[] = []
    while (pending[0]?.stage === 'build') atBuild.push(pending.shift()!)
    const startedIn = (snapshot: Phase, t: PhaseTask) =>
      !!snapshot.tasks?.some(x => x.id === t.id && (x.status !== 'pending' || x.startedAt !== undefined))
    const segmentOf = (t: PhaseTask) => {
      const k = atBuild.findIndex(c => startedIn(c.snapshot, t))
      return k < 0 ? atBuild.length : k
    }
    const segments = atBuild.map((_, k) => tasks.filter(t => segmentOf(t) === k))
    segments.push(tasks.filter(t => segmentOf(t) === atBuild.length))
    const ordered = (list: PhaseTask[], from: string[]) => {
      for (const task of list) {
        const id = taskIds.get(task.id)!
        const parents = (task.dependsOn ?? []).map(x => outputs.get(x)).filter((x): x is string => !!x)
        if (parents.length) links('dependency', parents, [id])
        if (!parents.length || from !== entry) links('dependency', from, [id])
      }
    }
    ordered(segments[0]!, entry)
    const parents = new Set(tasks.flatMap(t => t.dependsOn ?? []))
    const leaves = tasks.filter(t => !parents.has(t.id))
    for (const [k, cut] of atBuild.entries()) {
      const segment = segments[k]!
      const used = new Set(segment.flatMap(t => t.dependsOn ?? []))
      const heads = segment.filter(t => !used.has(t.id)).map(t => outputs.get(t.id)!)
      const from = heads.length ? heads : gate ?? entry
      gate = propose(cut.revision, from, p.id)
      ordered(segments[k + 1]!, gate)
      if (k > 0 || !proposed) continue
      head = { revision: cut.revision, node: proposed }
      // A build that already ran before the proposal is history there; the build after the approval is a new try.
      const asked = o.decisions?.find(d => d.kind === 'plan' && d.revision === cut.revision)?.at
      if (asked !== undefined) splits.set(graphNodeId('build', p.id, null, null), { at: asked, from, to: proposed })
    }

    if (p.earlyReview) {
      const id = add('earlyReview', p.id, null, null, null, { t: 'earlyReview', p, i })
      // Its inputs are the reports finished when the advisory turn was dispatched; workers still running are not.
      const at = o.attempts?.find(a => a.kind === 'earlyReview' && a.phase === p.id)?.startedAt ?? p.earlyReview.at
      const inputs = tasks.filter(t => t.status === 'done' && !!t.report && t.endedAt !== undefined && t.endedAt <= at)
      if (inputs.length) links('dependency', inputs.map(t => taskIds.get(t.id)!), [id])
      else links('history', entry, [id])
    }

    // Builds: the first one and a rebuild after each rewritten round (or one asked for and not done yet).
    const rewritten = p.rounds.flatMap((r, k) => r.rewritten ? [k] : [])
    const pendingRebuild = !!p.revisionRequested && p.rounds.length > 0 && !p.rounds.at(-1)!.rewritten
    const builds: (number | null)[] = [null, ...rewritten]
    if (pendingRebuild) builds.push(p.rounds.length - 1)
    const buildIds = builds.map((after, k) => add('build', p.id, null, after === null ? null : attemptKey(null, after, k + 1),
      null, { t: 'build', p, i, after, last: k === builds.length - 1 },
      after === null ? p.summary === undefined && !done : pendingRebuild && k === builds.length - 1))
    const first = buildIds[0]!
    // Work done before a proposal reaches the build through that proposal's approval.
    links('dependency', leaves.filter(t => !gate || segments.at(-1)!.includes(t)).map(t => outputs.get(t.id)!), [first])
    if (gate) links('dependency', gate, [first])
    else if (!tasks.length) links('dependency', entry, [first])
    if (p.earlyReview) link('history', graphNodeId('earlyReview', p.id, null, null), first)
    if (independent) links('dependency', before, [first])

    // A rewritten round led to a new build, not a second independent root.
    for (const [k, after] of builds.entries()) {
      if (after === null) continue
      link('history', buildIds[k - 1], buildIds[k])
    }

    // Feedback batches the lead handed to workers after a build.
    const feedback = p.tasks?.filter(t => t.fix?.batch) ?? []
    for (const task of feedback) {
      const id = add('fix', p.id, task.id, null, titleText(task.title), { t: 'fixTask', p, i, task, round: null })
      taskNodes.set(task.id, id)
      const last = buildIds.at(-1)!
      const prior = buildIds.at(-2)
      if (prior) link('history', prior, id)
      else links('history', entry, [id])
      outputs.set(task.id, output(task, id))
      link('dependency', outputs.get(task.id), last)
    }
    for (const task of feedback) for (const parent of task.dependsOn ?? []) {
      link('dependency', outputs.get(parent), taskNodes.get(task.id))
    }

    const d = p.delivery
    const policy = managed(o) ? o.policy : undefined
    const checks = o.attempts?.filter(a => a.phase === p.id && a.kind === 'verification') ?? []
    const managedCommit = !!(policy && (o.settings.commit || policy.ci || policy.pullRequests || automaticPush(o)))
    const needsCommit = managedCommit || checks.some(a => a.before === 'review' || a.before === 'close')
    // An implementation commit is verified before reviewers receive it.
    // The later acceptance gate uses criterion evidence, never this receipt.
    function commitGate(r: number, inputs: string[], close = false) {
      if (!needsCommit) return inputs
      const key = attemptKey(null, r, null)
      const kind = close ? 'close' : 'review'
      const recorded = checks.some(a => (!a.before || a.before === kind) && (a.round ?? 0) === r)
      const commit = add('commit', p.id, kind, key, null, { t: 'commit', p, i, round: r }, !recorded && !d?.head)
      const verification = add('verification', p.id, kind, key, null, { t: 'commitCheck', p, i, round: r }, !recorded && !done)
      links('dependency', inputs, [commit])
      link('dependency', commit, verification)
      return [verification]
    }

    // Review rounds: parallel reviewers, findings, the lead's fix (and its worker batch), rechecks.
    const roundIds: string[][] = []
    const fixIds = new Map<number, string>()
    const reviewKind = (r: number): GraphNodeKind => r === 0 || p.rounds[r - 1]?.rewritten ? 'review' : 'recheck'
    const predecessorOf = (r: number): string[] => {
      if (r === 0) return [first]
      const k = builds.indexOf(r - 1)
      if (k > 0) return [buildIds[k]!]
      const fix = fixIds.get(r - 1)
      return fix ? [fix] : roundIds[r - 1] ?? [first]
    }
    const reviewNode = (r: number, persona: string, projected: boolean) =>
      add(reviewKind(r), p.id, persona, attemptKey(null, r, null), null, { t: 'review', p, i, round: r, persona }, projected)

    p.rounds.forEach((round, r) => {
      const ids: string[] = []
      for (const v of round.reviews) {
        const id = reviewNode(r, v.persona, false)
        ids.push(id)
        for (const f of v.findings) {
          const fid = add('finding', p.id, f.id, null, titleText(f.title), { t: 'finding', p, i, f, persona: v.persona, round: r })
          link('history', id, fid)
        }
      }
      // Reviews still owed in the round under way.
      if (live && r === p.rounds.length - 1 && !round.rewritten) {
        for (const persona of dueReviewers(o, p, r)) {
          if (!round.reviews.some(v => v.persona === persona)) ids.push(reviewNode(r, persona, true))
        }
      }
      links('dependency', proposeAt('round', commitGate(r, predecessorOf(r)), r), ids)
      const rebuild = builds.indexOf(r)
      if (rebuild > 0) links('history', ids, [buildIds[rebuild]!])
      roundIds.push(ids)
      // The lead's fix for this round, when one happened or is still due.
      const more = r + 1 < maxRounds
      const due = live && r === p.rounds.length - 1 && !round.rewritten && more && round.fixed === undefined &&
        roundNeedsFix(p, r, o)
      if (round.fixed !== undefined || round.delegated || due) {
        const fix = add('fix', p.id, null, attemptKey(null, r, null), null, { t: 'fix', p, i, round: r },
          round.fixed === undefined && !round.delegated)
        fixIds.set(r, fix)
        if (rebuild > 0) link('history', fix, buildIds[rebuild])
        for (const f of addressedBy(p, r)) link('dependency', graphNodeId('finding', p.id, f.id, null), fix)
        links('dependency', ids, [fix])
        const batch = p.tasks?.filter(t => t.fix && !t.fix.batch && t.fix.round === r) ?? []
        const batchIds = new Map(batch.map(t => [t.id, add('fix', p.id, t.id, attemptKey(null, r, null), titleText(t.title),
          { t: 'fixTask', p, i, task: t, round: r })]))
        for (const [task, id] of batchIds) taskNodes.set(task, id)
        for (const t of batch) outputs.set(t.id, output(t, batchIds.get(t.id)!))
        for (const t of batch) {
          const id = batchIds.get(t.id)!
          for (const f of t.fix!.findings) link('dependency', graphNodeId('finding', p.id, f, null), id)
          const parents = (t.dependsOn ?? []).map(x => outputs.get(x)).filter((x): x is string => !!x)
          links('dependency', parents, [id])
          if (!parents.length && !t.fix!.findings.length) links('history', ids, [id])
          link('dependency', outputs.get(t.id), fix)
        }
      }
    })
    // Rounds to come in a phase under way: the first reviews, rechecks after a fix, a fresh round after a rebuild.
    if (live && reviewing) {
      const r = p.rounds.length
      const last = p.rounds[r - 1]
      if (r === 0) {
        const ids = reviewers.map(persona => reviewNode(0, persona, true))
        links('dependency', proposeAt('round', commitGate(0, [buildIds.at(-1)!]), 0), ids)
        roundIds.push(ids)
      } else if (r < maxRounds && (last!.rewritten ? builds.indexOf(r - 1) > 0 && !pendingRebuild :
        fixIds.has(r - 1))) {
        const due = last!.rewritten ? reviewers : recheckers(p, r - 1)
        const ids = due.map(persona => reviewNode(r, persona, true))
        links('dependency', proposeAt('round', commitGate(r, predecessorOf(r)), r), ids)
        if (ids.length) roundIds.push(ids)
      }
    }
    // Findings a later review confirmed fixed point at that recheck.
    for (const round of p.rounds) for (const v of round.reviews) for (const f of v.findings) {
      if (f.recheck && p.rounds[f.recheck.round]?.reviews.some(x => x.persona === v.persona)) {
        link('history', graphNodeId('finding', p.id, f.id, null), graphNodeId(reviewKind(f.recheck.round), p.id, v.persona,
          attemptKey(null, f.recheck.round, null).id))
      }
    }
    let exits = roundIds.at(-1)?.length ? roundIds.at(-1)! : [buildIds.at(-1)!]
    if (pendingRebuild) exits = [buildIds.at(-1)!]

    if (!roundIds.length || checks.some(a => a.before === 'close')) {
      const round = checks.findLast(a => a.before === 'close')?.round ?? 0
      exits = commitGate(round, exits, true)
    }
    // A resumed checkout may require verification before re-entering a
    // build or fix. Keep those observations separate from review receipts.
    for (const a of checks) {
      if (a.before !== 'build' && a.before !== 'fix') continue
      const target = a.before === 'build' ? buildIds.at(-1) : fixIds.get(a.round ?? 0)
      const id = add('verification', p.id, a.before, savedAttempt(a), null, { t: 'retry', row: a })
      w.rows.set(a.id, id)
      links('history', entry, [id])
      link('dependency', id, target)
    }

    // A proposal this phase has not reached a matching step for still precedes its closure.
    exits = proposeAt('close', exits)

    // Closure: acceptance criteria, evidence, sign-off and the closure decision.
    const closing = !!(p.criteria?.length || p.evidence?.length || p.signOff || o.settings.signOff || o.settings.requireTests ||
      p.closure || p.delivery?.validation || o.policy?.validation || !needsCommit && checks.length)
    if (closing) {
      const id = add('verification', p.id, null, null, null, { t: 'verification', p, i }, live && !p.closure &&
        !p.evidence?.length && !p.criteria?.some(c => c.result !== 'pending'))
      links('dependency', exits, [id])
      exits = [id]
    }

    // Phase decisions: questions to tasks, failed prerequisites, closure.
    for (const d of o.decisions ?? []) {
      if (d.phase !== p.id || d.kind === 'plan') continue
      const id = add('decision', p.id, d.id, null, titleText(d.question), { t: 'decision', d })
      const target = d.task ? taskNodes.get(d.task) : undefined
      if (target) continue // connected to the correct attempts after splitting retries
      else if (d.kind === 'closure' || d.kind === 'publication') link('dependency', id, exits[0])
      else link('dependency', id, first)
    }

    // Delivery: the commit, its CI and the publication, when the run records them.
    if (d || live && policy) {
      if (!needsCommit && (o.settings.commit || policy?.ci || policy?.pullRequests || automaticPush(o) || d?.head && d.head !== d.start)) {
        const commit = add('commit', p.id, null, null, null, { t: 'commit', p, i }, !d?.head || d.head === d.start)
        links('dependency', exits, [commit])
        exits = [commit]
      }
      const ciRecorded = o.attempts?.some(a => a.kind === 'ci' && a.phase === p.id)
      // Push and PR creation precede CI. The delivery gate after CI stands
      // for confirmation of the published revision and any required merge.
      if (policy?.ci || d?.ciPassedHead || ciRecorded) {
        for (const a of o.attempts ?? []) {
          if (a.phase !== p.id || (a.operation !== 'publish' && a.operation !== 'open')) continue
          const submitted = add('publication', p.id, null, savedAttempt(a), null, { t: 'retry', row: a })
          links('history', exits, [submitted])
          w.rows.set(a.id, submitted)
          exits = [submitted]
        }
        const ci = add('ci', p.id, null, null, null, { t: 'ci', p, i }, !d?.ciPassedHead && !ciRecorded)
        links('dependency', exits, [ci])
        exits = [ci]
      }
      if (policy?.pullRequests || automaticPush(o) || d?.pushed || d?.pull) {
        const publication = add('publication', p.id, null, null, null, { t: 'publication', p, i }, !d?.pushed && !d?.pull)
        links('dependency', exits, [publication])
        exits = [publication]
      }
    }
    if (!d && !policy && (o.tracker?.push && o.settings.commit || o.attempts?.some(a => a.phase === p.id && a.operation === 'publish'))) {
      const push = add('publication', p.id, null, null, null, { t: 'publication', p, i }, !done)
      links('dependency', exits, [push])
      exits = [push]
    }
    return exits
  }

  function addressedBy(p: Phase, r: number): Finding[] {
    return findingsAddressed(o, p, r)
  }

  function recheckers(p: Phase, r: number) {
    try { return p.rounds[r] ? dueReviewers(o, p, r + 1) : [] } catch { return [] }
  }

  /** Saved attempts: repairs are their own nodes; a failed try followed by another is a retry node of its own. */
  function attachAttempts() {
    const rows = o.attempts ?? []
    const target = (a: RunAttempt): string | undefined => nodeOfAttempt(o, w.facts, a, rows)
    const byNode = new Map<string, RunAttempt[]>()
    const issues = new Map<string, string>()
    for (const a of rows) {
      if (a.kind === 'repair' || w.rows.has(a.id)) continue
      if (a.operation && ['create', 'edit', 'comment', 'close'].includes(a.operation)) {
        // An issue upload is not evidence that the final push succeeded.
        const id = add('publication', a.phase ?? null, null, savedAttempt(a), null, { t: 'retry', row: a })
        w.rows.set(a.id, id)
        const closing = a.operation === 'close' || a.operation === 'comment'
        const key = JSON.stringify([a.phase, closing])
        const previous = issues.get(key)
        if (previous) link('history', previous, id)
        else links('history', closing ? (a.phase ? exitsByPhase.get(a.phase) : anchor) ?? planAnchor : planAnchor, [id])
        issues.set(key, id)
        if (a.phase && a.operation === 'edit' && a.status === 'failed' && o.phases.some(p => p.id === a.phase && p.issueStale)) {
          const assign = graphNodeId('assign', a.phase, null, null)
          if (w.facts.has(assign) && !produces.has(a.phase)) link('dependency', id, assign)
          else for (const n of w.nodes) if (n.phaseId === a.phase && (n.kind === 'task' || n.kind === 'build')) link('dependency', id, n.id)
        }
        if (closing) link('history', id, outcome)
        continue
      }
      if (a.kind === 'decision' && agentTurn(a)) {
        // An optional adviser is a separate agent, never the person's answer.
        const id = add('decision', a.phase ?? null, a.dispatch ?? null, savedAttempt(a), null, { t: 'retry', row: a })
        w.rows.set(a.id, id)
        continue
      }
      if (a.kind === 'idle') {
        const id = (a.task && taskNodes.get(a.task)) || graphNodeId('phase', a.phase ?? null, null, null)
        if (w.facts.has(id)) w.rows.set(a.id, id)
        continue
      }
      const id = target(a)
      if (!id) {
        // A plan edit can retire a step. Keep the actual attempt, without borrowing
        // another step's report or assuming an issue write was the final push.
        const kind = a.kind === 'check' ? 'completion' : a.kind === 'work' ? 'task' : a.kind === 'wrap' ? 'summary' : a.kind
        const orphan = add(kind, a.phase ?? null, a.task ?? a.persona ?? null, savedAttempt(a), null, { t: 'retry', row: a })
        w.rows.set(a.id, orphan)
        link('history', goal, orphan)
        continue
      }
      const list = byNode.get(id) ?? []
      list.push(a)
      byNode.set(id, list)
    }
    for (const [id, all] of byNode) {
      const node = w.nodes.find(n => n.id === id)!
      const fact = w.facts.get(id)!
      let chain: string | undefined
      const split = splits.get(id)
      const before = split ? all.filter(a => a.status !== 'running' && a.endedAt !== undefined && a.endedAt <= split.at) : []
      for (const [k, a] of before.entries()) {
        const retry = add(node.kind, node.phaseId, entityOf(node.id), savedAttempt(a, k + 1), node.title, { t: 'retry', row: a, replaced: true })
        if (chain) link('history', chain, retry)
        else links('history', split!.from, [retry])
        chain = retry
        w.rows.set(a.id, retry)
      }
      if (chain) link('history', chain, split!.to)
      chain = undefined
      const list = all.filter(a => !before.includes(a))
      list.forEach((a, k) => {
        const t = fact.t === 'task' || fact.t === 'fixTask' ? fact.task : undefined
        const reserved = t && a.status !== 'running' && (t.status === 'pending' ||
          t.status === 'working' && (t.dispatch !== a.dispatch || !!t.handoff && t.persona !== a.persona))
        const retried = k < list.length - 1 || reserved
        if (!retried || fact.t === 'retry') {
          w.rows.set(a.id, id)
          return
        }
        const retry = add(node.kind, node.phaseId, entityOf(node.id), savedAttempt(a, k + 1),
          node.title, { t: 'retry', row: a, replaced: true })
        if (chain) link('history', chain, retry)
        else {
          for (const e of raw.filter(e => e.to === id)) {
            const parent = w.facts.get(e.from)
            // A lead can delegate a batch before coming back to integrate it.
            if (fact.t === 'fix' && parent?.t === 'integration' && parent.task.fix) link('history', retry, parent.source)
            else if (fact.t === 'fix' && parent?.t === 'fixTask') link('history', retry, e.from)
            else link('history', e.from, retry)
          }
        }
        chain = retry
        w.rows.set(a.id, retry)
      })
      if (chain) link('history', chain, id)
    }
    // A worker asks, the adviser may try, then the answer gates the
    // resumed dispatch. Do this after retry splitting so the question
    // cannot become a prerequisite of its own author.
    for (const d of o.decisions ?? []) {
      if (!d.task || !d.phase) continue
      const target = taskNodes.get(d.task)
      const id = decisionNodeId(d)
      const work = rows.filter(a => a.phase === d.phase && a.task === d.task && a.kind === 'work')
      const asking = work.findLastIndex(a => a.endedAt !== undefined && a.endedAt <= d.at &&
        (d.answeredAt === undefined || a.startedAt < d.answeredAt || a.startedAt === d.at && d.at === d.answeredAt))
      const source = asking >= 0 ? w.rows.get(work[asking]!.id) : undefined
      const next = work[asking + 1]
      const resumed = next ? w.rows.get(next.id) : target
      const advice = rows.find(a => a.kind === 'decision' && agentTurn(a) && a.dispatch === d.id)
      const adviser = advice && w.rows.get(advice.id)
      if (source && source !== target) {
        link('dependency', source, id)
        link('history', source, adviser)
      }
      if (adviser) link('history', adviser, id)
      if (source !== resumed) link('dependency', id, resumed)
    }
    // Resolve repairs only after splitting attempts. Parallel reviewers can start
    // in the same millisecond, so timestamps alone cannot identify the parent.
    for (const [i, a] of rows.entries()) {
      if (a.kind !== 'repair') continue
      const parent = a.dispatch ?? rows.slice(0, i).findLast(x => x.kind !== 'repair' &&
        x.persona === a.persona && x.phase === a.phase && x.round === a.round)?.id
      const from = parent && w.rows.get(parent)
      const id = add('repair', a.phase ?? null, null, savedAttempt(a), null, { t: 'repair', row: a })
      link('history', from || goal, id)
      if (from) for (const e of raw.filter(e => e.from === from && e.to !== id)) link('history', id, e.to)
      w.rows.set(a.id, id)
    }
  }
}

/**
 * Findings a round's fix answered: blocking findings of the reviewers that asked for it, raised in that round or
 * before and not confirmed fixed before it. Findings first raised by a later recheck are never part of it.
 */
export function findingsAddressed(o: Orchestration, p: Phase, r: number): Finding[] {
  const out: Finding[] = []
  for (const v of p.rounds[r]?.reviews ?? []) {
    if (v.verdict === 'incomplete') continue
    for (const round of p.rounds.slice(0, r + 1)) for (const x of round.reviews) {
      if (x.persona !== v.persona) continue
      for (const f of x.findings) {
        const fixedBefore = f.status === 'fixed' && f.recheck !== undefined && f.recheck.round <= r
        if (!fixedBefore && findingBlocks(o, v.persona, f) && !out.includes(f)) out.push(f)
      }
    }
  }
  return out
}

function savedAttempt(a: RunAttempt, tryNumber: number | null = null): GraphAttempt {
  return { id: a.id, revision: a.revision ?? null, round: a.round ?? null, tryNumber }
}

/** The entity part of a node id. */
export function entityOf(id: string): string | null {
  try {
    const parts = JSON.parse(id) as unknown
    return Array.isArray(parts) && (typeof parts[2] === 'string' || parts[2] === null) ? parts[2] : null
  } catch { return null }
}

/** The node an attempt row measures, by its recorded identities; time decides only between a phase's builds or rounds. */
function nodeOfAttempt(o: Orchestration, facts: Map<string, Fact>, a: RunAttempt, rows: readonly RunAttempt[]): string | undefined {
  const p = a.phase ? o.phases.find(x => x.id === a.phase) : undefined
  const has = (id: string) => facts.has(id) ? id : undefined
  const roundAt = (at: number) => {
    if (!p) return null
    let found: number | null = null
    p.rounds.forEach((r, k) => { if (r.reviews.length && Math.min(...r.reviews.map(v => v.at)) <= at) found = k })
    return found
  }
  switch (a.kind) {
    case 'plan': {
      const revision = a.revision ?? o.plan?.revision
      return has(graphNodeId('plan', null, null, revision !== undefined ? attemptKey(revision, null, null).id : null)) ??
        has(graphNodeId('plan', null, null, null))
    }
    case 'steer': {
      if (a.dispatch) return has(graphNodeId('steer', null, a.dispatch, null))
      for (const [id, f] of facts) {
        if (f.t === 'steer' && f.answered !== null && f.answered >= a.startedAt && (a.endedAt === undefined || f.answered <= a.endedAt + 1000)) return id
      }
      for (const [id, f] of facts) if (f.t === 'steer' && f.answered === null && a.status === 'running') return id
      return
    }
    case 'check': {
      if (a.revision) return has(graphNodeId('completion', null, cycleKey(a.cycle), attemptKey(null, null, a.revision).id))
      const checks = rows.filter(x => x.kind === 'check' && (x.cycle ?? 0) === (a.cycle ?? 0))
      let k = 1
      for (const x of checks) {
        if (x === a) break
        if (['finished', 'superseded', 'unverified'].includes(x.status)) k++
      }
      return has(graphNodeId('completion', null, cycleKey(a.cycle), attemptKey(null, null, k).id))
    }
    case 'wrap': return has(graphNodeId('summary', null, cycleKey(a.cycle), null))
    case 'publication': return p ? has(graphNodeId('publication', p.id, null, null)) : has(graphNodeId('publication', null, cycleKey(a.cycle), null))
    case 'decision': {
      const decision = o.decisions?.find(d => d.id === a.dispatch)
      return decision && has(decisionNodeId(decision))
    }
    case 'repair': case 'idle': return
  }
  if (!p) return
  switch (a.kind) {
    case 'assign': return has(graphNodeId('assign', p.id, null, null))
    case 'earlyReview': return has(graphNodeId('earlyReview', p.id, null, null))
    case 'integration': {
      if (a.task) return has(graphNodeId('integration', p.id, a.task, null))
      const candidates = [...facts].filter(([, f]) => f.t === 'integration' && f.p === p)
      return candidates.length === 1 ? candidates[0]![0] : undefined
    }
    case 'verification': {
      const key = attemptKey(null, a.round ?? 0, null).id
      return has(graphNodeId('verification', p.id, a.before ?? 'review', key)) ??
        has(graphNodeId('verification', p.id, 'close', key)) ?? has(graphNodeId('verification', p.id, null, null))
    }
    case 'ci': return has(graphNodeId('ci', p.id, null, null))
    case 'work': {
      if (!a.task) return
      const task = p.tasks?.find(t => t.id === a.task)
      if (task?.fix) return has(graphNodeId('fix', p.id, task.id, task.fix.batch ? null : attemptKey(null, task.fix.round, null).id))
      return has(graphNodeId('task', p.id, a.task, null))
    }
    case 'build': {
      // The latest build that could have started by then: rebuilds follow the reviews of their round.
      let best = graphNodeId('build', p.id, null, null)
      p.rounds.forEach((r, k) => {
        if (!r.rewritten && !(p.revisionRequested && k === p.rounds.length - 1)) return
        const id = [...facts.entries()].find(([, f]) => f.t === 'build' && f.p === p && f.after === k)?.[0]
        const after = r.reviews.length ? Math.max(...r.reviews.map(v => v.at)) : Infinity
        if (id && after <= a.startedAt) best = id
      })
      return has(best)
    }
    case 'review': {
      const round = a.round ?? roundAt(a.startedAt)
      if (round === null || !a.persona) return
      return has(graphNodeId('review', p.id, a.persona, attemptKey(null, round, null).id)) ??
        has(graphNodeId('recheck', p.id, a.persona, attemptKey(null, round, null).id))
    }
    case 'fix': {
      if (a.task) {
        const task = p.tasks?.find(t => t.id === a.task)
        return task?.fix ? has(graphNodeId('fix', p.id, task.id, task.fix.batch ? null : attemptKey(null, task.fix.round, null).id)) : undefined
      }
      const round = a.round ?? roundAt(a.startedAt)
      return round === null ? undefined : has(graphNodeId('fix', p.id, null, attemptKey(null, round, null).id))
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// Structure reuse: the same topology keeps the same graph object, so layout can skip by identity.

function sameStructure(a: RunGraph, { nodes, edges }: Walk, runId: string) {
  if (a.runId !== runId || a.nodes.length !== nodes.length || a.edges.length !== edges.length) return false
  for (let k = 0; k < nodes.length; k++) {
    const x = a.nodes[k]!, y = nodes[k]!
    if (x.id !== y.id || x.phaseId !== y.phaseId || x.title !== y.title || x.label !== y.label || x.proposal !== y.proposal) return false
  }
  for (let k = 0; k < edges.length; k++) if (a.edges[k]!.id !== edges[k]!.id || a.edges[k]!.kind !== edges[k]!.kind) return false
  return true
}

/** The structure only. Pass the previous graph to keep its identity while nothing structural changed. */
export function runGraph(o: Orchestration, previous?: RunGraph | null): RunGraph {
  const w = walk(o)
  if (previous && sameStructure(previous, w, o.id)) return previous
  return { runId: o.id, nodes: w.nodes, edges: w.edges }
}

/** Attempt row id -> node id, for timing computed elsewhere. */
export function attemptNodeIds(o: Orchestration): ReadonlyMap<string, string> {
  return walk(o).rows
}

/**
 * Projects a run into its graph and live state. `previous` (the last projection) keeps the graph object when the
 * structure is unchanged, so clocks, token counts and chats streaming never cause a relayout.
 */
export function projectRun(o: Orchestration, live: RunLiveInput, previous?: RunProjection | null): RunProjection {
  let job: Job | null = null
  if (o.status === 'running' || o.status === 'paused') {
    try { job = nextJob(o) } catch { job = null }
  }
  const w = walk(o, job)
  const graph = previous && sameStructure(previous.graph, w, o.id)
    ? previous.graph : { runId: o.id, nodes: w.nodes, edges: w.edges }
  const now = live.freshness === 'remote-stale' ? live.observedAt : live.freshness === 'unknown' ? null : live.now
  const timings = runTimings(o, now ?? NaN, graph, w.rows)
  const state = liveState(o, w, { ...live, now }, timings, job)
  const estimate = o.phases.length ? criticalPath(graph, state) : null
  return { graph, live: { ...state, criticalPath: live.criticalPath ?? estimate }, timings }
}

// ---------------------------------------------------------------------------------------------------------
// Live state

const NO_MEASUREMENTS: GraphMeasurements = {
  startedAt: null, endedAt: null, wallMs: null, activeMs: null, agentMs: null, turns: null, tokens: null,
  costUsd: null, conflicts: null, duplicateChecksAvoided: null,
}

function measure(rows: RunAttempt[], now: number | null, fallback?: { startedAt?: number; endedAt?: number }): GraphMeasurements | null {
  const started = rows.length ? Math.min(...rows.map(a => a.startedAt)) : fallback?.startedAt
  if (started === undefined || !Number.isFinite(started)) return null
  const open = rows.length ? rows.some(a => a.endedAt === undefined) : fallback?.endedAt === undefined
  const ended = open ? null : rows.length ? Math.max(...rows.map(a => a.endedAt!)) : fallback!.endedAt!
  const interrupted = rows.some(a => a.endedAt === undefined && a.status !== 'running')
  const stop = ended ?? (interrupted ? null : now)
  const wallMs = stop !== null && stop >= started ? stop - started : null
  const tokens = rows.length && rows.every(a => a.tokensIn !== undefined && a.tokensOut !== undefined)
    ? rows.reduce((s, a) => s + a.tokensIn! + a.tokensOut!, 0) : null
  const costUsd = rows.length && rows.every(a => a.costUsd !== undefined) ? rows.reduce((s, a) => s + a.costUsd!, 0) : null
  return { ...NO_MEASUREMENTS, startedAt: started, endedAt: ended, wallMs, turns: rows.filter(agentTurn).length || null, tokens, costUsd }
}

type Halt = 'paused' | 'stopped' | 'interrupted' | 'failed' | null

function liveState(o: Orchestration, w: Walk, input: RunLiveInput, timings: RunTimings, job: Job | null): GraphLiveState {
  const result = runOutcome(o)
  const running = new Set(input.running ?? [])
  const permissions = new Set(input.permissions ?? [])
  const stale = input.freshness === 'remote-stale' || input.freshness === 'unknown'
  const halt: Halt = o.status === 'running' ? null : result === 'stopped' ? 'stopped' : result === 'interrupted' ? 'interrupted' :
    o.status === 'failed' ? 'failed' : o.status === 'paused' ? 'paused' : null
  const lead = leadOf(o)?.id ?? null
  // Work the driver may hand out beside the current phase (`parallelWork`, read only), by the same rules it uses.
  let speculative: Extract<Job, { kind: 'work' }> | undefined
  if (o.status === 'running' && !halt) {
    try { speculative = parallelWork(o) } catch { speculative = undefined }
  }
  const rowsOf = new Map<string, RunAttempt[]>()
  // A repair answers its own unreadable attempt: the last one decides that attempt's result.
  const repairs = new Map<string, RunAttempt>()
  for (const a of o.attempts ?? []) {
    const id = w.rows.get(a.id)
    if (id) rowsOf.set(id, [...rowsOf.get(id) ?? [], a])
    if (a.kind === 'repair' && a.dispatch) repairs.set(a.dispatch, a)
  }
  /** The accepted result of an attempt: its latest repair, when the reply had to be repaired. */
  const settled = (row: RunAttempt) => {
    const seen = new Set<RunAttempt>()
    let r = row
    for (let next = repairs.get(r.id); next && !seen.has(next); next = repairs.get(r.id)) {
      seen.add(r)
      r = next
    }
    return r
  }
  const placed = new Map<string, ReturnType<typeof placements>>()
  const placementsOf = (p: Phase) => {
    let x = placed.get(p.id)
    if (!x) {
      x = placements(o, p, p.tasks ?? [])
      placed.set(p.id, x)
    }
    return x
  }
  const history: GraphLiveState['history'] = o.events.length >= MAX_EVENTS ? 'partial' : timings.history

  type Bind = { kind: RunAttempt['kind']; phase?: number; task?: string; round?: number }
  /**
   * Whether a legacy persona's live turn was dispatched for this job: true or false from the driver's binding,
   * undefined when the driver did not say (then the scheduler's next job stands in).
   */
  function claim(persona: string | null, as: Bind): boolean | undefined {
    if (!persona || o.attempts?.length || !running.has(persona)) return false
    const b = input.dispatched?.get(persona)
    if (!b) return
    return b.kind === as.kind && b.phase === (as.phase === undefined ? undefined : o.phases[as.phase]?.id) &&
      (as.task === undefined || b.task === as.task) && (as.round === undefined || b.round === undefined || b.round === as.round)
  }
  const bound = (persona: string | null, as: Bind) => claim(persona, as) === true
  /** An unfinished job's status: running only when its persona's turn is observed, else ready, or the halt. */
  function inFlight(persona: string | null, started: boolean, busy: GraphStatus = 'running', as?: Bind): GraphStatus {
    if (halt) return halt === 'failed' ? (o.noteCode?.persona && o.noteCode.persona === persona ? 'failed' : 'interrupted') : halt
    if (stale) return 'unknown'
    const claimed = as && claim(persona, as)
    if (claimed !== undefined) return claimed ? busy : 'ready'
    return started && persona && !o.attempts?.length && running.has(persona) ? busy : 'ready'
  }
  const runningRow = (id: string) => rowsOf.get(id)?.some(a => a.endedAt === undefined && a.status === 'running') ?? false
  const isJob = (k: Job['kind']) => job?.kind === k

  const prerequisites = new Map<string, string>()
  for (const e of w.edges) if (w.facts.get(e.from)?.t === 'commitCheck') prerequisites.set(e.to, e.from)
  const outgoing = new Map<string, string[]>()
  for (const e of w.edges) outgoing.set(e.from, [...outgoing.get(e.from) ?? [], e.to])
  const nodes = new Map<string, GraphNodeState>()
  // Phase groups aggregate their children, so they come last. The map keeps the graph's order.
  const order = [...w.nodes.filter(n => n.kind !== 'phase'), ...w.nodes.filter(n => n.kind === 'phase')]
  const states = new Map<string, GraphNodeState>()
  for (const node of order) {
    const fact = w.facts.get(node.id)!
    const projected = w.projected.has(node.id)
    const own = rowsOf.get(node.id) ?? []
    const tried = own.at(-1)
    // The malformed reply stays this step's history (and its repair a node of its own); the logical result is the
    // accepted repair's. A repair that itself ended unverified or failed still decides it.
    const last = tried && settled(tried)
    let s = nodeState(node, fact, projected)
    if (last?.status === 'running' && !halt && o.status === 'running') {
      const kind = tried!.kind
      const status = kind === 'integration' ? 'integrating' :
        kind === 'review' || kind === 'earlyReview' ? 'reviewing' :
        kind === 'verification' || kind === 'ci' ? 'verifying' : 'running'
      s = { status: stale ? 'unknown' : status, persona: tried!.persona ?? last.persona ?? null }
    } else if (last && ['failed', 'interrupted', 'timedOut', 'superseded'].includes(last.status) &&
      !['blocked', 'incomplete', 'accepted-exception'].includes(s.status)) {
      s = attemptState(last, last.persona ?? null)
    } else if (last?.status === 'unverified' && s.status === 'finished') {
      // The step is done in the record, but its latest observed attempt ended with checks stopped or unconfirmed.
      s = { status: 'unverified', reason: { code: 'unverified' }, persona: s.persona ?? last.persona ?? null }
    }
    if (stale && ['ready', 'running', 'reviewing', 'integrating', 'verifying'].includes(s.status)) s.status = 'unknown'
    if (s.persona && permissions.has(s.persona) && ['running', 'reviewing'].includes(s.status)) {
      s = { status: 'waiting', persona: s.persona, reason: { code: 'permission' } }
    }
    const timing = input.timing?.nodes
    const clock = o.status === 'running' || o.waiting ? input.now : null
    const measurements = timing?.has(node.id) ? timing.get(node.id) ?? null : measure(own, clock, fallbackTimes(fact))
    const model = scrubText(own.findLast(a => a.model)?.model ??
      (fact.t === 'task' || fact.t === 'fixTask' ? fact.task.assigned?.model : undefined), 256) || null
    const state = { status: s.status, reason: s.reason ?? null, personaId: s.persona ?? null, model, measurements,
      ...(fact.t === 'retry' && fact.replaced || fact.t === 'task' && fact.retry || resolved(fact) ? { replaced: true as const } : {}),
      ...(tried?.operation ? { operation: tried.operation } : {}) }
    states.set(node.id, state)
    nodes.set(node.id, state)
  }
  nodes.clear()
  for (const node of w.nodes) nodes.set(node.id, states.get(node.id)!)

  return {
    runId: o.id,
    attemptNodes: w.rows,
    plannedEdges: new Set(w.edges.filter(e => w.projected.has(e.from) || w.projected.has(e.to)).map(e => e.id)),
    freshness: input.freshness,
    observedAt: input.observedAt,
    history,
    nodes,
    measurements: input.timing?.run === undefined ? timings : input.timing.run,
    criticalPath: input.criticalPath ?? null,
  }

  /**
   * History that a later try already answered, so it never counts as current blocked work: a repair whose attempt
   * was retried (or repaired again), and an earlier completion check once a later one exists.
   */
  function resolved(f: Fact): boolean {
    if (f.t === 'repair') {
      const parent = f.row.dispatch
      if (parent && repairs.get(parent) !== f.row) return true
      const owner = parent ? w.rows.get(parent) : undefined
      const of = owner ? w.facts.get(owner) : undefined
      return of?.t === 'retry' && !!of.replaced
    }
    if (f.t === 'completion') return f.cycle < (o.completionCycle ?? 0) || f.n < o.checks
    return false
  }

  function fallbackTimes(f: Fact): { startedAt?: number; endedAt?: number } | undefined {
    switch (f.t) {
      case 'approval': return f.decision && f.decision.status !== 'cancelled' ? { startedAt: f.decision.at, endedAt: f.decision.answeredAt } : undefined
      case 'decision': return f.d.status === 'cancelled' ? undefined : { startedAt: f.d.at, endedAt: f.d.answeredAt }
      case 'task': case 'fixTask':
        if (f.t === 'task' && f.retry || f.task.status === 'pending') return
        if (f.task.status === 'working') return f.task.handoff ? undefined : { startedAt: f.task.startedAt }
        return { startedAt: f.task.startedAt, endedAt: f.task.endedAt }
      case 'phase': return { startedAt: f.p.startedAt, endedAt: f.p.status === 'done' ? f.p.endedAt : undefined }
      case 'goal': return o.startedAt === undefined ? undefined : { startedAt: o.startedAt, endedAt: o.startedAt }
    }
  }

  function nodeState(node: GraphNode, f: Fact, projected: boolean): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    const leadJob = (as?: Bind, busy: GraphStatus = 'running') => ({ status: inFlight(lead, true, busy, as), persona: lead })
    const later = () => ({ status: (projected ? 'planned' : 'queued') as GraphStatus, persona: lead })
    switch (f.t) {
      case 'goal': return { status: o.status === 'draft' ? 'planned' : 'unknown' }
      case 'plan': {
        if (!f.latest) return { status: 'superseded', persona: lead }
        if (o.plan?.refresh) return later()
        if (o.planned && !o.plan?.request) return { status: 'finished', persona: lead }
        if (o.status === 'draft') return { status: 'planned', persona: lead }
        return isJob('plan') || runningRow(node.id) || bound(lead, { kind: 'plan' }) ? leadJob({ kind: 'plan' }) : later()
      }
      case 'approval': {
        if (f.decision?.status === 'answered') return { status: f.decision.action === 'approve' ? 'finished' : 'superseded' }
        if (f.decision?.status === 'cancelled' || o.plan?.request && f.revision === o.plan.revision) return { status: 'superseded' }
        if (projected && !f.decision && f.revision !== o.plan?.revision) return { status: 'planned' }
        if (f.revision !== o.plan?.revision) return { status: 'superseded', reason: { code: 'unknown' } }
        if (o.plan?.approved === f.revision) return { status: 'finished' }
        if (!o.planned || o.plan?.refresh) return { status: 'planned' }
        if (halt && halt !== 'paused') return { status: halt === 'failed' ? 'interrupted' : halt }
        return { status: 'waiting', reason: { code: 'approval', nodeId: node.id } }
      }
      case 'steer': {
        if (f.answered !== null) return { status: 'finished', persona: lead }
        return isJob('steer') || runningRow(node.id) || bound(lead, { kind: 'steer' }) ? leadJob({ kind: 'steer' }) : later()
      }
      case 'phase': return phaseState(f.p, f.i)
      case 'assign': {
        const next = job?.kind === 'assign' && job.phase === f.i
        const reason = issueHold(f.p)
        if (reason && projected) return { status: 'blocked', reason, persona: lead }
        if (!next && !projected && f.p.tasks !== undefined) return { status: 'finished', persona: lead }
        const as: Bind = { kind: 'assign', phase: f.i }
        return next || runningRow(node.id) || bound(lead, as) ? leadJob(as) : later()
      }
      case 'task': return taskNodeState(f.p, f.i, f.task, f.retry)
      case 'fixTask': return taskNodeState(f.p, f.i, f.task)
      case 'integration': {
        const t = f.task
        if (t.integration === 'conflict') return { status: 'blocked', reason: { code: 'conflict' }, persona: lead }
        if (t.integration === 'integrated') return { status: 'finished', persona: lead }
        if (t.integration === 'integrating' || t.status === 'done' && t.integration === 'pending') {
          return { status: halt ? inFlight(lead, false) : 'waiting', reason: blockerOf(f.i) ?? { code: 'integration', nodeId: f.source }, persona: lead }
        }
        if (t.status === 'failed') return { status: 'skipped', persona: lead }
        return { status: projected ? 'planned' : 'queued', reason: { code: 'prerequisite', nodeId: f.source }, persona: lead }
      }
      case 'earlyReview': return { status: f.p.earlyReview?.notes !== undefined ? 'finished' :
        f.p.status === 'done' ? 'unknown' : inFlight(lead, true, 'reviewing', { kind: 'earlyReview', phase: f.i }), persona: lead }
      case 'build': {
        const p = f.p
        const built = f.last ? p.summary !== undefined && !p.revisionRequested : true
        if (built && !(f.last && p.delivery?.integrating === 'build')) return { status: f.last ? 'finished' : 'superseded', persona: lead }
        if (p.status === 'done') return { status: 'skipped', persona: lead }
        const next = job?.kind === 'build' && job.phase === f.i
        const as: Bind = { kind: 'build', phase: f.i }
        if (next || runningRow(node.id) || p.delivery?.integrating === 'build' || bound(lead, as)) return leadJob(as)
        // An open task, or else the approval, decision or steering that holds the whole run.
        const wait = firstTaskWait(p) ?? blockerOf(f.i)
        return { status: projected ? 'planned' : 'queued', reason: wait, persona: lead }
      }
      case 'review': {
        const p = f.p
        const review = p.rounds[f.round]?.reviews.find(v => v.persona === f.persona)
        if (review) {
          if (review.verdict === 'incomplete') return { status: 'incomplete', reason: { code: 'unverified' }, persona: f.persona }
          return { status: 'finished', persona: f.persona }
        }
        if (p.status === 'done') return { status: 'skipped', reason: { code: 'limit' }, persona: f.persona }
        const gate = prerequisites.get(node.id)
        const observedGate = gate && rowsOf.get(gate)?.at(-1)
        const cleared = observedGate ? observedGate.status === 'finished' :
          p.delivery?.head && p.delivery.round === p.rounds.filter(r => r.fixed !== undefined).length
        if (gate && !runningRow(node.id) && !cleared)
          return { status: halt ? inFlight(f.persona, false) : 'queued', reason: { code: 'prerequisite', nodeId: gate }, persona: f.persona }
        const next = job?.kind === 'review' && job.phase === f.i && job.round === f.round && job.personas.includes(f.persona)
        const as: Bind = { kind: 'review', phase: f.i, round: f.round }
        if (next || runningRow(node.id) || bound(f.persona, as)) {
          return { status: inFlight(f.persona, runningRow(node.id) || next && running.has(f.persona), 'reviewing', as), persona: f.persona }
        }
        return { status: projected ? 'planned' : 'queued', persona: f.persona }
      }
      case 'finding': {
        const blocking = findingBlocks(o, f.persona, f.f)
        if (f.f.status === 'fixed') return { status: 'finished', persona: f.persona }
        // An exception the person accepted at the phase's current revision covers what is still open: kept, no longer a hold.
        if (blocking && f.p.closure?.exception && f.p.closure.revision === (f.p.revision ?? 0)) return { status: 'accepted-exception', persona: f.persona }
        if (f.f.status === 'deferred') return blocking ? { status: 'incomplete', reason: { code: 'limit' }, persona: f.persona } : { status: 'skipped', persona: f.persona }
        if (!blocking) return { status: 'waiting', persona: f.persona }
        // Waiting on the fix that answers it, or once fixed, on its reviewer's recheck.
        const fix = (outgoing.get(node.id) ?? []).findLast(id => w.facts.get(id)?.t === 'fix')
        const fact = fix ? w.facts.get(fix) : undefined
        let next = fix ?? null
        if (fact?.t === 'fix' && fact.p.rounds[fact.round]?.fixed !== undefined) {
          const later = (k: GraphNodeKind) => graphNodeId(k, f.p.id, f.persona, attemptKey(null, fact.round + 1, null).id)
          next = [later('recheck'), later('review')].find(id => w.facts.has(id)) ?? null
        }
        const more = f.p.rounds.length < clampRounds(o.settings.reviewRounds)
        return { status: 'blocked', reason: next ? { code: 'prerequisite', nodeId: next } : more ? { code: 'unknown' } : { code: 'limit' }, persona: f.persona }
      }
      case 'fix': {
        const r = f.p.rounds[f.round]
        if (r?.fixed !== undefined) return { status: r.rewritten ? 'superseded' : 'finished', persona: lead }
        if (f.p.status === 'done') return { status: 'skipped', persona: lead }
        const batch = f.p.tasks?.filter(t => t.fix && !t.fix.batch && t.fix.round === f.round) ?? []
        const open = batch.find(t => t.status === 'pending' || t.status === 'working')
        if (open) return { status: halt ? inFlight(lead, false) : 'waiting', reason: { code: 'prerequisite', nodeId: graphNodeId('fix', f.p.id, open.id, attemptKey(null, f.round, null).id) }, persona: lead }
        const next = job?.kind === 'fix' && job.phase === f.i && job.round === f.round
        const as: Bind = { kind: 'fix', phase: f.i, round: f.round }
        if (next || runningRow(node.id) || f.p.delivery?.integrating === 'fix' || bound(lead, as)) return leadJob(as)
        return { status: projected ? 'planned' : 'queued', persona: lead }
      }
      case 'commitCheck': {
        const row = rowsOf.get(node.id)?.at(-1)
        if (row) return attemptState(row, null)
        const d = f.p.delivery
        const fixed = f.p.rounds.slice(0, f.round).filter(r => r.fixed !== undefined).length
        if (d?.head && d.head !== d.start && d.round === fixed && f.round >= f.p.rounds.findLastIndex(r => r.rewritten) + 1)
          return { status: 'finished' }
        if (f.p.rounds[f.round]?.reviews.length || f.p.status === 'done') return { status: 'unknown', reason: { code: 'missing-history' } }
        return { status: projected ? 'planned' : 'queued' }
      }
      case 'verification': return verificationState(f.p, f.i, node.id)
      case 'decision': {
        const d = f.d
        if (d.status === 'answered') return { status: d.action === 'accept' ? 'accepted-exception' : 'finished', persona: d.persona ?? null }
        if (d.status === 'cancelled') return { status: 'superseded', persona: d.persona ?? null }
        return { status: 'waiting', reason: { code: 'decision', nodeId: node.id }, persona: d.persona ?? null }
      }
      case 'commit': {
        const d = f.p.delivery
        if (f.round !== undefined) {
          const check = graphNodeId('verification', f.p.id, entityOf(node.id), node.attempt!.id)
          if (rowsOf.has(check)) return { status: 'finished', persona: lead }
          if (f.p.rounds[f.round]?.reviews.length && !d?.head) return { status: 'unknown', reason: { code: 'missing-history' } }
          if (d?.round !== f.p.rounds.slice(0, f.round).filter(r => r.fixed !== undefined).length) return { status: 'planned', persona: lead }
        }
        if (!d) return { status: 'planned', persona: lead }
        if (d.head && d.head !== d.start) return { status: 'finished', persona: lead }
        return { status: f.p.status === 'done' ? 'skipped' : projected ? 'planned' : 'queued', persona: lead }
      }
      case 'ci': {
        const d = f.p.delivery
        if (!d) return { status: 'planned' }
        const rows = rowsOf.get(node.id) ?? []
        if (d.head && d.ciPassedHead === d.head) return { status: 'finished' }
        // The bounded wait's saved progress for this commit (PhaseDelivery.ci). It never authorizes publication.
        const wait = d.ci && d.ci.head === d.head ? d.ci : undefined
        switch (wait?.state) {
          case 'pending': return { status: halt ? inFlight(null, false) : stale ? 'unknown' : 'waiting', reason: { code: 'ci' } }
          // An ended wait is not waiting for CI: the status and the wait's details say what happened.
          case 'failed': return { status: 'failed' }
          case 'timeout': return { status: 'failed', reason: { code: 'timeout' } }
          case 'missing': case 'incomplete': return { status: 'unverified', reason: { code: 'unverified' } }
          case 'changed': return { status: 'superseded', reason: { code: 'changed-input' } }
          case 'cancelled': return { status: 'interrupted' }
        }
        if (d.ciPassedHead && d.ciPassedHead !== d.head) return { status: 'superseded', reason: { code: 'changed-input' } }
        const last = rows.at(-1)
        if (last?.status === 'timedOut') return { status: 'failed', reason: { code: 'timeout' } }
        if (last?.status === 'failed') return { status: 'failed' }
        if (last?.status === 'unverified') return { status: 'unverified', reason: { code: 'unverified' } }
        if (last && last.endedAt === undefined) return { status: halt ? inFlight(null, false) : stale ? 'unknown' : 'waiting', reason: { code: 'ci' } }
        return { status: f.p.status === 'done' ? 'unverified' : projected ? 'planned' : 'queued', reason: f.p.status === 'done' ? { code: 'unverified' } : undefined }
      }
      case 'publication': {
        const d = f.p.delivery
        if (!d) {
          const push = rowsOf.get(node.id)?.at(-1)
          if (push) return attemptState(push, null)
          if (o.tracker?.pushPending && !o.summary && f.p === o.phases.findLast(p => p.status === 'done' && !p.skipped))
            return { status: halt ? inFlight(null, false) : 'waiting' }
          return f.p.status === 'done' ? { status: 'unknown', reason: { code: 'missing-history' } } : { status: 'planned' }
        }
        const policy = managed(o) ? o.policy : undefined
        const published = !!d.head && (!policy?.pullRequests || ownPull(o, f.p) && (!policy.merge || !!d.merged)) &&
          d.pushed === d.head && (!policy?.ci || d.ciPassedHead === d.head)
        if (published && (d.pushed || d.pull)) return { status: 'finished', persona: lead }
        const pending = o.decisions?.find(x => x.status === 'pending' && x.kind === 'publication' && x.phase === f.p.id)
        if (pending) return { status: 'waiting', reason: { code: 'decision', nodeId: graphNodeId('decision', f.p.id, pending.id, null) }, persona: lead }
        // A saved pull request that is not the run's own (another repository, number or branch) is not a delivery.
        if (policy?.pullRequests && d.pull && !ownPull(o, f.p)) return { status: 'unverified', reason: { code: 'unverified' }, persona: lead }
        return { status: f.p.status === 'done' ? 'unverified' : projected ? 'planned' : 'queued', persona: lead }
      }
      case 'repair': return attemptState(f.row, f.row.persona ?? null)
      case 'retry': return attemptState(f.row, f.row.persona ?? null)
      case 'completion': return completionState(f, node.id)
      case 'summary': {
        if (f.historical) return { status: 'finished', persona: lead }
        if (o.summary?.trim()) return { status: 'finished', persona: lead }
        if (isJob('wrap') || runningRow(node.id) || bound(lead, { kind: 'wrap' })) return leadJob({ kind: 'wrap' })
        return { status: projected ? 'planned' : 'queued', persona: lead }
      }
      case 'runPublication': {
        if (f.historical) return { status: rowsOf.get(node.id)?.at(-1)?.status === 'finished' ? 'finished' : 'unknown' }
        if (o.status === 'done' && !o.tracker?.pushPending) return rowsOf.get(node.id)?.at(-1)?.status === 'finished'
          ? { status: 'finished' } : { status: 'unknown', reason: { code: 'missing-history' } }
        if (o.tracker?.pushPending && o.summary !== undefined) return { status: halt ? inFlight(null, false) : 'waiting', reason: o.tracker.problem ? { code: 'permission' } : { code: 'unknown' } }
        return { status: 'planned' }
      }
      case 'outcome': return outcomeState()
    }
  }

  function attemptState(row: RunAttempt, persona: string | null): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    switch (row.status) {
      case 'running': return { status: inFlight(persona, true), persona }
      case 'finished': return { status: 'finished', persona }
      case 'failed': return { status: 'failed', persona }
      case 'interrupted': return { status: 'interrupted', persona }
      case 'superseded': return { status: 'superseded', persona }
      case 'unverified': return { status: 'unverified', reason: { code: 'unverified' }, persona }
      case 'timedOut': return { status: 'failed', reason: { code: 'timeout' }, persona }
    }
  }

  function firstTaskWait(p: Phase): GraphReason | undefined {
    const open = (p.tasks ?? []).find(t => !t.fix && !taskComplete(t) && t.status !== 'failed')
    if (!open) return
    const id = open.status === 'done' ? graphNodeId('integration', p.id, open.id, null) : graphNodeId('task', p.id, open.id, null)
    return w.facts.has(id) ? { code: 'prerequisite', nodeId: id } : undefined
  }

  function taskNodeState(p: Phase, i: number, t: PhaseTask, retry?: RunAttempt | 'handoff'): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    const persona = t.persona || null
    if (retry === 'handoff') return { status: 'failed', persona: t.handoff?.persona ?? null }
    if (t.integration === 'conflict') return { status: 'blocked', reason: { code: 'conflict' }, persona }
    if (t.status === 'done') {
      if (taskComplete(t)) return { status: 'finished', persona }
      return { status: 'waiting', reason: { code: 'integration', nodeId: graphNodeId('integration', p.id, t.id, null) }, persona }
    }
    if (t.status === 'failed') return { status: 'failed', persona }
    if (t.status === 'working') {
      // The turn ended and the driver is still collecting its changes before it saves the report: not running,
      // and never back to ready.
      const turn = !halt && !stale && t.dispatch ? o.attempts?.findLast(a => a.kind === 'work' && a.task === t.id && a.dispatch === t.dispatch) : undefined
      if (turn && turn.status !== 'running' && ['finished', 'unverified'].includes(settled(turn).status)) {
        const integration = graphNodeId('integration', p.id, t.id, null)
        return { status: 'waiting', reason: { code: 'integration', nodeId: w.facts.has(integration) ? integration : null }, persona }
      }
      return { status: inFlight(persona, true, 'running', { kind: 'work', phase: i, task: t.id }), persona }
    }
    // Pending: why it waits, from the same placement the scheduler uses (read only).
    if (p.status === 'done' || p.skipped) return { status: 'skipped', persona }
    const question = o.decisions?.find(d => d.status === 'pending' && d.task === t.id)
    if (question) return { status: 'waiting', reason: { code: 'decision', nodeId: graphNodeId('decision', p.id, question.id, null) }, persona }
    const sync = issueHold(p)
    if (sync) return { status: 'blocked', reason: sync, persona }
    if (job?.kind === 'assign' && job.phase === i) {
      return { status: 'waiting', reason: { code: 'prerequisite', nodeId: graphNodeId('assign', p.id, null, null) }, persona }
    }
    if (job?.kind === 'hold' && o.plan && o.plan.approved !== o.plan.revision) {
      return { status: 'waiting', reason: blockerOf(i), persona }
    }
    if (!t.key && !t.fix) {
      // Legacy and lead-assigned tasks run in order of the list, one per persona.
      const next = job?.kind === 'work' && job.phase === i && job.tasks.includes(t.id)
      return { status: halt && next ? inFlight(persona, false) : next ? 'ready' : 'queued', persona }
    }
    const { reservations, reasons, waits } = placementsOf(p)
    const kind = waits.get(t.id)
    const parentOpen = (t.dependsOn ?? []).map(id => p.tasks?.find(x => x.id === id)).find(x => !x || !taskComplete(x))
    const nodeOf = (x: PhaseTask) => x.fix ? graphNodeId('fix', p.id, x.id, x.fix.batch ? null : attemptKey(null, x.fix.round, null).id) : graphNodeId('task', p.id, x.id, null)
    const holder = (x: PhaseTask | undefined) => {
      if (!x) return null
      const phase = o.phases.find(q => q.tasks?.includes(x)) ?? p
      const id = x.fix ? graphNodeId('fix', phase.id, x.id, x.fix.batch ? null : attemptKey(null, x.fix.round, null).id) : graphNodeId('task', phase.id, x.id, null)
      return w.facts.has(id) ? id : null
    }
    const activeTasks = o.phases.flatMap(q => q.tasks ?? []).filter(x => x !== t && (x.status === 'working' ||
      x.status === 'done' && x.isolated && x.integration !== 'integrated' || reservations.has(x.id) ||
      o.decisions?.some(d => d.task === x.id && d.status === 'pending')))
    if (kind === 'waitDependency') {
      if (parentOpen?.status === 'done' && parentOpen.isolated && parentOpen.integration !== 'integrated')
        return { status: 'waiting', reason: { code: 'integration', nodeId: graphNodeId('integration', p.id, parentOpen.id, null) }, persona }
      if (parentOpen?.status === 'failed') return { status: 'blocked', reason: { code: 'prerequisite', nodeId: holder(parentOpen) }, persona }
      return { status: 'waiting', reason: { code: 'prerequisite', nodeId: parentOpen ? holder(parentOpen) ?? nodeOf(parentOpen) : null }, persona }
    }
    if (kind === 'waitResource') {
      const held = activeTasks.find(x => x.resources?.some(r => t.resources?.includes(r)))
      const label = held?.resources?.find(r => t.resources?.includes(r)) ?? null
      return { status: 'waiting', reason: { code: 'resource', label: label ? scrubText(label, 100) : null, heldByNodeId: holder(held) }, persona }
    }
    if (kind === 'waitFiles') {
      const held = activeTasks.find(x => !(reservations.get(x.id)?.isolated ?? x.isolated) && conflicts(t, x))
      return { status: 'waiting', reason: { code: 'file', label: sharedPath(t, held), heldByNodeId: holder(held) }, persona }
    }
    if (kind === 'waitDecision') return { status: 'waiting', reason: { code: 'decision', nodeId: null }, persona }
    if (reasons.has(t.id)) return { status: 'waiting', reason: { code: 'worker' }, persona }
    if (reservations.has(t.id)) {
      if (halt) return { status: inFlight(persona, false), persona }
      const next = job?.kind === 'work' && job.phase === i && job.tasks.includes(t.id) ||
        speculative?.phase === i && speculative.tasks.includes(t.id)
      return { status: next ? 'ready' : 'queued', reason: next ? undefined : blockerOf(i), persona: reservations.get(t.id)!.persona }
    }
    return { status: 'queued', reason: blockerOf(i), persona }
  }

  function issueHold(p: Phase): GraphReason | undefined {
    if (!o.tracker || !p.issueStale || !p.assignment || p.summary !== undefined ||
        o.settings.planFirst && o.plan?.approved !== o.plan?.revision) return
    const edit = o.attempts?.findLast(a => a.phase === p.id && a.operation === 'edit')
    return { code: 'issueSync', nodeId: edit?.status === 'failed' ? w.rows.get(edit.id) ?? null : null }
  }

  /** Why a phase's ready work is not being handed out: an earlier phase, a decision, steering or the plan. */
  function blockerOf(i: number): GraphReason | undefined {
    if (!job) return
    if (job.kind === 'steer') return { code: 'steering' }
    if (job.kind === 'hold' && job.phase === -1) {
      const pending = o.decisions?.find(d => d.status === 'pending')
      if (pending) return { code: pending.kind === 'plan' ? 'approval' : 'decision', nodeId: decisionNodeId(pending) }
      if (o.plan && o.plan.approved !== o.plan.revision) return { code: 'approval', nodeId: graphNodeId('approval', null, null, attemptKey(o.plan.revision, null, null).id) }
    }
    // The phase under way holds it at the steps its successors depend on, never at an earlier try appended as history.
    const current = o.phases.findIndex(p => p.status !== 'done')
    if (current >= 0 && current < i) {
      const exits = w.exits.get(o.phases[current]!.id) ?? []
      const open = exits.find(x => !['finished', 'skipped', 'superseded', 'accepted-exception'].includes(nodes.get(x)?.status ?? ''))
      return { code: 'prerequisite', nodeId: open ?? exits[0] ?? null }
    }
  }

  function phaseState(p: Phase, i: number): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    if (p.skipped) return { status: 'skipped' }
    // Aggregate the children: running beats waiting beats ready.
    // Findings and decisions describe the work; they are not work the phase waits to run.
    const children = w.nodes.filter(n => n.phaseId === p.id && !['phase', 'finding', 'decision'].includes(n.kind))
    const states = children.map(n => nodes.get(n.id)).filter((x): x is GraphNodeState => !!x)
    const pick = (list: GraphStatus[]) => states.find(s => list.includes(s.status))
    // A closed phase can still be publishing or closing its issue: confirmed work shows until it settles.
    const busy = pick(['running', 'reviewing', 'integrating', 'verifying'])
    if (busy) return { status: busy.status }
    if (p.status === 'done') return closedPhaseState(p)
    const sync = issueHold(p)
    if (sync) return { status: 'blocked', reason: sync }
    if (halt && p.status !== 'pending') return { status: inFlight(null, false) }
    if (pick(['ready'])) return { status: 'ready' }
    const stuck = pick(['blocked'])
    if (stuck) return { status: 'blocked', reason: stuck.reason ?? undefined }
    if (job?.kind === 'hold' && job.phase === i) return { status: 'blocked', reason: holdReason(job.reason) }
    const waiting = pick(['waiting'])
    if (waiting && p.status !== 'pending') return { status: 'waiting', reason: waiting.reason ?? undefined }
    if (p.status === 'pending') return { status: 'queued', reason: blockerOf(i) }
    return { status: stale ? 'unknown' : 'waiting', reason: blockerOf(i) }
  }

  /**
   * A closed phase shows its worst closure child, so a collapsed group never reads finished over a failed check, an
   * incomplete review, a blocking finding or an unverified step: failed, then incomplete, then unverified, then an
   * accepted exception. The reason names the child (`prerequisite` with its node id) that decided it.
   * Earlier tries and repairs are history and never count; only the logical steps do.
   */
  function closedPhaseState(p: Phase): { status: GraphStatus; reason?: GraphReason } {
    const exceptionNow = !!p.closure?.exception && p.closure.revision === (p.revision ?? 0)
    let failed: string | undefined, incomplete: string | undefined, unverified: string | undefined
    for (const n of w.nodes) {
      if (n.phaseId !== p.id || n.kind === 'phase') continue
      const f = w.facts.get(n.id)
      if (!f || f.t === 'retry' || f.t === 'repair' || f.t === 'task' && f.retry) continue
      const s = nodes.get(n.id)?.status
      if (!s) continue
      const closure = ['verification', 'ci', 'publication', 'review', 'recheck', 'finding'].includes(n.kind)
      if (s === 'failed' && closure) failed ??= n.id
      else if (n.kind === 'finding' && (s === 'blocked' || s === 'incomplete')) {
        // An exception accepted at the phase's current revision covers its open findings, as the closure gate does;
        // with blocking findings not held (`holdBlockers: false`) they leave the phase unverified, not incomplete.
        if (!exceptionNow) {
          if (o.settings.holdBlockers === false) unverified ??= n.id
          else incomplete ??= n.id
        }
      } else if (s === 'incomplete' && closure) incomplete ??= n.id
      else if (s === 'unverified') unverified ??= n.id
    }
    const because = (nodeId: string): GraphReason => ({ code: 'prerequisite', nodeId })
    if (failed) return { status: 'failed', reason: because(failed) }
    if (incomplete) return { status: 'incomplete', reason: because(incomplete) }
    if (unverified) return { status: 'unverified', reason: because(unverified) }
    if (exceptionNow) return { status: 'accepted-exception' }
    if (o.format !== 2 && p.summary === undefined) return { status: 'finished', reason: { code: 'missing-history' } }
    return { status: 'finished' }
  }

  function holdReason(text: string): GraphReason {
    if (/integration/i.test(text)) return { code: 'integration', nodeId: null }
    if (/decision/i.test(text)) return { code: 'decision', nodeId: null }
    if (/review rounds|limit/i.test(text)) return { code: 'limit' }
    return { code: 'unknown' }
  }

  function verificationState(p: Phase, i: number, id: string): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    if (p.closure?.revision === (p.revision ?? 0) && p.closure.exception) return { status: 'accepted-exception' }
    const holds = closureHolds(o, p)
    if (p.status === 'done') {
      const tests = p.criteria?.filter(c => c.method === 'test').map(c => criterionState(p, c)) ?? []
      // Include observed commands without a criterion, or whose criterion is gone. Like the gate, use the newest
      // current observation per command, never an old success; an interrupted or unknown run is not a result.
      const tools = p.evidence?.filter(e => e.source === 'tool' && (!e.criterion || !p.criteria?.some(c => c.id === e.criterion))) ?? []
      const current = new Map(tools.filter(e => !outdatedEvidence(p, e)).map(e => [e.command, e]))
      for (const [command, e] of current) {
        const observed = exitedRun(e) && (!e.observation || e.observation.state === 'exited')
        // A row whose criterion is gone is shown, never counted as a pass (as in the inspector).
        tests.push(!command || !observed ? 'unverified' : e.exit !== 0 ? 'failed' : e.criterion ? 'unverified' : 'passed')
      }
      if (tests.includes('failed')) return { status: 'failed' }
      const reportsOnly = !tests.length && (tools.length || p.delivery?.validation || p.evidence?.some(e => e.source === 'agent'))
      return holds.length || reportsOnly || tests.some(state => state !== 'passed')
        ? { status: 'unverified', reason: { code: 'unverified' } } : { status: 'finished' }
    }
    const ready = p.summary !== undefined && !p.revisionRequested
    if (!ready) return { status: w.projected.has(id) ? 'planned' : 'queued' }
    if (holds.length) {
      const decision = o.decisions?.find(d => d.status === 'pending' && d.phase === p.id && d.kind === 'closure')
      if (decision) return { status: 'waiting', reason: { code: 'decision', nodeId: graphNodeId('decision', p.id, decision.id, null) } }
      return { status: halt ? inFlight(null, false) : 'blocked', reason: job?.kind === 'hold' && job.phase === i ? holdReason(job.reason) : { code: 'unverified' } }
    }
    if (runningRow(id)) return { status: inFlight(null, true, 'verifying') }
    return { status: 'queued' }
  }

  function completionState(f: Extract<Fact, { t: 'completion' }>, id: string): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    const k = f.n
    if (f.cycle !== (o.completionCycle ?? 0) || k < o.checks || k === o.checks && !o.lastCheck) {
      if (f.result === 'stuck' || f.result === 'added') return { status: 'incomplete', persona: lead }
      if (f.result === 'superseded' || f.result === 'complete') return { status: 'superseded', reason: { code: 'changed-input' }, persona: lead }
      return { status: 'unverified', reason: { code: 'missing-history' }, persona: lead }
    }
    if (k <= o.checks) {
      if (o.lastCheck === 'complete') return { status: checkSuperseded(o) ? 'superseded' : 'finished', reason: checkSuperseded(o) ? { code: 'changed-input' } : undefined, persona: lead }
      if (o.lastCheck === 'added') return { status: 'incomplete', reason: o.checks >= MAX_CHECKS ? { code: 'limit' } : undefined, persona: lead }
      if (o.lastCheck === 'stuck') return { status: 'incomplete', persona: lead }
      if (o.lastCheck === 'superseded') return { status: 'superseded', reason: { code: 'changed-input' }, persona: lead }
      return { status: 'unverified', reason: { code: 'missing-history' }, persona: lead }
    }
    if (isJob('check') || runningRow(id) || bound(lead, { kind: 'check' })) return { status: inFlight(lead, true, 'running', { kind: 'check' }), persona: lead }
    if (job?.kind === 'hold' && job.phase === -1 && o.phases.every(p => p.status === 'done')) return { status: 'blocked', reason: holdReason(job.reason), persona: lead }
    return { status: w.projected.has(id) ? 'planned' : 'queued', persona: lead }
  }

  function outcomeState(): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    switch (result) {
      case 'complete': return { status: 'finished' }
      case 'exceptions': return { status: 'accepted-exception' }
      case 'unverified': return { status: 'unverified', reason: { code: 'unverified' } }
      case 'incomplete': {
        const why = o.outcome?.reason
        return { status: 'incomplete', reason: why === 'checkLimit' || why === 'phaseLimit' ? { code: 'limit' } : why === 'verification' ? { code: 'unverified' }
          : why === 'noProgress' ? { code: 'no-progress' } : { code: 'unknown' } }
      }
      case 'stopped': return { status: 'stopped' }
      case 'interrupted': return { status: 'interrupted' }
      case 'paused': return { status: 'paused' }
      case 'failed': return { status: 'failed' }
      case 'draft': case 'running': return { status: 'planned' }
    }
  }
}

/** The first path two tasks' scopes share, relative and checked like any scope. */
function sharedPath(a: PhaseTask, b: PhaseTask | undefined): string | null {
  if (!b) return null
  const norm = (x: string) => x.replaceAll('\\', '/').normalize().toLowerCase()
  const meets = (x: string, y: string) => {
    const p = norm(x), q = norm(y)
    return p === q || p.startsWith(q + '/') || q.startsWith(p + '/')
  }
  for (const x of a.writes ?? []) for (const y of [...b.writes ?? [], ...b.reads ?? []]) if (meets(x, y)) return relativePath(x, 160) || null
  for (const x of b.writes ?? []) for (const y of a.reads ?? []) if (meets(x, y)) return relativePath(x, 160) || null
  return null
}

/**
 * Why a pending task waits, as Tasks and Workers name it: the kind (`placements`' waits), the task that holds what it
 * needs (an open prerequisite, the task using the shared resource, the task whose files overlap), and the resource or
 * shared path. Only what the record says: no holder when it cannot tell. Labels are scrubbed like the graph's.
 */
export type TaskWait = {
  readonly key: 'waitDecision' | 'waitDependency' | 'waitResource' | 'waitFiles' | 'waitWorker'
  readonly holder: { readonly phase: string; readonly task: string; readonly title: string } | null
  readonly label: string | null
}
export function taskWait(o: Orchestration, p: Phase, t: PhaseTask): TaskWait | null {
  if (t.status !== 'pending') return null
  const { reservations, reasons, waits } = placements(o, p, p.tasks ?? [])
  const kind = waits.get(t.id)
  if (!kind && !reasons.has(t.id)) return null
  const named = (x: PhaseTask | undefined): TaskWait['holder'] => {
    if (!x) return null
    const phase = o.phases.find(q => q.tasks?.includes(x)) ?? p
    return { phase: phase.id, task: x.id, title: graphTitle(x.title) }
  }
  const active = o.phases.flatMap(q => q.tasks ?? []).filter(x => x !== t && (x.status === 'working' ||
    x.status === 'done' && x.isolated && x.integration !== 'integrated' || reservations.has(x.id) ||
    o.decisions?.some(d => d.task === x.id && d.status === 'pending')))
  if (kind === 'waitDependency') {
    const open = (t.dependsOn ?? []).map(id => p.tasks?.find(x => x.id === id)).find(x => x && !taskComplete(x))
    return { key: kind, holder: named(open), label: null }
  }
  if (kind === 'waitResource') {
    const held = active.find(x => x.resources?.some(r => t.resources?.includes(r)))
    const label = held?.resources?.find(r => t.resources?.includes(r))
    return { key: kind, holder: named(held), label: label ? scrubText(label, 100) || null : null }
  }
  if (kind === 'waitFiles') {
    const held = active.find(x => !(reservations.get(x.id)?.isolated ?? x.isolated) && conflicts(t, x))
    return { key: kind, holder: named(held), label: sharedPath(t, held) }
  }
  if (kind === 'waitDecision') return { key: kind, holder: null, label: null }
  return { key: 'waitWorker', holder: null, label: null }
}
