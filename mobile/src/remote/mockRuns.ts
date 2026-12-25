import type { Attachment, Message, Thread } from '~/types/chat'
import type { Orchestration, Persona, Phase, PhaseTask, RunChanges } from '~/types/orchestration'
import { parseEnvPath } from '~/utils/envPath'
import { ENVIRONMENT, wrapRun } from '~/utils/sharedRuns'
import {
  fail, leadOf, newOrchestration, newPersona, pause, proseOf, resume, startRun,
} from '~/utils/orchestration'
import { createControl, drive, noteText, type Control, type EngineDeps, type TurnResult } from '~/utils/orchestrationEngine'
import type { IssueThread, TrackerDeps } from '~/utils/orchestrationTracker'
import type { Workflow } from '~/utils/orchestrationWorkflow'
import { confirmCriterion } from '~/utils/runDecisions'
import { interruptAttempts } from '~/utils/runObservations'
import { setWorkerGroups } from '~/utils/runWorkflow'
import { MOCK_SUMMARY, mockJobOf, mockTeamReply, type MockJob } from '~/utils/mockTeam'
import { mockRepository } from '~/utils/mockWorkflow'
import { MOCK_SHOT_PATH, MOCK_SHOT_PNG } from './mockPictures'
import {
  REFUSED, applySteer, drivenThere, heldChange, heldSteer, inboxFile, pausedRecheck, readTeam, teamId, type TeamAction, type TeamRun,
} from './teams'
import type { EnvRemote } from './types'

/**
 * The web preview's Orchestrator runs: one in every state, in the shop API of the first environment. The address picks
 * them, `?runs=work` or `?runs=work,review`, `?runs=all` for every one; none without it. Read once when the page loads.
 *
 * Each is a scene: a goal, a team and what each turn answers. The desktop's own engine (`drive`) plays it on a made-up
 * clock up to the point it shows, so every record is one a real run could have. A shown run then stays as it is until the
 * person does something: from there the same engine goes on with a team that answers after a few seconds, marked Simulated.
 */
export const MOCK_RUNS = ['plan', 'approval', 'work', 'review', 'question', 'signoff', 'paused', 'failed', 'notmet', 'done', 'elsewhere', 'legacy'] as const
export type MockRun = typeof MOCK_RUNS[number]

/** Where they are. */
export const MOCK_RUNS_PATH = 'env://mock-forge/dev/home/agent/work/shop-api'
const REPO = 'acme/shop-api'
export const mockRunId = (name: MockRun) => `o-mock-${name}`

export function parseMockRuns(search: string | undefined): MockRun[] {
  const asked = (new URLSearchParams(search ?? '').get('runs') ?? '').split(',')
  return asked.includes('all') ? [...MOCK_RUNS] : MOCK_RUNS.filter(name => asked.includes(name))
}

/** The page's own; none in the app and in tests, which have no address. */
export const pageMockRuns: MockRun[] = parseMockRuns((globalThis as { location?: { search?: string } }).location?.search)

const MIN = 60_000
const DAY = 24 * 60 * MIN
const tick = () => new Promise<void>(r => setTimeout(r, 0))
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const block = (tag: string, v: unknown) => '```' + tag + '\n' + JSON.stringify(v, null, 2) + '\n```'

/* ---------- a scene ---------- */

/** One turn a persona is asked for. */
interface Asked {
  job: MockJob
  persona: Persona
  o: Orchestration
  /** The phase it is about, and its index (-1: none). */
  phase?: Phase
  at: number
  task?: PhaseTask
  /** The scene's clock. */
  now: number
  control: Control
}
interface Answer {
  text: string
  /** How long the turn took; default by its job. */
  minutes?: number
  error?: string
  checks?: (Omit<NonNullable<TurnResult['checks']>[number], 'exit'> & { exit?: number })[]
}
interface Scene {
  title: string
  goal: string
  settings?: Partial<Orchestration['settings']>
  /** The team besides its lead: how many workers, and the reviewers. */
  workers: number
  reviewers: { name: string; focus: string; strictness?: Persona['strictness'] }[]
  lead?: Partial<Persona>
  workerNames?: string[]
  /** How long ago the last thing happened, in minutes. */
  ago: number
  driver?: string
  /** Before it starts. */
  before?: (o: Orchestration) => void
  /** What a turn answers; null: it is still going at the moment the run shows. */
  turn: (asked: Asked) => Answer | null
  /** What happened after the last turn. */
  after?: (o: Orchestration, now: number, chats: ReadonlyMap<string, Thread>) => void
}

const MINUTES: Partial<Record<NonNullable<MockJob>, number>> = { plan: 6, assign: 3, work: 17, build: 9, review: 7, fix: 11, check: 5, wrap: 3, steer: 2 }

const plan = (phases: { title: string; goal: string; checks?: string[]; tasks?: Record<string, unknown>[] }[], words = 'I read the project and split the work so each phase leaves it working.') =>
  ({ text: `${words}\n\n${block('mango-plan', { issueTitle: 'feat(api): ' + phases[0]!.title.toLowerCase(),
    phases: phases.map(p => ({ issueTitle: 'feat(api): ' + p.title.toLowerCase(), ...p })) })}` })
const review = (verdict: 'approve' | 'changes', summary: string, findings: Record<string, unknown>[] = [], fixed: string[] = []) =>
  ({ text: `${summary}\n\n${block('mango-review', { verdict, summary, findings, fixed })}` })
const shot = (path: string, caption: string) => '\n\n' + block('mango-screenshot', { path, caption })
/** The findings a reviewer still has open in a phase. */
const mine = (a: Asked) => (a.phase?.rounds ?? []).flatMap(r => r.reviews).filter(v => v.persona === a.persona.id)
  .flatMap(v => v.findings).filter(f => f.status === 'open')
