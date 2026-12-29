/** What can happen now (`slices/next.ts`), and why agents fail (`slices/failures.ts`). */
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyFolder, applyOpened, pauseRun, startRun } from '../app/slices/apply.ts'
import { LIMITS } from '../app/slices/contract.ts'
import { failureOf, limitEnds } from '../app/slices/failures.ts'
import { commandsDue, isCurrent, needsSetup, nextSteps, planTrouble, wakeAt } from '../app/slices/next.ts'
import { newRun } from '../app/slices/record.ts'
import { Bench, block, copy, planValue, ran, said, settings } from './slicesFakes.ts'

test('first the target, then the plan, then its commands, then the person', () => {
  const run = newRun({ id: 'o-1', projectPath: '/app', settings: settings(), goal: 'x' }, 1)
  assert.deepEqual(nextSteps(run, 1), [])
  startRun(run, 1)
  assert.deepEqual(nextSteps(run, 1).map(s => s.kind), ['start'])
  const b = new Bench({ askFirst: true })
  assert.deepEqual(b.steps(), ['plan new'])
  b.turn('plan', undefined, said(block('plan', planValue({ slices: { pay: { checks: ['paid'] } }, project: ['lint'], setup: 'install' }))))
  assert.deepEqual(b.steps(), ['try'])
  assert.deepEqual(commandsDue(b.run, { kind: 'try', turn: 0 }), ['lint', 'test paid'])
  b.run.setupRun = ran('install', 1, 'base')
  assert.deepEqual(commandsDue(b.run, { kind: 'try', turn: 0 }), [], 'nothing is tried on a copy that is not ready')
  assert.deepEqual(b.steps(), ['plan correct'])
  assert.equal(planTrouble(b.run)?.setup?.command, 'install')
  b.run.setupRun = ran('install', 0, 'base')
  b.try(c => c === 'lint')
  assert.deepEqual(b.steps(), [])
  b.act({ kind: 'approve' })
  assert.deepEqual(b.steps(), ['open pay'])
})

test('pure: asking changes nothing', () => {
  const b = new Bench().plan({ slices: { a: { checks: ['ca'] } } })
  const before = copy(b.run)
  nextSteps(b.run, 1)
  wakeAt(b.run, 1)
  assert.deepEqual(copy(b.run), before)
})

test('the run\'s own branch comes before anything that lands there', () => {
  const b = new Bench({ newBranch: 'feat/pay' }).plan({ slices: { a: { checks: ['ca'] } } })
  assert.deepEqual(b.steps(), ['branch'])
  b.run.target = { branch: 'feat/pay', start: 'c0' }
  assert.ok(b.steps().includes('open a'))
})

test('slices open in order, as many as there is room for, when those before them have landed', () => {
  const b = new Bench({ atOnce: 2 }).plan({ slices: { a: { checks: ['ca'] }, b: { checks: ['cb'], after: ['a'] }, c: { checks: ['cc'] }, d: { checks: ['cd'] } } })
  assert.deepEqual(b.steps().filter(s => s.startsWith('open')), ['open a', 'open c'])
  const c = b.step('open', 'c')
  assert.deepEqual(b.steps().filter(s => s.startsWith('open')), ['open a', 'open c'], 'one that is being opened counts')
  applyFolder(b.run, 'c', { path: '/c', branch: 'c', from: 'c0' }, 9)
  assert.ok(isCurrent(b.run, c))
  applyOpened(b.run, c, 9)
  b.act({ kind: 'say', id: 'n1', text: 'Wait' })
  assert.deepEqual(b.steps(), ['plan words', 'build c'], 'nothing new starts while the planner has work')
})

test('a copy that is gone is made again before its slice goes on', () => {
  const b = new Bench().plan({ slices: { a: { checks: ['ca'] } } })
  b.open('a')
  applyFolder(b.run, 'a', null, ++b.now)
  assert.ok(b.steps().includes('open a') && !b.steps().includes('build a'))
  b.open('a')
  assert.deepEqual([b.slice('a').state, b.slice('a').why], ['building', 'build'])
})

