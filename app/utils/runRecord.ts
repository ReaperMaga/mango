import type { Attachment } from '../types/chat.ts'
import type { Evidence, Orchestration, Phase, RunAttempt, RunChanges, RunOutcome } from '../types/orchestration.ts'
import { MAX_CHECKS, MAX_PHASES, MAX_REVIEW_ROUNDS } from './orchestration.ts'
import { validGroups, validRunId, validateWorkflow } from './runWorkflow.ts'
import { validGraph } from './runTasks.ts'
import { validProvenance } from './runAssignments.ts'
import { validReviewScope } from './runReviewImpact.ts'
import { criterionState, validProcessResult } from './criterionEvidence.ts'
import { validFeedback } from './runDecisions.ts'
import { cleanExcerpt, normalizeSource } from './orchestrationSource.ts'

const integer = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0
const text = (s: unknown, n = 4000) => typeof s === 'string' && s.length <= n
const unique = (rows: { id: string }[], limit: number) => Array.isArray(rows) && rows.length <= limit &&
  rows.every(x => validRunId(x.id)) && new Set(rows.map(x => x.id)).size === rows.length
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))

export const MAX_ATTEMPTS = 512
export const MAX_ATTEMPT_BYTES = 128 * 1024
export const MAX_CI_WAIT_MS = 30 * 60_000

const only = (row: object, keys: string[]) => Object.keys(row).every(k => keys.includes(k))
export function validAttempt(a: RunAttempt) {
  return validRunId(a.id) && only(a, ['id', 'cycle', 'before', 'kind', 'operation', 'phase', 'task', 'persona', 'dispatch', 'round', 'revision', 'model',
    'startedAt', 'endedAt', 'status', 'wait', 'tokensIn', 'tokensOut', 'costUsd']) &&
    ['plan', 'steer', 'assign', 'work', 'build', 'review', 'fix', 'check', 'wrap', 'earlyReview', 'integration',
      'verification', 'ci', 'publication', 'repair', 'decision', 'idle'].includes(a.kind) &&
    ['running', 'finished', 'failed', 'interrupted', 'superseded', 'unverified', 'timedOut'].includes(a.status) &&
    (a.operation === undefined || a.kind === 'publication' && ['create', 'comment', 'edit', 'close', 'publish', 'open', 'merge'].includes(a.operation)) &&
    (a.before === undefined || a.kind === 'verification' && ['review', 'close', 'build', 'fix'].includes(a.before)) &&
    [a.phase, a.task, a.persona, a.dispatch].every(id => id === undefined || validRunId(id)) &&
    (!a.task || !!a.phase) && (a.round === undefined || !!a.phase && integer(a.round) && a.round < MAX_REVIEW_ROUNDS) &&
    (a.model === undefined || text(a.model, 256)) && integer(a.startedAt) &&
    (a.endedAt === undefined ? a.status === 'running' || a.status === 'interrupted' :
      a.status !== 'running' && integer(a.endedAt) && a.endedAt >= a.startedAt) &&
    (a.wait === undefined || ['dependency', 'reservation', 'resource', 'capacity', 'decision', 'integration', 'ci'].includes(a.wait)) &&
    [a.cycle, a.revision, a.tokensIn, a.tokensOut].every(v => v === undefined || integer(v)) &&
    (a.costUsd === undefined || Number.isFinite(a.costUsd) && a.costUsd >= 0)
}

const encoder = new TextEncoder()

/** Keep live rows first. Evict old intervals from the best represented phase,
 * including the run-wide group, so even long runs retain early history. */
export function trimAttempts(o: Orchestration) {
  const rows = o.attempts!
  const counts = new Map<string | undefined, number>()
  let bytes = encoder.encode(JSON.stringify(rows)).length
  for (const a of rows) {
    // Reserve room for end time, status and usage at close.
    if (a.status === 'running') bytes += 150
    else counts.set(a.phase, (counts.get(a.phase) ?? 0) + 1)
  }
  while (rows.length > MAX_ATTEMPTS || bytes > MAX_ATTEMPT_BYTES) {
    o.attemptsTruncated = true
    let index = -1
    let score = 0
    for (const [i, a] of rows.entries()) {
      if (a.status === 'running') continue
      const weight = counts.get(a.phase)! * 2 + Number(a.kind === 'idle')
      if (weight > score) {
        index = i
        score = weight
      }
    }
    // A corrupt or over-capacity set of open intervals cannot grow unbounded.
    const removed = rows.splice(index, 1)[0]!
    if (removed.status === 'running') bytes -= 150
    else counts.set(removed.phase, counts.get(removed.phase)! - 1)
    bytes -= encoder.encode(JSON.stringify(removed)).length + 1
  }
}