const task = (key: string, title: string, brief: string, writes: string[], dependsOn: string[] = []) => ({ key, title, brief, writes, dependsOn })
const met = { text: `Every phase is in and its checks pass.\n\n${block('mango-check', { complete: true, phases: [] })}` }

/** A phase's changes as Git gives them. A file's lines start with 0 when it is new; one with only removed lines is deleted. */
function changed(files: Record<string, (string | 0)[]>): RunChanges {
  const patch = Object.entries(files).map(([path, [first, ...rest]]) => {
    const added = first === 0
    const lines = added ? rest.map(l => `+${l}`) : [first, ...rest] as string[]
    const gone = !added && lines.every(l => l.startsWith('-'))
    const count = (mark: string) => lines.filter(l => l.startsWith(mark) || l.startsWith(' ')).length
    return [`diff --git a/${path} b/${path}`, ...(added ? ['new file mode 100644'] : gone ? ['deleted file mode 100644'] : []),
      added ? '--- /dev/null' : `--- a/${path}`, gone ? '+++ /dev/null' : `+++ b/${path}`,
      `@@ -${added ? 0 : 1},${count('-')} +${gone ? 0 : 1},${count('+')} @@`, ...lines, ''].join('\n')
  })
  return { base: 'b'.repeat(40), current: 'c'.repeat(40), patch: patch.join(''), files: Object.keys(files) }
}

/** What a turn answers when its scene has nothing of its own to say. */
function ordinary(a: Asked): Answer {
  switch (a.job) {
    // Asked again once the phase before is in: the tasks stay as the plan had them.
    case 'assign': return { text: 'The split still fits what is there now.\n\n' + block('mango-tasks', { tasks: (a.phase?.tasks ?? []).map(t => ({
      key: t.key, title: t.title, brief: t.brief, writes: t.writes, dependsOn: t.dependsOn?.map(id => a.phase!.tasks!.find(x => x.id === id)?.key) })) }) }
    case 'work': return { text: `${a.task?.title} is in, with tests. \`pnpm test\` passes and nothing is left open.` }
    case 'build': return { text: `${a.phase?.title} is integrated. The build is clean and the tests pass.` }
    case 'review': return review('approve', 'Checked the changes against the phase. Nothing to add.', [], mine(a).map(f => f.id))
    case 'fix': return { text: 'Fixed what was found, each with a test. The build and the tests pass again.' }
    case 'check': return met
    case 'wrap': return { text: 'The orders API takes refunds. Try it with `pnpm dev`. The tests pass. Partial refunds are left for later.' }
    default: return { text: mockTeamReply('') ?? 'Done.' }
  }
}

/* ---------- the scenes ---------- */

const API = { name: 'API reviewer', focus: 'Contracts, status codes and compatibility' }
const DATA = { name: 'Data reviewer', focus: 'Migrations, constraints and queries', strictness: 4 as const }
const SECURITY = { name: 'Security reviewer', focus: 'Input handling, permissions and secrets', strictness: 5 as const }
const LONG_TITLE = 'Move the nightly invoice export, its retries and the accounting team\'s CSV format from the old cron server into the shop API'
const LONG_WORKER = 'Integrations and background jobs engineer'

const REFUNDS = [
  { title: 'Refund model', goal: 'Store refunds with their order and payment.', checks: ['pnpm test', 'A refund survives a restart.'],
    tasks: [task('table', 'Refunds table', 'Add the table and its migration.', ['src/db/refunds.ts']), task('types', 'Refund types', 'Describe a refund.', ['src/orders/types.ts'])] },
  { title: 'Refund endpoint', goal: 'POST /orders/:id/refund refunds an order in full, once.', checks: ['pnpm test', 'A second refund answers 409.'],
    tasks: [task('route', 'Refund route', 'Add the route and its validation.', ['src/api/refund.ts']), task('provider', 'Payment provider call', 'Ask the provider once, with an idempotency key.', ['src/payments/refund.ts'])] },
]
const REFUND_GOAL = 'Refund an order in full from the API.\n\nA refund happens once. A second request says so and changes nothing.'

