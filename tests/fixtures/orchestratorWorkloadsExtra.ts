/**
 * Additional Orchestrator workloads for `scripts/benchmark-orchestrator.ts --set extra`, kept apart from the frozen six
 * (`orchestratorWorkloads.ts`, whose file and hash stay untouched). They cover what the frozen set cannot show: approved
 * independent phases in isolated worktrees, an early review beside a slow isolated task with a successor, and uneven
 * tasks where a slot frees early. Both sources (the 4fd8f04 release and later trees) run them with the same replies,
 * reviewers, checks, acceptance and durations, which follow the frozen set's model (`DURATIONS`, a task's own `ms`, the
 * slow reviewer). The person approves the plan at once where Plan first asks for it.
 *
 * `changes` simulates the diffs a workspace driver records: after the lead's build and fix turns (`phase.changes`, one
 * section per file the phase's tasks write; the file a finding names changes again with each fix), and after an isolated
 * task's turn (`task.changes`, its own files).
 *
 * Type imports only from Mango; change a workload only together with `EXTRA_WORKLOAD_VERSION`.
 */

import type { Orchestration, Phase, PhaseTask, RunChanges } from '../../app/types/orchestration.ts'
import { DURATIONS, replyFor, type PhaseSpec, type TurnContext, type Workload } from './orchestratorWorkloads.ts'

export const EXTRA_WORKLOAD_VERSION = 1

export interface ExtraWorkload extends Workload {
  phases: Array<PhaseSpec & { independent?: boolean }>
  /** The person approves the plan when Plan first asks. */
  approvePlan?: boolean
  /** The reply to a turn, before the frozen `replyFor`. */
  reply?(ctx: TurnContext): string | null
  /** The diff the driver records after a lead's build or fix turn of `phase`, or after an isolated `task`'s turn. */
  changes?(ctx: TurnContext, phase: Phase, task?: PhaseTask): RunChanges | undefined
}

const SLOW_REVIEWER_MS = 240_000

/** The frozen set's duration model, unchanged. */
function duration(w: ExtraWorkload) {
  return (ctx: TurnContext) => {
    if (ctx.job === 'work' && ctx.taskKey) {
      const t = w.phases[ctx.phaseIndex]?.tasks?.find(t => t.key === ctx.taskKey)
      if (t?.ms) return t.ms
    }
    if (ctx.job === 'review' && ctx.persona.id === 'r-tests') return SLOW_REVIEWER_MS
    return DURATIONS[ctx.job]
  }
}

const R = {
  correctness: { id: 'r-correct', name: 'Correctness', focus: 'Logic, data and error handling', strictness: 3 },
  tests: { id: 'r-tests', name: 'Tests', focus: 'Test coverage and the checks that were run', strictness: 3 },
} as const

const MAJOR = { severity: 'major' as const, title: 'A failed save is reported as saved', where: 'src/save.ts:42' }

const fence = (tag: string, v: unknown) => '```' + tag + '\n' + JSON.stringify(v) + '\n```'

/** The frozen plan reply, with each phase's `independent` flag added. */
function planWithIndependence(w: ExtraWorkload, ctx: TurnContext) {
  const text = replyFor(w, ctx)!
  const m = /```mango-plan\n(.*)\n```/s.exec(text)!
  const plan = JSON.parse(m[1]!) as { phases: Array<Record<string, unknown>> }
  plan.phases.forEach((p, i) => { if (w.phases[i]?.independent) p.independent = true })
  return text.replace(m[0], fence('mango-plan', plan))
}

/** One diff section per file the phase writes; the finding's file changes with each fix. */
function simulatedChanges(w: ExtraWorkload) {
  const fixes = new Map<string, number>()
  const diff = (files: string[], body: (f: string) => string, current: string): RunChanges => ({ base: 'a'.repeat(40), current, files,
    patch: files.map(f => `diff --git a/${f} b/${f}\nindex 1..2 100644\n--- a/${f}\n+++ b/${f}\n@@ -1 +1 @@\n-old\n+${body(f)}\n`).join('') })
  return (ctx: TurnContext, phase: Phase, task?: PhaseTask): RunChanges | undefined => {
    const spec = w.phases[ctx.phaseIndex]
    if (!spec) return
    if (task) return task.writes?.length ? diff(task.writes, () => 'v0', 'c'.repeat(40)) : undefined
    const n = ctx.job === 'fix' ? (fixes.get(phase.id) ?? 0) + 1 : fixes.get(phase.id) ?? 0
    fixes.set(phase.id, n)
    const files = [...new Set([...(spec.tasks ?? []).flatMap(t => t.writes), 'src/save.ts'])]
    return diff(files, f => f === 'src/save.ts' ? 'v' + n : 'v0', (n + 1).toString(16).padStart(40, 'b'))
  }
}

