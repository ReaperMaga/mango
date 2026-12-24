import type { Attachment } from '../types/chat.ts'
import type { Decision, DecisionAction, Evidence, FeedbackItem, Orchestration, Phase, PhaseTask } from '../types/orchestration.ts'
import { assignmentDue, dueReviewers, findingBlocks, MAX_REVIEW_ROUNDS, reviewersOf, supersedeTask } from './orchestration.ts'
import { owedRechecks } from './runReviewImpact.ts'
import { managed } from './executionPolicy.ts'
import { managedReviewComplete } from './orchestrationWorkflow.ts'
import { recordId, requiredStages, stageGuide, validRunId, workflowProblems } from './runWorkflow.ts'
import { assignmentProvenance } from './runAssignments.ts'
import { safeScope, validGraph } from './runTasks.ts'
import { criterionPasses, exitedRun, matchesTest, observedTestCommand } from './criterionEvidence.ts'

export function syncCriteria(o: Orchestration, p: Phase, supplied = p.criteria) {
  if (!o.format) return
  const checks = [...new Set(p.checks ?? [])]
  p.criteria = checks.map(description => {
    const current = p.criteria?.find(c => c.description === description)
    if (current) return current
    const automated = observedTestCommand(description)
    return { id: recordId('c'), description, method: automated ? 'test' : 'manual', required: false, result: 'pending' }
  })
  // Only an unchanged description can carry a task reference across a revision.
  for (const t of p.tasks ?? []) if (t.criteria) {
    t.criteria = t.criteria.flatMap(id => {
      const description = supplied?.find(c => c.id === id)?.description
      const current = p.criteria?.find(c => c.id === id || c.description === description)
      return current ? [current.id] : []
    })
  }
}

/** The current round limit can be raised, but the absolute cap cannot. */
export function canRequestRewrite(o: Orchestration, phase: Phase): boolean {
  return !reviewersOf(o).length || phase.rounds.length < MAX_REVIEW_ROUNDS
}

/** A pending rebuild or a saved rebuild still awaiting its first independent review. */
export function rewriteBlocked(o: Orchestration, p: Phase) {
  return p.waived === undefined && !canRequestRewrite(o, p) && (p.summary === undefined || !!p.revisionRequested || !!p.rounds.at(-1)?.rewritten)
}

export const REWRITE_LIMIT = 'All five review rounds are used. Start a new run with the outstanding requirements.'

export function revisePhase(o: Orchestration, p: Phase) {
  invalidate(p)
  // New requirements are proven anew, unless no review round is left to do it with.
  if (canRequestRewrite(o, p)) delete p.waived
  const i = o.phases.indexOf(p)
  for (const t of p.tasks ?? []) if (t.status === 'done' && t.isolated) supersedeTask(o, i, t)
  delete p.summary
  delete p.screenshot
  if (p.delivery) {
    delete p.delivery.validation
    delete p.delivery.ciPassedHead
    delete p.delivery.round
  }
  for (const d of o.decisions ?? []) {
    if (d.kind === 'closure' && d.phase === p.id && d.status === 'pending') d.status = 'cancelled'
  }
}

export function invalidate(p: Phase) {
  p.revision = (p.revision ?? 0) + 1
  delete p.closure
  for (const e of p.evidence ?? []) e.stale = true
  for (const c of p.criteria ?? []) if (c.result !== 'pending') c.result = 'unverified'
}

export function recordEvidence(p: Phase, data: Omit<Evidence, 'id' | 'revision'>) {
  const c = p.criteria?.find(c => c.id === data.criterion)
  if (data.criterion && !c || !data.summary.trim()) return
  const list = p.evidence ??= []
  if (list.length >= 200) return
  if (c) {
    for (const older of list) if (older.criterion === c.id) older.stale = true
    if (c.method === 'test' && data.source === 'tool' && matchesTest(c, data) && exitedRun(data) && !data.stale) c.result = data.exit === 0 ? 'passed' : 'failed'
    else if (data.source === 'manual' && c.method === 'manual' || data.source === 'reviewer' && c.method === 'review') c.result = 'passed'
    else c.result = 'unverified'
  }
  list.push({ ...data, id: recordId('e'), revision: p.revision ?? 0, summary: data.summary.slice(0, 2000) })
}