const SCENES: Record<MockRun, Scene> = {
  plan: {
    title: 'Gift cards at checkout', goal: 'Let customers buy a gift card and pay with one, in full or in part.',
    workers: 2, reviewers: [API, SECURITY], ago: 2,
    turn: () => null,
  },

  approval: {
    title: LONG_TITLE,
    goal: [
      'The invoice export still runs on the old cron server. Move it into this API so the server can be switched off.',
      ...Array.from({ length: 14 }, (_, i) => `${i + 1}. ${[
        'Keep the CSV byte for byte as accounting gets it now, including the separator, the decimal comma and the empty last line.',
        'Run at 02:30 in the shop\'s time zone, also on the two days a year the clock changes.',
        'Try a failed upload again three times, ten minutes apart, then tell the on-call person.',
        'Never send the same invoice twice, even when two exports run at once.',
        'Leave the old script in the repository until accounting has confirmed a full month.',
      ][i % 5]}`),
    ].join('\n'),
    settings: { planFirst: true }, lead: { agent: 'codex', model: 'default', effort: 'high' },
    workers: 8, workerNames: [LONG_WORKER], reviewers: [API, DATA, SECURITY], ago: 12,
    turn: a => a.job !== 'plan' ? null : plan([
      { title: 'Export job', goal: 'Build the CSV from the database and compare it with last month\'s files.', checks: ['pnpm test', 'Last month\'s files match byte for byte.'],
        tasks: [task('csv', 'CSV writer', 'Write the CSV in accounting\'s format.', ['src/export/csv.ts']), task('query', 'Invoice query', 'Read the day\'s invoices.', ['src/export/query.ts']),
          task('compare', 'Comparison with the old files', 'Compare a month of files.', ['tests/export.test.ts'], ['csv', 'query'])] },
      { title: 'Schedule and retries', goal: 'Run every night, try again after a failure and never send twice.', checks: ['A failed upload is tried three times.'],
        tasks: [task('schedule', 'Nightly schedule', 'Run at 02:30 shop time.', ['src/jobs/schedule.ts']), task('retry', 'Retries and the on-call message', 'Try again, then tell someone.', ['src/jobs/retry.ts'])] },
      { title: 'Switch over', goal: 'Run both side by side for a week, then turn the old cron entry off.', checks: ['Both exports match for a week.'],
        tasks: [task('docs', 'Runbook', 'Say how to check, repeat and stop an export.', ['docs/export.md'])] },
    ]),
  },

  work: {
    title: 'Order search', goal: 'Search orders by number, customer and date, fast enough to type into.',
    workers: 4, workerNames: ['Search engineer', 'API engineer', LONG_WORKER, 'Test engineer'], reviewers: [API, DATA], ago: 6,
    turn: (a) => {
      if (a.job === 'plan') return plan([
        { title: 'Search index', goal: 'Keep an index of the orders in the database.', checks: ['pnpm test'],
          tasks: [task('index', 'Index and migration', 'Add the index.', ['src/db/search.ts']), task('fill', 'Fill it from the orders there are', 'Backfill in batches.', ['src/jobs/backfill.ts'])] },
        { title: 'Search endpoint', goal: 'GET /orders/search with paging, filters and sensible errors.', checks: ['pnpm test', 'A search over a million orders answers within 100 ms.'],
          tasks: [
            task('query', 'Query parser', 'Read numbers, names and dates from one field.', ['src/search/parse.ts']),
            task('route', 'Search route with paging', 'Add the route.', ['src/api/search.ts']),
            task('sync', 'Keep the index in step when an order is changed by a webhook, an import or a support agent', 'Update the index with the order.', ['src/jobs/index-orders.ts']),
            task('load', 'Load test', 'Measure it with a million orders.', ['tests/search.load.ts'], ['query', 'route']),
          ] },
        { title: 'Search in the admin', goal: 'Use the endpoint in the admin\'s order list.', tasks: [task('admin', 'Search field', 'Add the field to the list.', ['src/admin/orders.ts'])] },
      ])
      return a.job === 'work' && a.at === 1 ? null : ordinary(a)
    },
  },

  review: {
    title: 'Refunds', goal: REFUND_GOAL, workers: 2, settings: { reviewRounds: 3 }, ago: 3,
    reviewers: [API, DATA, SECURITY,
      { name: 'Payments reviewer', focus: 'Amounts, currencies and the provider\'s rules', strictness: 5 },
      { name: 'Performance reviewer', focus: 'Queries and response times', strictness: 2 },
      { name: 'Test reviewer', focus: 'Whether the tests would catch a mistake' },
      { name: 'Documentation reviewer', focus: 'Whether the API docs still say what it does', strictness: 1 },
      { name: 'Accessibility and wording reviewer for the messages customers read', focus: 'Plain, correct error messages' }],
    turn: (a) => {
      if (a.job === 'plan') return plan(REFUNDS)
      if (a.job !== 'review' || a.at !== 1) return ordinary(a)
      const [first, second] = mine(a)
      if (a.persona.id === 'r4') return !first ? review('changes', 'A refund can be sent twice, and cents are lost.', [
        { severity: 'blocker', title: 'Two requests at once refund twice', detail: 'Both read `refundedAt` before either writes it. Take a lock on the order, or let the database refuse the second one.', where: 'src/payments/refund.ts:24' },
        { severity: 'major', title: 'Amounts are rounded to whole units', detail: 'JPY has no cents, but EUR does. Use the currency\'s own exponent.', where: 'src/payments/refund.ts:41' },
      ]) : review('changes', 'The lock holds. The rounding is still wrong for currencies with three decimals.', [
        { id: second!.id, severity: 'major', title: second!.title, detail: 'KWD has three decimals. The exponent is still fixed at two.', where: 'src/payments/refund.ts:41' }], [first.id])
      if (a.persona.id === 'r3') return !first ? review('changes', 'Anyone signed in can refund any order.', [
        { severity: 'blocker', title: 'No permission check on the refund route', detail: 'The route only asks for a session. Require the `refund` permission.', where: 'src/api/refund.ts:12' }])
        : null
      if (a.persona.id === 'r1') return !first ? review('changes', 'A second refund answers 500.', [
        { severity: 'major', title: 'A second refund answers 500 instead of 409', detail: 'Return 409 with the first refund in the body.', where: 'src/api/refund.ts:30' },
        { severity: 'minor', title: 'The error has no code', detail: 'The other routes send one.', where: 'src/api/refund.ts:33' }])
        : review('approve', 'Both are right now.', [], [first.id, second!.id])
      return ordinary(a)
    },
  },

  question: {
    title: 'Order confirmation emails', goal: 'Send a confirmation after each order, in the customer\'s language.',
    workers: 2, reviewers: [API], ago: 25,
    turn: (a) => {
      if (a.job === 'plan') return plan([{ title: 'Confirmation email', goal: 'Send one email per order.', checks: ['pnpm test'],
        tasks: [task('template', 'Email template', 'Write the template.', ['src/mail/order.ts']), task('send', 'Send it once', 'Send after the payment.', ['src/mail/send.ts'])] }])
      return a.task?.title === 'Send it once' ? { text: 'The provider account decides how failures come back.\n\n' + block('mango-question', {
        question: 'Which service should send the emails? The project has keys for two of them, and only one can tell us when an address does not exist.',
        options: ['Postmark, as the invoices do', 'Amazon SES, as the newsletter does', 'Neither yet: write the emails to a file until this is decided'],
      }) } : ordinary(a)
    },
  },

  signoff: {
    title: 'Stock levels in the product list', goal: 'Show how many are left of a product when fewer than ten are.',
    settings: { signOff: true }, workers: 1, reviewers: [API], ago: 40,
    turn: a => a.job === 'plan' ? plan([{ title: 'Low stock note', goal: 'Add the number to the product list.', checks: ['pnpm test', 'A product with nine left says so.'],
      tasks: [task('stock', 'Stock in the list', 'Add the field.', ['src/api/products.ts'])] }])
      : a.job === 'build' ? { text: 'The list now carries `stockLeft` when fewer than ten are left.' + shot(MOCK_SHOT_PATH, 'A product with nine left') } : ordinary(a),
  },

  paused: {
    title: 'Rate limits', goal: 'Limit how often one key may call the API, and say when it may try again.', workers: 2, reviewers: [SECURITY], ago: 3 * 60,
    turn: (a) => {
      if (a.job === 'plan') return plan([
        { title: 'Counting', goal: 'Count calls per key.', tasks: [task('count', 'Counter', 'Count in Redis.', ['src/limits/count.ts'])] },
        { title: 'Answers', goal: 'Answer 429 with Retry-After.', tasks: [task('answer', '429 answers', 'Add the header.', ['src/api/limit.ts']), task('docs', 'Documentation', 'Say what the limits are.', ['docs/limits.md'])] }])
      // The person's Pause: the turns going then finish first.
      if (a.at === 1 && a.job === 'work') a.control.pause()
      return ordinary(a)
    },
  },

  failed: {
    title: 'Webhook signatures', goal: 'Sign every webhook so the receiver can check who sent it.', workers: 1, reviewers: [SECURITY], ago: 5 * 60,
    turn: (a) => {
      if (a.job === 'plan') return plan([{ title: 'Signatures', goal: 'Sign the body with the shop\'s key.', checks: ['pnpm test'], tasks: [task('sign', 'Sign the body', 'Use HMAC-SHA256.', ['src/webhooks/sign.ts'])] }])
      return a.job === 'build' ? null : ordinary(a)
    },
    after(o, now) {
      const code = { code: 'turnError' as const, persona: 'lead', detail: 'The service is overloaded. Try again later.' }
      const turn = o.attempts?.find(x => x.status === 'running')
      if (turn) Object.assign(turn, { status: 'failed', endedAt: now })
      fail(o, noteText(code, () => 'Lead'), now, code)
    },
  },

  notmet: {
    title: 'Import products from a spreadsheet', workers: 2, reviewers: [DATA], ago: 90,
    goal: 'Import products from the spreadsheets our suppliers send.\n\n' + 'Suppliers name their columns differently, leave cells empty and mix currencies. Match the columns by what is in them, show what would change before anything is saved, and leave a product alone when a row makes no sense. '.repeat(6).trim(),
    turn: a => a.job === 'plan' ? plan([{ title: 'Spreadsheet import', goal: 'Read a file, show the changes and save them.', checks: ['pnpm test', 'A supplier\'s file imports without changes by hand.'],
      tasks: [task('read', 'Read the file', 'Read XLSX and CSV.', ['src/import/read.ts']), task('match', 'Match the columns', 'Guess what each column is.', ['src/import/match.ts'])] }])
      : a.job === 'check' ? { text: `Two of the five sample files still fail: their prices are formulas, and the import reads the formula instead of its result. Someone has to say whether such rows should be refused.\n\n${block('mango-check', { complete: false, phases: [] })}` }
        : ordinary(a),
  },

  done: {
    title: 'Refunds, delivered', ago: 26 * 60, workers: 2, reviewers: [API, SECURITY],
    goal: REFUND_GOAL + '\n\nCreate a pull request for each phase.',
    turn: (a) => {
      if (a.job === 'plan') return plan(REFUNDS)
      if (a.job === 'work' && a.task?.title === 'Refund route') return { text: 'The route answers 201 with the refund, and 409 the second time.' + shot('shots/refund-answer.png', 'The answer to a second refund') }
      if (a.job === 'review') {
        const open = mine(a)
        if (a.at !== 1 || a.persona.id !== 'r1') {
          // The person looks at it meanwhile.
          const seen = a.phase?.criteria?.find(c => c.method === 'manual' && c.result === 'pending')
          if (a.phase && seen && confirmCriterion(a.o, a.phase, seen.id, 'Tried it in the shop.')) a.phase.evidence!.at(-1)!.at = a.now
          return ordinary(a)
        }
        return open.length ? review('approve', 'Right now, with a test.', [], open.map(f => f.id)) : review('changes', 'A second refund answers 500.', [
          { severity: 'major', title: 'A second refund answers 500 instead of 409', detail: 'Return 409 with the first refund in the body.', where: 'src/api/refund.ts:30' }])
      }
      const tests = a.phase?.criteria?.find(c => c.method === 'test')?.id ?? ''
      const seen = (n: number, seconds: number) => ({ attempt: `call-${a.at}-${a.job}-${n}`, durationMs: seconds * 1000, state: 'exited' as const })
      const print = (n: number) => String(n).repeat(64)
      if (a.job === 'build') return {
        text: `${a.phase!.title} is integrated and every test passes.` + shot(MOCK_SHOT_PATH, a.at ? 'The order page before' : 'A refunded order'),
        checks: a.at === 0 ? [
          { criterion: tests, command: 'pnpm test', exit: 0, summary: '61 tests passed', observation: { ...seen(1, 42), fingerprint: print(1) } },
          { criterion: '', command: 'pnpm test tests/orders.test.ts', exit: 0, summary: '18 tests passed', observation: { ...seen(2, 9), fingerprint: print(2) } },
        ] : [
          { criterion: tests, command: 'pnpm test', exit: 1, summary: '2 of 74 tests failed', observation: seen(1, 47) },
        ],
      }
      if (a.job === 'fix') return {
        text: 'A second refund now answers 409 with the first one in the body, and has a test.' + shot(MOCK_SHOT_PATH, 'The order page after'),
        checks: [
          { criterion: tests, command: 'pnpm test', exit: 0, summary: '75 tests passed', observation: { ...seen(1, 45), fingerprint: print(3) } },
          { criterion: '', command: 'pnpm test tests/orders.test.ts', exit: 0, summary: 'Passed before on the same content',
            observation: { attempt: 'reuse-1', state: 'exited', fingerprint: print(2), reusedFrom: a.o.phases[0]!.evidence!.find(e => e.command === 'pnpm test tests/orders.test.ts')!.id } },
          { criterion: '', command: 'pnpm test tests/legacy.test.ts', exit: 1, summary: '1 of 12 tests failed', observation: seen(2, 6) },
          { criterion: '', command: 'pnpm test tests/provider.test.ts', summary: 'Cut short with the turn', observation: { attempt: 'call-cut', state: 'interrupted' } },
          { criterion: '', command: 'pnpm test tests/load.test.ts', summary: 'No exit code came back', observation: { attempt: 'call-lost', state: 'unknown' } },
        ],
      }
      if (a.job === 'wrap') return { text: [
        'The API refunds an order in full, once. Each phase has its own pull request.', '',
        '- `POST /orders/:id/refund` answers 201 with the refund', '- A second request answers 409 with the first refund', '- The payment provider is asked once, with an idempotency key', '',
        'Try it with `pnpm dev` and `docs/refunds.md`. The tests pass, except one old test of the v1 cart that failed before. Partial refunds are left for later.',
      ].join('\n') }
      return ordinary(a)
    },
    after(o) {
      o.phases[0]!.changes = changed({
        'src/db/refunds.ts': [0, "import { table, text, integer } from './schema'", '', "export const refunds = table('refunds', {", "  id: text('id').primaryKey(),", "  order: text('order').notNull(),", "  amount: integer('amount').notNull(),", '})'],
        'src/orders/types.ts': [' export interface Order {', '   id: string', '+  refundedAt?: string', ' }'],
      })
      o.phases[1]!.changes = changed({
        'src/api/refund.ts': [0, "import { refund } from '../payments/refund'", '', "app.post('/orders/:id/refund', async (c) => {", "  const { refund: made, again } = await refund(c.req.param('id'))", '  return c.json(made, again ? 409 : 201)', '})'],
        'src/payments/refund.ts': [' export async function refund(id: string) {', '-  const order = await orders.find(id)', '+  const order = await orders.lock(id)', '+  if (order.refundedAt) return { refund: await refunds.of(id), again: true }', '   return provider.refund(order, { idempotencyKey: id })', ' }'],
        'src/payments/refund-legacy.ts': ['-export const refund = () => { throw new Error("not implemented") }'],
        'docs/refunds.md': [0, '# Refunds', '', 'A refund happens once.'],
      })
    },
  },

  elsewhere: {
    title: 'Faster product pages', goal: 'Make the slowest product page answer within 200 ms.', settings: { where: 'here', mode: 'ask' },
    workers: 2, reviewers: [API], ago: 1, driver: 'studio-desktop',
    turn: a => a.job === 'plan' ? plan([{ title: 'Measure and fix the slowest queries', goal: 'Find them, then fix them.', tasks: [task('measure', 'Measure', 'Time each query.', ['bench/pages.ts']), task('cache', 'Cache prices', 'Keep them for a minute.', ['src/prices/cache.ts'])] }])
      : a.job === 'work' ? null : ordinary(a),
    // It works in Ask first there, and one of its members waits for a permission.
    after(o, _now, chats) {
      const chat = chats.get(o.chats[o.personas.filter(p => p.role === 'worker')[1]!.id]!)!
      chat.mode = 'ask'
      chat.status = 'waiting'
      chat.messages.at(-1)!.parts.push({ type: 'approval', command: 'pnpm bench --write', reason: 'Runs a command', state: 'pending' })
    },
  },

  legacy: {
    title: 'Discount codes', goal: 'Take a discount code at checkout.', workers: 1, reviewers: [API], ago: 60 * 24 * 60,
    before(o) {
      // As the first version of the Orchestrator saved a run.
      delete o.format
      delete o.revision
      delete o.workerGroups
      delete o.settings.workspace
      delete o.settings.holdBlockers
      for (const p of o.personas) delete p.groupId
    },
    turn: a => a.job === 'plan' ? { text: 'One phase is enough.\n\n' + block('mango-plan', { phases: [{ title: 'Discount codes', goal: 'Check a code and take it off the total.' }] }) }
      : a.job === 'assign' ? { text: block('mango-tasks', { tasks: [{ persona: 'Worker 1', title: 'Check a code', brief: 'Add the check and its tests.' }] }) }
        : ordinary(a),
    // Older runs have no recorded result.
    after(o) { delete o.outcome },
  },
}

