/**
 * Frozen Orchestrator workloads for `scripts/benchmark-orchestrator.ts`: the same runs, reviewer identities, scripted
 * replies, simulated durations and acceptance checks for every source the benchmark measures (the 4fd8f04 baseline and
 * later trees). Nothing here imports Mango's code: the benchmark passes the source under test in (`BenchApi`), so an
 * older snapshot and the working tree run exactly the same workload. Type imports only (erased by Node).
 *
 * Change a workload only together with a new baseline: a before/after comparison is valid only on identical workloads
 * (`WORKLOAD_VERSION` is written into every result and the benchmark refuses to compare different versions).
 */

import type { Orchestration, Persona } from '../../app/types/orchestration.ts'

export const WORKLOAD_VERSION = 1

/** The parts of the source under test a workload uses. */
export interface BenchApi {
  newOrchestration(projectPath: string, defaults: { agent: 'claude' | 'codex'; model: string; effort?: string | null; mode?: 'auto' }, now?: number): Orchestration
  newPersona(role: 'lead' | 'worker' | 'reviewer', defaults: { agent: 'claude' | 'codex'; model: string; effort?: string | null }, template?: string): Persona
  setWorkerGroups(o: Orchestration, groups: Array<{ id: string; count: number; agent: 'claude' | 'codex'; model: string; effort?: string | null }>): boolean
  startRun(o: Orchestration, now?: number): void
}

export type JobKind = 'plan' | 'assign' | 'work' | 'build' | 'review' | 'fix' | 'check' | 'wrap' | 'steer' | 'team' | 'repair' | 'earlyReview' | 'other'

/** What a scripted persona sees of its turn. */
export interface TurnContext {
  job: JobKind
  persona: Persona
  prompt: string
  /** The phase the engine named for the turn (format 2), and its index. */
  phaseIndex: number
  phaseTitle: string
  /** The task's key and title for a worker's task. */
  taskKey?: string
  taskTitle?: string
  /** How many review turns this persona already had in this phase (0 in the first round). */
  reviewRound: number
  /** How many completion checks the lead already answered. */
  checks: number
  readOnly: boolean
}

export interface ReviewerSpec { id: string; name: string; focus: string; strictness: 1 | 2 | 3 | 4 | 5 }

export interface FindingSpec { severity: 'blocker' | 'major' | 'minor'; title: string; where: string }

/** One reviewer's scripted answers: findings per round (by index), and which earlier findings it keeps open. */
export interface ReviewScript {
  /** Findings it raises in its first review of a phase; empty approves. */
  first: FindingSpec[]
  /** The verdict it writes in its first review (default: `changes` when it has findings, else `approve`). */
  verdict?: 'approve' | 'changes'
  /** Rounds (1-based after the first) in which it still holds its first finding open instead of confirming the fix. */
  holdsOpenIn?: number[]
}

export interface AcceptanceResult { id: string; description: string; pass: boolean; detail: string }

/** What the benchmark observed, for acceptance checks that need more than the record. */
export interface Observed {
  end: { kind: string; by?: string }
  turns: Array<{ persona: string; job: JobKind; phaseIndex: number; start: number; end: number }>
  workflowActions: Record<string, number>
}

export interface Workload {
  id: string
  description: string
  /** A reproduction of known behaviour, not a performance workload: its acceptance checks describe the correct outcome. */
  diagnostic: boolean
  lead: { agent: 'claude' | 'codex' }
  workers: number
  reviewers: ReviewerSpec[]
  settings: Partial<Orchestration['settings']>
  goal: string
  /** Plans and checks against a fake GitHub with an in-memory repository. */
  github?: boolean
  phases: PhaseSpec[]
  reviews: Record<string, ReviewScript>
  /** The completion check's answers in order; the last repeats. Default: complete. */
  checkAnswers?: Array<{ complete: boolean; phases: Array<{ title: string; goal: string }> }>
  /** Simulated duration of a turn in milliseconds. */
  duration(ctx: TurnContext): number
  /** Frozen verification counts the run must reach (compared after the run, reported per workload). */
  verifications: {
    /** Review turns per reviewer over the whole run (approvals and rechecks included). */
    reviewTurns: Record<string, number>
    /** Phases every reviewer reviewed at least once. */
    reviewedPhases: number
    completionChecks: number
  }
  acceptance: Array<{ id: string; description: string; check(o: Orchestration, seen: Observed): { pass: boolean; detail: string } }>
}