type Check = Workload['acceptance'][number]
const standard: Check[] = [
  { id: 'ends-done', description: 'The run ends done',
    check: (o, seen) => ({ pass: seen.end.kind === 'done' && o.status === 'done', detail: `drive ended ${seen.end.kind}, status ${o.status}` }) },
  { id: 'phases-done', description: 'Every phase is done',
    check: o => ({ pass: o.phases.length > 0 && o.phases.every(p => p.status === 'done'), detail: o.phases.map(p => `${p.title}: ${p.status}`).join('; ') }) },
  { id: 'review-coverage', description: 'Every reviewer reviewed every phase, and the last round of every phase approves',
    check: (o: Orchestration) => {
      const ids = o.personas.filter(p => p.role === 'reviewer').map(p => p.id)
      const gaps = o.phases.flatMap(p => [
        ...ids.filter(id => !p.rounds.some(r => r.reviews.some(v => v.persona === id))).map(id => `${p.title}: ${id} never reviewed`),
        ...(p.rounds.at(-1)?.reviews.some(v => v.verdict !== 'approve') ? [`${p.title}: last round not approved`] : []),
      ])
      return { pass: !gaps.length, detail: gaps.join('; ') || 'complete' }
    } },
  { id: 'no-unfixed-blocking', description: 'No blocker or major finding is left open or deferred without a fix',
    check: o => {
      const left = o.phases.flatMap(p => p.rounds.flatMap(r => r.reviews.flatMap(v => v.findings)))
        .filter(f => (f.severity === 'blocker' || f.severity === 'major') && f.status !== 'fixed')
      return { pass: !left.length, detail: left.map(f => `${f.severity} "${f.title}" ${f.status}`).join('; ') || 'none' }
    } },
  { id: 'check-complete', description: 'The last completion check found the goal met',
    check: o => ({ pass: o.lastCheck === 'complete', detail: `lastCheck ${o.lastCheck ?? 'none'}, ${o.checks} check(s)` }) },
]

export const EXTRA_WORKLOADS: ExtraWorkload[] = []

const add = (w: Omit<ExtraWorkload, 'duration' | 'diagnostic' | 'acceptance' | 'lead'> & Partial<Pick<ExtraWorkload, 'lead'>>) => {
  const full = { diagnostic: false, acceptance: standard, lead: { agent: 'claude' }, ...w } as ExtraWorkload
  full.duration = duration(full)
  full.changes = simulatedChanges(full)
  if (full.phases.some(p => p.independent)) full.reply = ctx => ctx.job === 'plan' ? planWithIndependence(full, ctx) : null
  EXTRA_WORKLOADS.push(full)
}

add({
  id: 'x-overlap',
  description: 'Plan first, isolated: phase 2 is independent of phase 1; two workers, uneven tasks so a slot frees while phase 1 works.',
  workers: 2,
  reviewers: [R.correctness, R.tests],
  settings: { reviewRounds: 2, planFirst: true, workspace: 'isolated' },
  approvePlan: true,
  goal: 'Build an invoicing web app: storage and an export.',
  phases: [
    { title: 'Invoice storage', goal: 'Save and reload invoices.', tasks: [
      { key: 'store', title: 'Storage', writes: ['src/store.ts'], ms: 600_000 },
      { key: 'schema', title: 'Schema', writes: ['src/schema.ts'], ms: 300_000 },
    ] },
    { title: 'Invoice export', goal: 'Export invoices as CSV.', independent: true, tasks: [
      { key: 'csv', title: 'CSV writer', writes: ['src/csv.ts'], ms: 300_000 },
      { key: 'download', title: 'Download button', writes: ['src/download.ts'], ms: 300_000 },
    ] },
  ],
  reviews: { 'r-correct': { first: [MAJOR] }, 'r-tests': { first: [] } },
  verifications: { reviewTurns: { 'r-correct': 4, 'r-tests': 2 }, reviewedPhases: 2, completionChecks: 1 },
})

add({
  id: 'x-early-review-successor',
  description: 'A Codex lead with early review on, isolated: a slow task with a successor, and a fast task; one reviewer finds a major.',
  lead: { agent: 'codex' },
  workers: 2,
  reviewers: [R.correctness],
  settings: { reviewRounds: 2, earlyReview: true, workspace: 'isolated' },
  goal: 'Build the invoice API and its client.',
  phases: [{ title: 'API and client', goal: 'Serve invoices and call the API from the client.', tasks: [
    { key: 'server', title: 'Server endpoints', writes: ['src/server.ts'], ms: 900_000 },
    { key: 'routes', title: 'Route table', dependsOn: ['server'], writes: ['src/routes.ts'], ms: 180_000 },
    { key: 'types', title: 'Client types', writes: ['src/types.ts'], ms: 120_000 },
  ] }],
  reviews: { 'r-correct': { first: [MAJOR] } },
  verifications: { reviewTurns: { 'r-correct': 2 }, reviewedPhases: 1, completionChecks: 1 },
})

add({
  id: 'x-uneven',
  description: 'Two workers, five tasks of uneven length in one phase, a long task with a successor; slots free at different times.',
  workers: 2,
  reviewers: [R.correctness],
  settings: { reviewRounds: 2 },
  goal: 'Build the invoice import pipeline.',
  phases: [{ title: 'Import pipeline', goal: 'Parse, store and report imported invoices.', tasks: [
    { key: 'format', title: 'Number format', writes: ['src/format.ts'], ms: 120_000 },
    { key: 'parser', title: 'Parser', writes: ['src/parser.ts'], ms: 600_000 },
    { key: 'labels', title: 'Labels', writes: ['src/labels.ts'], ms: 120_000 },
    { key: 'store', title: 'Storage', dependsOn: ['parser'], writes: ['src/store.ts'], ms: 300_000 },
    { key: 'report', title: 'Import report', writes: ['src/report.ts'], ms: 120_000 },
  ] }],
  reviews: { 'r-correct': { first: [MAJOR] } },
  verifications: { reviewTurns: { 'r-correct': 2 }, reviewedPhases: 1, completionChecks: 1 },
})