/* ---------- playing it ---------- */

function draftOf(name: MockRun, now: number): Orchestration {
  const s = SCENES[name]
  const D = { agent: 'claude' as const, model: 'opus', effort: 'high' }
  const o = newOrchestration(MOCK_RUNS_PATH, { ...D, mode: 'auto' }, now)
  o.id = mockRunId(name)
  o.title = s.title
  o.goal = s.goal
  Object.assign(o.personas[0]!, s.lead, { id: 'lead', name: 'Lead' })
  setWorkerGroups(o, [{ id: 'builders', count: s.workers, agent: 'claude', model: 'sonnet', effort: 'medium' }])
  o.personas.filter(p => p.role === 'worker').forEach((p, i) => { p.id = `w${i + 1}`; p.name = s.workerNames?.[i] ?? p.name })
  s.reviewers.forEach((r, i) => o.personas.push({ ...newPersona('reviewer', { agent: i % 2 ? 'codex' : 'claude', model: i % 2 ? 'default' : 'opus' }), ...r, id: `r${i + 1}`,
    brief: `You review this work for one concern: ${r.focus.toLowerCase()}.` }))
  // Mango settles nothing for the person here, or no run would ever wait.
  Object.assign(o.settings, { where: 'environment', parallel: s.workers, unattended: undefined }, s.settings)
  s.before?.(o)
  return o
}