export interface PhaseSpec {
  title: string
  goal: string
  tasks?: Array<{ key: string; title: string; dependsOn?: string[]; writes: string[]; ms?: number }>
}

// ---------------------------------------------------------------------------------------------------------
// Durations (simulated, milliseconds). Frozen: the same table for every source.

export const DURATIONS: Record<JobKind, number> = {
  plan: 120_000,
  assign: 60_000,
  work: 300_000,
  build: 180_000,
  review: 150_000,
  fix: 200_000,
  check: 90_000,
  wrap: 45_000,
  steer: 60_000,
  team: 60_000,
  repair: 30_000,
  earlyReview: 60_000,
  other: 30_000,
}

/** Mango's own steps between turns (simulated): integrating a worktree, a GitHub/Git workflow action, a tracker call. */
export const SERVICE_MS = { integrate: 10_000, workflow: 1_500, tracker: 1_000 }

const SLOW_REVIEWER_MS = 240_000

function standardDuration(spec: () => Workload) {
  return (ctx: TurnContext) => {
    const w = spec()
    if (ctx.job === 'work' && ctx.taskKey) {
      const t = w.phases[ctx.phaseIndex]?.tasks?.find(t => t.key === ctx.taskKey)
      if (t?.ms) return t.ms
    }
    if (ctx.job === 'review' && ctx.persona.id === 'r-tests') return SLOW_REVIEWER_MS
    return DURATIONS[ctx.job]
  }
}

// ---------------------------------------------------------------------------------------------------------
// Frozen reviewer identities

const R = {
  correctness: { id: 'r-correct', name: 'Correctness', focus: 'Logic, data and error handling', strictness: 3 },
  tests: { id: 'r-tests', name: 'Tests', focus: 'Test coverage and the checks that were run', strictness: 3 },
  security: { id: 'r-sec', name: 'Security', focus: 'Input handling and secrets', strictness: 2 },
  ux: { id: 'r-ux', name: 'Interface', focus: 'Flows, empty and error states', strictness: 4 },
} as const satisfies Record<string, ReviewerSpec>

const MAJOR: FindingSpec = { severity: 'major', title: 'A failed save is reported as saved', where: 'src/forms/save.ts:42' }
const MINOR: FindingSpec = { severity: 'minor', title: 'The submit label is vague', where: 'src/forms/Form.vue:18' }
const BLOCKER: FindingSpec = { severity: 'blocker', title: 'Unescaped input reaches the query', where: 'src/db/query.ts:9' }

// ---------------------------------------------------------------------------------------------------------
// Acceptance checks shared by the workloads

type Check = Workload['acceptance'][number]

const endsDone: Check = {
  id: 'ends-done', description: 'The run ends done',
  check: (o, seen) => ({ pass: seen.end.kind === 'done' && o.status === 'done', detail: `drive ended ${seen.end.kind}${seen.end.by ? ' by ' + seen.end.by : ''}, status ${o.status}` }),
}
const allPhasesDone: Check = {
  id: 'phases-done', description: 'Every phase is done',
  check: o => ({ pass: o.phases.length > 0 && o.phases.every(p => p.status === 'done'), detail: o.phases.map(p => `${p.title}: ${p.status}`).join('; ') }),
}
const noOpenBlocking: Check = {
  id: 'no-unfixed-blocking', description: 'No blocker or major finding is left open or deferred without a fix',
  check: o => {
    const left = o.phases.flatMap(p => p.rounds.flatMap(r => r.reviews.flatMap(v => v.findings)))
      .filter(f => (f.severity === 'blocker' || f.severity === 'major') && f.status !== 'fixed')
    return { pass: !left.length, detail: left.length ? left.map(f => `${f.severity} "${f.title}" ${f.status}`).join('; ') : 'none' }
  },
}
const everyReviewerEveryPhase: Check = {
  id: 'review-coverage', description: 'Every reviewer reviewed every phase, and the last round of every phase approves',
  check: o => {
    const ids = o.personas.filter(p => p.role === 'reviewer').map(p => p.id)
    const gaps: string[] = []
    for (const p of o.phases) {
      for (const id of ids) if (!p.rounds.some(r => r.reviews.some(v => v.persona === id))) gaps.push(`${p.title}: ${id} never reviewed`)
      const last = p.rounds.at(-1)
      if (ids.length && last && last.reviews.some(v => v.verdict !== 'approve')) gaps.push(`${p.title}: last round not approved`)
    }
    return { pass: !gaps.length, detail: gaps.join('; ') || 'complete' }
  },
}
const checkComplete: Check = {
  id: 'check-complete', description: 'The last completion check found the goal met',
  check: o => ({ pass: o.lastCheck === 'complete', detail: `lastCheck ${o.lastCheck ?? 'none'}, ${o.checks} check(s)` }),
}

