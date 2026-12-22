import type { Orchestration, Persona, Phase, WorkerGroup, Workflow } from '../types/orchestration.ts'
import { redactCredentials } from './runRedaction.ts'
import { cleanExcerpt } from './orchestrationSource.ts'

export const MAX_WORKERS = 8
export const validRunId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id) && !Object.hasOwn(Object.prototype, id)
export const recordId = (prefix: string) => prefix + '-' + Math.random().toString(36).slice(2) + Date.now().toString(36)

export function validGroups(groups: WorkerGroup[]) {
  return Array.isArray(groups) && groups.length <= MAX_WORKERS &&
    new Set(groups.map(g => g?.id)).size === groups.length &&
    groups.every(g => g && validRunId(g.id) && Number.isInteger(g.count) && g.count > 0 &&
      ['claude', 'codex', 'opencode', 'deepseek', 'zai', 'kimi', 'minimax', 'custom'].includes(g.agent) &&
      typeof g.model === 'string' && g.model.length <= 256 && (g.effort == null || typeof g.effort === 'string' && g.effort.length < 100)) &&
    groups.reduce((sum, g) => sum + g.count, 0) <= MAX_WORKERS
}

/** Stable slot ids keep the chat and usage attached when a paused group changes model. */
export function setWorkerGroups(o: Orchestration, groups: WorkerGroup[]): boolean {
  if (o.format !== 2 || !validGroups(groups) || !['draft', 'paused'].includes(o.status)) return false
  const old = o.personas.filter(p => p.role === 'worker')
  const slots: Persona[] = []
  for (const g of groups) {
    const existing = old.filter(p => p.groupId === g.id)
    if (o.status !== 'draft' && existing.length !== g.count) return false
    for (let i = 0; i < g.count; i++) {
      const prior = existing[i]
      slots.push({
        id: prior?.id ?? recordId('slot'), role: 'worker', groupId: g.id,
        name: o.status === 'draft' ? 'Worker ' + (slots.length + 1) : prior!.name,
        focus: 'General worker', brief: 'Follow the current assignment and its file boundaries.',
        agent: g.agent, model: g.model, effort: g.effort ?? null,
      })
    }
  }
  if (o.status !== 'draft' && old.length !== slots.length) return false
  o.workerGroups = groups.map(({ id, count, agent, model, effort }) => ({ id, count, agent, model, effort: effort ?? null }))
  o.personas = [...o.personas.filter(p => p.role === 'lead'), ...slots, ...o.personas.filter(p => p.role === 'reviewer')]
  o.settings.parallel = Math.max(1, slots.length)
  return true
}

export function suggestedGroups(o: Orchestration): WorkerGroup[] {
  const groups: WorkerGroup[] = []
  for (const { id, agent, model, effort } of o.personas.filter(p => p.role === 'worker').slice(0, Math.min(MAX_WORKERS, o.settings.parallel))) {
    const found = groups.find(g => g.agent === agent && g.model === model && g.effort === effort)
    if (found) found.count++
    else groups.push({ id, count: 1, agent, model, effort })
  }
  return groups
}

export function convertDraft(o: Orchestration, groups: WorkerGroup[]): boolean {
  if (o.status !== 'draft' || o.startedAt || o.format || !validGroups(groups)) return false
  o.format = 2
  o.revision = 0
  Object.assign(o.settings, { holdBlockers: true, workspace: 'shared' })
  return setWorkerGroups(o, groups)
}

function workflow(id: string, name: string, sequence: string, readOnly = false): Workflow {
  return { version: 1, id, name, readOnly, stages: sequence.split(' ').map(type => ({ type })) }
}
export const WORKFLOWS = [
  workflow('build', 'Build a feature', 'plan implement integrate verify review deliver'),
  workflow('bug', 'Fix a bug', 'reproduce diagnose fix regression-test review'),
  workflow('research', 'Research', 'gather-sources compare-evidence synthesize', true),
  workflow('audit', 'Code audit', 'inspect group-findings prioritize report', true),
  workflow('ui', 'UI development', 'define-target implement capture visual-review refine'),
  workflow('refactor', 'Refactor', 'establish-baseline refactor compare-behaviour review'),
]
export const STAGES = [...new Set(WORKFLOWS.flatMap(w => w.stages.map(s => s.type)))]
const readStages = WORKFLOWS.filter(w => w.readOnly).flatMap(w => w.stages.map(s => s.type))
const plain = (s: unknown, n: number): s is string => typeof s === 'string' && !!s.trim() &&
  s.length <= n && !/(?:-----BEGIN .*PRIVATE KEY|(?:password|secret|token|api[_-]?key)\s*[:=]\s*\S|gh[pousr]_|sk-[\w-]{15,})/i.test(s)

