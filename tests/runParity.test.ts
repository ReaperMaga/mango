/**
 * One run, two drivers: the same record driven locally (`drive` with the store's deps, `tests/runDrivers.ts`) and by the
 * environment's coordinator (fake CLIs) ends the same way, with the same phases, reviews, evidence, decisions, messages,
 * delivery and the same jobs asked of the team in the same phases.
 *
 *   node --test tests/runParity.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { newOrchestration, newPersona, resume, startRun } from '../app/utils/orchestration.ts'
import { answerDecision } from '../app/utils/runDecisions.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { NO_HURRY_MS, PATH, REPO, essence, handOver, home, inbox, runCoordinator, runLocal, saved, soon, world, type Run, type Script, type World } from './runDrivers.ts'

const D = { agent: 'claude' as const, model: 'haiku', effort: 'low' }
const MANAGED = ['Always create PRs.', 'Commit and push all changes.', 'Automatically merge the PRs'].join('\n')
const fence = (tag: string, v: unknown) => '```' + tag + '\n' + JSON.stringify(v) + '\n```'
const check = (complete: boolean, phases: { title: string; goal: string }[] = []) => 'Checked.\n\n' + fence('mango-check', { complete, phases })
const listing = (state: string, conclusion: string | null, head: string) =>
  ({ total_count: 1, check_runs: [{ name: 'unit tests', status: state, conclusion, head_sha: head }] })

interface Scenario {
  name: string
  setup?(o: Orchestration): void
  script?: Script
  /** Delivery through the simulated repository: builds commit. */
  managed?: boolean
  world?(): World
  /** The person's answer to the decision the run waits on: locally between two drives, in the environment through its inbox. */
  decide?: (o: Orchestration) => { id: string; revision: number; answer: string; action: 'approve' } | undefined
  /** Turns of several workers at once: compare the jobs as a multiset. */
  parallel?: boolean
  end: string
  /** That the scenario is what its name says (checked on the local run; parity carries it to the other). */
  is(o: Orchestration, w: World): void
}
const count = (w: World, kind: string) => w.actions.filter(a => a === kind).length

const SCENARIOS: Scenario[] = [
  {
    name: 'plain success',
    setup: o => { o.personas = o.personas.filter(p => p.role === 'lead') },
    end: 'done',
    is: o => assert.ok(o.phases.length > 1 && o.phases.every(p => p.status === 'done' && !p.rounds.length) && o.summary),
  },
  {
    name: 'review with a fix round',
    end: 'done',
    is: o => assert.ok(o.phases.every(p => p.rounds.length === 2 && p.rounds[0]!.fixed !== undefined && p.rounds[1]!.reviews[0]!.verdict === 'approve')),
  },
  {
    name: 'plan approval',
    // A Plan first run in an environment needs read-only turns its CLI enforces: Codex.
    setup: o => { o.settings.planFirst = true; o.personas[0]!.agent = 'codex' },
    is: o => assert.ok(o.decisions!.some(d => d.kind === 'plan' && d.status !== 'pending')),
    decide: o => {
      const plan = o.decisions?.find(d => d.kind === 'plan' && d.status === 'pending')
      return plan && { id: plan.id, revision: plan.revision, answer: '', action: 'approve' }
    },
    end: 'done',
  },
  {
    name: 'a negative completion check adds a phase, then passes',
    script: (job, _p, n) => job === 'check' && n === 1 ? check(false, [{ title: 'Empty states', goal: 'Show an empty list' }]) : null,
    end: 'done',
    is: o => assert.ok(o.checks === 2 && o.phases.at(-1)!.title === 'Empty states' && o.phases.at(-1)!.status === 'done'),
  },
  { name: 'the check limit', script: (job, _p, n) => job === 'check' ? check(false, [{ title: 'More ' + n, goal: 'Again ' + n }]) : null,
    end: 'paused',
    is: o => assert.ok(o.checks >= 2 && o.phases.some(p => p.title.startsWith('More ')), o.note),
  },
  {
    name: 'a conflict between two workers',
    setup: o => {
      assert.ok(setWorkerGroups(o, [{ ...D, count: 2, id: 'group' }]))
      o.settings.workspace = 'isolated'
    },
    world: () => {
      let first: string | undefined
      return world({ integrateFails: task => (first ??= task) !== task })
    },
    parallel: true,
    end: 'paused',
    is: o => assert.ok(o.phases.some(p => p.tasks?.some(t => t.integration === 'conflict') && p.tasks.some(t => t.integration === 'integrated')), o.note),
  },
  { name: 'managed delivery, CI wait off', setup: o => { o.goal = MANAGED; o.tracker = { kind: 'github', repo: REPO } }, managed: true,
    end: 'done',
    is: (o, w) => assert.ok(count(w, 'merge') === o.phases.length && o.phases.every(p => p.delivery?.merged && !p.delivery.ci)),
  },
  {
    name: 'managed delivery, CI wait on (pending, then passing)',
    setup: o => { o.goal = MANAGED + '\nCI must pass.'; o.tracker = { kind: 'github', repo: REPO }; o.settings.ciWaitMs = NO_HURRY_MS },
    managed: true,
    world: () => {
      const w = world()
      w.repo.checks((head, reads) => reads < 2 ? listing('in_progress', null, head) : listing('completed', 'success', head))
      return w
    },
    end: 'done',
    is: (o, w) => assert.ok(count(w, 'merge') === o.phases.length && count(w, 'checks') > 2 * o.phases.length &&
      o.phases.every(p => p.delivery?.ci?.state === 'passed' && p.delivery.ciPassedHead === p.delivery.head)),
  },
]