const STANDARD = [endsDone, allPhasesDone, everyReviewerEveryPhase, noOpenBlocking, checkComplete]

// ---------------------------------------------------------------------------------------------------------
// The workloads

const twoPhases = (tasks?: (phase: number) => PhaseSpec['tasks']): PhaseSpec[] => [
  { title: 'Invoice storage', goal: 'Save, list and reload invoices with validation.', ...(tasks ? { tasks: tasks(0) } : {}) },
  { title: 'Invoice editor', goal: 'Edit invoices with field errors and a failed-save state.', ...(tasks ? { tasks: tasks(1) } : {}) },
]

const fourDisjoint = (phase: number) => ['model', 'api', 'view', 'tests'].map(k => ({
  key: `${k}-${phase}`, title: `${k[0]!.toUpperCase()}${k.slice(1)} for phase ${phase + 1}`, writes: [`src/${k}${phase}.ts`],
}))

export const WORKLOADS: Workload[] = []

const add = (w: Omit<Workload, 'duration'> & { duration?: Workload['duration'] }) => {
  const full = w as Workload
  full.duration ??= standardDuration(() => full)
  WORKLOADS.push(full)
}

add({
  id: 'lead-only',
  description: 'The lead builds two phases alone; two reviewers, one major finding fixed per phase.',
  diagnostic: false,
  lead: { agent: 'claude' },
  workers: 0,
  reviewers: [R.correctness, R.tests],
  settings: { reviewRounds: 2 },
  goal: 'Build an invoicing web app: save, list, edit and reload invoices.',
  phases: twoPhases(),
  reviews: { 'r-correct': { first: [MAJOR] }, 'r-tests': { first: [] } },
  verifications: { reviewTurns: { 'r-correct': 4, 'r-tests': 2 }, reviewedPhases: 2, completionChecks: 1 },
  acceptance: STANDARD,
})

add({
  id: 'four-workers',
  description: 'Four workers take four disjoint tasks in each of two phases; two reviewers, one major fixed per phase.',
  diagnostic: false,
  lead: { agent: 'claude' },
  workers: 4,
  reviewers: [R.correctness, R.tests],
  settings: { reviewRounds: 2 },
  goal: 'Build an invoicing web app: save, list, edit and reload invoices.',
  phases: twoPhases(fourDisjoint),
  reviews: { 'r-correct': { first: [MAJOR] }, 'r-tests': { first: [MINOR] } },
  verifications: { reviewTurns: { 'r-correct': 4, 'r-tests': 4 }, reviewedPhases: 2, completionChecks: 1 },
  acceptance: STANDARD,
})

add({
  id: 'dependency-heavy',
  description: 'One phase of eight tasks in a dependency graph with one overlapping write, four workers, uneven durations.',
  diagnostic: false,
  lead: { agent: 'claude' },
  workers: 4,
  reviewers: [R.correctness],
  settings: { reviewRounds: 2 },
  goal: 'Build the invoice import pipeline: parse, validate, store and report.',
  phases: [{
    title: 'Import pipeline', goal: 'Parse, validate and store imported invoices, with a report.',
    tasks: [
      { key: 'schema', title: 'Schema', writes: ['src/schema.ts'], ms: 240_000 },
      { key: 'parser', title: 'Parser', writes: ['src/parser.ts'], ms: 420_000 },
      { key: 'validate', title: 'Validation', dependsOn: ['schema'], writes: ['src/validate.ts'], ms: 300_000 },
      { key: 'store', title: 'Storage', dependsOn: ['schema', 'parser'], writes: ['src/store.ts'], ms: 360_000 },
      { key: 'errors', title: 'Error states', dependsOn: ['validate'], writes: ['src/errors.ts'], ms: 180_000 },
      { key: 'report', title: 'Import report', dependsOn: ['store'], writes: ['src/report.ts'], ms: 240_000 },
      { key: 'e2e', title: 'End-to-end test', dependsOn: ['errors', 'report'], writes: ['tests/import.test.ts'], ms: 300_000 },
      { key: 'docs', title: 'Schema docs', writes: ['src/schema.ts', 'docs/import.md'], ms: 120_000 },
    ],
  }],
  reviews: { 'r-correct': { first: [] } },
  verifications: { reviewTurns: { 'r-correct': 1 }, reviewedPhases: 1, completionChecks: 1 },
  acceptance: STANDARD,
})

