/**
 * On-demand details for one node of the run graph (`runGraph.ts`): a short, sanitized allow-list of what the team
 * already sees (briefs, reports, scopes, changed file names, evidence, findings, fixes, captures) and where to go for
 * the full record. Every field is built one by one from team-visible records and cut to `graphDetailLimits`.
 * Never: Ask Mango, chat text, tool input or output, raw diffs, attachment bytes, workspace paths, credentials.
 * Plain TypeScript, runnable in Node.
 */

import type { Criterion, Evidence, Orchestration, Phase, PhaseTask } from '../types/orchestration.ts'
import type { GraphDestination, GraphDetail, GraphInspector, GraphNodeKind, RunGraph } from '../types/runGraph.ts'
import { graphDetailLimits } from '../types/runGraph.ts'
import { findingsOf, leadOf, MAX_CHECKS } from './orchestration.ts'
import { closureHolds } from './runDecisions.ts'
import { criterionState, currentEvidence, outdatedEvidence } from './criterionEvidence.ts'
import { evidenceView, type EvidenceKind } from './runEvidenceView.ts'
import { cycleKey, findingsAddressed, relativePath, scrubText } from './runGraph.ts'
import { checkSuperseded } from './runFacts.ts'

type Result = Extract<GraphDetail, { kind: 'evidence' }>['result']
type EvidenceFacts = Pick<Extract<GraphDetail, { kind: 'evidence' }>, 'exit' | 'durationMs' | 'source'>
/** The inspector's word for each provenance (`runEvidenceView.ts`). */
const RESULT: Record<EvidenceKind, Result> = {
  observed: 'observed-pass', failed: 'observed-fail', reused: 'reused', reported: 'reported', manual: 'manual',
  stale: 'stale', interrupted: 'interrupted', unavailable: 'unknown',
}

/** The parts of a node id (`graphNodeId`), or null for anything else. */
export function parseNodeId(id: string): { kind: GraphNodeKind; phaseId: string | null; entity: string | null; attempt: string | null } | null {
  try {
    const x = JSON.parse(id) as unknown
    if (!Array.isArray(x) || x.length !== 4 || typeof x[0] !== 'string' ||
      x.slice(1).some(v => v !== null && typeof v !== 'string')) return null
    return { kind: x[0] as GraphNodeKind, phaseId: x[1], entity: x[2], attempt: x[3] }
  } catch { return null }
}

/** The round of an attempt tuple `[revision, round, try]`, when it has one. */
function roundOf(attempt: string | null): number | null {
  if (!attempt) return null
  try {
    const x = JSON.parse(attempt) as unknown
    return Array.isArray(x) && Number.isInteger(x[1]) ? x[1] as number : null
  } catch { return null }
}
/** The number an attempt tuple counts by: the try (checks, rebuilds), else the revision (plans, approvals). */
function tryOf(attempt: string | null): number | null {
  if (!attempt) return null
  try {
    const x = JSON.parse(attempt) as unknown
    return Array.isArray(x) && Number.isInteger(x[2]) ? x[2] as number : Array.isArray(x) && Number.isInteger(x[0]) ? x[0] as number : null
  } catch { return null }
}