/** The run's GitHub and Git: the preview's own, with its issues from 201 on. `pull` numbers a pull request. */
function delivery(pull: (branch: string, base: string) => number) {
  const git = mockRepository()
  const issues = new Map<number, IssueThread>()
  const pulls = new Map<number, number>()
  const ours = (shown: number) => [...pulls].find(([, n]) => n === shown)?.[0] ?? shown
  const renumbered = (v: unknown) => {
    const p = v as { number: number; html_url?: string }
    const number = pulls.get(p.number) ?? p.number
    return { ...p, number, ...(p.html_url ? { html_url: `https://github.com/${REPO}/pull/${number}` } : {}) }
  }
  const tracker: TrackerDeps = {
    async create(title, body) {
      const number = 201 + issues.size
      const url = `https://github.com/${REPO}/issues/${number}`
      issues.set(number, { number, url, title, body, state: 'open', comments: [] })
      return { number, url }
    },
    async comment(n, body) { issues.get(n)?.comments.push({ author: 'ana-dev', association: 'OWNER', body, createdAt: '' }) },
    async close(n) { const i = issues.get(n); if (i) i.state = 'closed' },
    async edit(n, body, title) { const i = issues.get(n); if (i) Object.assign(i, { body, ...(title ? { title } : {}) }) },
    async read(n) {
      const i = issues.get(n)
      if (!i) throw new Error(`There is no issue #${n} in ${REPO}.`)
      return clone(i)
    },
    async find(marker) { return [...issues.values()].findLast(i => i.body.includes(marker)) ?? null },
  }
  const workflow: Workflow = async (repo, action, authorize) => {
    authorize?.()
    const a = 'number' in action ? { ...action, number: ours(action.number) } : action
    const result = git.run(repo ?? null, a)
    if (a.kind === 'open') {
      const made = result as { number: number }
      pulls.set(made.number, pull(a.branch, a.base))
      return renumbered(made)
    }
    if (a.kind === 'find') return (result as unknown[]).map(renumbered)
    return a.kind === 'pull' ? renumbered(result) : result
  }
  return { git, tracker, workflow }
}