add({
  id: 'review-fix',
  description: 'Three reviewers of different strictness; a blocker, a major and a minor; one finding held open for a second fix round.',
  diagnostic: false,
  lead: { agent: 'claude' },
  workers: 2,
  reviewers: [R.security, R.correctness, R.ux],
  settings: { reviewRounds: 3 },
  goal: 'Build an invoicing web app: save, list, edit and reload invoices.',
  phases: [{ title: 'Invoice editor', goal: 'Edit invoices safely with field errors.', tasks: [
    { key: 'editor', title: 'Editor form', writes: ['src/forms/Form.vue'] },
    { key: 'save', title: 'Saving', writes: ['src/forms/save.ts', 'src/db/query.ts'] },
  ] }],
  reviews: {
    'r-sec': { first: [BLOCKER] },
    'r-correct': { first: [MAJOR], holdsOpenIn: [1] },
    'r-ux': { first: [MINOR] },
  },
  verifications: { reviewTurns: { 'r-sec': 2, 'r-correct': 3, 'r-ux': 2 }, reviewedPhases: 1, completionChecks: 1 },
  acceptance: STANDARD,
})

add({
  id: 'early-review',
  description: 'A Codex lead with early review on: one slow task, one fast task and its successor, isolated worktrees.',
  diagnostic: false,
  lead: { agent: 'codex' },
  workers: 2,
  reviewers: [R.correctness],
  settings: { reviewRounds: 2, earlyReview: true, workspace: 'isolated' },
  goal: 'Build the invoice API and its client.',
  phases: [{ title: 'API and client', goal: 'Serve invoices and call the API from the client.', tasks: [
    { key: 'slow', title: 'Server endpoints', writes: ['src/server.ts'], ms: 900_000 },
    { key: 'fast', title: 'Client types', writes: ['src/types.ts'], ms: 120_000 },
    { key: 'next', title: 'Client calls', dependsOn: ['fast'], writes: ['src/client.ts'], ms: 180_000 },
  ] }],
  reviews: { 'r-correct': { first: [MAJOR] } },
  verifications: { reviewTurns: { 'r-correct': 2 }, reviewedPhases: 1, completionChecks: 1 },
  acceptance: STANDARD,
})

const deliveryGoal = [
  'Build an invoicing web app: save, list, edit and reload invoices.',
  'Create GitHub Issues before committing changes.',
  'Divide all work into individual issues.',
  'Commit and push all completed changes.',
  'Always create Pull Requests.',
].join('\n')

add({
  id: 'managed-delivery',
  description: 'A managed GitHub workflow: issues, issue branches, verified pushes and pull requests; one worker, one reviewer.',
  diagnostic: false,
  lead: { agent: 'claude' },
  workers: 1,
  reviewers: [R.correctness],
  settings: { reviewRounds: 2, commit: false },
  goal: deliveryGoal,
  github: true,
  phases: twoPhases(phase => [{ key: `invoice-${phase}`, title: `Invoice feature ${phase + 1}`, writes: [`src/invoice${phase}.ts`] }]),
  reviews: { 'r-correct': { first: [MAJOR] } },
  verifications: { reviewTurns: { 'r-correct': 4 }, reviewedPhases: 2, completionChecks: 1 },
  acceptance: [...STANDARD, {
    id: 'delivered', description: 'Every phase has a verified, pushed pull request',
    check: o => {
      const bad = o.phases.filter(p => !p.delivery?.pull || p.delivery.head !== p.delivery.pushed)
      return { pass: !bad.length, detail: bad.length ? bad.map(p => p.title).join(', ') + ' not delivered' : `${o.phases.length} pull request(s)` }
    },
  }],
})

// ---- Diagnostics: known behaviour of the baseline, recorded as observations.

