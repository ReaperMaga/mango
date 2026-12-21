import type { Orchestration, Persona, Phase, WorkerGroup, Workflow } from '../types/orchestration.ts'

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
const ASKS_FOR_WORKERS = /\b(?:workers?|delegat\w*|in parallel|parallel(?:ly| tasks?)|split (?:it|the work)|assign\w*)\b/i

/** The stage of a phase in a staged workflow, with its guide. Unstaged runs (the default Build workflow) have none. */
export function stageGuide(o: Orchestration, phase: Phase) {
  const w = stagedWorkflow(o)
  const stage = phase.stage ? w?.stages.find(s => s.type === phase.stage) : undefined
  const g = stage && STAGE_GUIDES[stage.type]
  if (!w || !stage || !g) return
  return { type: stage.type, ...g, readOnly: w.readOnly, signOff: !!(stage.signOff || phase.signOff), checks: stage.checks ?? [],
    explicitWorkers: !!stage.instructions && ASKS_FOR_WORKERS.test(stage.instructions) }
}

/**
 * A phase the lead does alone, so Mango skips its assignment turn and records an empty task list as a decision.
 * Only for a stage whose work is one line of reasoning (diagnosis, integration, synthesis, review answers), never when
 * the plan already holds tasks, the stage's own instructions ask for workers or the team has none.
 */
export function leadOnlyPhase(o: Orchestration, phase: Phase): boolean {
  const g = stageGuide(o, phase)
  return !!g && g.delegate === 'lead' && !g.explicitWorkers && phase.tasks === undefined &&
    o.personas.some(p => p.role === 'worker')
}

/** Why a phase has no worker tasks, when that was decided rather than missing. Undefined while tasks are unknown or exist. */
export function emptyAssignmentReason(o: Orchestration, phase: Phase): string | undefined {
  if (!Array.isArray(phase.tasks) || phase.tasks.length) return
  const g = stageGuide(o, phase)
  if (g?.delegate === 'lead' && !g.explicitWorkers) return 'Lead-only stage: ' + g.type.replaceAll('-', ' ') + '.'
  if (!o.personas.some(p => p.role === 'worker')) return 'No workers on the team.'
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
  if (workers && (g ? g.delegate === 'either' && !g.explicitWorkers : true) && smallPhase(phase)) {
    lines.push('This phase looks small. Prefer doing it yourself (an empty task list) unless parallel work clearly saves time.')
  }
  return lines.join('\n')
}

/** The workflow for the plan prompt: each stage in order with its output, acceptance and who does it. */
export function workflowOutline(w: Workflow): string {
  return w.stages.map((s, i) => {
    const g = STAGE_GUIDES[s.type]
    return [
      `${i + 1}. ${s.type.replaceAll('-', ' ')}${g ? ` (${g.kind}, ${g.delegate === 'lead' ? 'lead alone' : g.delegate === 'workers' ? 'split across workers' : 'lead decides'})` : ''}`,
      g ? `   Return: ${g.output} Done when: ${g.acceptance}` : '',
      s.instructions ? '   Instructions: ' + s.instructions : '',
      s.checks?.length ? '   Required checks: ' + s.checks.join('; ') : '',
      s.signOff ? '   Sign-off required.' : '',
    ].filter(Boolean).join('\n')
  }).join('\n') + (w.readOnly ? '\nRead-only workflow: no stage changes files.' : '')
}