test('a check several slices name is due with the last of them; those before stay due', () => {
  const b = new Bench({ atOnce: 1 }).plan({ slices: { a: { checks: ['both', 'ca'] }, b: { checks: ['both'] } }, already: ['old'], project: ['lint'] })
  b.open('a')
  b.build('a')
  assert.deepEqual(b.prove('check', 'a', 't1').due, ['lint', 'test ca', 'test old'])
  b.review('a')
  b.land('a', 't1')
  assert.equal(b.check('both').state, 'open')
  b.open('b')
  b.build('b')
  assert.deepEqual(b.prove('check', 'b', 't2').due, ['lint', 'test both', 'test ca', 'test old'])
})

test('nothing while it rests, and steps of another time are stale', () => {
  const b = new Bench().plan({ slices: { a: { checks: ['ca'] } } })
  b.open('a')
  const step = nextSteps(b.run, b.now).find(s => s.kind === 'build')!
  assert.ok(isCurrent(b.run, step))
  assert.equal(isCurrent(b.run, { ...step, turn: step.turn - 1 }), false)
  assert.equal(isCurrent(b.run, { ...step, kind: 'review' }), false)
  pauseRun(b.run, 'person', ++b.now)
  assert.deepEqual(b.steps(), [])
  assert.equal(isCurrent(b.run, step), false)
})

test('files that ask for the setup command again', () => {
  assert.ok(needsSetup(['src/a.ts', 'packages/x/package.json']))
  assert.ok(needsSetup(['a\\Cargo.lock']))
  assert.ok(!needsSetup(['src/package.ts', 'README.md']))
})

test('why an agent failed', () => {
  const kinds: Record<string, string[]> = {
    limit: ["You're out of extra usage · resets 3pm", "You've reached your Opus limit for this week", 'You\'ve hit your 5-hour limit · resets 11:30pm', 'Codex usage limit reached', 'HTTP 429 Too Many Requests', 'Overloaded', 'Insufficient balance'],
    signin: ['OAuth session expired and could not be refreshed', 'Not logged in · Please run /login', 'spawn claude ENOENT', '401 Unauthorized', 'Invalid API key'],
    network: ['API Error: Connection error.', 'connect ECONNREFUSED 1.2.3.4', 'fetch failed', 'getaddrinfo ENOTFOUND api', '503 Service Unavailable'],
    full: [
      'Context limit reached · /compact or /clear to continue', 'Claude Code hit a usage limit. Context limit reached · /compact or /clear to continue', 'Prompt is too long',
      "The conversation no longer fits the model's context window. Start a new thread.", 'context_length_exceeded', "This model's maximum context length is 200000 tokens",
    ],
    other: ['EDQUOT: disk quota exceeded', 'Codex could not set up its sandbox: user namespaces need network', 'The process exited with code 1', 'TypeError: x is not a function', ''],
  }
  for (const [kind, all] of Object.entries(kinds)) for (const text of all) assert.equal(failureOf(text), kind, text)
})

test('when a limit ends', () => {
  const now = new Date(2026, 11, 29, 14, 10).getTime()
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
  const cases: [string, number | null][] = [
    ['resets 3pm', at(29, 15)], ['resets 11:30pm', at(29, 23, 30)], ['resets 1pm', at(30, 13)], ['try again at 15:30', at(29, 15, 30)],
    ['try again in 20 minutes', now + 20 * 60_000], ['Try again in 2h 15m.', now + 135 * 60_000], ['retry-after: 120', now + 120_000],
    [`limit reached|${now / 1000 + 600}`, now + 600_000], ['resets Dec 31 at 9am', at(31, 9)], ['resets 3pm (America/New_York)', Date.UTC(2026, 11, 29, 20)],
    // Just past: the message is a little old, not a day early.
    ['resets 2pm', null], ['rate limited, try again later', null], ['95% used, resets 3', null], ['resets in 90 days', null], ['', null],
  ]
  for (const [text, end] of cases) assert.equal(limitEnds(text, now), end, text)
  assert.ok(LIMITS.holds.length)
})