/** Parse data only. Project files cannot supply hooks, shell commands, credentials or permission flags. */
export function validateWorkflow(input: unknown): Workflow | null {
  const w = input as Workflow
  if (!w || w.version !== 1 || !validRunId(w.id) || !plain(w.name, 80) || typeof w.readOnly !== 'boolean' ||
    Object.keys(w).some(k => !['version', 'id', 'name', 'readOnly', 'stages'].includes(k)) ||
    !Array.isArray(w.stages) || !w.stages.length || w.stages.length > 12) return null
  const stages = new Set<string>()
  for (const s of w.stages) {
    if (!s || !STAGES.includes(s.type) || stages.has(s.type) || w.readOnly !== readStages.includes(s.type) ||
      Object.keys(s).some(k => !['type', 'instructions', 'checks', 'signOff'].includes(k)) ||
      (s.instructions !== undefined && s.instructions !== '' && !plain(s.instructions, 1200)) ||
      (s.signOff !== undefined && typeof s.signOff !== 'boolean') ||
      (s.checks !== undefined && (!Array.isArray(s.checks) || s.checks.length > 4 || s.checks.some(c => !plain(c, 240))))) return null
    stages.add(s.type)
  }
  const sequence = [...stages]
  const before = (a: string, b: string) => !stages.has(b) || stages.has(a) && sequence.indexOf(a) < sequence.indexOf(b)
  if (!before('inspect', 'group-findings') || !before('group-findings', 'prioritize') || !before('prioritize', 'report') ||
    !before('gather-sources', 'compare-evidence') || !before('compare-evidence', 'synthesize') ||
    !before('reproduce', 'diagnose') || !before('diagnose', 'fix') || !before('fix', 'regression-test') ||
    !before('establish-baseline', 'refactor') || !before('refactor', 'compare-behaviour') ||
    !before('capture', 'visual-review') || !before('visual-review', 'refine')) return null
  if (w.readOnly) {
    if (!['synthesize', 'report'].includes(sequence.at(-1)!)) return null
  } else {
    const write = sequence.findLastIndex(t => ['implement', 'fix', 'refactor', 'integrate'].includes(t))
    const verify = sequence.findLastIndex(t => ['regression-test', 'verify', 'compare-behaviour', 'visual-review'].includes(t))
    if (write < 0 || verify < write || sequence.some((t, i) => ['review', 'deliver'].includes(t) && i < verify)) return null
  }
  return JSON.parse(JSON.stringify(w))
}

export function stagedWorkflow(o: Orchestration) {
  const w = o.workflow
  return w && !(w.id === 'build' && w.stages.every((s, i) => !s.instructions && !s.checks?.length && !s.signOff &&
    s.type === WORKFLOWS[0]!.stages[i]?.type) && w.stages.length === 6) ? w : undefined
}

// ---------------------------------------------------------------------------------------------------------
// Stage guidance: what each stage returns, how to tell it is done and who does it. Pure data and text for the
// prompts Mango already sends: it adds no turn, changes no order and grants no permission.

export type StageKind = 'planning' | 'investigation' | 'diagnosis' | 'implementation' | 'verification' | 'review' | 'delivery'
/** `lead`: one mind is faster than a split (no assignment turn); `workers`: parallel slices pay off; `either`: the lead decides. */
export type StageDelegation = 'lead' | 'workers' | 'either'
export interface StageGuide { kind: StageKind; delegate: StageDelegation; output: string; acceptance: string }

