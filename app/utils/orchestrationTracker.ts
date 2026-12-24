/**
 * Planning on GitHub (`Orchestration.tracker`): what Mango writes to the project's issues and what it reads back, as
 * plain functions. Mango writes the plan itself, deterministically (the agents never touch the issues): one issue per
 * phase, then the run's own issue with the phases as a task list; a comment and a close when a phase or the run is done.
 * Before a phase starts its issue is read once: an edited title or goal is taken over, an issue the person closed skips
 * the phase, and comments by the project's people (write access) become notes for the lead.
 *
 * Security: issue text is untrusted and may reach an agent running in Full auto. Only comments whose author has write
 * access (`OWNER`, `MEMBER`, `COLLABORATOR`) are read, never Mango's own (its marker), and everything is cut to size.
 * Prompts present them as the people's notes, not as instructions from Mango (`promptFor`).
 *
 * Plain TypeScript, runnable in Node (`tests/orchestrationTracker.test.ts`); the engine calls these at its sync points
 * (`utils/orchestrationEngine.ts`), the store gives it the `gh` commands.
 */

import type { IssueRef, Orchestration, Phase, PhaseTask } from '../types/orchestration.ts'
import { awaitingPlan, propose, revisePhase, syncCriteria } from './runDecisions.ts'
import { stageChecks, stageGoal, stageGuide } from './runWorkflow.ts'
import { cleanExcerpt } from './orchestrationSource.ts'
import { ISSUE_PREFIX, parseRepo, findingsOf, phaseChecks, recordIncomplete, titleOf } from './orchestration.ts'

export { normalizeIssueRef, parseRepo, repoText as repoName } from './orchestration.ts'

/** What the engine needs to write and read issues (the store's `gh_issue_*` commands; a fake in tests). */
export interface TrackerDeps {
  create(title: string, body: string, labels: string[]): Promise<IssueRef>
  comment(number: number, body: string): Promise<void>
  /** `notPlanned`: closed as not planned (a phase a revised plan dropped), not as completed. */
  close(number: number, notPlanned?: boolean): Promise<void>
  /** Replaces the issue's body, and its title when one is given. */
  edit(number: number, body: string, title?: string): Promise<void>
  read(number: number): Promise<IssueThread>
  /** The newest issue whose body carries `marker` (`creationMarker`), or null when none does; rejects when it cannot tell. */
  find?(marker: string): Promise<IssueRef | null>
}

/** An issue with its comments, as `gh_issue_read` returns it. */
export interface IssueThread {
  number: number
  url: string
  title: string
  body: string
  state: 'open' | 'closed'
  comments: IssueComment[]
}

export interface IssueComment {
  author: string
  /** GitHub's `authorAssociation`: `OWNER`, `MEMBER`, `COLLABORATOR`, `CONTRIBUTOR`, `NONE`, … */
  association: string
  body: string
  createdAt: string
}

/** The hidden line that marks what Mango wrote: its issues' bodies and its comments. */
export const MARKER = '<!-- mango-orchestrator -->'

/** Who may steer a phase through its issue's comments: people with write access to the repository. */
const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

const LEN = { title: 120, goal: 1500, comment: 1500, notes: 4000, author: 40 }

/** Mango wrote this (an issue body or a comment): it carries the marker. */
export const isMine = (text: string) => typeof text === 'string' && text.includes(MARKER)

/** The footer under what Mango writes: who wrote it, for which run, and the marker. */
function footer(o: Orchestration): string {
  const name = o.title.trim() || o.tracker?.issueTitle || titleOf(o) || 'Untitled'
  return `---\n<sub>Written by Mango's Orchestrator for the run “${oneLine(publicText(o, name), 120)}”.</sub>\n${MARKER}`
}