/** A picture the preview can show, as Mango keeps one; any other file was gone before Mango could copy it. */
let shots = 0
async function keepShot(path: string): Promise<Attachment> {
  if (path !== MOCK_SHOT_PATH) throw new Error('There is no such file.')
  const id = `mock-shot-${++shots}`
  return { id, path: `/home/agent/.local/share/mango/attachments/${id}/product-page.png`, name: 'product-page.png', kind: 'image', mime: 'image/png', size: Math.floor(MOCK_SHOT_PNG.length * 3 / 4) }
}

/** Moves every time in a record (nothing else in it is that large) by `by`. */
function shift(v: unknown, from: number, by: number): void {
  if (!v || typeof v !== 'object') return
  const all = v as Record<string, unknown>
  for (const [k, x] of Object.entries(all)) {
    if (typeof x === 'number' && Math.abs(x - from) < 30 * DAY) all[k] = x + by
    else shift(x, from, by)
  }
}

/** A run in the preview, with its team's chats. */
interface Played { o: Orchestration; driver: string | null; chats: Map<string, Thread>; hub: ReturnType<typeof delivery> }

const TOOLS: Partial<Record<NonNullable<MockJob>, ['read' | 'edit' | 'bash', string][]>> = {
  work: [['read', 'src/orders/index.ts'], ['edit', 'src/orders/index.ts'], ['bash', 'pnpm test']],
  build: [['bash', 'pnpm build'], ['bash', 'pnpm test']],
  fix: [['edit', 'src/orders/index.ts'], ['bash', 'pnpm test']],
}

/** One turn in a persona's chat: the job, and once it is over (`end`) the reply. */
function chatTurn(run: Played, persona: Persona, prompt: string, job: MockJob, now: number) {
  const { o, chats } = run
  const id = (o.chats[persona.id] ??= `${o.id}-${persona.id}`)
  let t = chats.get(id)
  if (!t) {
    t = {
      id, projectPath: o.projectPath, title: persona.name || 'Team member', agent: persona.agent, model: persona.model, effort: persona.effort ?? null,
      mode: 'auto', status: 'working', messages: [], createdAt: now, updatedAt: now, seen: true, branch: null, simulated: true,
      team: { run: o.id, persona: persona.id },
    }
    chats.set(id, t)
  }
  const chat = t
  const n = chat.messages.length
  const tools = TOOLS[job ?? 'review'] ?? [['read', 'src/orders/index.ts']]
  const reply: Message = { id: `${id}-m${n + 1}`, role: 'agent', createdAt: now, parts: tools.map(([tool, target], i) =>
    ({ type: 'tool', tool, target, status: i === tools.length - 1 ? 'running' : 'ok' })) }
  chat.messages.push({ id: `${id}-m${n}`, role: 'user', createdAt: now, parts: [{ type: 'text', text: prompt }] }, reply)
  chat.status = 'running'
  chat.updatedAt = now
  return {
    chat,
    end(status: 'done' | 'error' | 'stopped', text: string, at: number, usage?: Message['usage']) {
      for (const p of reply.parts) if (p.type === 'tool' && p.status === 'running') p.status = status === 'done' ? 'ok' : 'error'
      if (text) reply.parts.push(status === 'error' ? { type: 'notice', level: 'error', text } : { type: 'text', text })
      Object.assign(reply, { outcome: status, elapsedMs: Math.max(0, at - now), ...(usage ? { usage } : {}) })
      chat.status = status === 'error' ? 'error' : 'working'
      chat.updatedAt = at
    },
  }
}

