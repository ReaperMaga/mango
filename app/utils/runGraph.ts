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
  clampRounds, dueReviewers, findingBlocks, leadOf, MAX_CHECKS, MAX_EVENTS, nextJob, reviewersOf,
  roundNeedsFix, titleOf,
} from './orchestration.ts'
import type { Job } from './orchestration.ts'
import { automaticPush, managed } from './executionPolicy.ts'
import { checkSuperseded, runOutcome } from './runFacts.ts'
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

const ABSOLUTE = /(?:\b[A-Za-z]:[\\/]|\\\\|env:\/\/|file:\/\/|~\/|\/(?:home|Users|root|tmp|var|mnt|opt|etc|private|srv|usr|Volumes)\/)[^\s'"`)\]>]*/g

/** Team-visible text only, without credentials, hidden comments, control characters or absolute paths. */
export function scrubText(input: string | undefined | null, limit: number): string {
  if (typeof input !== 'string' || !input) return ''
  const text = cleanExcerpt(input.slice(0, 20000), 20000)
    .replace(/^(?:diff --git |@@ |--- (?:a\/|\/dev\/null)|\+\+\+ b\/)[\s\S]*/m, '[…]')
    .replace(/\b[a-z][\w+.-]*:\/\/[^\s]+/gi, '[…]')
    .replace(ABSOLUTE, '[…]').replace(/(^|[\s"'(=])\/[^\s]+/g, '$1[…]')
    .replace(/\s+/g, ' ').trim()
  return text.length > limit ? text.slice(0, limit - 1).trimEnd() + '…' : text
}

const titleText = (s: string | undefined | null) => scrubText(s, graphDetailLimits.titleChars) || null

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
  | { t: 'integration'; p: Phase; i: number }
  | { t: 'earlyReview'; p: Phase; i: number }
  | { t: 'build'; p: Phase; i: number; after: number | null; last: boolean }
  | { t: 'review'; p: Phase; i: number; round: number; persona: string }
  | { t: 'finding'; p: Phase; i: number; f: Finding; persona: string; round: number }
  | { t: 'fix'; p: Phase; i: number; round: number }
  | { t: 'verification'; p: Phase; i: number }
  | { t: 'decision'; d: Decision }
  | { t: 'commit' | 'ci' | 'publication'; p: Phase; i: number }
  | { t: 'repair'; row: RunAttempt }
  | { t: 'retry'; row: RunAttempt }
  | { t: 'completion'; n: number }
  | { t: 'summary' }
  | { t: 'runPublication' }
  | { t: 'outcome' }

interface Walk {
  nodes: GraphNode[]
  edges: GraphEdge[]
  facts: Map<string, Fact>
  /** Nodes the record does not hold yet: where the run is headed. Edges into them are `planned`. */
  projected: Set<string>
  /** Attempt row id -> the node it measures. */
  rows: Map<string, string>
  /** Checks that added phases (1-based). */
  added: Set<number>
}

/** One tuple for attempts without a saved id, like the fixture's `[revision, round, try]`. */
export function attemptKey(revision: number | null, round: number | null, tryNumber: number | null): GraphAttempt {
  return { id: JSON.stringify([revision, round, tryNumber]), revision, round, tryNumber }
}

function walk(o: Orchestration): Walk {
  const w: Walk = { nodes: [], edges: [], facts: new Map(), projected: new Set(), rows: new Map(), added: new Set() }
  const raw: { kind: 'dependency' | 'history'; from: string; to: string }[] = []
  const edgeIds = new Set<string>()
  const taskNodes = new Map<string, string>()
  const reviewers = reviewersOf(o).map(r => r.id)
  const maxRounds = clampRounds(o.settings.reviewRounds)
  const reviewing = maxRounds > 0 && reviewers.length > 0
  const active = o.status !== 'done' && o.status !== 'failed' && !o.archived

  function add(kind: GraphNodeKind, phaseId: string | null, entity: string | null, attempt: GraphAttempt | null,
    title: string | null, fact: Fact, projected = false): string {
    const id = graphNodeId(kind, phaseId, entity, attempt?.id ?? null)
    if (w.facts.has(id)) return id
    w.nodes.push({ id, kind, phaseId, attempt, title })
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
  const goal = add('goal', null, null, null, titleText(titleOf(o)), { t: 'goal' })
  let anchor = [goal]
  const pendingPlan = o.settings.planFirst && (!o.planned || o.plan?.request)
  const revisionNow = pendingPlan ? (o.plan?.revision ?? 0) + 1 : o.plan?.revision
  const revisions = revisionNow === undefined ? [] :
    [...new Set([...(o.plan?.history.map(h => h.revision) ?? []), ...(o.plan ? [o.plan.revision] : []), revisionNow])].sort((a, b) => a - b)
  if (!revisions.length) {
    const plan = add('plan', null, null, null, null, { t: 'plan', revision: null, latest: true }, !o.planned)
    link('history', goal, plan)
    anchor = [plan]
  } else {
    let previous = goal
    for (const revision of revisions) {
      const latest = revision === revisionNow
      const plan = add('plan', null, null, attemptKey(revision, null, null), null,
        { t: 'plan', revision, latest }, latest && !!pendingPlan)
      link('history', previous, plan)
      previous = plan
      anchor = [plan]
      if (o.settings.planFirst) {
        const decision = o.decisions?.findLast(d => d.kind === 'plan' && d.revision === revision)
        const approval = add('approval', null, null, attemptKey(revision, null, null), null,
          { t: 'approval', revision, decision }, latest && o.plan?.approved !== revision && !decision)
        link('dependency', plan, approval)
        previous = approval
        anchor = [approval]
      }
    }
  }
  const planAnchor = anchor
  const exitsByPhase = new Map<string, string[]>()

  // Which completion check added which phases. The log says how many each check added ("2 phases added"); when it
  // was cut short, the newest contiguous group belongs to the newest check that added work.
  const addedBy = new Map<number, number>()
  const added = o.phases.flatMap((p, i) => p.added ? [i] : [])
  const checked = o.events.filter(e => e.kind === 'checked')
  const counts = checked.length === o.checks ? checked.map(e => Number(/^(\d+) phases? added/.exec(e.text ?? '')?.[1] ?? 0)) : null
  if (counts && counts.reduce((s, c) => s + c, 0) === added.length) {
    let next = 0
    counts.forEach((c, k) => {
      if (c > 0) {
        addedBy.set(added[next]!, k + 1)
        w.added.add(k + 1)
      }
      next += c
    })
  } else {
    const groups = added.filter(i => !o.phases[i - 1]?.added)
    let n = o.lastCheck === 'added' ? o.checks : o.checks - 1
    for (const start of [...groups].reverse()) {
      const k = Math.max(1, Math.min(MAX_CHECKS, n--))
      addedBy.set(start, k)
      w.added.add(k)
    }
  }

  let checksShown = 0
  const checkNode = (k: number, projected: boolean) =>
    add('completion', null, null, attemptKey(null, null, k), null, { t: 'completion', n: k }, projected)
  function checksUpTo(k: number) {
    while (checksShown < Math.min(k, o.checks)) {
      checksShown++
      const id = checkNode(checksShown, false)
      links('dependency', anchor, [id])
      anchor = [id]
    }
  }

  o.phases.forEach((p, i) => {
    const by = addedBy.get(i)
    if (by !== undefined) checksUpTo(by)
    const exits = projectPhase(p, i, anchor)
    exitsByPhase.set(p.id, exits)
    if (exits.length) anchor = exits
  })
  checksUpTo(o.checks)

  // After the phases: the next check (when one can still come), the summary, run publication and the outcome.
  const finished = o.status === 'done'
  const confirmed = o.lastCheck === 'complete' && o.checks > 0 && !checkSuperseded(o)
  if (o.planned && active && !confirmed && o.checks < MAX_CHECKS && !finished && o.outcome?.kind !== 'incomplete') {
    const id = checkNode(o.checks + 1, true)
    links('dependency', anchor, [id])
    anchor = [id]
  }
  if (o.summary?.trim() || (active && o.planned && o.outcome?.kind !== 'incomplete')) {
    const id = add('summary', null, null, null, null, { t: 'summary' }, !o.summary?.trim())
    links('dependency', anchor, [id])
    anchor = [id]
  }
  if (!managed(o) && o.tracker?.push && o.settings.commit) {
    const id = add('publication', null, null, null, null, { t: 'runPublication' }, !finished && !o.tracker.pushPending)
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
  for (const e of raw) w.edges.push(graphEdge(w.projected.has(e.from) || w.projected.has(e.to) ? 'planned' : e.kind, e.from, e.to))
  return w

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
    const independent = !!p.independent && i > 0
    const start = independent ? planAnchor : before
    let entry = start

    // The lead's assignment turn: only where tasks come from one (not a validated plan), or one is still due.
    const assigned = tasks.some(t => !t.key) || o.attempts?.some(a => a.phase === p.id && a.kind === 'assign')
    const assignDue = live && p.tasks === undefined && !o.settings.planFirst && o.personas.some(x => x.role === 'worker')
    if (assigned || assignDue) {
      const id = add('assign', p.id, null, null, null, { t: 'assign', p, i }, assignDue)
      links('dependency', start, [id])
      entry = [id]
    }

    // Worker tasks and their dependencies. Failed tries before a handoff are their own nodes.
    const taskIds = new Map<string, string>()
    for (const task of tasks) {
      const id = add('task', p.id, task.id, null, titleText(task.title), { t: 'task', p, i, task })
      taskIds.set(task.id, id)
      taskNodes.set(task.id, id)
      if (task.handoff && !o.attempts?.some(a => a.kind === 'work' && a.task === task.id)) {
        const retry = add('task', p.id, task.id, attemptKey(null, null, 1), titleText(task.title),
          { t: 'task', p, i, task, retry: 'handoff' })
        link('history', retry, id)
      }
    }
    for (const task of tasks) {
      const id = taskIds.get(task.id)!
      const parents = (task.dependsOn ?? []).map(x => taskIds.get(x)).filter((x): x is string => !!x)
      if (parents.length) links('dependency', parents, [id])
      else links('dependency', entry, [id])
    }
    const parents = new Set(tasks.flatMap(t => t.dependsOn ?? []))
    const leaves = tasks.filter(t => !parents.has(t.id))

    // Isolated work comes back through integration before the lead builds on it.
    let integration: string | undefined
    if (tasks.some(t => t.isolated || t.workspace || t.integration)) {
      integration = add('integration', p.id, null, null, null, { t: 'integration', p, i },
        !tasks.some(t => t.integration))
      links('dependency', tasks.filter(t => t.isolated || t.workspace || t.integration).map(t => taskIds.get(t.id)!), [integration])
    }

    if (p.earlyReview) {
      const id = add('earlyReview', p.id, null, null, null, { t: 'earlyReview', p, i })
      links('history', entry, [id])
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
    if (integration) link('dependency', integration, first)
    links('dependency', leaves.filter(t => !(t.isolated || t.workspace)).map(t => taskIds.get(t.id)!), [first])
    if (!tasks.length) links('dependency', entry, [first])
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
      link('dependency', id, last)
    }
    for (const task of feedback) for (const parent of task.dependsOn ?? []) {
      link('dependency', taskNodes.get(parent), taskNodes.get(task.id))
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
      links('history', predecessorOf(r), ids)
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
        links('history', ids, [fix])
        const batch = p.tasks?.filter(t => t.fix && !t.fix.batch && t.fix.round === r) ?? []
        const batchIds = new Map(batch.map(t => [t.id, add('fix', p.id, t.id, attemptKey(null, r, null), titleText(t.title),
          { t: 'fixTask', p, i, task: t, round: r })]))
        for (const [task, id] of batchIds) taskNodes.set(task, id)
        for (const t of batch) {
          const id = batchIds.get(t.id)!
          for (const f of t.fix!.findings) link('dependency', graphNodeId('finding', p.id, f, null), id)
          const parents = (t.dependsOn ?? []).map(x => batchIds.get(x)).filter((x): x is string => !!x)
          links('dependency', parents, [id])
          if (!parents.length && !t.fix!.findings.length) links('history', ids, [id])
          link('dependency', id, fix)
        }
      }
    })
    // Rounds to come in a phase under way: the first reviews, rechecks after a fix, a fresh round after a rebuild.
    if (live && reviewing) {
      const r = p.rounds.length
      const last = p.rounds[r - 1]
      if (r === 0) {
        const ids = reviewers.map(persona => reviewNode(0, persona, true))
        links('history', [buildIds.at(-1)!], ids)
        roundIds.push(ids)
      } else if (r < maxRounds && (last!.rewritten ? builds.indexOf(r - 1) > 0 && !pendingRebuild :
        fixIds.has(r - 1))) {
        const due = last!.rewritten ? reviewers : recheckers(p, r - 1)
        const ids = due.map(persona => reviewNode(r, persona, true))
        links('history', predecessorOf(r), ids)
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

    // Closure: acceptance criteria, evidence, sign-off and the closure decision.
    const gated = !!(p.criteria?.length || p.evidence?.length || p.signOff || o.settings.signOff || o.settings.requireTests ||
      p.closure || p.delivery?.validation || o.policy?.validation || o.attempts?.some(a => a.phase === p.id && a.kind === 'verification'))
    if (gated) {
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
      if (target) link('dependency', id, target)
      else if (d.kind === 'closure' || d.kind === 'publication') link('dependency', id, exits[0])
      else link('dependency', id, first)
    }

    // Delivery: the commit, its CI and the publication, when the run records them.
    const d = p.delivery
    const policy = managed(o) ? o.policy : undefined
    if (d || live && policy) {
      if (o.settings.commit || policy?.ci || policy?.pullRequests || automaticPush(o) || d?.head && d.head !== d.start) {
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
    return exits
  }

  /** Findings a round's fix answered: open blocking findings of the reviewers that asked for it, not fixed before it. */
  function addressedBy(p: Phase, r: number): Finding[] {
    const out: Finding[] = []
    for (const v of p.rounds[r]!.reviews) {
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
        if (closing) link('history', id, outcome)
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
    for (const [id, list] of byNode) {
      const node = w.nodes.find(n => n.id === id)!
      const fact = w.facts.get(id)!
      let chain: string | undefined
      list.forEach((a, k) => {
        const retried = k < list.length - 1
        if (!retried || fact.t === 'retry') {
          w.rows.set(a.id, id)
          return
        }
        const retry = add(node.kind, node.phaseId, entityOf(node.id), savedAttempt(a, k + 1),
          node.title, { t: 'retry', row: a })
        if (chain) link('history', chain, retry)
        else {
          for (const e of raw.filter(e => e.to === id)) {
            const parent = w.facts.get(e.from)
            // A lead can delegate a batch before coming back to integrate it.
            if (fact.t === 'fix' && parent?.t === 'fixTask') link('history', retry, e.from)
            else link('history', e.from, retry)
          }
        }
        chain = retry
        w.rows.set(a.id, retry)
      })
      if (chain) link('history', chain, id)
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
      if (a.revision) return has(graphNodeId('completion', null, null, attemptKey(null, null, a.revision).id))
      const checks = rows.filter(x => x.kind === 'check')
      let k = 1
      for (const x of checks) {
        if (x === a) break
        if (['finished', 'superseded', 'unverified'].includes(x.status)) k++
      }
      return has(graphNodeId('completion', null, null, attemptKey(null, null, k).id))
    }
    case 'wrap': return has(graphNodeId('summary', null, null, null))
    case 'publication': return p ? has(graphNodeId('publication', p.id, null, null)) : has(graphNodeId('publication', null, null, null))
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
    case 'integration': return has(graphNodeId('integration', p.id, null, null))
    case 'verification': return has(graphNodeId('verification', p.id, null, null))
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

function sameStructure(a: RunGraph, { nodes, edges, rows }: Walk, runId: string) {
  if (a.runId !== runId || a.nodes.length !== nodes.length || a.edges.length !== edges.length) return false
  if (a.attemptNodes?.size !== rows.size) return false
  for (const [row, id] of rows) if (a.attemptNodes.get(row) !== id) return false
  for (let k = 0; k < nodes.length; k++) {
    const x = a.nodes[k]!, y = nodes[k]!
    if (x.id !== y.id || x.title !== y.title) return false
  }
  for (let k = 0; k < edges.length; k++) if (a.edges[k]!.id !== edges[k]!.id) return false
  return true
}

/** The structure only. Pass the previous graph to keep its identity while nothing structural changed. */
export function runGraph(o: Orchestration, previous?: RunGraph | null): RunGraph {
  const w = walk(o)
  if (previous && sameStructure(previous, w, o.id)) return previous
  return { runId: o.id, nodes: w.nodes, edges: w.edges, attemptNodes: w.rows }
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
  const w = walk(o)
  const graph = previous && sameStructure(previous.graph, w, o.id)
    ? previous.graph : { runId: o.id, nodes: w.nodes, edges: w.edges, attemptNodes: w.rows }
  const now = live.freshness === 'remote-stale' ? live.observedAt : live.freshness === 'unknown' ? null : live.now
  const timings = runTimings(o, now ?? NaN, graph)
  const state = liveState(o, w, { ...live, now }, timings)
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

function liveState(o: Orchestration, w: Walk, input: RunLiveInput, timings: RunTimings): GraphLiveState {
  const result = runOutcome(o)
  const running = new Set(input.running ?? [])
  const permissions = new Set(input.permissions ?? [])
  const stale = input.freshness === 'remote-stale' || input.freshness === 'unknown'
  const halt: Halt = o.status === 'running' ? null : result === 'stopped' ? 'stopped' : result === 'interrupted' ? 'interrupted' :
    o.status === 'failed' ? 'failed' : o.status === 'paused' ? 'paused' : null
  const lead = leadOf(o)?.id ?? null
  let job: Job | null = null
  if (o.status === 'running' || o.status === 'paused') {
    try { job = nextJob(o) } catch { job = null }
  }
  const rowsOf = new Map<string, RunAttempt[]>()
  for (const a of o.attempts ?? []) {
    const id = w.rows.get(a.id)
    if (id) rowsOf.set(id, [...rowsOf.get(id) ?? [], a])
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

  /** An unfinished job's status: running only when its persona's turn is observed, else ready, or the halt. */
  function inFlight(persona: string | null, started: boolean, busy: GraphStatus = 'running'): GraphStatus {
    if (halt) return halt === 'failed' ? (o.noteCode?.persona && o.noteCode.persona === persona ? 'failed' : 'interrupted') : halt
    if (stale) return 'unknown'
    return started && persona && !o.attempts?.length && running.has(persona) ? busy : 'ready'
  }
  const runningRow = (id: string) => rowsOf.get(id)?.some(a => a.endedAt === undefined && a.status === 'running') ?? false
  const isJob = (k: Job['kind']) => job?.kind === k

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
    const last = own.at(-1)
    let s = nodeState(node, fact, projected)
    if (last?.status === 'running' && !halt && o.status === 'running') {
      const status = last.kind === 'integration' ? 'integrating' :
        last.kind === 'review' || last.kind === 'earlyReview' ? 'reviewing' :
        last.kind === 'verification' || last.kind === 'ci' ? 'verifying' : 'running'
      s = { status: stale ? 'unknown' : status, persona: last.persona ?? null }
    } else if (last && ['failed', 'interrupted', 'timedOut', 'superseded'].includes(last.status) &&
      !['blocked', 'incomplete', 'accepted-exception'].includes(s.status)) {
      s = attemptState(last, last.persona ?? null)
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
      ...(last?.operation ? { operation: last.operation } : {}) }
    states.set(node.id, state)
    nodes.set(node.id, state)
  }
  nodes.clear()
  for (const node of w.nodes) nodes.set(node.id, states.get(node.id)!)

  return {
    runId: o.id,
    freshness: input.freshness,
    observedAt: input.observedAt,
    history,
    nodes,
    measurements: input.timing?.run === undefined ? timings : input.timing.run,
    criticalPath: input.criticalPath ?? null,
  }

  function fallbackTimes(f: Fact): { startedAt?: number; endedAt?: number } | undefined {
    switch (f.t) {
      case 'approval': return f.decision && f.decision.status !== 'cancelled' ? { startedAt: f.decision.at, endedAt: f.decision.answeredAt } : undefined
      case 'decision': return f.d.status === 'cancelled' ? undefined : { startedAt: f.d.at, endedAt: f.d.answeredAt }
      case 'task': return f.retry ? undefined : { startedAt: f.task.startedAt, endedAt: f.task.status === 'pending' || f.task.status === 'working' ? undefined : f.task.endedAt }
      case 'fixTask': return { startedAt: f.task.startedAt, endedAt: f.task.status === 'pending' || f.task.status === 'working' ? undefined : f.task.endedAt }
      case 'phase': return { startedAt: f.p.startedAt, endedAt: f.p.status === 'done' ? f.p.endedAt : undefined }
      case 'goal': return o.startedAt === undefined ? undefined : { startedAt: o.startedAt, endedAt: o.startedAt }
    }
  }

  function nodeState(node: GraphNode, f: Fact, projected: boolean): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    const leadJob = (busy: GraphStatus = 'running') => ({ status: inFlight(lead, true, busy), persona: lead })
    const later = () => ({ status: (projected ? 'planned' : 'queued') as GraphStatus, persona: lead })
    switch (f.t) {
      case 'goal': return { status: o.status === 'draft' ? 'planned' : 'finished' }
      case 'plan': {
        if (!f.latest) return { status: 'superseded', persona: lead }
        if (o.planned && !o.plan?.request) return { status: 'finished', persona: lead }
        if (o.status === 'draft') return { status: 'planned', persona: lead }
        return isJob('plan') || runningRow(node.id) ? leadJob() : later()
      }
      case 'approval': {
        if (projected && !f.decision && f.revision !== o.plan?.revision) return { status: 'planned' }
        if (f.revision !== o.plan?.revision) return { status: 'superseded', reason: f.decision?.status === 'answered' ? undefined : { code: 'unknown' } }
        if (o.plan?.approved === f.revision) return { status: 'finished' }
        if (!o.planned) return { status: 'planned' }
        if (halt && halt !== 'paused') return { status: halt === 'failed' ? 'interrupted' : halt }
        return { status: 'waiting', reason: { code: 'approval', nodeId: node.id } }
      }
      case 'steer': {
        if (f.answered !== null) return { status: 'finished', persona: lead }
        return isJob('steer') || runningRow(node.id) ? leadJob() : later()
      }
      case 'phase': return phaseState(f.p, f.i)
      case 'assign': {
        if (f.p.tasks !== undefined) return { status: 'finished', persona: lead }
        const next = job?.kind === 'assign' && job.phase === f.i
        return next || runningRow(node.id) ? leadJob() : later()
      }
      case 'task': return taskNodeState(f.p, f.i, f.task, f.retry)
      case 'fixTask': return taskNodeState(f.p, f.i, f.task)
      case 'integration': {
        const tasks = (f.p.tasks ?? []).filter(t => t.isolated || t.workspace || t.integration)
        const conflict = tasks.find(t => t.integration === 'conflict')
        if (conflict) return { status: 'blocked', reason: { code: 'conflict' }, persona: lead }
        if (tasks.some(t => t.integration === 'integrating')) return { status: inFlight(lead, true, 'integrating'), persona: lead }
        if (tasks.length && tasks.every(t => t.integration === 'integrated')) return { status: 'finished', persona: lead }
        if (tasks.some(t => t.status === 'done' && t.integration === 'pending')) {
          return { status: halt ? inFlight(lead, false) : 'waiting', reason: { code: 'integration', nodeId: node.id }, persona: lead }
        }
        return { status: projected ? 'planned' : 'queued', reason: firstTaskWait(f.p), persona: lead }
      }
      case 'earlyReview': return { status: f.p.earlyReview?.notes !== undefined ? 'finished' :
        f.p.status === 'done' ? 'unknown' : inFlight(lead, true, 'reviewing'), persona: lead }
      case 'build': {
        const p = f.p
        const built = f.last ? p.summary !== undefined && !p.revisionRequested : true
        if (built && !(f.last && p.delivery?.integrating === 'build')) return { status: f.last ? 'finished' : 'superseded', persona: lead }
        if (p.status === 'done') return { status: 'skipped', persona: lead }
        const next = job?.kind === 'build' && job.phase === f.i
        if (next || runningRow(node.id) || p.delivery?.integrating === 'build') return leadJob()
        const wait = firstTaskWait(p)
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
        const next = job?.kind === 'review' && job.phase === f.i && job.round === f.round && job.personas.includes(f.persona)
        if (next || runningRow(node.id)) {
          return { status: inFlight(f.persona, runningRow(node.id) || next && running.has(f.persona), 'reviewing'), persona: f.persona }
        }
        return { status: projected ? 'planned' : 'queued', persona: f.persona }
      }
      case 'finding': {
        const blocking = findingBlocks(o, f.persona, f.f)
        if (f.f.status === 'fixed') return { status: 'finished', persona: f.persona }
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
        if (next || runningRow(node.id) || f.p.delivery?.integrating === 'fix') return leadJob()
        return { status: projected ? 'planned' : 'queued', persona: lead }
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
        if (!d) return { status: 'planned', persona: lead }
        if (d.head && d.head !== d.start) return { status: 'finished', persona: lead }
        return { status: f.p.status === 'done' ? 'skipped' : projected ? 'planned' : 'queued', persona: lead }
      }
      case 'ci': {
        const d = f.p.delivery
        if (!d) return { status: 'planned' }
        const rows = rowsOf.get(node.id) ?? []
        if (d.head && d.ciPassedHead === d.head) return { status: 'finished' }
        if (d.ciPassedHead && d.ciPassedHead !== d.head) return { status: 'superseded', reason: { code: 'changed-input' } }
        const last = rows.at(-1)
        if (last?.status === 'timedOut') return { status: 'failed', reason: { code: 'timeout' } }
        if (last?.status === 'failed') return { status: 'failed', reason: { code: 'ci' } }
        if (last?.status === 'unverified') return { status: 'unverified', reason: { code: 'ci' } }
        if (last && last.endedAt === undefined) return { status: halt ? inFlight(null, false) : stale ? 'unknown' : 'waiting', reason: { code: 'ci' } }
        return { status: f.p.status === 'done' ? 'unverified' : projected ? 'planned' : 'queued', reason: f.p.status === 'done' ? { code: 'unverified' } : undefined }
      }
      case 'publication': {
        const d = f.p.delivery
        if (!d) return { status: 'planned', persona: lead }
        const policy = managed(o) ? o.policy : undefined
        const published = !!d.head && (!policy?.pullRequests || !!d.pull && (!policy.merge || !!d.merged)) &&
          d.pushed === d.head && (!policy?.ci || d.ciPassedHead === d.head)
        if (published && (d.pushed || d.pull)) return { status: 'finished', persona: lead }
        const pending = o.decisions?.find(x => x.status === 'pending' && x.kind === 'publication' && x.phase === f.p.id)
        if (pending) return { status: 'waiting', reason: { code: 'decision', nodeId: graphNodeId('decision', f.p.id, pending.id, null) }, persona: lead }
        return { status: f.p.status === 'done' ? 'unverified' : projected ? 'planned' : 'queued', persona: lead }
      }
      case 'repair': return attemptState(f.row, f.row.persona ?? null)
      case 'retry': return attemptState(f.row, f.row.persona ?? null)
      case 'completion': return completionState(f.n, node.id)
      case 'summary': {
        if (o.summary?.trim()) return { status: 'finished', persona: lead }
        if (isJob('wrap') || runningRow(node.id)) return leadJob()
        return { status: projected ? 'planned' : 'queued', persona: lead }
      }
      case 'runPublication': {
        if (o.status === 'done' && !o.tracker?.pushPending) return rowsOf.get(node.id)?.at(-1)?.status === 'finished'
          ? { status: 'finished' } : { status: 'unknown', reason: { code: 'missing-history' } }
        if (o.tracker?.pushPending) return { status: halt ? inFlight(null, false) : 'waiting', reason: o.tracker.problem ? { code: 'permission' } : { code: 'unknown' } }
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
    const id = graphNodeId('task', p.id, open.id, null)
    return w.facts.has(id) ? { code: 'prerequisite', nodeId: id } : undefined
  }

  function taskNodeState(p: Phase, i: number, t: PhaseTask, retry?: RunAttempt | 'handoff'): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    const persona = t.persona || null
    if (retry === 'handoff') return { status: 'failed', persona: t.handoff?.persona ?? null }
    if (t.integration === 'conflict') return { status: 'blocked', reason: { code: 'conflict' }, persona }
    if (t.status === 'done') {
      if (taskComplete(t)) return { status: 'finished', persona }
      return { status: t.integration === 'integrating' ? inFlight(lead, true, 'integrating') : 'waiting',
        reason: { code: 'integration', nodeId: graphNodeId('integration', p.id, null, null) }, persona }
    }
    if (t.status === 'failed') return { status: 'failed', persona }
    if (t.status === 'working') return { status: inFlight(persona, true), persona }
    // Pending: why it waits, from the same placement the scheduler uses (read only).
    if (p.status === 'done' || p.skipped) return { status: 'skipped', persona }
    const question = o.decisions?.find(d => d.status === 'pending' && d.task === t.id)
    if (question) return { status: 'waiting', reason: { code: 'decision', nodeId: graphNodeId('decision', p.id, question.id, null) }, persona }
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
      const next = job?.kind === 'work' && job.phase === i && job.tasks.includes(t.id)
      return { status: next ? 'ready' : 'queued', reason: next ? undefined : blockerOf(i), persona: reservations.get(t.id)!.persona }
    }
    return { status: 'queued', reason: blockerOf(i), persona }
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
    const current = o.phases.findIndex(p => p.status !== 'done')
    if (current >= 0 && current < i) {
      const exit = w.nodes.findLast(n => n.phaseId === o.phases[current]!.id && n.kind !== 'phase')
      return { code: 'prerequisite', nodeId: exit?.id ?? null }
    }
  }

  function phaseState(p: Phase, i: number): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    if (p.skipped) return { status: 'skipped' }
    if (p.status === 'done') {
      if (p.closure?.exception) return { status: 'accepted-exception' }
      if (o.format !== 2 && p.summary === undefined) return { status: 'finished', reason: { code: 'missing-history' } }
      return { status: 'finished' }
    }
    // Aggregate the children: running beats waiting beats ready.
    // Findings and decisions describe the work; they are not work the phase waits to run.
    const children = w.nodes.filter(n => n.phaseId === p.id && !['phase', 'finding', 'decision'].includes(n.kind))
    const states = children.map(n => nodes.get(n.id)).filter((x): x is GraphNodeState => !!x)
    const pick = (list: GraphStatus[]) => states.find(s => list.includes(s.status))
    const busy = pick(['running', 'reviewing', 'integrating', 'verifying'])
    if (busy) return { status: busy.status }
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
      // Include observed commands even without a linked criterion. Like the gate,
      // use the newest current observation per command, never an old success.
      const tools = p.evidence?.filter(e => e.source === 'tool' && !e.criterion) ?? []
      const current = new Map(tools.filter(e => !outdatedEvidence(p, e)).map(e => [e.command, e]))
      for (const [command, e] of current) {
        tests.push(!command || !exitedRun(e) ? 'unverified' : e.exit === 0 ? 'passed' : 'failed')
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

  function completionState(k: number, id: string): { status: GraphStatus; reason?: GraphReason; persona?: string | null } {
    if (k <= o.checks) {
      if (k < o.checks) return { status: w.added.has(k) ? 'incomplete' : 'superseded', persona: lead }
      if (o.lastCheck === 'complete') return { status: checkSuperseded(o) ? 'superseded' : 'finished', reason: checkSuperseded(o) ? { code: 'changed-input' } : undefined, persona: lead }
      if (o.lastCheck === 'added') return { status: 'incomplete', reason: o.checks >= MAX_CHECKS ? { code: 'limit' } : undefined, persona: lead }
      if (o.lastCheck === 'stuck') return { status: 'incomplete', persona: lead }
      if (o.lastCheck === 'superseded') return { status: 'superseded', reason: { code: 'changed-input' }, persona: lead }
      return { status: 'unverified', reason: { code: 'missing-history' }, persona: lead }
    }
    if (isJob('check') || runningRow(id)) return { status: inFlight(lead, true), persona: lead }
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
        return { status: 'incomplete', reason: why === 'checkLimit' || why === 'phaseLimit' ? { code: 'limit' } : why === 'verification' ? { code: 'unverified' } : { code: 'unknown' } }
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
  for (const x of a.writes ?? []) for (const y of [...b.writes ?? [], ...b.reads ?? []]) if (meets(x, y)) return scrubText(x, 160) || null
  for (const x of b.writes ?? []) for (const y of a.reads ?? []) if (meets(x, y)) return scrubText(x, 160) || null
  return null
}
