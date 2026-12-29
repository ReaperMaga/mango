/** A run, its steps and its replies for the tests of the Orchestrator's core (`app/slices/`). No tests in here. */
import assert from 'node:assert/strict'
import type { CommandRun, Folder, SliceRun, SliceSettings } from '../app/types/slices.ts'
import type { Step, StepKind, TurnOutcome } from '../app/slices/contract.ts'
import {
  act, applyCommand, applyFolder, applyGathered, applyLanded, applyOpened, applyProven, applySealed, applyTarget, applyTried, applyTurn, begin, startRun,
} from '../app/slices/apply.ts'
import { commandsDue, nextSteps } from '../app/slices/next.ts'
import { newRun, sliceOf } from '../app/slices/record.ts'

export const claude = { agent: 'claude', model: 'opus', effort: 'high' } as const
export const codex = { agent: 'codex', model: 'gpt-5.5', effort: 'high' } as const
export const settings = (more: Partial<SliceSettings> = {}): SliceSettings => ({
  builder: claude, reviewer: codex, planner: null, atOnce: 2, askFirst: false, newBranch: null, mode: 'auto', ...more,
})

export const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T
export const folder = (place: string): Folder => ({ path: `/copies/${place}`, branch: `mango/${place}`, from: 'c0' })
export const ran = (command: string, code: number | null, tree: string, at = 1): CommandRun => ({ command, code, ms: 10, at, tree, output: code === 0 ? '' : 'it broke', ...(code === null ? { stopped: 'time' } : {}) })
export const said = (text: string): TurnOutcome => ({ status: 'done', text })
export const failed = (error: string): TurnOutcome => ({ status: 'error', text: '', error })
export const block = (tag: string, value: unknown): string => `Here it is.\n\n\`\`\`mango-${tag}\n${JSON.stringify(value, null, 1)}\n\`\`\`\n`

export interface Sketch { slices: Record<string, { checks?: string[]; after?: string[] }>; look?: string[]; already?: string[]; project?: string[]; setup?: string | null; questions?: unknown[] }
/** A plan whose checks are proven by `test <id>`. */
export function planValue(p: Sketch) {
  const ids = [...new Set([...Object.values(p.slices).flatMap(s => s.checks ?? []), ...(p.already ?? [])])]
  return {
    title: 'Card payments', summary: 'Customers pay by card.', setup: p.setup ?? null, project: p.project ?? [],
    checks: ids.map(id => ({ id, text: `It is true: ${id}.`, ...(p.look?.includes(id) ? { look: true } : { command: `test ${id}` }), ...(p.already?.includes(id) ? { already: true } : {}) })),
    slices: Object.entries(p.slices).map(([id, s]) => ({ id, title: `Slice ${id}`, brief: `Build ${id}.`, checks: s.checks ?? [], after: s.after ?? [] })),
    questions: p.questions ?? [],
  }
}

/** Drives a run by hand, one result at a time. */
export class Bench {
  run: SliceRun
  now = 1000
  constructor(more: Partial<SliceSettings> = {}) {
    this.run = newRun({ id: 'o-test', projectPath: '/app', settings: settings(more), goal: 'Let customers pay by card' }, this.now)
    assert.ok(startRun(this.run, this.now))
    applyTarget(this.run, { branch: 'main', start: 'c0' }, this.now)
  }
  slice(id: string) { return sliceOf(this.run, id)! }
  check(id: string) { return this.run.checks.find(c => c.id === id)! }
  steps() { return nextSteps(this.run, this.now).map(s => [s.kind, s.slice ?? s.place ?? s.why].filter(Boolean).join(' ')) }
  /** The step that is due, begun. */
  step(kind: StepKind, slice?: string): Step {
    const step = nextSteps(this.run, this.now).find(s => s.kind === kind && s.slice === slice)
    assert.ok(step, `${kind} ${slice ?? ''} is not due, but: ${this.steps().join(', ') || 'nothing'}`)
    begin(this.run, step, ++this.now)
    return step
  }
  turn(kind: StepKind, slice: string | undefined, outcome: TurnOutcome, attempt = 0) { return applyTurn(this.run, this.step(kind, slice), outcome, attempt, ++this.now) }
  act(...a: Parameters<typeof act> extends [unknown, infer A, ...unknown[]] ? [A] : never) { return act(this.run, a[0], ++this.now) }

  /** The plan is made and tried: its project commands pass, its new checks fail. */
  plan(p: Sketch) {
    applyFolder(this.run, 'plan', folder('plan'), this.now)
    this.turn('plan', undefined, said(block('plan', planValue(p))))
    if (this.steps().includes('try')) this.try(c => p.project?.includes(c) || p.already?.some(a => c === `test ${a}`) || false)
    return this
  }
  try(passes: (command: string) => boolean) {
    const step = this.step('try')
    for (const c of commandsDue(this.run, step)) applyCommand(this.run, step, ran(c, passes(c) ? 0 : 1, 'base'), ++this.now)
    applyTried(this.run, step, ++this.now)
  }
  open(id: string) {
    const step = this.step('open', id)
    applyFolder(this.run, id, folder(id), ++this.now)
    applyOpened(this.run, step, ++this.now)
  }
  build(id: string, reply: Record<string, unknown> = { did: `Built ${id}.` }) { return this.turn('build', id, said(block('slice', reply))) }
  /** `onto`: the branch's commit it is on. */
  gather(step: Step, tree: string, onto = 'c0') {
    return applyGathered(this.run, step, { how: 'change', change: { commit: `c-${tree}`, tree, onto, shown: `s-${tree}`, files: [{ path: 'a.ts', added: 3, removed: 1, kind: 'changed' }] }, brought: [] }, ++this.now)
  }
  /** Runs what is due; the commands it ran. */
  commands(step: Step, id: string, bad: string[] = []): string[] {
    const due = commandsDue(this.run, step)
    for (const c of due) applyCommand(this.run, step, ran(c, bad.includes(c) ? 1 : 0, this.slice(id).change!.tree, this.now), ++this.now)
    return due
  }
  prove(kind: 'check' | 'merge', id: string, tree: string, bad: string[] = [], onto?: string) {
    const step = this.step(kind, id)
    this.gather(step, tree, onto)
    const due = this.commands(step, id, bad)
    return { step, due, lands: applyProven(this.run, step, ++this.now) }
  }
  review(id: string, findings: unknown[] = [], earlier: unknown[] = []) { return this.turn('review', id, said(block('review', { summary: 'Read it.', findings, earlier }))) }
  land(id: string, tree: string) {
    const { step, due, lands } = this.prove('merge', id, tree)
    assert.ok(lands)
    applySealed(this.run, step, { commit: `m-${id}`, onto: 'c0' }, ++this.now)
    applyLanded(this.run, step, { how: 'landed' }, ++this.now)
    return due
  }
  /** All the way, without trouble. */
  through(id: string) {
    this.open(id)
    this.build(id)
    this.prove('check', id, `t-${id}`)
    this.review(id)
    this.land(id, `t-${id}`)
    if (this.steps().includes(`close ${id}`)) applyFolder(this.run, id, null, ++this.now)
    return this
  }
}
export const heavy = (title: string, more: Record<string, unknown> = {}) => ({ severity: 'serious', title, file: 'a.ts', line: 3, detail: 'It charges twice.', proof: 'Tap twice.', ...more })