/** Plays a scene on its own clock up to where it shows, then moves it so its last moment is `ago` before `now`. */
async function play(name: MockRun, now: number, pull: (branch: string, base: string) => number): Promise<Played> {
  const scene = SCENES[name]
  const began = Date.UTC(2026, 0, 5, 8)
  let clock = began
  const o = draftOf(name, began - 4 * MIN)
  const run: Played = { o, driver: scene.driver ?? ENVIRONMENT, chats: new Map(), hub: delivery(pull) }
  startRun(o, clock)
  if (o.tracker) o.tracker.repo = REPO
  const control = createControl()
  /** Turns under way: when each ends. */
  const due: { at: number; end: () => void }[] = []
  let turns = 0
  const runTurn: EngineDeps['runTurn'] = (personaId, prompt, opts, _current, observer) => {
    const persona = o.personas.find(p => p.id === personaId)!
    const job = mockJobOf(prompt)
    const phase = opts?.phase ?? o.phases.find(p => p.status !== 'done')
    observer?.started(persona.model)
    const turn = chatTurn(run, persona, prompt, job, clock)
    const answer = scene.turn({ job, persona, o, phase, at: phase ? o.phases.indexOf(phase) : -1, task: opts?.task, now: clock, control })
    if (!answer) return new Promise(() => {})
    const minutes = answer.minutes ?? (MINUTES[job ?? 'work'] ?? 5) + (turns++ % 4) * 1.5
    return new Promise(resolve => due.push({ at: clock + minutes * MIN, end() {
      const usage = { input: 18_000 + Math.round(minutes * 4100), output: 700 + Math.round(minutes * 260), costUsd: Math.round(minutes * 4) / 100 }
      const status = answer.error ? 'error' : 'done'
      turn.end(status, answer.error ?? answer.text, clock, usage)
      observer?.ended(status, usage)
      if (o.settings.commit && (job === 'build' || job === 'fix')) run.hub.git.commit()
      // What an interrupted check left has no exit code; the engine takes what the driver saw.
      resolve({ status, text: answer.error ? '' : answer.text, ...(answer.error ? { error: answer.error } : {}), ...(answer.checks ? { checks: answer.checks as TurnResult['checks'] } : {}) })
    } }))
  }
  let over = false
  const driving = drive(o, { control, save() {}, now: () => clock, sleep: async (ms) => { clock += ms }, runTurn, saveScreenshot: keepShot,
    tracker: run.hub.tracker, workflow: run.hub.workflow }).finally(() => { over = true })
  // Between two timers every promise that can settle has: what is left waits for a turn to end.
  for (;;) {
    await tick()
    if (over) break
    const next = due.sort((a, b) => a.at - b.at).shift()
    if (!next) break
    clock = Math.max(clock, next.at)
    next.end()
  }
  if (over) await driving
  // The engine may still hold the record of a run shown under way: it goes on with copies.
  const shown: Played = { ...run, o: clone(o), chats: new Map([...run.chats].map(([id, t]) => [id, clone(t)])) }
  scene.after?.(shown.o, clock, shown.chats)
  shown.o.updatedAt = clock
  const by = now - scene.ago * MIN - clock
  shift(shown.o, began, by)
  for (const t of shown.chats.values()) shift(t, began, by)
  return shown
}

/* ---------- the runs, live ---------- */

/** What a simulated team member says, with the block its job asks for. */
function simulatedReply(prompt: string): string {
  const reply = mockTeamReply(prompt) ?? 'Noted.'
  const prose = proseOf(reply)
  return /simulated/i.test(prose) || !prose ? reply : `Simulated: ${reply}`
}

export interface MockRunHooks {
  /** A team chat changed: keep it in the environment. */
  chat(t: Thread, rev: number): void
  /** A pull request on the preview's GitHub; its number. */
  pull(branch: string, base: string): number
  /** How long a turn takes, in ms. */
  pace?: () => number
}

