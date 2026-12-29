/** Example runs in every state (`app/types/slices.ts`), for tests and for looking at the page: `sliceRuns(now)`. */
import type { Aside, Change, SliceRun, Slice } from '../../app/types/slices.ts'
import { MIN, building, check, failed, finding, landed, passed, planned, slice, sliceRun } from '../../app/utils/sliceDemo.ts'

export { check, failed, finding, passed, slice, sliceRun }

const aside = (reason: Aside['reason'], now: number, more: Partial<Aside> = {}): Aside => ({ reason, at: now - 6 * MIN, back: 'building', ...more })
const picture = (name: string, fill: string) => ({
  id: `pic-${name}`, name: `${name}.png`, path: `/tmp/${name}.png`, mime: 'image/png', size: 48_000, kind: 'image' as const,
  thumb: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="208"><rect width="320" height="208" fill="${fill}"/><rect x="24" y="24" width="180" height="16" rx="3" fill="white" opacity=".8"/><rect x="24" y="60" width="272" height="10" rx="3" fill="white" opacity=".4"/><rect x="24" y="82" width="272" height="10" rx="3" fill="white" opacity=".4"/><rect x="24" y="150" width="96" height="28" rx="6" fill="white" opacity=".9"/></svg>`)}`,
})

function put(run: SliceRun, id: string, change: Partial<Slice>): SliceRun {
  return { ...run, slices: run.slices.map(s => s.id === id ? { ...s, ...change } : s) }
}
/** What a builder left in its copy, for a reviewer to read. */
const change = (path: string): Change => ({ commit: 'c'.repeat(40), tree: 'e'.repeat(40), onto: 'd'.repeat(40), shown: 'c'.repeat(40), files: [{ path, added: 64, removed: 8, kind: 'changed' }] })

function finished(id: string, now: number, more: Partial<SliceRun> = {}): SliceRun {
  const run = building(id, now)
  const last = 'The four things you asked for work together. The history page loads all payments at once, which gets slow after a few thousand.'
  return {
    ...run, status: 'done', endedAt: now - 4 * MIN, runningSince: undefined, activeMs: 124 * MIN,
    checks: run.checks.map((c, i) => c.command
      ? { ...c, state: 'passed', at: now - (4 + i) * MIN, run: passed(c.command, now - (4 + i) * MIN) }
      : { ...c, state: 'passed', at: now - 5 * MIN }),
    slices: run.slices.map((s, i) => ({ ...s, ...landed(now - (80 - 16 * i) * MIN, 3 + i), now: undefined, why: undefined,
      reviews: s.id === 'history' ? [{ id: 'r9', at: now - 20 * MIN, tree: 'f'.repeat(40), onto: 'd'.repeat(40), said: 'Fine.', findings: [finding('m1', 'The history loads every payment at once', { severity: 'minor', file: 'src/pages/history.tsx', line: 18 }), finding('m2', 'An empty history shows a blank page', { severity: 'minor', file: 'src/pages/history.tsx', line: 40 })] }] : s.reviews.map(r => ({ ...r, findings: r.findings.map(f => ({ ...f, state: 'fixed' as const })) })) })),
    last: { rounds: 1, at: now - 5 * MIN, landed: 5, said: last }, summary: last,
    events: [...run.events, { at: now - 5 * MIN, kind: 'last' }, { at: now - 4 * MIN, kind: 'done' }],
    ...more,
  }
}

const LONG = 'Move every payment that is still on the old provider over to the new one without a gap'
const VERBS = ['Read', 'Store', 'Check', 'Show', 'Send', 'Sort', 'Export', 'Archive']
const THINGS = ['the cards', 'the refunds', 'the invoices']