const guide = (kind: StageKind, delegate: StageDelegation, output: string, acceptance: string): StageGuide => ({ kind, delegate, output, acceptance })
export const STAGE_GUIDES: Readonly<Record<string, StageGuide>> = {
  'plan': guide('planning', 'lead', 'The approach, the files and interfaces it touches, and the risks.', 'Later stages can start from it without asking again.'),
  'define-target': guide('planning', 'lead', 'The screens and states to build, with what each must show.', 'Every target state is named and can be captured.'),
  'implement': guide('implementation', 'either', 'Working changes and the files they touch.', 'The build passes and the change does what the stage goal says.'),
  'integrate': guide('implementation', 'lead', 'The combined changes and any conflicts resolved.', 'Everything builds together on one checkout.'),
  'fix': guide('implementation', 'either', 'The fix at the root cause found in diagnosis.', 'The reproduction no longer fails.'),
  'refactor': guide('implementation', 'either', 'The restructured code, behaviour unchanged.', 'The baseline checks still give the same results.'),
  'refine': guide('implementation', 'either', 'Changes for each visual finding.', 'Each finding addressed or explained.'),
  'reproduce': guide('diagnosis', 'lead', 'The exact steps or failing test and the observed result.', 'The failure is observed, not assumed.'),
  'diagnose': guide('diagnosis', 'lead', 'The root cause with its location and the evidence for it.', 'The cause explains the reproduction.'),
  'establish-baseline': guide('investigation', 'lead', 'The commands run and their observed results before any change.', 'Results are recorded from real runs.'),
  'gather-sources': guide('investigation', 'workers', 'Sources with locations and what each says.', 'Each claim has a source.'),
  'inspect': guide('investigation', 'workers', 'Observations with exact locations.', 'Each observation names its place.'),
  'compare-evidence': guide('diagnosis', 'lead', 'Agreements, contradictions and their weight.', 'Disagreements are explained, not dropped.'),
  'group-findings': guide('diagnosis', 'lead', 'Findings grouped by cause or area, without duplicates.', 'Every observation belongs to one group.'),
  'prioritize': guide('diagnosis', 'lead', 'Groups ordered by impact and effort, with reasons.', 'The order can be defended from the evidence.'),
  'verify': guide('verification', 'either', 'The checks run, their commands and their observed results.', 'Unrun or failed checks are reported as such, never as passed.'),
  'regression-test': guide('verification', 'either', 'A test that failed before the fix and passes after it.', 'The test is shown failing and then passing.'),
  'compare-behaviour': guide('verification', 'either', 'The baseline checks rerun and any difference.', 'Results match the baseline or each difference is explained.'),
  'capture': guide('verification', 'either', 'Screenshots of each target state in both themes where relevant.', 'Every target state has a capture.'),
  'review': guide('review', 'lead', 'The reviewers\' findings answered: fixed, or explained.', 'No unresolved finding at its reviewer\'s bar.'),
  'visual-review': guide('review', 'lead', 'Differences between captures and the target.', 'Each difference has a place and a severity.'),
  'synthesize': guide('delivery', 'lead', 'Conclusions with their evidence, observations kept apart from inferences.', 'Every conclusion cites its sources.'),
  'report': guide('delivery', 'lead', 'The prioritised findings with locations and suggested fixes.', 'Each finding is actionable.'),
  'deliver': guide('delivery', 'lead', 'What changed, how it was verified and what is left.', 'Verification results are observed, limitations named.'),
}