function record(s: Scenario): Orchestration {
  const o = newOrchestration(PATH, { ...D, mode: 'auto' }, 1000)
  o.title = 'Shop'
  o.goal = 'A small shop'
  o.personas[0]!.id = 'lead'
  o.personas.push({ ...newPersona('reviewer', D), id: 'r0', name: 'Reviewer' })
  o.settings.reviewRounds = 2
  o.settings.commit = false
  s.setup?.(o)
  startRun(o, 1000)
  return o
}

const jobs = (r: Run, parallel?: boolean) => {
  const list = r.turns.map(t => t.job + ' | ' + t.phase)
  return parallel ? list.sort() : list
}

for (const s of SCENARIOS) {
  test('parity: ' + s.name, { timeout: 30_000 }, async t => {
    // Local.
    const lw = s.world?.() ?? world()
    const lo = record(s)
    let local = await runLocal(lo, lw, { script: s.script, commit: s.managed, sleep: soon })
    const localTurns = [...local.turns]
    if (s.decide) {
      assert.equal(local.end, 'paused', lo.note)
      const d = s.decide(lo)!
      assert.ok(answerDecision(lo, d.id, d.revision, d.answer, d.action))
      resume(lo)
      local = await runLocal(lo, lw, { script: s.script, commit: s.managed, sleep: soon })
      localTurns.push(...local.turns)
    }
    // The environment.
    const ew = s.world?.() ?? world()
    const h = home(t)
    const eo = record(s)
    // The same run: the same ids for its phases and personas come from the same record.
    eo.id = lo.id
    handOver(h, eo)
    const running = runCoordinator(h, eo.id, ew, { script: s.script, commit: s.managed, sleep: soon })
    if (s.decide) {
      // The coordinator waits for the person, alive: the answer reaches it through its inbox.
      const waiting = await saved(h, eo.id, o => !!s.decide!(o))
      inbox(h, eo.id, { id: 'answer-1', payload: { kind: 'answer', ...s.decide(waiting)! } })
    }
    const env = await running
    const envTurns = env.turns
    assert.equal(local.end, s.end, 'local: ' + lo.note)
    assert.equal(env.end, s.end, 'environment: ' + env.o.note)
    s.is(lo, lw)
    assert.deepEqual(essence(env.o), essence(lo))
    assert.deepEqual(jobs({ ...env, turns: envTurns }, s.parallel), jobs({ ...local, turns: localTurns }, s.parallel))
    assert.deepEqual(ew.actions, lw.actions, 'the same delivery commands')
    assert.deepEqual(ew.issues, lw.issues, 'the same issues')
    assert.deepEqual(ew.ops.map(op => op.replace(/:.*/, '')).sort(), lw.ops.map(op => op.replace(/:.*/, '')).sort(), 'the same workspace operations')
  })
}