export function createMockRuns(names: readonly MockRun[], hooks: MockRunHooks) {
  interface Live extends Played {
    rev: number
    control?: Control
    /** Personas whose turn is going. */
    busy: Set<string>
  }
  const runs = new Map<string, Live>()
  const pace = hooks.pace ?? (() => 3000 + Math.random() * 3000)
  let made: Promise<void> | undefined
  const ready = () => made ??= Promise.all(names.map(async (name) => {
    const played = await play(name, Date.now(), hooks.pull)
    runs.set(played.o.id, { ...played, rev: played.o.updatedAt, busy: new Set() })
    for (const t of played.chats.values()) hooks.chat(t, t.updatedAt)
  })).then(() => {})

  /** As its coordinator saves it: one asleep on a decision still says running. */
  const recordOf = ({ o, driver }: Live) => o.waiting && o.status === 'paused' && o.outcome?.kind !== 'incomplete' && driver === ENVIRONMENT ? { ...o, status: 'running' } : o
  /** Read as the phone reads one from an environment. */
  const shown = (s: Live): TeamRun => readTeam(s.o.projectPath, wrapRun(JSON.stringify(recordOf(s)), s.driver, parseEnvPath(s.o.projectPath)!), new Map([[s.o.id, s.rev]]))!
  const save = (s: Live) => {
    s.rev = Math.max(Date.now(), s.rev + 1)
    s.o.updatedAt = Date.now()
    if (s.o.format) s.o.revision = (s.o.revision ?? 0) + 1
  }
  const saveChat = (t: Thread) => hooks.chat(t, Math.max(Date.now(), t.updatedAt))

  /** Takes a run up as a new coordinator does: turns nobody drives any more are cut off and start again. */
  function takeUp(s: Live) {
    const now = Date.now()
    interruptAttempts(s.o)
    for (const t of s.chats.values()) if (t.status === 'running') {
      t.status = 'working'
      for (const p of t.messages.at(-1)?.parts ?? []) if (p.type === 'tool' && p.status === 'running') p.status = 'error'
      saveChat(t)
    }
    if (s.o.status === 'running') {
      // Only its state: the run neither paused nor resumed for the person.
      const { events } = s.o
      const kept = events.slice()
      pause(s.o, undefined, now)
      resume(s.o, now)
      s.o.events = kept
    } else resume(s.o, now)
  }

  const runTurn = (s: Live, control: Control): EngineDeps['runTurn'] => async (personaId, prompt, _opts, _current, observer) => {
    const persona = s.o.personas.find(p => p.id === personaId)!
    const job = mockJobOf(prompt)
    observer?.started(persona.model)
    const turn = chatTurn(s, persona, prompt, job, Date.now())
    saveChat(turn.chat)
    s.busy.add(personaId)
    save(s)
    const stopped = (async () => { while (!control.stopping) await control.changed() })()
    await Promise.race([new Promise(r => setTimeout(r, pace())), stopped])
    s.busy.delete(personaId)
    const text = control.stopping ? '' : simulatedReply(prompt)
    const status = control.stopping ? 'stopped' : 'done'
    const usage = { input: 21_000, output: 900, costUsd: 0.1 }
    turn.end(status, text, Date.now(), usage)
    saveChat(turn.chat)
    observer?.ended(status, usage)
    if (!control.stopping && s.o.settings.commit && (job === 'build' || job === 'fix') && !text.includes('mango-fixes')) s.hub.git.commit()
    return { status, text }
  }

  /** Drives the run until it is over or waits for the person. */
  function go(s: Live, control = createControl()) {
    s.driver = ENVIRONMENT
    s.control = control
    save(s)
    void drive(s.o, { control, save: () => save(s), runTurn: runTurn(s, control), saveScreenshot: keepShot, tracker: s.hub.tracker, workflow: s.hub.workflow,
      connect: async () => REPO }).catch((e: unknown) => {
      if (s.o.status === 'running') pause(s.o, e instanceof Error ? e.message : String(e))
    }).finally(() => {
      if (s.control === control) delete s.control
      save(s)
    })
  }

  async function act(path: string, action: TeamAction, newId: () => string) {
    await ready()
    const asked = action.kind === 'start' ? action.run : action.team.run
    if (asked.projectPath !== path) throw new Error(REFUSED.workspace)
    if (asked.settings.where !== 'environment') throw new Error(REFUSED.elsewhere)
    if (action.kind === 'start') {
      if (runs.has(teamId(asked.id))) throw new Error(REFUSED.changed)
      const o = clone(asked)
      const s: Live = { o, driver: ENVIRONMENT, chats: new Map(), hub: delivery(hooks.pull), rev: Date.now(), busy: new Set() }
      runs.set(o.id, s)
      if (o.status === 'draft') startRun(o)
      else takeUp(s)
      if (o.tracker) o.tracker.repo ??= REPO
      return go(s)
    }
    const s = runs.get(asked.id)
    if (!s) throw new Error(REFUSED.changed)
    const latest = shown(s)
    if (action.kind === 'change') {
      s.o = heldChange(latest, action)
      return save(s)
    }
    if (action.kind === 'resume') {
      if (!['draft', 'paused', 'failed'].includes(latest.run.status)) throw new Error('Refresh the run before resuming.')
      if (action.recheck) {
        const updated = pausedRecheck(latest, action)
        if (!updated) throw new Error('Refresh the run before resuming.')
        s.o = updated
      }
      if (s.o.status === 'draft') startRun(s.o)
      else takeUp(s)
      return go(s)
    }
    if (action.kind === 'steer') {
      const id = 'msg-' + Date.now().toString(36) + newId().replace(/[^A-Za-z0-9]/g, '').slice(-8)
      if (latest.run.status !== 'running') {
        s.o = heldSteer(latest, action, id)
        return save(s)
      }
      const file = inboxFile(latest, action, id)
      const wasWaiting = s.o.waiting && s.o.status === 'paused'
      applySteer(s.o, action, id, Date.now())
      const { payload } = file
      if (payload.kind !== 'message') s.o.receipts = [...(s.o.receipts ?? []).slice(-63), { id, accepted: true }]
      const lead = leadOf(s.o)
      if (file.steer && lead && s.busy.has(lead.id)) {
        const m = s.o.messages?.find(m => m.id === id)
        if (m) m.steered = Date.now()
      }
      save(s)
      // Asleep on a decision: what wakes the real one (`takeInbox`). Not driven yet: it is from here on.
      const planPending = s.o.decisions?.some(d => d.kind === 'plan' && d.status === 'pending')
      const wakes = payload.kind === 'message' ? !payload.recipient && !planPending : payload.kind !== 'plan'
      if (!s.control && (wasWaiting ? wakes : true)) {
        takeUp(s)
        go(s)
      }
      return
    }
    // Pause and Stop.
    if (!drivenThere(latest)) throw new Error(REFUSED.elsewhere)
    if (s.control) return action.kind === 'pause' ? s.control.pause() : s.control.stop()
    if (s.o.status === 'running') takeUp(s)
    delete s.o.waiting
    const code = { code: 'stopped' as const }
    pause(s.o, action.kind === 'stop' ? noteText(code, () => '') : undefined, Date.now(), action.kind === 'stop', action.kind === 'stop' ? code : undefined)
    save(s)
  }

  return {
    ready,
    act,
    async list(where: string | EnvRemote): Promise<TeamRun[]> {
      await ready()
      return [...runs.values()].map(shown).filter(({ run }) => typeof where === 'string' ? run.projectPath === where
        : run.projectPath.startsWith(`env://${where.hostId}/${where.instance}/`))
    },
  }
}