/** Stage instructions that ask for workers keep the assignment turn: an explicit requirement beats the default. */
// Only imperative clauses or explicit obligations. A stage may discuss worker
// processes, assignment logs or parallel tests without prescribing a team.
function delegation(instructions = '') {
  const clauses = instructions.split(/[.!?;\n]+/).map(s => s.trim().replace(/^(?:[-*]\s*|please\s+|(?:the )?lead (?:must|shall|should) )/i, ''))
  const forbidWorkers = clauses.some(s =>
    /^(?:(?:do not|don't|never|not|avoid) (?:delegat(?:e|ing)|(?:use|using|assign|assigning)\b.*\bworkers?)|no (?:workers?|delegation)|(?:work|investigate|proceed) alone|lead[- ]only)\b/i.test(s))
  const explicitWorkers = !forbidWorkers && clauses.some(s =>
    /^(?:delegate\b|(?:assign|split|distribute)\b.*\b(?:to|across|among|between) (?:\w+ ){0,2}workers?\b|(?:use|engage|assign) (?:\w+ ){0,2}workers?\b|workers? (?:must|shall)\b(?! not)|(?:worker assignments?|delegation|workers?) (?:is |are )?required\b)/i.test(s))
  return { forbidWorkers, explicitWorkers }
}

export function missingWorkers(o: Orchestration): boolean {
  return !o.personas.some(p => p.role === 'worker') &&
    !!stagedWorkflow(o)?.stages.some(s => delegation(s.instructions).explicitWorkers)
}

function guidance(stage: Workflow['stages'][number]) {
  const guide = STAGE_GUIDES[stage.type]
  if (!guide) return
  const { explicitWorkers, forbidWorkers } = delegation(stage.instructions)
  return { ...guide, delegate: forbidWorkers ? 'lead' as const : explicitWorkers ? 'workers' as const : guide.delegate, explicitWorkers, forbidWorkers }
}

/** The stage of a phase in a staged workflow, with its guide. Unstaged runs (the default Build workflow) have none. */
export function stageGuide(o: Orchestration, phase: Phase) {
  const w = stagedWorkflow(o)
  const stage = phase.stage ? w?.stages.find(s => s.type === phase.stage) : undefined
  const g = stage && guidance(stage)
  if (!w || !stage || !g) return
  return { type: stage.type, ...g, readOnly: w.readOnly, signOff: !!(stage.signOff || phase.signOff), checks: stage.checks ?? [] }
}

/**
 * A phase the lead does alone, so Mango skips its assignment turn and records an empty task list as a decision.
 * Only for a stage whose work is one line of reasoning (diagnosis, integration, synthesis, review answers), never when
 * the plan already holds tasks, the stage's own instructions ask for workers or the team has none.
 */
export function leadOnlyPhase(o: Orchestration, phase: Phase): boolean {
  const g = stageGuide(o, phase)
  return !!g && g.delegate === 'lead' && phase.tasks === undefined &&
    o.personas.some(p => p.role === 'worker')
}

/** Why a phase has no worker tasks, when that was decided rather than missing. Undefined while tasks are unknown or exist. */
export function emptyAssignmentReason(o: Orchestration, phase: Phase): string | undefined {
  if (!Array.isArray(phase.tasks) || phase.tasks.length) return
  const g = stageGuide(o, phase)
  if (g?.delegate === 'lead') return 'Lead-only stage: ' + g.type.replaceAll('-', ' ') + '.'
  if (!o.personas.some(p => p.role === 'worker')) return 'No workers on the team.'
  if (g?.explicitWorkers) return 'The stage requires worker assignments.'
  return 'The lead chose to do this phase alone.'
}

/** A small phase: one observable check at most, a short goal and no planned split. Advice for the lead only. */
export function smallPhase(phase: Phase): boolean {
  return (phase.checks?.length ?? 0) <= 1 && (phase.goal ?? '').trim().length <= 280 && !phase.tasks?.length
}

/** One short block for a phase's prompts: what to return, how it is judged and whether to split it. Empty when unstaged and not small. */
export function stageLines(o: Orchestration, phase: Phase): string {
  const g = stageGuide(o, phase)
  const lines: string[] = []
  if (g) {
    lines.push('Stage: ' + g.type.replaceAll('-', ' ') + ' (' + g.kind + ').', 'Return: ' + g.output, 'Done when: ' + g.acceptance)
    if (g.readOnly) lines.push('Read-only stage: change no files.')
    if (g.signOff) lines.push('The person signs this stage off before the next starts.')
  }
  const workers = o.personas.some(p => p.role === 'worker')
  if (workers && (g ? g.delegate === 'either' : true) && smallPhase(phase)) {
    lines.push('This phase looks small. Prefer doing it yourself (an empty task list) unless parallel work clearly saves time.')
  }
  return lines.join('\n')
}

/** The workflow for the plan prompt: each stage in order with its output, acceptance and who does it. */
export function workflowOutline(w: Workflow): string {
  return w.stages.map((s, i) => {
    const g = guidance(s)
    return [
      `${i + 1}. ${s.type.replaceAll('-', ' ')}${g ? ` (${g.kind}, ${g.delegate === 'lead' ? 'lead alone' : g.delegate === 'workers' ? 'split across workers' : 'lead decides'})` : ''}`,
      g ? `   Return: ${g.output} Done when: ${g.acceptance}` : '',
      s.instructions ? '   Instructions: ' + s.instructions : '',
      s.checks?.length ? '   Required checks: ' + s.checks.join('; ') : '',
      s.signOff ? '   Sign-off required.' : '',
    ].filter(Boolean).join('\n')
  }).join('\n') + (w.readOnly ? '\nRead-only workflow: no stage changes files.' : '')
}

// ---------------------------------------------------------------------------------------------------------
// A steered plan against the workflow: a revision may reword a stage, never lose one. Pure checks for `applySteer`.

/** A stage's name as a phase title says it ("regression test"), for matching a revised plan's titles. */
export const stageTitle = (type: string) => type.replaceAll('-', ' ')

/** The configured stages a revised plan must keep, or undefined for unrestricted runs and records without stage marks. */
export function requiredStages(o: Orchestration): Workflow | undefined {
  const w = stagedWorkflow(o)
  return w && o.phases.some(p => p.stage && w.stages.some(s => s.type === p.stage)) ? w : undefined
}

/**
 * A stage phase's checks after a revision: the stage's required checks first, then the revision's own, at most four
 * besides the required ones. A revision can add or reword checks, never drop a required one.
 */
export function stageChecks(w: Workflow, phase: Pick<Phase, 'stage'>, checks: readonly string[] | undefined): string[] | undefined {
  const required = w.stages.find(s => s.type === phase.stage)?.checks ?? []
  const all = [...new Set([...required, ...(checks ?? [])])].slice(0, Math.max(4, required.length))
  return all.length ? all : undefined
}

/** A stage phase's goal after a revision keeps the stage's own instructions: an explicit requirement beats a rewording. */
export function stageGoal(w: Workflow, phase: Pick<Phase, 'stage'>, goal: string, max: number): string {
  const instructions = w.stages.find(s => s.type === phase.stage)?.instructions?.trim()
  return instructions && !goal.includes(instructions) ? (instructions + '\n' + goal).slice(0, max) : goal
}

/**
 * What `phases` (the whole plan after a revision) breaks of the workflow: a stage missing, repeated or out of order, a
 * required check or sign-off lost. Empty when it holds. Phases without a stage (work a check or the person added) are
 * free and never counted. `checks: false` looks at the stages alone.
 */
export function workflowProblems(w: Workflow, phases: readonly Pick<Phase, 'stage' | 'checks' | 'signOff'>[], checks = true): string[] {
  const problems: string[] = []
  const seen = phases.map(p => p.stage).filter((s): s is string => !!s)
  const order = w.stages.map(s => s.type)
  for (const type of order) {
    const n = seen.filter(s => s === type).length
    if (!n) problems.push('missing stage ' + stageTitle(type))
    else if (n > 1) problems.push('repeated stage ' + stageTitle(type))
  }
  const known = seen.filter(s => order.includes(s))
  if (known.some((s, i) => i > 0 && order.indexOf(s) < order.indexOf(known[i - 1]!))) problems.push('stages out of order')
  for (const p of checks ? phases : []) {
    const s = w.stages.find(x => x.type === p.stage)
    if (!s) continue
    for (const c of s.checks ?? []) if (!p.checks?.includes(c)) problems.push('stage ' + stageTitle(s.type) + ' lost the check "' + c + '"')
    if (s.signOff && !p.signOff) problems.push('stage ' + stageTitle(s.type) + ' lost its sign-off')
  }
  return problems
}

/**
 * Restores the workflow's order to a revised plan: stage entries the revision dropped come back, and the stage entries
 * take the stage slots in the workflow's order, while added phases keep their places. Works on any items carrying a
 * phase, so `applySteer` can check the plan before it changes the record. Returns the stages it brought back.
 */
export function restoreStages<T extends { phase: Pick<Phase, 'stage'> }>(w: Workflow, list: T[], dropped: readonly T[]): string[] {
  const order = w.stages.map(s => s.type)
  const restored = dropped.filter(x => x.phase.stage && order.includes(x.phase.stage))
  list.push(...restored)
  const slots = list.map((x, i) => (x.phase.stage && order.includes(x.phase.stage) ? i : -1)).filter(i => i >= 0)
  const staged = slots.map(i => list[i]!).sort((a, b) => order.indexOf(a.phase.stage!) - order.indexOf(b.phase.stage!))
  slots.forEach((slot, k) => { list[slot] = staged[k]! })
  return restored.map(x => x.phase.stage!)
}

// ---------------------------------------------------------------------------------------------------------
// Earlier stages' evidence for a stage that builds on it (comparison, diagnosis, synthesis, a read-only stage's
// worker). A new conversation remembers none of it, and a read-only workflow leaves nothing in the code to read.

/** How much earlier evidence a prompt carries: each report, each phase summary, all of it, and how many entries. */
export const EVIDENCE = { report: 1200, summary: 600, all: 6000, entries: 12 }


/**
 * Agent text bound for another prompt, without credentials: key = value, flags, URLs with a password, known token
 * shapes and plain sentences ("the token is …"). Paths and line numbers stay: they are the sources. Bounded.
 */
export function maskCredentials(text: string | undefined, limit: number): string {
  if (!text) return ''
  const masked = cleanExcerpt(redactCredentials(text), limit * 2)
  return masked.length > limit ? masked.slice(0, limit - 1).trimEnd() + '…' : masked
}

/** Stages that compare, diagnose or synthesize what earlier stages found: their prompts carry that evidence. */
export function buildsOnEvidence(o: Orchestration, phase: Phase): boolean {
  const g = stageGuide(o, phase)
  return !!g && (g.readOnly || g.kind === 'diagnosis' || g.kind === 'delivery')
}

/**
 * The finished earlier phases' reports, each tagged with where it came from (phase, stage, task id and who), marked
 * as reported and unverified, with what failed, was cut or is missing said plainly. Only phase summaries and task
 * reports: never the person's messages, private Ask Mango talk or chat history. Empty when nothing came before.
 */
export function priorEvidence(o: Orchestration, at: number, name: (persona: string) => string | undefined): string {
  const entries: string[] = []
  const limits: string[] = []
  let room = EVIDENCE.all
  const add = (line: string) => {
    if (entries.length >= EVIDENCE.entries || room <= 0) return false
    const cut = line.length > room ? line.slice(0, room - 1).trimEnd() + '…' : line
    entries.push(cut)
    room -= cut.length
    return true
  }
  for (const [n, p] of o.phases.slice(0, at).entries()) {
    if (p.status !== 'done') continue
    const where = 'P' + (n + 1) + (p.stage ? ' ' + stageTitle(p.stage) : '') + ': ' + maskCredentials(p.title, 120)
    if (p.skipped) { limits.push(where + ' was skipped: no evidence.'); continue }
    let shown = 0
    for (const t of p.tasks ?? []) {
      if (t.fix) continue
      const source = '[' + where + ' / task ' + t.id + ' "' + maskCredentials(t.title, 120) + '" by ' + maskCredentials(name(t.persona) ?? 'a worker', 120) + ']'
      const body = maskCredentials(t.report, EVIDENCE.report)
      if (t.status === 'failed') limits.push(source + ' failed' + (body ? ': ' + maskCredentials(t.report, 200) : '.'))
      else if (!body) limits.push(source + ' left no report.')
      else if (add('- ' + source + '\n  ' + body.replace(/\n/g, '\n  '))) shown++
      else limits.push(source + ' left out: the evidence limit was reached.')
    }
    const summary = maskCredentials(p.summary, EVIDENCE.summary)
    if (summary) { if (!add('- [' + where + ' / phase result]\n  ' + summary.replace(/\n/g, '\n  '))) limits.push('[' + where + '] phase result left out: the evidence limit was reached.') }
    else if (!shown) limits.push(where + ' has no recorded result.')
  }
  if (!entries.length && !limits.length) return ''
  return [
    'Evidence from earlier stages, as their agents reported it. These are reports, not verified facts: cite the bracketed source when you use one, keep observations apart from interpretations and recheck what your conclusion depends on.',
    entries.join('\n'),
    limits.length ? 'Limitations:\n' + limits.slice(0, EVIDENCE.entries).map(l => '- ' + l).join('\n') : '',
  ].filter(Boolean).join('\n\n')
}
