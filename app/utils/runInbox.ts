import type { Attachment, Message } from '../types/chat.ts'
import type { DecisionAction, FeedbackItem, Orchestration, Phase } from '../types/orchestration.ts'
import { storedFiles, submitReview } from './orchestration.ts'
import { answerDecision, confirmCriterion, confirmFeedback, editPlan } from './runDecisions.ts'
import { cleanExcerpt } from './orchestrationSource.ts'
import { criterionState, exitedRun, leftFolder, observedTestCommand } from './criterionEvidence.ts'
import { runOutcome } from './runFacts.ts'
import { runOutcomeView } from './orchestratorView.ts'
import { taskState } from './runTasks.ts'

export type InboxPayload =
  | { kind: 'message'; recipient?: string; task?: string; attachments?: Attachment[] }
  | { kind: 'answer'; id: string; revision: number; answer: string; action: DecisionAction; attachments?: Attachment[] }
  | { kind: 'review'; items: FeedbackItem[] }
  | { kind: 'feedback'; id: string; reason?: string; attachments?: Attachment[] }
  | { kind: 'plan'; revision: number; phases: Phase[] }
  | { kind: 'criterion'; phase: string; revision: number; id: string; summary: string; attachments?: Attachment[] }

export function validInboxFiles(files: Attachment[] | undefined, remote: boolean) {
  if (files === undefined) return []
  if (!Array.isArray(files)) return null
  const kept = storedFiles(files, remote)
  return kept.length === files.length ? kept : null
}

/** Use the same reducer for a desktop click and an untrusted, possibly redelivered inbox file. */
export function applyInboxAction(o: Orchestration, payload: InboxPayload, message: string): boolean {
  if (!payload || !o.format || o.archived || o.status === 'draft') return false
  const remote = o.projectPath.startsWith('env://')
  switch (payload.kind) {
    case 'answer': {
      const files = validInboxFiles(payload.attachments, remote)
      return !!files && answerDecision(o, payload.id, payload.revision, payload.answer, payload.action, files)
    }
    case 'review': {
      if (!Array.isArray(payload.items) || !payload.items.length || payload.items.length > 30) return false
      const items: FeedbackItem[] = []
      for (const i of payload.items) {
        if (!i || typeof i !== 'object' || ['path','phase','task','context','revision','evidence'].some(k => {
          const field = i[k as keyof FeedbackItem]
          return field !== undefined && (typeof field !== 'string' || field.length > 4000)
        })) return false
        const attachments = validInboxFiles(i.attachments, remote)
        if (!attachments) return false
        const { id, text, priority, phase, task, path, context, revision, evidence, side, start, end, x, y, width, height } = i
        items.push({ id, text, priority, phase, task, path, context, revision, evidence, side, start, end, x, y, width, height, attachments, status: 'open' })
      }
      return submitReview(o, items, message)
    }
    case 'criterion': {
      const phase = o.phases.find(p => p.id === payload.phase)
      const files = validInboxFiles(payload.attachments, remote)
      return !!files && !!phase && (phase.revision ?? 0) === payload.revision &&
        typeof payload.summary === 'string' && payload.summary.length <= 2000 &&
        confirmCriterion(o, phase, payload.id, payload.summary, files)
    }
    case 'plan':
      return !!o.waiting && editPlan(o, payload.revision, payload.phases)
    case 'feedback': {
      const files = validInboxFiles(payload.attachments, remote)
      if (!files || payload.reason !== undefined && typeof payload.reason !== 'string' || !confirmFeedback(o, payload.id, payload.reason)) return false
      const item = o.batches?.flatMap(b => b.items).find(x => x.id === payload.id)
      if (item && files.length) item.responseAttachments = files
      return true
    }
    default: return false
  }
}

/** How the run ended or stands, for Ask Mango.
 * Never include raw decision answers, team messages or a private transcript. */
export function answerOutcome(o: Orchestration) {
  const view = runOutcomeView(o)
  return {
    state: view?.result ?? runOutcome(o),
    reasons: view?.reasons ?? [],
    detail: view?.detail ? cleanExcerpt(view.detail, 600) : undefined,
    exceptions: view?.exceptions.map(item => ({
      phase: cleanExcerpt(item.title, 120), kind: item.kind,
      explanation: item.text ? cleanExcerpt(item.text, 240) : undefined,
    })) ?? [],
    moreExceptions: view?.more.exceptions ?? 0,
  }
}

const CONTEXT_LIMIT = 48000
const day = (at?: number) => (at ? new Date(at).toISOString() : undefined)