function restoreAttempts(o: Orchestration, raw: Orchestration) {
  if (raw.attemptsTruncated === true) o.attemptsTruncated = true
  const rows = raw.attempts
  if (rows !== undefined) {
    if (Array.isArray(rows) && rows.length <= MAX_ATTEMPTS * 2) {
      const ids = new Set<string>()
      const duplicates = new Set<string>()
      for (const a of rows) if (a && validRunId(a.id)) {
        if (ids.has(a.id)) duplicates.add(a.id)
        ids.add(a.id)
      }
      const kept = rows.filter(a => a && validAttempt(a) && !duplicates.has(a.id))
      if (kept.length !== rows.length) o.attemptsTruncated = true
      if (kept.length || !rows.length) {
        o.attempts = copy(kept)
        trimAttempts(o)
      }
    } else o.attemptsTruncated = true
  }
  // Old records had caller-chosen ids. Reserve all surviving references, even
  // stale evidence. Without a trustworthy cursor after data loss, fail closed
  // for new telemetry only. Never rewind into an evicted interval.
  let floor = 0
  function reserve(id: string | undefined) {
    if (id && /^a[0-9]+$/.test(id)) floor = Math.max(floor, Number(id.slice(1)) + 1)
  }
  for (const a of o.attempts ?? []) reserve(a.id)
  for (const p of o.phases) for (const e of p.evidence ?? []) reserve(e.observation?.attempt)
  const n = raw.attemptSequence
  if (n !== undefined && integer(n) && n >= floor) o.attemptSequence = n
  else if (o.attemptsTruncated || !integer(floor)) {
    o.attemptSequence = Number.MAX_SAFE_INTEGER
    o.observationsPartial = true
  } else if (floor || n !== undefined) {
    o.attemptSequence = floor
    if (n !== undefined) o.observationsPartial = true
  }
}

export function validOutcome(v: RunOutcome) {
  return v && only(v, ['kind', 'at', 'reason', 'detail']) && (integer(v.at) || v.kind === 'unverified' && v.at === undefined) &&
    ['complete', 'exceptions', 'unverified', 'incomplete'].includes(v.kind) &&
    (v.reason === undefined || ['noProgress', 'checkLimit', 'phaseLimit', 'verification', 'exception'].includes(v.reason)) &&
    (v.detail === undefined || text(v.detail, 2000))
}

function changes(c: RunChanges) {
  return text(c.base, 128) && text(c.current, 128) && text(c.patch, 2_000_000) &&
    Array.isArray(c.files) && c.files.length <= 5000 && c.files.every(x => text(x, 1000))
}

