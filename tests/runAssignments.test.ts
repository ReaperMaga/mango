import assert from 'node:assert/strict'
import test from 'node:test'
import { applyPlan, newOrchestration, nextJob, normalizeOrchestration, resume, startRun } from '../app/utils/orchestration.ts'
import { answerDecision, propose } from '../app/utils/runDecisions.ts'
import { projectRun } from '../app/utils/runGraph.ts'
import { graphNodeId } from '../app/types/runGraph.ts'
import { workspaceSession } from '../app/utils/workerWorktrees.ts'
import { assignmentProvenance, assignmentValidity } from '../app/utils/runAssignments.ts'
import { conflicts, parseGraph, validGraph } from '../app/utils/runTasks.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'

const model = { agent: 'codex' as const, model: 'default' }
const a = { key: 'a', title: 'API', brief: 'Implement', reads: ['src/types'], writes: ['api'], groupId: 'one', criteria: ['Protocol'] }
const b = { key: 'b', title: 'Tests', brief: 'Cover', writes: ['tests'], groupId: 'one', dependsOn: ['a'], criteria: ['Protocol'] }
const c = { key: 'c', title: 'Docs', brief: 'Document', writes: ['docs'], groupId: 'two', criteria: ['Examples'] }
function fixture() {
  const o = newOrchestration('/app', model)
  o.goal = 'Upgrade'
  assert.ok(setWorkerGroups(o, ['one', 'two'].map(id => ({ ...model, id, count: 1 }))))
  startRun(o)
  applyPlan(o, { phases: [{ title: 'Prior', goal: 'Prepare' }, { title: 'Implement', goal: 'Change', checks: ['Protocol', 'Examples'] }] })
  const p = o.phases[1]!
  const tasks = parseGraph([a, b, c], o, p)!
  p.tasks = tasks
  p.assignment = assignmentProvenance(o, p)
  return { o, p, tasks, ids: tasks.map(t => t.id) }
}

test('validated splits round trip, legacy tasks stay intact, damaged provenance fails closed', () => {
  const { o, p, ids } = fixture()
  const json = JSON.stringify(o)
  assert.deepEqual(assignmentValidity(o, p), { status: 'valid', valid: ids, invalid: [], stale: [], missing: [] })
  assert.equal(JSON.stringify(o), json)
  const saved = normalizeOrchestration(JSON.parse(json))!
  assert.deepEqual(saved.phases[1]!.assignment, p.assignment)
  assert.equal(assignmentValidity(saved, saved.phases[1]!).status, 'valid')
  p.assignment!.scopes[0]!.signature = 'invalid'
  assert.ok(!normalizeOrchestration(JSON.parse(JSON.stringify(o))))
  delete p.assignment
  const legacy = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.deepEqual(assignmentValidity(legacy, legacy.phases[1]!).missing, ids)
  assert.deepEqual(legacy.phases[1]!.tasks?.map(t => t.id), ids)
  delete p.tasks
  assert.equal(assignmentValidity(o, p).status, 'missing')
})

test('renamed criteria, edited resources and changed worker models affect only relevant tasks', () => {
  const { o, p, tasks, ids } = fixture()
  const check = () => {
    const result = assignmentValidity(o, p)
    assert.deepEqual(result.stale, ids.slice(0, 2))
    assert.deepEqual(result.valid, ids.slice(2))
  }
  p.criteria![0]!.description = p.checks![0] = 'New protocol'
  check()
  p.assignment = assignmentProvenance(o, p)
  tasks[0]!.resources = ['port:3000']
  check()
  p.assignment = assignmentProvenance(o, p)
  o.workerGroups![0]!.model = 'other'
  check()
  o.workerGroups!.shift()
  assert.deepEqual(assignmentValidity(o, p).invalid, ids.slice(0, 2))
  assert.deepEqual(assignmentValidity(o, p).valid, ids.slice(2))
})

test('integrated inputs invalidate the reader and dependents, unknown changes invalidate all', () => {
  const { o, p, ids, tasks } = fixture()
  const prior = o.phases[0]!
  prior.status = 'done'
  assert.deepEqual(assignmentValidity(o, p).stale, ids)
  prior.changes = { base: 'a', current: 'b', patch: '', files: ['SRC\\types\\entry.ts'] }
  assert.deepEqual(assignmentValidity(o, p).stale, ids.slice(0, 2))
  prior.changes.files = ['other']
  assert.deepEqual(assignmentValidity(o, p).valid, ids)
  prior.changes.files = Array(500).fill('other')
  assert.deepEqual(assignmentValidity(o, p).stale, ids)
  prior.changes.files = ['other']
  prior.status = 'pending'
  delete tasks[2]!.writes
  assert.ok(conflicts(tasks[2]!, tasks[0]!))
  p.assignment = assignmentProvenance(o, p)
  prior.tasks = [{ id: 'producer', persona: 'worker', title: 'Prep', brief: 'Prepare',
    status: 'done', integration: 'integrated', changes: prior.changes }]
  assert.deepEqual(assignmentValidity(o, p).stale, ids.slice(2))
  prior.changes.files[0] = 'api'
  assert.deepEqual(assignmentValidity(o, p).stale, ids)
})

test('missing inputs, issue edits, steering and workflow changes require revalidation', () => {
  const { o, p, ids } = fixture()
  for (const edit of [{ issueTitle: 'Revised title' }, { notes: 'New requirements' }, { goal: 'Updated' }, { issueStale: true }, { stage: 'verify' }]) {
    assert.deepEqual(assignmentValidity(o, { ...p, ...edit }).stale, ids)
  }
  o.messages = [{ id: 'm', at: 1, text: 'Change the target' }]
  assert.deepEqual(assignmentValidity(o, p).stale, ids)
})