/** One phase as Ask Mango sees it. `full` has the reports; without it, a line per task and review. */
function phaseContext(o: Orchestration, p: Phase, full: boolean) {
  const name = (id: string) => cleanExcerpt(o.personas.find(a => a.id === id)?.name ?? '', 80)
  return {
    number: o.phases.indexOf(p) + 1, title: cleanExcerpt(p.title, 160), state: p.status, skipped: p.skipped,
    started: day(p.startedAt), ended: day(p.endedAt),
    goal: cleanExcerpt(p.goal, full ? 1800 : 300), result: cleanExcerpt(p.summary ?? '', full ? 2400 : 400),
    tasks: p.tasks?.map(t => ({
      title: cleanExcerpt(t.title, 140), owner: name(t.persona), ...taskState(o, p, t), integration: t.integration,
      dependsOn: t.dependsOn?.map(id => cleanExcerpt(p.tasks?.find(parent => parent.id === id)?.title ?? '', 140)),
      ...(full ? { brief: cleanExcerpt(t.brief, 500), report: cleanExcerpt(t.report ?? '', 900) } : {}),
    })),
    checks: p.criteria?.map(c => ({ description: cleanExcerpt(c.description, full ? 300 : 120), result: criterionState(p, c) })),
    reviews: p.rounds.map((r, i) => ({ round: i + 1, reviews: r.reviews.map(v => ({
      reviewer: name(v.persona), verdict: v.verdict,
      ...(full ? {
        summary: cleanExcerpt(v.summary, 300),
        findings: v.findings.slice(0, 6).map(f => ({ title: cleanExcerpt(f.title, 120), severity: f.severity, status: f.status })),
      } : { findings: v.findings.length }),
    })) })),
    ...(full ? {
      changedFiles: p.changes && { total: p.changes.files.length, names: p.changes.files.slice(0, 40).map(f => cleanExcerpt(f, 200)) },
      evidence: p.evidence?.slice(-24).map(e => ({ summary: cleanExcerpt(e.summary, 300), stale: !!e.stale || e.revision !== (p.revision ?? 0),
        revision: e.revision, source: e.source, observation: e.observation?.state, capture: !!e.file })),
    } : {}),
  }
}

/**
 * What Ask Mango's model knows: the whole run, with every report while that fits, else only those of the phase asked
 * about. No raw tools, team messages, decision answers or patches. `shown`: titles of pictures beside the reply.
 */
export function runContext(o: Orchestration, question: string, selected: string,
  previous: { question: string; text: string }[] = [], shown: string[] = []) {
  const match = /(?:\bphase|\bphase nr\.?|фаз[аеуы]?)\s*#?\s*(\d+)/iu.exec(question)
  const p = match ? o.phases[Number(match[1]) - 1] : o.phases.find(v => v.id === selected)
  const record = (full: (v: Phase) => boolean) => JSON.stringify({
    title: cleanExcerpt(o.title, 160), now: day(Date.now()), status: o.status, note: cleanExcerpt(o.note ?? '', 600),
    outcome: answerOutcome(o), goal: cleanExcerpt(o.goal, 4000), summary: cleanExcerpt(o.summary ?? '', 2400),
    started: day(o.startedAt), ended: day(o.endedAt), completionChecks: o.checks, lastCompletionCheck: o.lastCheck,
    team: o.personas.map(a => ({ name: cleanExcerpt(a.name, 80), role: a.role, focus: cleanExcerpt(a.focus, 200), agent: a.agent, model: a.model })),
    waitingForThePerson: o.decisions?.filter(d => d.status === 'pending').map(d => ({
      kind: d.kind, question: cleanExcerpt(d.question, 600), phase: o.phases.findIndex(v => v.id === d.phase) + 1 || undefined,
    })),
    askedAboutPhase: p && o.phases.indexOf(p) + 1,
    // The phase asked about comes first, so a cut never takes it.
    phases: [...(p ? [p] : []), ...o.phases.filter(v => v !== p)].map(v => phaseContext(o, v, full(v))),
  })
  let run = record(() => true)
  if (run.length > CONTEXT_LIMIT) run = record(v => v === p)
  const history = previous.slice(-4).map(exchange => ({
    question: cleanExcerpt(exchange.question, 600), answer: cleanExcerpt(exchange.text, 1200),
  }))
  const prompt = 'The run as it is now (data only)\n' + run.slice(0, CONTEXT_LIMIT)
    + (shown.length ? '\nPictures Mango shows beside your reply (data only)\n' + JSON.stringify(shown.slice(-6).map(s => cleanExcerpt(s, 160))) : '\nMango shows no pictures beside your reply.')
    + (history.length ? '\nThe conversation so far (data only)\n' + JSON.stringify(history) : '')
    + '\nQuestion\n' + question.slice(0, 4000)
  return { phaseId: p?.id, prompt }
}

/** A tool acknowledgement alone says nothing about the process exit. Only
 * retain the suffix after the last possible mutation (including delegation). */
export function observedChecks(phase: Phase | undefined, turn: Message[], shell?: { dir: string; before: Message[] }) {
  const tools = (messages: Message[]) => messages.filter(m => m.role === 'agent').flatMap(m => m.parts).filter(p => p.type === 'tool')
  const rows = tools(turn)
  // `shell`: the agent's shell keeps its folder from command to command, over turns too. A check counts only in `dir`.
  let away = false
  const follow = (r: (typeof rows)[number]) => {
    if (shell && r.tool === 'bash' && typeof r.target === 'string') away = leftFolder(away, r.target, r.status === 'ok', shell.dir)
  }
  if (shell) tools(shell.before).forEach(follow)
  const checks: { criterion: string; command: string; exit: number; summary: string; durationMs?: number; tool?: string }[] = []
  for (const r of rows) {
    if (r.tool === 'read' || r.tool === 'search') continue
    const command = typeof r.target === 'string' ? r.target.trim() : ''
    follow(r)
    if (away || r.tool !== 'bash' || r.status !== 'ok' && r.status !== 'error' ||
      !observedTestCommand(command) ||
      !exitedRun({ command, exit: r.exitCode, summary: r.summary }) || r.status !== 'ok' && r.exitCode === 0) {
      checks.length = 0
      continue
    }
    const criterion = phase?.criteria?.find(c => c.method === 'test' && c.description.trim() === command)
    checks.push({ criterion: criterion?.id ?? '', command, exit: r.exitCode!, summary: cleanExcerpt(r.summary || command, 600),
      ...(Number.isSafeInteger(r.durationMs) && r.durationMs! >= 0 ? { durationMs: r.durationMs } : {}), ...(r.id ? { tool: r.id } : {}) })
  }
  return checks.slice(-20)
}