export function confirmCriterion(o: Orchestration, p: Phase, criterionId: string, summary: string, files: Attachment[] = []) {
  const c = p.criteria?.find(c => c.id === criterionId)
  if (!o.phases.includes(p) || p.status === 'done' || !c || c.method !== 'manual' || !summary.trim() || files.length > 10) return false
  recordEvidence(p, { actor: 'user', source: 'manual', criterion: c.id, at: Date.now(), summary, file: files[0] })
  for (const file of files.slice(1)) recordEvidence(p, { actor: 'user', source: 'manual', at: Date.now(), summary, file })
  return c.result === 'passed'
}

export function closureHolds(o: Orchestration, p: Phase, signingOff = false): string[] {
  if (!o.format || p.skipped || p.waived !== undefined) return []
  if (rewriteBlocked(o, p)) return [REWRITE_LIMIT]
  const first = p.rounds.findLastIndex(r => r.rewritten) + 1
  if (first && reviewersOf(o).some(w => !p.rounds[first]?.reviews.some(v => v.persona === w.id))) {
    return ['Review required after rewrite. Increase review rounds to continue.']
  }
  if (owedRechecks(o, p, r => dueReviewers(o, p, r)).length) return ['Recheck required after the fix. Increase review rounds to continue.']
  if (p.closure?.revision === (p.revision ?? 0) && p.closure.exception) return []
  const holds: string[] = []
  for (const c of p.criteria ?? []) {
    if (!c.required && !(o.settings.requireTests && c.method === 'test')) continue
    if (!criterionPasses(p, c)) holds.push(c.description)
  }
  if (o.settings.requireTests) {
    const tests = new Map<string, Evidence>()
    for (const e of p.evidence ?? []) if (e.source === 'tool' && !e.stale && e.revision === (p.revision ?? 0)) {
      tests.set(e.command ?? e.criterion ?? '', e)
    }
    if (!tests.size && !p.criteria?.some(c => c.method === 'test')) holds.push('Required tests have no current result')
    for (const e of tests.values()) {
      // Linked test criteria were checked above. A dangling reference or a
      // tool result linked to a manual criterion cannot stand in for a test.
      if (e.criterion && p.criteria?.some(c => c.id === e.criterion && c.method === 'test')) continue
      if (e.criterion || !e.command || !observedTestCommand(e.command) || !exitedRun(e) || e.exit !== 0) holds.push(e.summary)
    }
  }
  if (o.settings.holdBlockers !== false) {
    for (const r of p.rounds) for (const v of r.reviews) for (const f of v.findings) {
      if (f.status === 'open' && findingBlocks(o, v.persona, f)) holds.push(f.title)
    }
  }
  for (const b of o.batches ?? []) for (const item of b.items) {
    if ((!item.phase || item.phase === p.id) && ['open', 'addressed'].includes(item.status)) holds.push(item.text.slice(0, 120))
  }
  if (!signingOff && (o.settings.signOff || p.signOff) && p.closure?.revision !== (p.revision ?? 0)) holds.push('Phase sign-off required')
  return holds
}

export function ask(o: Orchestration, input: Omit<Decision, 'id' | 'at' | 'status'>, now: number) {
  const list = o.decisions ??= []
  const pending = list.find(d => d.status === 'pending' && d.kind === input.kind && d.phase === input.phase && d.task === input.task)
  if (pending && pending.revision === input.revision && pending.question === input.question) return pending
  if (pending) pending.status = 'cancelled'
  if (list.length >= 200) {
    // A run nobody watches must not stop at the length of its history.
    const old = o.settings.unattended ? list.findIndex(d => d.status !== 'pending' && d.id !== o.plan?.request && !o.phases.some(p => p.revisionRequested === d.id)) : -1
    if (old < 0) return
    list.splice(old, 1)
  }
  const d: Decision = { ...input, status: 'pending', id: recordId('d'), at: now }
  list.push(d)
  return d
}

