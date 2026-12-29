import type { Message } from '~/types/chat'
import type { Check, Choice, CommandRun, Finding, Slice, SliceEvent, SliceRun } from '~/types/slices'

/** An example run, for the preview's demo (`stores/slices.ts`) and for the tests (`tests/fixtures/sliceRuns.ts`). */

export const MIN = 60_000
const claude: Choice = { agent: 'claude', model: 'opus', effort: 'high' }
const codex: Choice = { agent: 'codex', model: 'gpt-5.5', effort: 'high' }
const PROJECT = '/home/you/projects/shop'

export const passed = (command: string, at: number, more: Partial<CommandRun> = {}): CommandRun => ({ command, code: 0, ms: 14_000, at, tree: 'a'.repeat(40), output: '12 passed', ...more })
export const failed = (command: string, at: number, more: Partial<CommandRun> = {}): CommandRun => ({ command, code: 1, ms: 9000, at, tree: 'b'.repeat(40), output: 'expected 1 charge, got 2', ...more })

export function slice(id: string, title: string, more: Partial<Slice> = {}): Slice {
  return {
    id, title, brief: `Build “${title}”. Follow the patterns of src/pay, and add tests beside the ones that are there.`, checks: [], after: [], state: 'waiting', turn: 0,
    tries: { checks: 0, reviews: 0, conflicts: 0, agent: 0, moved: 0, turns: 0 }, runs: [], reviews: [], pictures: [], ...more,
  }
}
export const check = (id: string, text: string, command: string | null, more: Partial<Check> = {}): Check => ({ id, text, command, state: 'open', ...more })
export const finding = (id: string, title: string, more: Partial<Finding> = {}): Finding => ({ id, title, detail: 'Steps: tap Pay twice within a second. Expected one charge, two are made.', severity: 'serious', state: 'open', file: 'src/pay/charge.ts', line: 41, proof: 'tests/double.test.ts', ...more })

export function sliceRun(id: string, now: number, more: Partial<SliceRun> = {}): SliceRun {
  return {
    format: 3, id: `o-${id}`, projectPath: PROJECT, title: '',
    goal: 'Let customers pay with a saved card. A double tap must never charge twice, and the receipt has to show the VAT per line.',
    settings: { builder: { ...claude }, reviewer: { ...codex }, planner: null, atOnce: 3, askFirst: true, newBranch: null, mode: 'auto' },
    status: 'draft', holds: [], seq: 1, createdAt: now - 90 * MIN, updatedAt: now, activeMs: 0, planner: { turn: 0, tries: 0 }, setup: null,
    project: [], checks: [], slices: [], notes: [], folders: {}, chats: {}, events: [], ...more,
  }
}

export const landed = (at: number, files = 6) => ({ state: 'merged' as const, endedAt: at, landed: { commit: 'c'.repeat(40), at, files, added: 214, removed: 31 } })

/** A plan as the planner writes it, with the commands tried. */
export function planned(id: string, now: number, more: Partial<SliceRun> = {}): SliceRun {
  return sliceRun(id, now, {
    title: 'Card payments', status: 'waiting', rest: { reason: 'plan', at: now - 2 * MIN }, target: { branch: 'main', start: 'd'.repeat(40) },
    startedAt: now - 8 * MIN, activeMs: 6 * MIN, chats: { plan: 'chat-plan' },
    plan: { at: now - 2 * MIN, said: 'Customers save a card and pay with it. Receipts show the VAT per line.', corrections: 0, questions: [] },
    setup: 'pnpm install', project: [{ command: 'pnpm typecheck', state: 'works' }, { command: 'pnpm test', state: 'works' }],
    checks: [
      check('saved', 'A customer pays with a saved card', 'pnpm test tests/pay.test.ts', { run: failed('pnpm test tests/pay.test.ts', now - 3 * MIN) }),
      check('double', 'A double tap on Pay charges once', 'pnpm test tests/double.test.ts', { run: failed('pnpm test tests/double.test.ts', now - 3 * MIN) }),
      check('declined', 'A declined card says why, and the basket stays as it was', 'pnpm test tests/declined.test.ts', { run: failed('pnpm test tests/declined.test.ts', now - 3 * MIN) }),
      check('vat', 'The receipt shows the VAT for each line', null),
    ],
    slices: [
      slice('save-card', 'Save a card', { checks: [] }),
      slice('charge', 'Charge a saved card', { checks: ['saved', 'double'], after: ['save-card'] }),
      slice('declined', 'Say why a card was declined', { checks: ['declined'], after: ['charge'] }),
      slice('receipt', 'VAT on receipts', { checks: ['vat'] }),
      slice('history', 'Payment history', { after: ['charge'] }),
    ],
    events: [{ at: now - 8 * MIN, kind: 'started' }, { at: now - 4 * MIN, kind: 'planned', n: 5 }, { at: now - 2 * MIN, kind: 'tried', n: 5 }],
    ...more,
  })
}