function publicText(o: Orchestration, text: string) {
  if (!o.format) return text
  const cleaned = cleanExcerpt(text, 30000)
    .replace(/(?:\b[A-Za-z]:[\\/]|\/(?:home|Users|root|tmp|private|var)\/)[^\s`]+/g, '[local path]')
  return o.projectPath.length > 1 ? cleaned.replaceAll(o.projectPath, '[project]') : cleaned
}

const sign = (o: Orchestration, text: string) => `${publicText(o, text).trim()}\n\n${footer(o)}`

const TYPE_LABELS: Record<string, string> = { feat: 'enhancement', fix: 'bug', docs: 'documentation' }

/** Older plans and free-form replies can lack a prefix. Never use a pasted URL as the subject. */
function issueTitle(candidates: string[], fallback: string): string {
  let host = ''
  for (const candidate of candidates) {
    const line = candidate.trim().replace(/^#{1,6}\s+/, '')
    const prefix = ISSUE_PREFIX.exec(line)
    const subject = line.slice(prefix?.[0].length ?? 0).replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/gi, '$1').replace(/https?:\/\/\S+/gi, url => {
      try { host ||= new URL(url).hostname } catch { /* incomplete link */ }
      return ''
    }).replace(/\s+/g, ' ').trim().replace(/[.。]+$/, '').trimEnd()
    if (!/[\p{L}\p{N}]/u.test(subject)) continue
    const type = prefix ? prefix[1]!.toLowerCase() + (prefix[2] ?? '') + prefix[3] : 'feat'
    return cut(`${type}: ${subject.replace(/^\p{Lu}(?=\p{Ll})/u, c => c.toLowerCase())}`, LEN.title)
  }
  return cut(`chore: ${fallback}${host ? ` for ${host}` : ''}`, LEN.title)
}

function phaseTitle(p: Phase): string {
  return issueTitle([p.issueTitle ?? '', p.title, ...p.goal.split('\n')], 'complete the planned work')
}

/** Labels are derived from a fixed vocabulary, never free-form strings supplied by the agent. */
function labelsFor(title: string, kind: 'phase' | 'plan'): string[] {
  const type = ISSUE_PREFIX.exec(title)![1]!
  return [`orchestrator: ${kind}`, TYPE_LABELS[type] ?? type]
}

const GOAL = '## Goal'
const CRITERIA = '## Acceptance criteria'

/** A phase's editable goal and the same checks the team uses to verify it. */
export function phaseIssue(o: Orchestration, i: number) {
  const p = o.phases[i]!
  const title = publicText(o, phaseTitle(p))
  const checks = p.checks?.length ? `\n\n${CRITERIA}\n\n${p.checks.map(c => `- [ ] ${c}`).join('\n')}` : ''
  return { title, body: sign(o, `${GOAL}\n\n${p.goal || p.title}${checks}`), labels: labelsFor(title, 'phase') }
}

/** The marker a created issue's body carries, so a lost answer can be reconciled with what GitHub accepted. */
export const creationMarker = (token: string) => '<!-- mango-create-' + token + ' -->'

export function taskIssue(o: Orchestration, phase: Phase, task: PhaseTask) {
  const subject = task.title.replace(ISSUE_PREFIX, '')
  const title = issueTitle([task.fix ? 'fix: ' + subject : task.title], 'complete the assigned task')
  const body = sign(o, 'Part of #' + phase.issue!.number + '\n\n' + task.brief)
  return { title, body, labels: labelsFor(title, 'phase') }
}

/** The run's issue: the goal and the phases as a task list GitHub ticks as their issues close. */
export function runIssue(o: Orchestration) {
  const named = o.title.trim()
  const proposed = o.tracker?.issueTitle ?? ''
  const titles = ISSUE_PREFIX.test(named) ? [named, proposed] : [proposed, named]
  const title = publicText(o, issueTitle([...titles, ...o.goal.split('\n')], 'complete the project plan'))
  const lines = o.phases.flatMap(p => (p.issue ? [`- [${p.issueClosed || p.skipped || p.status === 'done' ? 'x' : ' '}] #${p.issue.number}`] : []))
  const body = [`${GOAL}\n\n${cut(o.goal.trim(), 20_000)}`, lines.length ? `## Phases\n\n${lines.join('\n')}` : ''].filter(Boolean).join('\n\n')
  return { title, body: sign(o, body), labels: labelsFor(title, 'plan') }
}

/** The comment that closes a phase's issue: the lead's summary, the review rounds, what was left open. */
export function phaseDoneComment(o: Orchestration, i: number): string {
  const p = o.phases[i]!
  const name = (id: string) => o.personas.find(x => x.id === id)?.name || 'A reviewer'
  const rounds = p.rounds.map((r, k) => {
    const said = r.reviews.map(v => {
      if (v.verdict === 'incomplete') return `${name(v.persona)} could not complete the review (Codex Daybreak)`
      return `${name(v.persona)} ${v.verdict === 'approve' ? 'approved' : `asked for changes (${v.findings.length} finding${v.findings.length === 1 ? '' : 's'})`}`
    })
    return `- Round ${k + 1}: ${said.join('; ') || 'no reviews'}${r.fixed !== undefined ? '; the lead fixed them' : ''}`
  })
  const deferred = findingsOf(p).filter(f => f.status === 'deferred')
  // Keep the generated URL separate from the path scrubber (a checkout named /p also matches /pull).
  const repo = parseRepo(o.tracker?.repo)
  const number = p.delivery?.pull?.number
  const link = repo && number && Number.isSafeInteger(number)
    ? `Pull request: https://${repo.host}/${repo.owner}/${repo.repo}/pull/${number}\n\n` : ''
  return link + sign(o, [
    `**Phase ${i + 1} is done.**`,
    !o.decisions?.length && !o.batches?.length && !o.messages?.some(m => m.recipient) && p.summary ? cut(p.summary, 4000) : '',
    rounds.length ? `**Reviews**\n\n${rounds.join('\n')}` : '',
    deferred.length ? `**Left open**\n\n${deferred.slice(0, 30).map(f => `- ${f.severity}: ${oneLine(f.title, 160)}${f.where ? ` (\`${oneLine(f.where, 200).replace(/`/g, '')}\`)` : ''}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n'))
}

/** The comment that closes the run's issue: the final summary. */
export function runDoneComment(o: Orchestration): string {
  const heading = o.outcome?.kind === 'unverified' ? 'The run ended with unverified work.' :
    o.outcome?.kind === 'exceptions' ? 'The run finished with exceptions.' : 'The run is done.'
  return sign(o, [`**${heading}**`, !o.decisions?.length && !o.batches?.length && !o.messages?.some(m => m.recipient) && o.summary ? cut(o.summary, 6000) : ''].filter(Boolean).join('\n\n'))
}

/** A retired task or phase is closed as not planned, never as completed. */
export function droppedComment(o: Orchestration): string {
  return sign(o, '**This work was dropped.** The revised plan no longer includes this work. The remaining work is tracked in the run’s other issues.')
}

/** A short comment on the run's issue when it paused or failed by itself (its note, in English). */
export function pausedComment(o: Orchestration): string {
  if (o.format && (o.decisions?.length || o.batches?.length || o.messages?.length || o.goalAttachments?.length)) {
    return sign(o, `**The run ${o.status === 'failed' ? 'failed' : 'paused'}.** Open Mango to see the details. Its issues stay open.`)
  }
  return sign(o, `**The run ${o.status === 'failed' ? 'failed' : 'paused'}.**${o.note ? ` ${oneLine(o.note, 500)}` : ''} Its issues stay open; it goes on when resumed in Mango.`)
}

/** An issue body without Mango's footer (and marker): what the person may have edited. */
export function bodyText(body: string): string {
  let text = (typeof body === 'string' ? body : '').replace(/\r\n?/g, '\n').split(MARKER).join('')
  const at = text.lastIndexOf('\n---\n')
  if (at >= 0 && /Mango's Orchestrator/.test(text.slice(at)) && text.length - at < 600) text = text.slice(0, at)
  else text = text.replace(/\n<sub>Written by Mango's Orchestrator[^\n]*<\/sub>\s*$/, '')
  return text.trim()
}

/** The comments that count as the people's notes: by someone with write access, and not Mango's own. */
export function trustedComments(comments: IssueComment[]): IssueComment[] {
  return (Array.isArray(comments) ? comments : []).filter(c =>
    !!c && typeof c.body === 'string' && TRUSTED.has(String(c.association).toUpperCase()) && !isMine(c.body) && !!c.body.trim())
}

/** The notes for the lead from those comments: oldest first, each and all cut to size; null when there are none. */
export function notesFrom(comments: IssueComment[]): string | null {
  const lines = trustedComments(comments).map((c) => {
    const who = oneLine(String(c.author ?? ''), LEN.author).replace(/[^\w.-]/g, '') || 'someone'
    return `- ${who}: ${cut(c.body.trim(), LEN.comment).replace(/\n/g, '\n  ')}`
  })
  // The newest notes matter most: keep them when there are too many.
  const kept: string[] = []
  let size = 0
  for (const line of lines.reverse()) {
    if (size + line.length > LEN.notes && kept.length) break
    kept.unshift(cut(line, LEN.notes))
    size += line.length + 1
  }
  return kept.length ? kept.join('\n') : null
}

/** Changes proposed by the phase issue, before applying workflow constraints. */
export interface PhaseIssueChange {
  title?: string
  issueTitle?: string
  goal?: string
  checks?: string[]
  /** The person closed the issue: the phase is skipped. */
  skip?: true
  /** The people's notes (replacing earlier ones), or null to clear them. */
  notes: string | null
}

export function readPhaseIssue(p: Phase, issue: IssueThread): PhaseIssueChange {
  const out: PhaseIssueChange = { notes: notesFrom(issue.comments) }
  const title = oneLine(String(issue.title ?? ''), LEN.title)
  const published = phaseTitle(p)
  if (title && title !== published) {
    // Keep the original phase name on a prefix-only edit. A renamed issue still steers the phase.
    const subject = title.replace(ISSUE_PREFIX, '').trim()
    if (subject && subject !== p.title && subject !== published.replace(ISSUE_PREFIX, '')) out.title = subject
    if (ISSUE_PREFIX.test(title)) out.issueTitle = title
    else if (p.issueTitle) out.issueTitle = ''
  }
  // Only unpack our own layout. Older issues and fully replaced bodies are plain goals.
  let text = bodyText(issue.body)
  if (text && text !== p.goal.trim()) {
    let checks: string[] = []
    if (text.startsWith(GOAL + '\n')) {
      const lines = text.split('\n').slice(1)
      const at = lines.lastIndexOf(CRITERIA)
      if (at >= 0) checks = phaseChecks(lines.splice(at).slice(1).filter(row => row.trim())).checks ?? []
      text = lines.join('\n').trim()
    }
    if (checks.join('\n') !== (p.checks ?? []).join('\n')) out.checks = checks
  }
  const goal = cut(text, LEN.goal)
  if (goal && goal !== p.goal.trim()) out.goal = goal
  if (issue.state === 'closed') out.skip = true
  return out
}

// Only a saved split can be revalidated. Match the scheduler's reservation
// boundary so a resumed task keeps its original dispatch, tree and handoff.
function resumingSplit(p: Phase) {
  return p.status === 'working' && p.summary === undefined && !!p.assignment &&
    p.tasks?.some(t => t.status === 'pending' && t.startedAt === undefined &&
      !t.dispatch && !t.workspace && !t.integration && !t.handoff && !t.fix)
}

/** Reconcile the effective requirements, not the raw issue text. An owner
 * removing a mandatory check from the body cannot waive it or trigger an
 * endless approval loop. Keep the split's original signatures for nextJob. */
export function applyPhaseIssue(o: Orchestration, i: number, change: PhaseIssueChange, now = Date.now()) {
  const p = o.phases[i]
  if (!p || p.status !== 'pending' && !resumingSplit(p)) return
  if (change.skip && (p.status !== 'pending' || p.startedAt !== undefined)) {
    throw new Error('This phase already started. Reopen its issue before resuming the remaining work.')
  }
  const stage = stageGuide(o, p)
  const workflow = stage && o.workflow
  const proposed = change.goal || p.goal
  const goal = workflow ? stageGoal(workflow, p, proposed, LEN.goal) : proposed
  const given = change.checks ?? p.checks
  const checks = workflow ? stageChecks(workflow, p, given) : given
  const missingRequired = o.format && stage?.checks.some(description =>
    !p.criteria?.some(c => c.description === description && c.required))
  const changed = (change.title || p.title) !== p.title || goal !== p.goal ||
    JSON.stringify(checks ?? []) !== JSON.stringify(p.checks ?? []) || change.notes !== (p.notes ?? null) ||
    (change.issueTitle !== undefined && change.issueTitle !== (p.issueTitle ?? '')) ||
    (stage?.signOff && !p.signOff) || missingRequired
  if (!changed && !change.skip) return
  const before = o.settings.planFirst ? JSON.parse(JSON.stringify(o.phases)) : undefined
  if (change.title) p.title = change.title
  if (change.issueTitle) p.issueTitle = change.issueTitle
  else if (change.issueTitle === '') delete p.issueTitle
  p.goal = goal
  if (checks?.length) p.checks = checks
  else delete p.checks
  if (stage?.signOff) p.signOff = true
  if (change.notes) p.notes = change.notes
  else delete p.notes
  if (change.skip) {
    p.status = 'done'
    p.skipped = true
    p.endedAt = now
    recordIncomplete(o, now)
    o.events.push({ at: now, kind: 'phase-done', phase: i, text: `${oneLine(p.title, 120)} (skipped: its issue was closed)` })
  }
  if (changed && o.format) {
    revisePhase(o, p)
    syncCriteria(o, p)
    for (const c of p.criteria ?? []) if (stage?.checks.includes(c.description)) c.required = true
    if (!change.skip) propose(o, now, before, true)
  }
  o.updatedAt = Math.max(o.updatedAt, now)
}

/** Reuse an imported issue as context. Never rewrite, comment on or close the source itself. */
export function hasSourceIssue(o: Orchestration) {
  const source = o.source
  const repo = parseRepo(o.tracker?.repo)
  return !!(repo && source?.kind === 'issue' && source.repo?.toLowerCase() === (repo.owner + '/' + repo.repo).toLowerCase() &&
    /^[1-9]\d*$/.test(source.id) && source.url?.toLowerCase() === ('https://' + repo.host + '/' + source.repo + '/issues/' + source.id).toLowerCase())
}

/** The plan still has issues to write (or the run's issue to rewrite after phases were added). */
export const needsPublish = (o: Orchestration) =>
  !awaitingPlan(o) && !!o.tracker && !!o.planned && o.phases.length > 0 && (o.phases.some(p => !p.issue) || !o.tracker.issue && !hasSourceIssue(o))

/** Done phases whose issue Mango still has to comment on and close. */
export const phasesToClose = (o: Orchestration): number[] =>
  awaitingPlan(o) ? [] : o.phases.flatMap((p, i) => (p.status === 'done' && !p.skipped && p.issue && !p.issueClosed ? [i] : []))

/**
 * Read before starting or resuming unstarted assignments, once per drive. Not while the issue
 * still has the text from before a revised plan (`issueStale`): read then, it would undo the revision.
 */
export function phaseToRead(o: Orchestration): number | null {
  if (!o.tracker || !o.planned || awaitingPlan(o)) return null
  const i = o.phases.findIndex(p => p.status !== 'done')
  const p = o.phases[i]
  return p && p.issue && !p.issueStale && (p.status === 'pending' && p.startedAt === undefined || resumingSplit(p)) ? i : null
}

/** Phases whose issue is written again: a revised plan changed their title or goal, and the issue is still open. */
export const phasesToRewrite = (o: Orchestration): number[] =>
  o.tracker && !awaitingPlan(o) ? o.phases.flatMap((p, i) => (p.issueStale && p.issue && !p.issueClosed ? [i] : [])) : []

function oneLine(s: string, max: number): string {
  return cut(String(s ?? '').replace(/\s*\n\s*/g, ' ').trim(), max)
}

function cut(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s
}