/** Every state, by name. */
export function sliceRuns(now: number) {
  const base = building('x', now)
  const first = planned('x', now)
  const words = (text: string, at: number, more = {}) => ({ id: `n${at}`, at, by: 'person' as const, text, taken: at + 5000, ...more })
  return {
    draft: sliceRun('draft', now, { goal: '' }),
    written: sliceRun('written', now),
    planning: sliceRun('planning', now, { status: 'running', startedAt: now - 3 * MIN, runningSince: now - 3 * MIN, now: { doing: 'plan', at: now - 3 * MIN }, chats: { plan: 'chat-plan' }, folders: {}, target: { branch: 'main', start: 'd'.repeat(40) } }),
    trying: planned('trying', now, { status: 'running', rest: undefined, runningSince: now - MIN, now: { doing: 'command', at: now - 20_000, detail: 'pnpm test tests/double.test.ts' }, checks: planned('t', now).checks.map((c, i) => i ? { ...c, run: undefined } : c) }),
    plan: planned('plan', now),
    questions: planned('questions', now, {
      plan: { at: now - 2 * MIN, said: 'Customers save a card and pay with it. Receipts show the VAT per line.', corrections: 2, questions: [
        { id: 'q1', text: 'Which payment provider keeps the cards?', options: ['Stripe, as for one-off payments', 'Adyen'], assumed: 'Stripe, as for one-off payments' },
        { id: 'q2', text: 'May a customer keep more than one card?', options: ['One card', 'Up to five', 'As many as they like'], assumed: 'One card' },
      ] },
      project: [{ command: 'pnpm typecheck', state: 'works' }, { command: 'pnpm lint', state: 'broken', run: failed('pnpm lint', now - 3 * MIN) }],
      checks: planned('q', now).checks.map(c => c.id === 'declined' ? { ...c, run: passed(c.command!, now - 3 * MIN) } : c),
    }),
    changing: planned('changing', now, { status: 'running', rest: undefined, runningSince: now - MIN, now: { doing: 'plan', at: now - 40_000 }, notes: [words('Leave the payment history out for now.', now - 45_000)] }),
    // Once more after the person's words: an answer it stands on now, what is new, and what no slice makes true any more.
    replanned: planned('replanned', now, {
      plan: { ...first.plan!, settled: [{ text: 'Which payment provider keeps the cards?', answer: 'Adyen' }], changed: { checks: ['vat'], slices: ['charge', 'history'] } },
      checks: first.checks.map(c => c.id === 'vat' ? { ...c, state: 'left-out' } : c), slices: first.slices.map(s => s.id === 'receipt' ? { ...s, checks: [] } : s),
    }),
    building: building('building', now),
    talking: building('talking', now, { notes: [
      words('Does this also cover refunds to a saved card?', now - 4 * MIN),
      { id: 'a1', at: now - 2 * MIN, by: 'planner', text: 'Yes. A refund goes back to the card that was charged, also when the customer has removed it since. I added a check for that to **Charge a saved card**.' },
    ] }),
    approval: building('approval', now),
    // Two wait for the person, and one that needs neither of them goes on.
    aside: put(put(put(building('aside', now), 'history', { state: 'building', why: 'build', after: ['save-card'], now: { doing: 'build', at: now - 4 * MIN }, startedAt: now - 5 * MIN }), 'charge', { state: 'aside', aside: aside('findings', now, { back: 'reviewing' }), now: undefined, tries: { checks: 0, reviews: 3, conflicts: 0, agent: 0, moved: 0, turns: 5 } }),
      'receipt', { state: 'aside', now: undefined, aside: aside('question', now, { detail: 'Should the VAT of a gift card count when it is bought, or when it is used?' }) }),
    checks: { ...put(put(base, 'charge', { state: 'aside', aside: aside('checks', now, { back: 'checking' }), now: undefined, tries: { checks: 4, reviews: 1, conflicts: 0, agent: 0, moved: 0, turns: 5 }, runs: [failed('pnpm test tests/double.test.ts', now - 6 * MIN)] }), 'receipt', { state: 'aside', now: undefined, aside: aside('yours', now, { files: ['src/receipt/lines.ts', 'src/receipt/vat.ts'], back: 'merging' }) }), id: 'o-checks', status: 'waiting' as const, rest: { reason: 'aside' as const, at: now - 6 * MIN } },
    limit: building('limit', now, { slices: base.slices.map(s => s.id === 'charge' ? { ...s, now: undefined } : s), holds: [{ agent: 'claude', reason: 'limit', since: now - 9 * MIN, until: now + 48 * MIN, tries: 1, detail: 'Usage limit reached' }] }),
    // Whatever could go on without its reviewer has.
    signin: { ...put(put(base, 'charge', { state: 'reviewing', why: undefined, now: undefined, change: change('src/pay/charge.ts') }), 'receipt', { state: 'reviewing', now: undefined, change: change('src/receipt/vat.ts') }),
      id: 'o-signin', status: 'waiting' as const, runningSince: undefined, activeMs: 63 * MIN, rest: { reason: 'signin' as const, at: now - 9 * MIN, agent: 'codex' as const }, holds: [{ agent: 'codex' as const, reason: 'signin' as const, since: now - 9 * MIN, until: null, tries: 1, detail: 'Not signed in' }] },
    look: { ...put(finished('look', now), 'receipt', { pictures: [picture('receipt', '#5b6b7a'), picture('receipt-narrow', '#7a6b5b')] }), status: 'waiting' as const, rest: { reason: 'look' as const, at: now - 3 * MIN }, endedAt: undefined, summary: undefined, last: undefined, events: finished('l', now).events.filter(e => e.kind !== 'done'), checks: finished('l', now).checks.map(c => c.command ? c : { ...c, state: 'open' as const, at: undefined }) },
    failed: sliceRun('failed', now, { status: 'waiting', startedAt: now - 9 * MIN, activeMs: 9 * MIN, planner: { turn: 3, tries: 3 }, rest: { reason: 'failed', at: now - MIN, detail: 'The agent stopped answering three times in a row.' }, chats: { plan: 'chat-plan' } }),
    folder: building('folder', now, { status: 'waiting', runningSince: undefined, rest: { reason: 'folder', at: now - MIN, detail: 'The branch main is gone.' } }),
    paused: building('paused', now, { status: 'paused', runningSince: undefined, activeMs: 72 * MIN, rest: { reason: 'person', at: now - 5 * MIN }, slices: base.slices.map(s => ({ ...s, now: undefined })) }),
    done: finished('done', now),
    branch: finished('branch', now, {
      settings: { ...base.settings, newBranch: 'feat/card-payments' }, target: { branch: 'feat/card-payments', start: 'd'.repeat(40) },
      checks: finished('b', now).checks.map(c => c.id === 'double' ? { ...c, state: 'accepted' as const, run: failed(c.command!, now - 9 * MIN) } : c),
    }),
    large: building('large', now, {
      title: 'Move all payments, refunds and invoices of every country to the new payment provider today',
      slices: Array.from({ length: 24 }, (_, i) => slice(`s${i}`, i % 5 === 2 ? `${LONG}, ${i}`.slice(0, 90) : `${VERBS[i % 8]} ${THINGS[i % 3]} of step ${i + 1}`,
        i < 9 ? landed(now - (90 - i * 9) * MIN, i + 1)
          : i === 9 ? { state: 'aside', aside: aside('conflict', now, { back: 'merging', files: ['src/pay/provider.ts', 'src/pay/refund.ts', 'src/pay/index.ts'] }) }
            : i < 13 ? { state: 'building', why: i === 11 ? 'checks' : 'build', now: { doing: 'build', at: now - i * MIN } }
              : { after: i > 14 ? [`s${i - 3}`, `s${i - 2}`] : [] })),
    }),
  } satisfies Record<string, SliceRun>
}
export type SliceRunName = keyof ReturnType<typeof sliceRuns>