export function awaitingPlan(o: Orchestration) {
  return !!o.settings.planFirst && (!o.plan || o.plan.approved !== o.plan.revision)
}

/** Keep user references valid across a replacement, including dropped scopes.
 * A matching task key identifies a successor only within the original phase.
 * Without one the feedback stays open on its phase, or on the run. */
export function reconcileScopes(o: Orchestration, previous: Phase[]) {
  for (const old of previous) {
    const phase = o.phases.find(p => p.id === old.id)
    if (phase === old) continue
    for (const batch of o.batches ?? []) {
      if (!phase && batch.delegated === old.id) delete batch.delegated
      for (const item of batch.items) {
        if (item.phase !== old.id) continue
        if (!phase) delete item.phase
        if (item.evidence && !phase?.evidence?.some(e => e.id === item.evidence)) delete item.evidence
      }
    }
    for (const t of old.tasks ?? []) {
      const successor = phase?.tasks?.find(x => x.id === t.id || t.key && x.key === t.key)
      if (successor === t) continue
      if (o.tracker && t.issue && !t.issueClosed) {
        if (successor && !successor.issue) {
          successor.issue = t.issue
          successor.issueStale = true
        } else if (!successor && !o.tracker.dropped?.some(x => x.number === t.issue!.number)) {
          (o.tracker.dropped ??= []).push(t.issue)
        }
      }
      for (const b of o.batches ?? []) for (const item of b.items) {
        if (item.task !== t.id) continue
        if (successor) item.task = successor.id
        else delete item.task
      }
      for (const m of o.messages ?? []) if (m.task === t.id) {
        if (successor) m.task = successor.id
        else delete m.task
      }
    }
  }
  for (const d of o.decisions ?? []) if (d.status === 'pending' && d.phase) {
    const p = o.phases.find(x => x.id === d.phase)
    if (!p || d.task && !p.tasks?.some(t => t.id === d.task)) d.status = 'cancelled'
  }
}

export function askPlan(o: Orchestration, now: number) {
  if (!o.plan || o.plan.refresh?.length) return
  ask(o, { kind: 'plan', revision: o.plan.revision, question: 'Review and approve the proposed plan.' }, now)
}

export function propose(o: Orchestration, now: number, previous?: Phase[], revalidate = false) {
  if (!o.settings.planFirst) return
  const history = o.plan?.history ?? []
  if (previous && o.plan) history.push({ revision: o.plan.revision, phases: JSON.parse(JSON.stringify(previous)) })
  // An edited requirement is not a new split. Keep the old signatures until
  // the lead has actually replaced stale scopes in a read-only turn.
  for (const p of o.phases) if (p.status === 'pending') p.tasks ??= []
  const refresh = revalidate ? o.phases.filter(p => p.assignment && assignmentDue(o, p)).map(p => p.id) : []
  for (const d of o.decisions ?? []) if (d.kind === 'plan' && d.status === 'pending') d.status = 'cancelled'
  o.plan = { revision: (o.plan?.revision ?? 0) + 1, history: history.slice(-6), ...(refresh.length ? { refresh } : {}) }
  askPlan(o, now)
}

export function validProposal(o: Orchestration, phases: Phase[]) {
  if (!Array.isArray(phases) || !phases.length || phases.length > 24 ||
    phases.some(p => !p || typeof p !== 'object') || new Set(phases.map(p => p.id)).size !== phases.length) return false
  const ids = new Set<string>()
  for (const p of phases) {
    const guide = stageGuide(o, p)
    if (!validRunId(p.id) || typeof p.title !== 'string' || !p.title.trim() || p.title.length > 120 ||
      typeof p.goal !== 'string' || !p.goal.trim() || p.goal.length > 1500 ||
      p.tasks !== undefined && (!Array.isArray(p.tasks) || p.tasks.some(t => !t || typeof t !== 'object')) ||
      p.criteria !== undefined && (!Array.isArray(p.criteria) || p.criteria.some(c => !c || !validRunId(c.id))) ||
      guide?.explicitWorkers && (!p.tasks?.length || !o.personas.some(w => w.role === 'worker')) ||
      guide?.forbidWorkers && !!p.tasks?.length ||
      !validGraph(p.tasks ?? [], p.criteria?.map(c => c.id))) return false
    for (const t of p.tasks ?? []) {
      if (ids.has(t.id) || typeof t.title !== 'string' || typeof t.brief !== 'string' ||
        !t.title.trim() || !t.brief.trim() || t.title.length > 120 || t.brief.length > 3000 ||
        t.groupId && !o.workerGroups?.some(g => g.id === t.groupId)) return false
      ids.add(t.id)
    }
  }
  return true
}