test('malformed DAGs, groups, paths, criteria and resources cannot be reused', () => {
  const { o, p, tasks, ids } = fixture()
  for (const edit of [{ key: 'b' }, { dependsOn: ['b'] }, { dependsOn: ['missing'] }, { groupId: 'gone' },
    { reads: ['../escape'] }, { writes: ['.git/config'] }, { resources: ['bad name'] }, { resources: ['db', 'db'] },
    { criteria: ['obsolete'] }, { criteria: [null] }]) assert.equal(parseGraph([{ ...a, ...edit }, b], o, p), null)
  assert.equal(validGraph(tasks, p.criteria!.map(c => c.id), ['one']), false)
  tasks[0]!.dependsOn = [tasks[1]!.id]
  assert.deepEqual(assignmentValidity(o, p).invalid, ids)
})

test('a failed workspace read invalidates an earlier empty snapshot even across reload and approval', async () => {
  const { o, p } = fixture()
  const prior = o.phases[0]!
  prior.status = 'done'
  o.plan = { revision: 1, approved: 1, history: [] }
  o.settings.planFirst = true
  prior.changes = { base: 'a', current: 'a', patch: '', files: [] }
  assert.equal(nextJob(o).kind, 'work')
  const workspace = workspaceSession(o, async () => { throw new Error('unavailable') }, async () => {})
  await workspace.after(prior)
  assert.equal(prior.changes, undefined)
  const saved = normalizeOrchestration(JSON.parse(JSON.stringify(o)))!
  assert.equal(nextJob(saved).kind, 'assign')
  assert.equal(projectRun(saved, { now: null, freshness: 'local', observedAt: null }).live.nodes
    .get(graphNodeId('assign', p.id, null, null))?.status, 'interrupted')
  resume(saved)
  const { graph, live } = projectRun(saved, { now: null, freshness: 'local', observedAt: null })
  const assign = graphNodeId('assign', p.id, null, null)
  const task = graphNodeId('task', p.id, p.tasks![0]!.id, null)
  assert.equal(live.nodes.get(assign)?.status, 'ready')
  assert.equal(live.nodes.get(task)?.status, 'waiting')
  assert.ok(graph.edges.some(e => e.from === assign && e.to === task))
})

test('unexpected integrated writes invalidate an affected sibling without repeating the finished worker', () => {
  const { o, p, tasks, ids } = fixture()
  const prior = o.phases[0]!
  prior.status = 'done'
  prior.changes = { base: 'a', current: 'a', patch: '', files: [] }
  const first = tasks[0]!
  first.status = 'done'
  first.isolated = true
  first.integration = 'integrated'
  first.changes = { base: 'a', current: 'b', files: ['api/auth.ts'], patch: '' }
  assert.equal(assignmentValidity(o, p).status, 'valid')
  first.changes.files.push('docs/guide.md')
  assert.deepEqual(assignmentValidity(o, p).stale, [ids[2]])
  assert.equal(nextJob(o).kind, 'assign')
})

test('approval cannot refresh an input that changed after the proposal was shown', () => {
  const { o } = fixture()
  const prior = o.phases[0]!
  prior.status = 'done'
  prior.changes = { base: 'a', current: 'a', patch: '', files: [] }
  o.settings.planFirst = true
  propose(o, Date.now())
  const question = o.decisions!.at(-1)!
  prior.changes = { base: 'a', current: 'b', patch: '', files: ['src/types'] }
  assert.ok(answerDecision(o, question.id, question.revision, '', 'approve'))
  assert.equal(nextJob(o).kind, 'assign')
})

test('cached change lists detect edited paths, invalid snapshots and incomplete reads', () => {
  const { o, p, ids } = fixture()
  const prior = o.phases[0]!
  prior.status = 'done'
  const files = ['api-tools', 'src/types2', 'other']
  prior.changes = { base: 'a', current: 'b', patch: '', files }
  const check = () => assignmentValidity(o, p)
  assert.deepEqual(check().valid, ids)
  for (const file of ['src', 'src/types', 'SRC\\types\\entry.ts']) {
    files[2] = file
    assert.deepEqual(check().stale, ids.slice(0, 2))
  }
  files[2] = 'invalid/../path'
  assert.deepEqual(check().stale, ids)
  files.pop()
  assert.deepEqual(check().valid, ids)
  prior.incompleteDiff = true
  assert.deepEqual(check().stale, ids)
  delete prior.incompleteDiff
  assert.deepEqual(check().valid, ids)
  prior.changes.current = ''
  assert.deepEqual(check().stale, ids)
  prior.changes.current = 'b'
  files.length = 0
  assert.deepEqual(check().stale, ids)
  prior.changes.current = 'a'
  assert.deepEqual(check().valid, ids)
})

test('normalization matches composed paths and detects producer writes changing in place', () => {
  const { o, p, tasks, ids } = fixture()
  const producer = tasks[0]!
  producer.writes = ['caf\u00e9']
  tasks[2]!.reads = ['caf\u00e9/file']
  p.assignment = assignmentProvenance(o, p)
  producer.integration = 'integrated'
  producer.changes = { base: 'a', current: 'b', files: ['CAFE\u0301\\file'], patch: '' }
  assert.deepEqual(assignmentValidity(o, p).valid, ids)
  producer.writes[0] = 'api'
  assert.deepEqual(assignmentValidity(o, p).stale, ids)
})