/** Details for `nodeId`, or null when the graph has no such node. Reads the record only. */
export function inspectRunNode(o: Orchestration, graph: RunGraph, nodeId: string): GraphInspector | null {
  const node = graph.nodes.find(n => n.id === nodeId)
  const id = parseNodeId(nodeId)
  if (!node || !id || graph.runId !== o.id) return null
  const entries: GraphDetail[] = []
  const destinations: GraphDestination[] = []
  let truncated = false
  const seen = new Set<string>()

  function put(kind: Exclude<GraphDetail['kind'], 'evidence'>, text: string | undefined | null) {
    add(kind, text)
  }
  function evidence(text: string | undefined | null, result: Result, facts?: EvidenceFacts) {
    add('evidence', text, result, facts)
  }
  /** One saved evidence row, with its provenance, exit, measured duration and the results holding a reused source. */
  function row(p: Phase, e: Evidence) {
    const v = evidenceView(o, p, e)
    evidence(v.command ?? v.summary, RESULT[v.kind], {
      exit: v.exit, durationMs: v.durationMs, source: v.source ? { view: 'results', phase: v.source.phase } : null,
    })
  }
  function add(kind: GraphDetail['kind'], text: string | undefined | null, result?: Result, facts?: EvidenceFacts) {
    if (typeof text !== 'string' || !text.trim()) return
    const clean = scrubText(text, graphDetailLimits.excerptChars)
    if (!clean) return
    if (clean.endsWith('…') && clean.length >= graphDetailLimits.excerptChars - 1) truncated = true
    const key = JSON.stringify([kind, clean, result ?? null])
    if (seen.has(key)) return
    if (entries.length >= graphDetailLimits.entries) { truncated = true; return }
    seen.add(key)
    entries.push(kind === 'evidence' ? { kind, text: clean, result: result ?? 'unknown', ...facts } : { kind, text: clean })
  }
  function go(d: GraphDestination) {
    const key = JSON.stringify(d)
    if (destinations.some(x => JSON.stringify(x) === key)) return
    if (destinations.length >= graphDetailLimits.destinations) { truncated = true; return }
    destinations.push(d)
  }
  /** A persona's chat, only when the run has one for it. */
  function chat(persona: string | undefined | null) {
    if (persona && o.personas.some(p => p.id === persona) && o.chats[persona]) go({ view: 'chat', personaId: persona })
  }
  const lead = leadOf(o)?.id

  const p = id.phaseId ? o.phases.find(x => x.id === id.phaseId) : undefined
  const earlier = id.attempt && o.attempts?.find(row => row.id === id.attempt)
  if (earlier) {
    // Historical attempts have no report of their own unless a handoff retained
    // it. Never show a newer verdict, head or successful check on an older try.
    const task = p?.tasks?.find(t => t.id === earlier.task)
    if (task?.handoff && task.handoff.persona === earlier.persona && earlier.status === 'failed') put('report', task.handoff.report)
    if (p && task) go({ view: 'tasks', phase: p.id, task: task.id })
    if (p && earlier.kind === 'review') go({ view: 'reviews', phase: p.id })
    chat(earlier.persona)
    return { nodeId, entries, destinations, truncated }
  }
  if (id.phaseId && !p) {
    // A phase a revised plan dropped: only an older plan revision still names it.
    const old = o.plan?.history.flatMap(h => h.phases).findLast(x => x.id === id.phaseId)
    put('brief', old?.goal)
    go({ view: 'plan' })
    return { nodeId, entries, destinations, truncated }
  }

  switch (id.kind) {
    case 'goal':
      put('brief', o.goal)
      go({ view: 'plan' })
      break
    case 'plan': {
      const revision = tryOf(id.attempt)
      const phases = revision === null || revision === o.plan?.revision ? o.phases :
        o.plan?.history.find(h => h.revision === revision)?.phases ?? []
      for (const x of phases) put('brief', x.title + ': ' + x.goal)
      go({ view: 'plan' })
      chat(lead)
      break
    }
    case 'approval': {
      const revision = tryOf(id.attempt)
      const d = o.decisions?.findLast(x => x.kind === 'plan' && x.revision === revision)
      put('brief', d?.question)
      if (d?.status === 'answered') put('report', d.answer)
      if (d) go({ view: 'decision', decisionId: d.id })
      go({ view: 'plan' })
      break
    }
    case 'steer': {
      const first = o.messages?.find(m => m.id === id.entity)
      if (first && !first.recipient && !first.sender) {
        const group = (o.messages ?? []).filter(m => !m.recipient && !m.sender &&
          (first.answered === undefined ? m.answered === undefined : m.answered === first.answered))
        for (const m of group) {
          if (m.batch) {
            for (const item of o.batches?.find(b => b.id === m.batch)?.items ?? []) put('brief', item.text)
          } else put('brief', m.text)
        }
        put('report', first.answer)
      }
      chat(lead)
      break
    }
    case 'phase':
      if (p) phaseDetails(p)
      break
    case 'assign':
      if (p) {
        for (const t of p.tasks?.filter(t => !t.fix) ?? []) put('scope', t.title)
        chat(lead)
        const first = p.tasks?.find(t => !t.fix)
        if (first) go({ view: 'tasks', phase: p.id, task: first.id })
      }
      break
    case 'task':
    case 'fix': {
      const task = p?.tasks?.find(t => t.id === id.entity)
      if (p && task) taskDetails(p, task, id.attempt !== null && id.kind === 'task')
      else if (p && id.kind === 'fix') leadFix(p, roundOf(id.attempt))
      break
    }
    case 'integration':
      if (p) {
        const t = p.tasks?.find(x => x.id === id.entity)
        if (t) {
          put('change', t.title)
          for (const f of t.changes?.files ?? []) put('change', relativePath(f))
          // The files listed are the worker's saved proposal: open that, not the phase's integrated snapshot.
          // Without a saved proposal, an integrated task's work is in the phase snapshot; a pending or
          // conflicted one's is not, so only its task (and the lead's chat) can say more.
          if (t.changes) go({ view: 'changes', phase: p.id, task: t.id })
          else if (t.integration === 'integrated' && p.changes) go({ view: 'changes', phase: p.id })
          go({ view: 'tasks', phase: p.id, task: t.id })
        } else if (p.changes) go({ view: 'changes', phase: p.id })
        chat(lead)
      }
      break
    case 'earlyReview':
      if (p) {
        put('report', p.earlyReview?.notes)
        chat(lead)
      }
      break
    case 'build':
      if (p) {
        // Only the newest build's report is kept; earlier ones were replaced by the rebuild.
        if (id.attempt === null && !p.rounds.some(r => r.rewritten) || id.attempt !== null && !p.revisionRequested &&
          roundOf(id.attempt) === p.rounds.findLastIndex(r => r.rewritten)) {
          put('report', p.summary)
          for (const f of p.changes?.files ?? []) put('change', relativePath(f))
          if (p.screenshot) put('artifact', p.screenshot.caption)
        }
        go({ view: 'results', phase: p.id })
        if (p.changes) go({ view: 'changes', phase: p.id })
        if (p.screenshot?.file) go({ view: 'artifacts', phase: p.id })
        chat(lead)
      }
      break
    case 'review':
    case 'recheck':
      if (p && id.entity) {
        const round = roundOf(id.attempt)
        const review = round === null ? undefined : p.rounds[round]?.reviews.find(v => v.persona === id.entity)
        if (review) {
          put('report', review.summary)
          for (const f of review.findings) put('finding', f.title)
          for (const f of findingsOf(p, id.entity)) if (f.recheck?.round === round) put('fix', f.title)
        }
        go({ view: 'reviews', phase: p.id })
        chat(id.entity)
      }
      break
    case 'finding':
      if (p) {
        for (const r of p.rounds) for (const v of r.reviews) {
          const f = v.findings.find(x => x.id === id.entity)
          if (!f) continue
          // The title is the heading already.
          put('finding', f.detail)
          put('scope', relativePath(f.where))
          if (f.recheck) put('fix', f.recheck.note)
          go({ view: 'reviews', phase: p.id })
          chat(v.persona)
        }
      }
      break
    case 'verification':
      if (p) {
        if (id.entity) {
          go({ view: 'changes', phase: p.id })
          break
        }
        criteria(p)
        for (const hold of closureHolds(o, p)) if (!p.evidence?.some(e => e.source === 'tool' && e.summary === hold)) put('scope', hold)
        if (p.closure?.exception) put('report', p.closure.exception)
        if (p.delivery?.validation) put('report', p.delivery.validation)
        go({ view: 'results', phase: p.id })
      }
      break
    case 'decision': {
      const d = o.decisions?.find(x => x.id === id.entity)
      if (d) {
        put('brief', d.question)
        for (const option of d.options ?? []) put('scope', option)
        if (d.status === 'answered') put('report', d.answer)
        go({ view: 'decision', decisionId: d.id })
        if (d.task && p?.tasks?.some(t => t.id === d.task)) go({ view: 'tasks', phase: p.id, task: d.task })
        chat(d.persona)
      }
      break
    }
    case 'commit':
      if (p?.delivery) {
        const d = p.delivery
        if (d.head && d.head !== d.start && (!id.entity || roundOf(id.attempt) === d.round &&
          !p.rounds.some(r => r.rewritten))) put('change', d.head.slice(0, 12))
        put('scope', d.branch)
        go({ view: 'changes', phase: p.id })
      }
      break
    case 'ci':
      if (p?.delivery) {
        const d = p.delivery
        const rows = o.attempts?.filter(a => a.kind === 'ci' && a.phase === p.id) ?? []
        const last = rows.at(-1)
        if (d.head && d.ciPassedHead === d.head) evidence(d.head.slice(0, 12), 'observed-pass')
        else if (d.ciPassedHead) evidence(d.ciPassedHead.slice(0, 12), 'stale')
        // The bounded wait's outcome for this commit; its own 'passed' never stands in for ciPassedHead.
        else if (d.ci && d.ci.head === d.head && d.ci.state === 'failed') evidence(d.head.slice(0, 12), 'observed-fail')
        else if (last?.status === 'interrupted' || d.ci && d.ci.head === d.head && d.ci.state === 'cancelled') evidence(d.head?.slice(0, 12) ?? '—', 'interrupted')
        else evidence(d.head?.slice(0, 12) ?? '—', 'unknown')
      }
      break
    case 'publication':
      if (p?.delivery) {
        const d = p.delivery
        if (d.pushed) put('change', d.pushed.slice(0, 12))
        if (d.pull) put('artifact', '#' + d.pull.number)
        go({ view: 'changes', phase: p.id })
      }
      break
    case 'completion': {
      const n = tryOf(id.attempt)
      if (id.entity === cycleKey(o.completionCycle) && n !== null && n === o.checks) {
        // The lead's verdict, met or not, is its report: never an observed result.
        evidence(n + '/' + MAX_CHECKS, checkSuperseded(o) ? 'stale' : o.lastCheck ? 'reported' : 'unknown')
        put('report', o.checkDetail)
      }
      chat(lead)
      go({ view: 'results' })
      break
    }
    case 'summary':
      if (id.entity === cycleKey(o.completionCycle)) put('report', o.summary)
      chat(lead)
      go({ view: 'results' })
      break
    case 'outcome':
      put('report', o.outcome?.detail)
      go({ view: 'results' })
      break
    case 'repair': {
      const row = o.attempts?.find(a => a.id === id.attempt)
      chat(row?.persona)
      break
    }
  }
  return { nodeId, entries, destinations, truncated }

  function phaseDetails(p: Phase) {
    put('brief', p.goal)
    for (const c of p.checks ?? []) put('scope', c)
    criteria(p)
    put('report', p.summary)
    if (p.closure?.exception) put('report', p.closure.exception)
    const firstTask = p.tasks?.find(t => !t.fix)
    if (firstTask) go({ view: 'tasks', phase: p.id, task: firstTask.id })
    go({ view: 'results', phase: p.id })
    if (p.rounds.length) go({ view: 'reviews', phase: p.id })
    if (p.changes) go({ view: 'changes', phase: p.id })
    if (p.screenshot?.file || p.tasks?.some(t => t.screenshot?.file)) go({ view: 'artifacts', phase: p.id })
  }

  function criteria(p: Phase) {
    for (const c of p.criteria ?? []) {
      // The criterion's current row carries the run's exit, duration and a reused source.
      const e = currentEvidence(p, c)
      const v = e && evidenceView(o, p, e)
      evidence(c.description, criterionResult(p, c), v ? {
        exit: v.exit, durationMs: v.durationMs, source: v.source ? { view: 'results', phase: v.source.phase } : null,
      } : undefined)
    }
    // Rows whose criterion is gone are listed too, with their own result: an orphan is never hidden.
    const orphan = (e: Evidence) => !!e.criterion && !p.criteria?.some(c => c.id === e.criterion)
    for (const e of p.evidence ?? []) if ((!e.criterion || orphan(e)) && !e.file) row(p, e)
  }

  function taskDetails(p: Phase, t: PhaseTask, earlierTry: boolean) {
    if (earlierTry) {
      // An earlier, failed try: what the worker said back then (kept with the handoff), nothing newer.
      put('report', t.handoff?.report)
      chat(t.handoff?.persona)
      go({ view: 'tasks', phase: p.id, task: t.id })
      return
    }
    put('brief', t.brief)
    for (const path of t.writes ?? []) put('scope', relativePath(path))
    for (const path of t.reads ?? []) put('scope', relativePath(path))
    for (const r of t.resources ?? []) put('scope', r)
    if (t.fix) for (const f of t.fix.findings) {
      const finding = findingsOf(p).find(x => x.id === f)
      if (finding) put('finding', finding.title)
    }
    put('report', t.report)
    if (t.handoff) put('report', t.handoff.report)
    for (const f of t.changes?.files ?? []) put('change', relativePath(f))
    for (const e of p.evidence ?? []) if (e.task === t.id && !e.file) row(p, e)
    if (t.screenshot) put('artifact', t.screenshot.caption)
    go({ view: 'tasks', phase: p.id, task: t.id })
    chat(t.persona)
    if (t.changes) go({ view: 'changes', phase: p.id, task: t.id })
    if (t.screenshot?.file) go({ view: 'artifacts', phase: p.id, task: t.id })
  }

  function leadFix(p: Phase, round: number | null) {
    const r = round === null ? undefined : p.rounds[round]
    if (r) {
      put('report', r.fixed)
      // The blocking findings it answered: raised by then and not yet confirmed fixed, as the graph's edges say.
      for (const f of findingsAddressed(o, p, round!)) put('finding', f.title)
    }
    go({ view: 'reviews', phase: p.id })
    chat(lead)
  }
}

/** A criterion's result as observed: only a current tool run's exit is an observation; anything else is reported. */
function criterionResult(p: Phase, c: Criterion): Result {
  const state = criterionState(p, c)
  const e = currentEvidence(p, c)
  if (state === 'passed') return e?.source === 'tool' ? e.observation?.reusedFrom ? 'reused' : 'observed-pass' : e?.source === 'manual' ? 'manual' : 'reported'
  if (state === 'failed') return 'observed-fail'
  const latest = p.evidence?.findLast(x => x.criterion === c.id)
  if (latest?.observation?.state === 'interrupted') return 'interrupted'
  if (latest && outdatedEvidence(p, latest)) return 'stale'
  return latest ? 'reported' : 'unknown'
}