/** Copy only editable proposal fields. In particular, a remote edit cannot set worktree paths, issues or results. */
export function editPlan(o: Orchestration, revision: number, phases: Phase[]): boolean {
  if (!awaitingPlan(o) || o.plan?.revision !== revision || o.plan.request || o.plan.refresh || !validProposal(o, phases)) return false
  const locked = o.phases.filter(p => p.status !== 'pending')
  if (locked.some((p, i) => phases[i]?.id !== p.id)) return false
  const next = [...locked]
  for (const input of phases.slice(locked.length)) {
    const old = o.phases.find(p => p.id === input.id)
    if ((input.tasks?.length ?? 0) > 8 || input.checks !== undefined && (!Array.isArray(input.checks) || input.checks.length > 4 ||
      input.checks.some(c => typeof c !== 'string' || !c.trim() || c.length > 240))) return false
    const p: Phase = { ...old, id: input.id, title: input.title, goal: input.goal, status: 'pending', rounds: [],
      independent: input.independent === true && next.length > 0,
      checks: input.checks?.slice(), signOff: !!input.signOff, tasks: input.tasks?.map(t => ({
        id: t.id, key: t.key, title: t.title, brief: t.brief, reads: t.reads?.slice(), writes: t.writes?.slice(),
        resources: t.resources?.slice(), dependsOn: t.dependsOn?.slice(), groupId: t.groupId, criteria: t.criteria?.slice(),
        persona: '', status: 'pending',
      })) ?? [] }
    if (p.issue) p.issueStale = true
    syncCriteria(o, p)
    next.push(p)
  }
  const workflow = requiredStages(o)
  if (!validProposal(o, next) || workflow && workflowProblems(workflow, next).length) return false
  for (const p of o.phases) if (o.tracker && p.issue && !next.some(x => x.id === p.id)) (o.tracker.dropped ??= []).push(p.issue)
  if (o.tracker) o.tracker.stale = true
  const previous = o.phases
  o.phases = next
  reconcileScopes(o, previous)
  for (const p of next.slice(locked.length)) p.assignment = assignmentProvenance(o, p)
  propose(o, Date.now(), previous)
  return true
}

