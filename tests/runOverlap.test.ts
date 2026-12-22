/**
 * Foreground work beside approved future worktrees (`drive`): the lead's build of the current phase may run while a
 * worker of a later, independent phase works in its own worktree. Integration stays ordered, other lead turns stay
 * exclusive, and a persona never has two turns. Controlled promises, no model.
 *
 *   node --test tests/runOverlap.test.ts     (or: pnpm test)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Orchestration } from '../app/types/orchestration.ts'
import { addMessage, applyPlan, newOrchestration, normalizeOrchestration, parsePlan, resume, startRun } from '../app/utils/orchestration.ts'
import { answerDecision } from '../app/utils/runDecisions.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'
import { createControl, drive, type EngineDeps } from '../app/utils/orchestrationEngine.ts'
import { mockTeamReply } from '../app/utils/mockTeam.ts'

const model = { agent: 'codex' as const, model: 'default' }
const block = (tag: string, value: unknown) => '```mango-' + tag + '\n' + JSON.stringify(value) + '\n```'
const task = (key: string) => ({ key, title: key, brief: 'Do ' + key, writes: [key + '.ts'], dependsOn: [] })

/** Phase A with task a; phase B, independent, with task b. Plan first, isolated, approved. */
function approved(independent = true): Orchestration {
  const o = newOrchestration('/app', model)
  o.goal = 'Goal'
  assert.ok(setWorkerGroups(o, [{ ...model, id: 'g', count: 2 }]))
  o.settings.planFirst = true
  o.settings.workspace = 'isolated'
  startRun(o)
  applyPlan(o, parsePlan(block('plan', { phases: [
    { title: 'A', goal: 'first', tasks: [task('a')] },
    { title: 'B', goal: 'second', independent, tasks: [task('b')] },
  ] }), o)!)
  const d = o.decisions![0]!
  assert.ok(answerDecision(o, d.id, d.revision, '', 'approve'))
  return o
}

/** b holds until `release`, or 500 ms, so the old barrier shows as an order rather than a hang. */
function team(o: Orchestration, during?: (event: string) => void) {
  const order: string[] = []
  const busy = new Set<string>()
  const b = Promise.withResolvers<void>()
  const timer = setTimeout(() => b.resolve(), 500)
  const deps: EngineDeps = {
    control: createControl(), save() {},
    async integrate(_, t) { order.push('integrate ' + t.key) },
    async runTurn(id, prompt, opts) {
      assert.ok(!busy.has(id), 'one turn per persona')
      busy.add(id)
      try {
        const lead = !opts?.task
        const what = opts?.task ? opts.task.key! : prompt.includes('Finish the whole phase') ? 'build ' + opts?.phase?.title
          : /^The person who set the goal sent the team/m.test(prompt) ? 'steer' : 'lead'
        order.push('start ' + what)
        during?.('start ' + what)
        if (what === 'b') await b.promise
        if (lead && what.startsWith('build A')) b.resolve()
        order.push('end ' + what)
        during?.('end ' + what)
        return { status: 'done', text: mockTeamReply(prompt)! }
      } finally { busy.delete(id) }
    },
  }
  return { order, deps, done: () => clearTimeout(timer) }
}

test('the current phase\'s build runs beside a later phase\'s worker; its integration still waits its turn', async () => {
  const o = approved()
  const t = team(o)
  const end = await drive(o, t.deps)
  t.done()
  assert.equal(end.kind, 'done', o.note)
  const at = (s: string) => t.order.indexOf(s)
  assert.ok(at('start build A') < at('end b'), t.order.join(', '))
  // Ordered integration: b only after A's build, never into a phase that is not current.
  assert.ok(at('integrate a') < at('start build A'))
  assert.ok(at('end build A') < at('integrate b'), t.order.join(', '))
  assert.ok(at('integrate b') < at('start build B'))
  assert.equal(t.order.filter(x => x.startsWith('integrate')).length, 2, 'each integrated once')
})

test('other lead turns stay exclusive: a steering turn waits for the later phase\'s worker', async () => {
  const o = approved()
  let sent = false
  const t = team(o, event => {
    if (event === 'start b' && !sent) { sent = true; assert.ok(addMessage(o, 'Keep the old API')) }
  })
  const end = await drive(o, t.deps)
  t.done()
  assert.ok(sent)
  assert.notEqual(end.kind, 'failed', o.note)
  const at = (s: string) => t.order.indexOf(s)
  assert.ok(at('start steer') >= 0, t.order.join(', '))
  assert.ok(at('end b') < at('start steer'), t.order.join(', '))
  assert.ok(at('start build A') < 0 || at('end steer') < at('start build A'), 'no build before the message is taken')
})

test('without an independent later phase nothing overlaps the build', async () => {
  const o = approved(false)
  const t = team(o)
  await drive(o, t.deps)
  t.done()
  const at = (s: string) => t.order.indexOf(s)
  assert.ok(at('end build A') < at('start b'), t.order.join(', '))
})

test('Pause during the overlap ends both turns; Resume finishes with each task integrated once', async () => {
  const o = approved()
  let first!: ReturnType<typeof team>
  first = team(o, event => { if (event === 'start build A') first.deps.control.pause() })
  const end = await drive(o, first.deps)
  first.done()
  assert.equal(end.kind, 'paused')
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  resume(saved)
  const again = team(saved)
  assert.equal((await drive(saved, again.deps)).kind, 'done', saved.note)
  again.done()
  const all = [...first.order, ...again.order]
  assert.equal(all.filter(x => x === 'integrate a').length, 1, all.join(', '))
  assert.equal(all.filter(x => x === 'integrate b').length, 1, all.join(', '))
  assert.ok(again.order.indexOf('integrate b') > again.order.indexOf('end build A'), again.order.join(', '))
})