/** Extend the original reader only for explicit v2 records. Reject damaged gates rather than silently dropping them. */
export function restoreRun(o: Orchestration, raw: Orchestration, files: (value: unknown) => Attachment[]) {
  const s = raw.settings
  if (raw.observationsPartial === true) o.observationsPartial = true
  if (raw.completionCycle !== undefined) {
    if (integer(raw.completionCycle)) o.completionCycle = raw.completionCycle
    else o.observationsPartial = true
  }
  if (raw.checkHistory !== undefined) {
    if (Array.isArray(raw.checkHistory) && raw.checkHistory.length <= 64 && raw.checkHistory.every((h, i, all) =>
      h && only(h, ['cycle', 'n', 'after', 'result', 'summarized']) && integer(h.cycle) && h.cycle <= (o.completionCycle ?? 0) &&
      integer(h.n) && h.n > 0 && h.n <= MAX_CHECKS && integer(h.after) && h.after <= 2 * MAX_PHASES &&
      (!i || h.cycle > all[i - 1]!.cycle || h.cycle === all[i - 1]!.cycle && h.n > all[i - 1]!.n) &&
      ['complete', 'stuck', 'added', 'superseded'].includes(h.result) && (h.summarized === undefined || h.summarized === true))) {
      o.checkHistory = copy(raw.checkHistory)
    } else o.observationsPartial = true
  }
  if (s.ciWaitMs !== undefined) {
    if (integer(s.ciWaitMs) && s.ciWaitMs <= MAX_CI_WAIT_MS) o.settings.ciWaitMs = s.ciWaitMs
    else o.observationsPartial = true
  }
  if (raw.outcome !== undefined) {
    if (validOutcome(raw.outcome) && (raw.outcome.kind !== 'complete' || o.checks && o.lastCheck === 'complete')) {
      o.outcome = copy(raw.outcome)
    } else {
      o.outcome = { kind: 'unverified' }
      o.observationsPartial = true
    }
  }
  if (!validRunId(raw.id) || !unique(raw.personas, 20) || !unique(raw.phases, 24) ||
    !['draft', 'running', 'paused', 'done', 'failed'].includes(raw.status) ||
    raw.personas.length !== o.personas.length || raw.phases.length !== o.phases.length ||
    raw.personas.some((p, i) => p.agent !== o.personas[i]?.agent || p.role !== o.personas[i]?.role || !text(p.model, 256)) ||
    !validGroups(raw.workerGroups ?? []) || !integer(raw.revision ?? 0) ||
    !['shared', 'isolated', 'hybrid'].includes(s.workspace ?? 'shared') ||
    [s.earlyReview, s.planFirst, s.requireTests, s.signOff, s.holdBlockers].some(x => x !== undefined && typeof x !== 'boolean') ||
    !integer(s.extraTurns ?? 0) || (s.extraTurns ?? 0) > 4 || o.settings.mode !== s.mode) return false
  o.format = 2
  o.revision = raw.revision ?? 0
  if (Array.isArray(raw.receipts)) o.receipts = raw.receipts.slice(-64)
    .filter(r => r && validRunId(r.id) && typeof r.accepted === 'boolean')
    .map(({ id, accepted }) => ({ id, accepted }))
  o.workerGroups = copy(raw.workerGroups ?? [])
  if (raw.tracker?.closing !== undefined) {
    const pending = raw.tracker.closing
    if (!o.tracker || !Array.isArray(pending) || pending.length > 64 ||
      pending.some(x => !x || !integer(x.number) || x.number < 1 || !validRunId(x.token))) return false
    o.tracker.closing = pending.map(({ number, token }) => ({ number, token }))
  }
  if (raw.tracker?.creating !== undefined) {
    const intent = raw.tracker.creating
    if (!o.tracker || !validRunId(intent.token) || !integer(intent.at) || !text(intent.title, 120) ||
      intent.phase !== undefined && !o.phases.some(p => p.id === intent.phase) ||
      intent.task !== undefined && !o.phases.find(p => p.id === intent.phase)?.tasks?.some(t => t.id === intent.task) ||
      intent.candidate !== undefined && (!integer(intent.candidate) || intent.candidate < 1 || intent.candidate > 2147483647)) return false
    o.tracker.creating = copy(intent)
  }
  if (raw.waiting === true && o.status === 'paused') o.waiting = true
  if (raw.source) o.source = normalizeSource(raw.source)
  if (o.source?.kind === 'chat' && typeof raw.chatContext === 'string') o.chatContext = cleanExcerpt(raw.chatContext, 6500)
  if (raw.workflow) {
    const w = validateWorkflow(raw.workflow)
    if (!w || w.readOnly && (o.settings.commit || o.tracker)) return false
    o.workflow = w
  }
  for (const k of ['earlyReview', 'planFirst', 'requireTests', 'signOff', 'holdBlockers'] as const) if (s[k] !== undefined) o.settings[k] = s[k]
  o.settings.workspace = s.workspace ?? 'shared'
  if (s.extraTurns !== undefined) o.settings.extraTurns = s.extraTurns
  if (s.unattended === true) o.settings.unattended = true
  const u = raw.unattended
  if (u && typeof u === 'object' && integer(u.total) && u.tries && typeof u.tries === 'object') {
    // An entry that does not read counts as used up: a damaged record never gets more tries.
    const tries = Object.entries(u.tries).slice(0, 500).map(([k, n]) => [k.slice(0, 300), integer(n) ? n : 1000] as const)
    o.unattended = { total: u.total, tries: Object.fromEntries(tries) }
    // Shown while a run driven elsewhere waits; whoever drives it next drops it.
    if (integer(u.retryAt)) o.unattended.retryAt = u.retryAt
    if (typeof u.waiting === 'string') o.unattended.waiting = u.waiting.slice(0, 500)
    if (typeof u.unconfirmed === 'string') o.unattended.unconfirmed = u.unconfirmed.slice(0, 1000)
    const r = u.rounds
    if (r && integer(r.was) && r.was <= 5 && o.phases.some(p => p.id === r.phase)) o.unattended.rounds = { phase: r.phase, was: r.was }
  }
  const member = (id: string) => o.personas.some(p => p.id === id)
  for (const [i, p] of raw.personas.entries()) {
    if (p.groupId !== undefined) {
      if (p.role !== 'worker' || !o.workerGroups.some(g => g.id === p.groupId)) return false
      o.personas[i]!.groupId = p.groupId
    }
  }
  const workers = o.personas.filter(p => p.role === 'worker')
  if (workers.length > 8 || o.personas.length - workers.length > 12) return false
  if (o.workerGroups.length) {
    if (workers.some(t => !t.groupId) || o.workerGroups.some(g => workers.filter(p =>
      p.groupId === g.id && p.agent === g.agent && p.model === g.model && p.effort == g.effort).length !== g.count)) return false
    o.settings.parallel = workers.length
  }
  const tasks = o.phases.flatMap(p => p.tasks ?? [])
  if (!unique(tasks, 1152) || !unique(raw.phases.flatMap(p => p.criteria ?? []), 240) ||
    !unique(raw.phases.flatMap(p => p.evidence ?? []), 4800) ||
    !unique(raw.phases.flatMap(p => p.rounds.flatMap(r => r.reviews.flatMap(v => v.findings))), 30000)) return false
  for (const [i, p] of o.phases.entries()) {
    const x = raw.phases[i]!
    if (p.status !== x.status || !integer(x.revision ?? 0) || x.rounds.length !== p.rounds.length ||
      x.tasks?.length !== p.tasks?.length || !validGraph(x.tasks ?? [], x.criteria?.map(c => c.id))) return false
    if (x.revision !== undefined) p.revision = x.revision
    if (integer(x.assignmentRevision)) p.assignmentRevision = x.assignmentRevision
    if (x.assignment !== undefined) {
      if (!validProvenance(x.assignment)) return false
      p.assignment = copy(x.assignment)
    }
    if (x.criteria) {
      if (!unique(x.criteria, 8) || x.criteria.some(c => !text(c.description, 240) || typeof c.required !== 'boolean' ||
        !['pending', 'passed', 'failed', 'unverified'].includes(c.result) || !['manual', 'test', 'review'].includes(c.method))) return false
      p.criteria = copy(x.criteria)
    }
    if (x.changes && changes(x.changes)) p.changes = copy(x.changes)
    if (x.incompleteDiff || x.changes && !p.changes) p.incompleteDiff = true
    if (x.independent === true) p.independent = true
    if (x.earlyReview) {
      if (!integer(x.earlyReview.at) || x.earlyReview.notes !== undefined && !text(x.earlyReview.notes)) return false
      p.earlyReview = copy(x.earlyReview)
    }
    if (x.signOff === true) p.signOff = true
    if (x.stage && o.workflow?.stages.some(s => s.type === x.stage)) p.stage = x.stage
    if (validRunId(x.revisionRequested)) p.revisionRequested = x.revisionRequested
    if (x.closure) {
      if (!integer(x.closure.revision) || !integer(x.closure.at) ||
        x.closure.exception !== undefined && !text(x.closure.exception)) return false
      p.closure = copy(x.closure)
    }
    for (const [j, t] of (p.tasks ?? []).entries()) {
      const a = x.tasks![j]!
      if (t.status !== a.status || t.id !== a.id || (a.persona !== '' || t.status !== 'pending') && !member(a.persona) ||
        a.groupId && !o.workerGroups.some(g => g.id === a.groupId) || a.dispatch && !validRunId(a.dispatch) ||
        a.integration && !['pending', 'integrating', 'integrated', 'conflict'].includes(a.integration) ||
        a.isolated !== undefined && typeof a.isolated !== 'boolean') return false
      if (a.persona === '') t.persona = ''
      if (a.key) t.key = a.key
      if (a.groupId) t.groupId = a.groupId
      if (a.dispatch) t.dispatch = a.dispatch
      if (integer(a.revision)) t.revision = a.revision
      if (a.handoff && member(a.handoff.persona) && text(a.handoff.report, 6000) && integer(a.handoff.at)) t.handoff = copy(a.handoff)
      if (a.assigned && text(a.assigned.model, 256) && text(a.assigned.agent, 40)) t.assigned = copy(a.assigned)
      for (const k of ['dependsOn', 'reads', 'writes', 'criteria', 'resources'] as const) if (a[k]) t[k] = a[k].slice()
      if (integer(a.startedAt)) t.startedAt = a.startedAt
      if (integer(a.endedAt)) t.endedAt = a.endedAt
      if (a.isolated !== undefined) t.isolated = a.isolated
      if (a.integration) t.integration = a.integration
      if (a.resolvedTree !== undefined) {
        if (!a.isolated || typeof a.resolvedTree !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(a.resolvedTree)) return false
        t.resolvedTree = a.resolvedTree
      }
      if (a.changes && changes(a.changes)) t.changes = copy(a.changes)
      if (a.workspace) {
        const w = a.workspace
        if (!a.isolated || ![w.key, w.branch, w.path, w.head, w.base, w.result ?? ''].every(s =>
          text(s, 4096) && !/[\x00-\x1f]/.test(s))) return false
        t.workspace = copy(w)
      }
    }
    for (const [j, r] of p.rounds.entries()) {
      const rr = x.rounds[j]!
      if (rr.rewritten === true) r.rewritten = true
      if (validReviewScope(rr.scope)) r.scope = copy(rr.scope)
      if (rr.reviews.length !== r.reviews.length || r.reviews.length > 11) return false
      for (const [k, v] of r.reviews.entries()) {
        const rv = rr.reviews[k]!
        if (rv.findings.length !== v.findings.length || rv.verdict !== v.verdict) return false
        for (const [l, f] of v.findings.entries()) {
          const old = rv.findings[l]!
          if (f.status !== old.status || f.severity !== old.severity) return false
          const a = old.recheck
          if (a && integer(a.at) && integer(a.round) && a.round > j && text(a.note, 600) &&
            (p.rounds[a.round - 1]?.fixed !== undefined || p.rounds[a.round - 1]?.rewritten) &&
            p.rounds[a.round]?.reviews.some(check => check.persona === v.persona && check.verdict !== 'incomplete' && check.at === a.at)) {
            f.recheck = copy(a)
          } else if (f.status === 'fixed') {
            // A damaged recheck cannot stand in for the owner's confirmation.
            f.status = 'open'
            o.observationsPartial = true
          }
        }
      }
    }
    if (x.evidence) {
      if (!unique(x.evidence, 200) || x.evidence.some(e => !integer(e.at) || !integer(e.revision) || !text(e.summary, 2000) ||
        !['agent', 'manual', 'tool', 'reviewer'].includes(e.source) || !validRunId(e.actor) ||
        e.task && !p.tasks?.some(t => t.id === e.task) || e.command && !text(e.command, 2000))) return false
      p.evidence = x.evidence.map(e => {
        const { observation, ...base } = e
        const result: Evidence = copy(base)
        if (!validProcessResult(e) || observation && (e.source !== 'tool' || !e.command)) {
          // A stripped tool observation must not become a legacy exit-zero pass.
          delete result.exit
          if (e.source !== 'tool' || e.stale !== undefined && typeof e.stale !== 'boolean') result.stale = true
          o.observationsPartial = true
        } else if (observation) result.observation = copy(observation)
        if (e.file) result.file = files([e.file])[0]
        if (e.revision !== (p.revision ?? 0) || e.file && !result.file) result.stale = true
        return result
      })
    }
    // Derive the verdict only after restoring the full evidence sequence.
    for (const c of p.criteria ?? []) if (c.method === 'test') c.result = criterionState(p, c)
  }
  restoreAttempts(o, raw)
  if (raw.messages) {
    if (!unique(o.messages ?? [], 50)) return false
    for (const x of o.messages ?? []) {
      const m = raw.messages.find(m => m?.id === x.id)!
      if (m.id !== x.id || m.sender && !member(m.sender) || m.recipient && m.recipient !== 'team' && !member(m.recipient) ||
        m.delivered && (!Array.isArray(m.delivered) || m.delivered.length > 20 || !m.delivered.every(member))) return false
      if (m.recipient) x.recipient = m.recipient
      if (m.sender) x.sender = m.sender
      if (validRunId(m.task)) x.task = m.task
      if (validRunId(m.batch)) x.batch = m.batch
      if (m.delivered) x.delivered = m.delivered.slice()
      if (m.attachments) x.attachments = files(m.attachments)
    }
  }
  if (raw.decisions) {
    if (!unique(raw.decisions, 200) || raw.decisions.some(d => !integer(d.at) || !integer(d.revision) || !text(d.question, 2000) ||
      !['pending', 'answered', 'cancelled'].includes(d.status) || !['plan', 'question', 'closure', 'dependency', 'publication'].includes(d.kind) ||
      d.options && (!Array.isArray(d.options) || d.options.length > 8 || !d.options.every(s => text(s, 200))) ||
      d.answer !== undefined && !text(d.answer) || d.persona && !member(d.persona) ||
      d.adviser && !member(d.adviser) || d.attempted !== undefined && !integer(d.attempted) ||
      d.deliveredAt !== undefined && !integer(d.deliveredAt) ||
      d.action !== undefined && !['approve', 'answer', 'changes', 'accept', 'draft', 'clarify'].includes(d.action) ||
      d.status === 'pending' && (d.phase && !o.phases.some(p => p.id === d.phase) || d.task && !tasks.some(t => t.id === d.task)))) return false
    o.decisions = copy(raw.decisions)
    for (const d of o.decisions) if (d.attachments) d.attachments = files(d.attachments)
  }
  if (raw.plan) {
    const a = raw.plan
    if (!integer(a.revision) || a.approved !== undefined && a.approved !== a.revision ||
      !Array.isArray(a.history) || a.history.length > 6 || a.history.some(h =>
        !integer(h.revision) || !unique(h.phases, 24) || h.phases.some(p => !text(p.title, 120) || !text(p.goal, 1500)))) return false
    if (a.refresh !== undefined && (!Array.isArray(a.refresh) || !a.refresh.length || a.refresh.length > 24 ||
      a.approved !== undefined || a.request || new Set(a.refresh).size !== a.refresh.length ||
      a.refresh.some(id => !o.phases.some(p => p.id === id && p.assignment)))) return false
    o.plan = copy(a)
    for (const h of o.plan.history) h.phases = h.phases.map(snapshot)
  }
  if (raw.batches) {
    if (!unique(raw.batches, 30) || !unique(raw.batches.flatMap(b => b.items), 900) || raw.batches.some(b =>
      !integer(b.at) || b.delegated && !o.phases.some(p => p.id === b.delegated) || b.items.length > 30 || b.items.some(i => !validFeedback(o, i) ||
        !['open', 'addressed', 'verified', 'dismissed'].includes(i.status)))) return false
    o.batches = copy(raw.batches)
    for (const b of o.batches) for (const i of b.items) {
      if (i.attachments) i.attachments = files(i.attachments)
      if (i.responseAttachments) i.responseAttachments = files(i.responseAttachments)
    }
  }
  return true
}

/** Comparison snapshots are inert. Never duplicate worktree data, chats or private attachments into history. */
export function snapshot(p: Phase): Phase {
  return { id: p.id, title: p.title, goal: p.goal, status: p.status, rounds: [], checks: p.checks?.slice(),
    tasks: p.tasks?.map(t => ({ id: t.id, title: t.title, brief: t.brief, persona: t.persona, status: t.status,
      key: t.key, dependsOn: t.dependsOn?.slice(), reads: t.reads?.slice(), writes: t.writes?.slice() })) }
}