add({
  id: 'diag-strict-major-approve',
  description: 'A Strict (level 3) reviewer reports a major finding but returns approve.',
  diagnostic: true,
  lead: { agent: 'claude' },
  workers: 0,
  reviewers: [R.correctness],
  settings: { reviewRounds: 2 },
  goal: 'Build an invoicing web app: save, list, edit and reload invoices.',
  phases: [{ title: 'Invoice storage', goal: 'Save and reload invoices.' }],
  reviews: { 'r-correct': { first: [MAJOR], verdict: 'approve' } },
  verifications: { reviewTurns: { 'r-correct': 2 }, reviewedPhases: 1, completionChecks: 1 },
  acceptance: [{
    id: 'strict-major-blocks', description: 'A Strict reviewer\'s major finding forces a fix round even when it says approve',
    check: (o, seen) => {
      const fixes = seen.turns.filter(t => t.job === 'fix').length
      const f = o.phases[0]?.rounds[0]?.reviews[0]
      return { pass: fixes > 0 && f?.findings[0]?.status === 'fixed', detail: `verdict ${f?.verdict}, finding ${f?.findings[0]?.status}, ${fixes} fix turn(s), run ${o.status}` }
    },
  }, noOpenBlocking],
})

add({
  id: 'diag-check-incomplete',
  description: 'The final check returns complete=false and adds no phase.',
  diagnostic: true,
  lead: { agent: 'claude' },
  workers: 0,
  reviewers: [],
  settings: { reviewRounds: 0 },
  goal: 'Build an invoicing web app: save, list, edit and reload invoices.',
  phases: [{ title: 'Invoice storage', goal: 'Save and reload invoices.' }],
  reviews: {},
  checkAnswers: [{ complete: false, phases: [] }],
  verifications: { reviewTurns: {}, reviewedPhases: 0, completionChecks: 1 },
  acceptance: [{
    id: 'incomplete-not-success', description: 'A check that says the goal is not met never ends as a silent success',
    check: (o, seen) => ({ pass: o.outcome?.kind === 'incomplete' && o.lastCheck === 'stuck' && o.checks === 1 && seen.end.kind !== 'crashed',
      detail: `drive ended ${seen.end.kind}, status ${o.status}, lastCheck ${o.lastCheck}, summary ${o.summary === undefined ? 'none' : 'written'}` }),
  }],
})

add({
  id: 'diag-check-limit',
  description: 'Every completion check adds one phase until the check limit is exhausted.',
  diagnostic: true,
  lead: { agent: 'claude' },
  workers: 0,
  reviewers: [],
  settings: { reviewRounds: 0 },
  goal: 'Build an invoicing web app: save, list, edit and reload invoices.',
  phases: [{ title: 'Invoice storage', goal: 'Save and reload invoices.' }],
  reviews: {},
  checkAnswers: [
    { complete: false, phases: [{ title: 'Missing export', goal: 'Export invoices as CSV.' }] },
    { complete: false, phases: [{ title: 'Missing import', goal: 'Import invoices from CSV.' }] },
  ],
  verifications: { reviewTurns: {}, reviewedPhases: 0, completionChecks: 2 },
  acceptance: [{
    id: 'unchecked-work-not-success', description: 'Work added by the last allowed check is not shown as a verified success',
    check: (o, seen) => {
      const added = o.phases.filter(p => p.added).length
      const lastUnchecked = o.lastCheck === 'added'
      return { pass: o.outcome?.kind === 'incomplete' && lastUnchecked && o.checks === 2 && added === 2 && seen.end.kind !== 'crashed',
        detail: `drive ended ${seen.end.kind}, status ${o.status}, ${o.checks} check(s), ${added} phase(s) added, lastCheck ${o.lastCheck}` }
    },
  }],
})

// ---------------------------------------------------------------------------------------------------------
// Building a run and answering its turns

const MODEL = { agent: 'claude' as const, model: 'opus', effort: 'high' }

/** The run of a workload, started, with stable persona ids (lead, w1..wN, the reviewers' own). */
export function buildRun(w: Workload, api: BenchApi, now: number): Orchestration {
  const o = api.newOrchestration('/bench/project', { ...MODEL, agent: w.lead.agent, mode: 'auto' }, now)
  o.goal = w.goal
  o.personas[0]!.id = 'lead'
  o.personas[0]!.name = 'Lead'
  if (w.workers && !api.setWorkerGroups(o, [{ id: 'group', count: w.workers, ...MODEL }])) throw new Error(`${w.id}: worker groups refused`)
  let n = 0
  for (const p of o.personas) if (p.role === 'worker') { p.id = `w${++n}`; p.name = `Worker ${n}` }
  for (const r of w.reviewers) {
    o.personas.push({ ...api.newPersona('reviewer', MODEL), id: r.id, name: r.name, focus: r.focus, brief: `Review ${r.focus.toLowerCase()}.`, strictness: r.strictness })
  }
  Object.assign(o.settings, w.settings)
  api.startRun(o, now)
  if (w.github && o.tracker) o.tracker.repo = 'bench/app'
  return o
}