/** The same run while it is built. */
export function building(id: string, now: number, more: Partial<SliceRun> = {}): SliceRun {
  const run = planned(id, now)
  delete run.rest
  const events: SliceEvent[] = [
    ...run.events.map(e => ({ ...e, at: e.at - 70 * MIN })), { at: now - 70 * MIN, kind: 'approved' }, { at: now - 69 * MIN, kind: 'opened', slice: 'save-card' }, { at: now - 40 * MIN, kind: 'built', slice: 'save-card' },
    { at: now - 32 * MIN, kind: 'passed', slice: 'save-card' }, { at: now - 20 * MIN, kind: 'landed', slice: 'save-card' }, { at: now - 14 * MIN, kind: 'reviewed', slice: 'charge', n: 2 },
  ]
  return {
    ...run, status: 'running', startedAt: now - 72 * MIN, runningSince: now - 66 * MIN, activeMs: 6 * MIN, seq: 40,
    plan: { ...run.plan!, approvedAt: now - 70 * MIN },
    chats: { 'plan': 'chat-plan', 'charge': 'chat-charge', 'charge:review': 'chat-charge-review', 'receipt': 'chat-receipt' },
    checks: run.checks.map(c => c.id === 'saved' ? { ...c, state: 'passed', at: now - 20 * MIN, run: passed(c.command!, now - 20 * MIN) } : c),
    slices: [
      { ...run.slices[0]!, ...landed(now - 20 * MIN), checks: ['saved'] },
      { ...run.slices[1]!, state: 'building', why: 'findings', now: { doing: 'build', at: now - 12 * MIN }, startedAt: now - 48 * MIN,
        reviews: [{ id: 'r1', at: now - 14 * MIN, tree: 'e'.repeat(40), onto: 'd'.repeat(40), said: 'Two ways to charge twice.', findings: [finding('f1', 'A retry after a timeout charges again'), finding('f2', 'Two tabs charge twice')] }] },
      run.slices[2]!,
      { ...run.slices[3]!, state: 'checking', now: { doing: 'command', at: now - 40_000, detail: 'pnpm test' }, startedAt: now - 31 * MIN },
      run.slices[4]!,
    ],
    events, ...more,
  }
}

/** The run in the middle of its work, paused. Its chats are the caller's to make: `chats` names who has one. */
export function demoRun(id: string, projectPath: string, now: number): SliceRun {
  const run = building(id, now)
  return {
    ...run, id, projectPath, status: 'paused', runningSince: undefined, activeMs: 72 * MIN, rest: { reason: 'person', at: now - 5 * MIN },
    // Nothing was built in its simulated copy yet, so there is nothing to check either.
    slices: run.slices.map(s => ({ ...s, now: undefined, ...(s.state === 'checking' ? { state: 'building' as const, why: 'build' as const } : {}) })),
  }
}

/** What was said in one of its chats. */
export function demoMessages(run: SliceRun, who: string, now: number): Message[] {
  const s = run.slices.find(x => x.id === who.split(':')[0])
  const [ask, answer] = !s ? [run.goal, run.plan?.said ?? '']
    : who.includes(':') ? [`Review the change of “${s.title}”.`, [s.reviews[0]?.said ?? 'Nothing to fix.', ...(s.reviews[0]?.findings.map(f => `- ${f.title}`) ?? [])].join('\n')]
      : [s.brief, `I am at work on “${s.title}”. The code is in place, the tests come next.`]
  return [
    { id: `m-${run.id}-${who}-0`, role: 'user', parts: [{ type: 'text', text: ask }], createdAt: now - 60 * MIN, fromAgent: true },
    { id: `m-${run.id}-${who}-1`, role: 'agent', parts: [{ type: 'text', text: answer }], createdAt: now - 50 * MIN, outcome: 'done', elapsedMs: 10 * MIN },
  ]
}