export function answerDecision(o: Orchestration, id: string, revision: number, answer: string, action: DecisionAction, attachments: Attachment[] = []): boolean {
  const d = o.decisions?.find(x => x.id === id)
  const now = Date.now()
  if (!d || d.status !== 'pending' || d.revision !== revision || typeof answer !== 'string' || answer.length > 4000 ||
    !['approve', 'answer', 'changes', 'accept', 'draft', 'clarify'].includes(action) || attachments.length > 10 ||
    !['approve', 'draft'].includes(action) && !answer.trim()) return false
  const p = o.phases.find(x => x.id === d.phase)
  if (d.kind === 'publication') {
    const intent = o.tracker?.creating
    if (!intent || intent.at !== revision || action !== 'answer') return false
    const candidate = answer.trim().replace(/^#/, '')
    if (candidate.toLowerCase() === 'retry') delete o.tracker!.creating
    else if (/^[1-9]\d{0,9}$/.test(candidate) && Number(candidate) <= 2147483647) intent.candidate = Number(candidate)
    else return false
  } else if (d.kind === 'plan') {
    if (!o.plan || o.plan.refresh || o.plan.revision !== revision || !awaitingPlan(o)) return false
    if (action === 'approve') {
      if (!validProposal(o, o.phases)) return false
      o.plan.approved = revision
    } else if (action === 'draft' && !o.phases.some(p => p.status !== 'pending' || p.issue)) {
      o.status = 'draft'
      delete o.startedAt
      delete o.waiting
      delete o.note
    } else if (action === 'changes' || action === 'clarify') o.plan.request = id
    else return false
  } else {
    if (!p || p.status === 'done') return false
    if (d.kind === 'closure') {
      if ((p.revision ?? 0) !== revision || rewriteBlocked(o, p)) return false
      if (action === 'approve' && closureHolds(o, p, true).length) return false
      if ((action === 'approve' || action === 'accept') && managed(o) && !managedReviewComplete(o, p)) return false
      if (action === 'changes' || action === 'clarify') {
        if (!canRequestRewrite(o, p)) return false
        revisePhase(o, p)
        p.revisionRequested = id
      } else if (action === 'accept' || action === 'approve') p.closure = { at: now, revision, ...(action === 'accept' ? { exception: answer } : {}) }
      else return false
    } else if (action !== 'answer' && action !== 'clarify') return false
    else if (d.kind === 'dependency') {
      const failed = p.tasks?.find(t => t.status === 'failed' && p.tasks?.some(x => x.status === 'pending' && x.dependsOn?.includes(t.id)))
      if (!failed) return false
      failed.handoff ??= { at: now, persona: failed.persona, report: failed.report ?? 'Failed prerequisite' }
      failed.status = 'pending'
      delete failed.endedAt
      d.task = failed.id
    }
  }
  Object.assign(d, { status: 'answered', answer, action, answeredAt: now, attachments })
  o.updatedAt = now
  return true
}

export function taskQuestion(o: Orchestration, p: Phase, t: PhaseTask, block: Record<string, unknown>, now: number) {
  if (typeof block.question !== 'string' || !block.question.trim() || block.question.length > 2000 ||
    (o.decisions?.filter(d => d.phase === p.id && d.kind === 'question').length ?? 0) >= 20) return false
  const options = Array.isArray(block.options) ? block.options.filter(x => typeof x === 'string').slice(0, 8).map(x => x.slice(0, 200)) : []
  const d = ask(o, { kind: 'question', phase: p.id, task: t.id, persona: t.persona, question: block.question, options,
    revision: (o.decisions?.length ?? 0) + 1 }, now)
  if (!d) return false
  if (block.recipient && block.recipient !== t.persona && o.personas.some(x => x.id === block.recipient) &&
    (o.settings.extraTurns ?? 0) > 0) d.adviser = String(block.recipient)
  t.status = 'pending'
  return true
}

export function validFeedback(o: Orchestration, item: FeedbackItem) {
  const phase = o.phases.find(p => p.id === item.phase)
  const fields = [item.x, item.y, item.width, item.height]
  return validRunId(item.id) && typeof item.text === 'string' && !!item.text.trim() && item.text.length <= 4000 &&
    ['low', 'normal', 'high'].includes(item.priority) && (!item.phase || phase) &&
    (!item.task || phase?.tasks?.some(t => t.id === item.task)) &&
    (!item.evidence || phase?.evidence?.some(e => e.id === item.evidence)) &&
    (!item.path || safeScope(item.path)) && (!item.side || ['before', 'after'].includes(item.side)) &&
    (item.start === undefined || Number.isInteger(item.start) && item.start > 0) &&
    (item.end === undefined || Number.isInteger(item.end) && item.end >= (item.start ?? 1)) &&
    fields.every(n => n === undefined || Number.isFinite(n) && n >= 0 && n <= 1) &&
    (item.x ?? 0) + (item.width ?? 0) <= 1 && (item.y ?? 0) + (item.height ?? 0) <= 1
}

export function confirmFeedback(o: Orchestration, id: string, reason?: string): boolean {
  const item = o.batches?.flatMap(b => b.items).find(x => x.id === id)
  if (!item || ['verified', 'dismissed'].includes(item.status)) return false
  if (reason?.trim()) {
    item.status = 'dismissed'
    item.response = reason.slice(0, 2000)
  } else if (item.status === 'addressed') item.status = 'verified'
  else return false
  return true
}