const fence = (tag: string, v: unknown) => '```' + tag + '\n' + JSON.stringify(v) + '\n```'

/** The scripted reply to a turn; null leaves it to the source's simulated team (`mockTeamReply`). */
export function replyFor(w: Workload, ctx: TurnContext): string | null {
  switch (ctx.job) {
    case 'plan': {
      const github = w.github
      return 'Planned from the project as it is.\n\n' + fence('mango-plan', {
        ...(github ? { issueTitle: 'feat(app): build the requested release' } : {}),
        phases: w.phases.map((p, i) => ({
          title: p.title, goal: p.goal,
          ...(github ? { issueTitle: `feat(app): ${p.title.toLowerCase()}`, checks: [`${p.title} works end to end.`] } : {}),
          // Give both versions the same assignments. Release 4fd8f04 ignores them with Plan first off.
          ...(p.tasks ? { tasks: tasksOf(w, i) } : {}),
        })),
      })
    }
    case 'assign':
      return 'Split by files so nobody shares one.\n\n' + fence('mango-tasks', { tasks: tasksOf(w, ctx.phaseIndex) })
    case 'work':
      return `Done: ${ctx.taskTitle ?? 'the task'}. Changed only my files and added a test; \`pnpm test\` passes.`
    case 'build':
      return `${ctx.phaseTitle} is integrated: the build is clean and the tests pass.`
    case 'earlyReview':
      return 'Check the reported types against the server during integration.'
    case 'review': return reviewReply(w, ctx)
    case 'fix': {
      const ids = [...ctx.prompt.matchAll(/^- \[([\w-]+)\] /gm)].map(m => m[1])
      return `${ids.map(id => `${id}: fixed, with a test.`).join('\n') || 'Nothing open to fix.'}\n\nThe build and the tests pass again.`
    }
    case 'check': {
      const answers = w.checkAnswers ?? [{ complete: true, phases: [] }]
      const a = answers[Math.min(ctx.checks, answers.length - 1)]!
      const summary = a.complete
        ? `Implemented ${w.phases.map(p => p.title).join(' and ')}. Run with pnpm dev. Checked the main paths and ran pnpm test successfully. No known gaps remain.`
        : 'Not everything the goal asks for is there.'
      return summary + '\n\n' + fence('mango-check', a.complete && !w.github ? { ...a, summary } : a)
    }
    case 'wrap':
      return 'The team built what the goal asked for, in reviewed phases. Run it with `pnpm dev`.'
    default:
      return null
  }
}

function tasksOf(w: Workload, phase: number) {
  const p = w.phases[phase]
  if (p?.tasks) return p.tasks.map(t => ({ key: t.key, title: t.title, brief: `Implement ${t.title.toLowerCase()} in its files and run the checks.`, dependsOn: t.dependsOn ?? [], writes: t.writes }))
  // A phase the check added: one task, so the run can finish it either way.
  return [{ key: `added-${phase}`, title: p?.title ?? 'Added work', brief: 'Implement the added work and run the checks.', dependsOn: [], writes: [`src/added${phase}.ts`] }]
}

function reviewReply(w: Workload, ctx: TurnContext): string {
  const script = w.reviews[ctx.persona.id] ?? { first: [] }
  if (ctx.reviewRound === 0) {
    const findings = script.first.map(f => ({ ...f, detail: `${f.title}. Reproduce it and fix it.` }))
    const verdict = script.verdict ?? (findings.length ? 'changes' : 'approve')
    return `${findings.length} finding(s).\n\n` + fence('mango-review', { verdict, summary: findings.length ? 'Needs work before it ships.' : 'Looks right.', findings, fixed: [] })
  }
  const listed = [...ctx.prompt.matchAll(/^- \[([\w-]+)\] /gm)].map(m => m[1]!)
  if (script.holdsOpenIn?.includes(ctx.reviewRound) && listed.length) {
    const [held, ...rest] = listed
    const first = script.first[0]!
    return 'One finding still reproduces.\n\n' + fence('mango-review', {
      verdict: 'changes', summary: 'The save error is still swallowed.', fixed: rest,
      findings: [{ id: held, severity: first.severity, title: first.title, where: first.where, detail: 'Still reproduces after the fix.' }],
    })
  }
  return 'Checked the fixes in the code: they hold.\n\n' + fence('mango-review', { verdict: 'approve', summary: 'The fixes are in and verified.', findings: [], fixed: listed })
}
