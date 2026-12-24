import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspaceOperation } from '../app/coordinator/workspace.ts'
import { WorkspaceDeferred, workspaceSession, type WorkspaceRequest } from '../app/utils/workerWorktrees.ts'
import { applyPlan, beginJob, newOrchestration, nextJob, parsePlan, startRun } from '../app/utils/orchestration.ts'
import { answerDecision, propose } from '../app/utils/runDecisions.ts'
import { setWorkerGroups } from '../app/utils/runWorkflow.ts'

function scratch(t: { after(f: () => void): void }) {
  const parent = mkdtempSync(join(tmpdir(), 'mango-workers-'))
  t.after(() => rmSync(parent, { recursive: true, force: true, maxRetries: 3 }))
  const dir = join(parent, 'app')
  mkdirSync(dir)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true })
  git('init', '-q')
  git('config', 'core.autocrlf', 'false')
  writeFileSync(join(dir, 'a'), 'start\n')
  git('add', '--', 'a')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'test: prepare workspace')
  const collected = new Map<string, string>()
  const call = (op: WorkspaceRequest['op'], task?: string, writes?: string[]) => {
    const data = workspaceOperation(dir, { op, task, writes, run: 'run', phase: 'phase', expectedResult: collected.get(task ?? '') })
    if (op === 'collect') collected.set(task!, data.workspace!.result!)
    return data
  }
  return { dir, git, call, open: (id: string) => call('open', id).workspace!.path }
}

test('isolation integrates unstaged results once and passes them to a dependent worker without a commit', t => {
  const { dir, git, call, open } = scratch(t)
  call('preflight')
  call('snapshot')
  const a = open('one')
  writeFileSync(join(a, 'a'), 'worker\n')
  assert.equal(open('one'), a)
  const b = open('two')
  writeFileSync(join(b, 'file with spaces'), 'new\n')
  assert.deepEqual(call('collect', 'one').changes!.files, ['a'])
  call('collect', 'two')
  assert.throws(() => workspaceOperation(dir, { op: 'integrate', run: 'run', phase: 'phase', task: 'one', expectedResult: 'stale' }), /moved/)
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'start\n')
  call('integrate', 'one')
  call('integrate', 'one')
  call('integrate', 'two')
  const c = open('three')
  assert.equal(readFileSync(join(c, 'a'), 'utf8'), 'worker\n')
  renameSync(join(c, 'file with spaces'), join(c, 'renamed'))
  call('collect', 'three')
  call('integrate', 'three')
  assert.equal(readFileSync(join(dir, 'renamed'), 'utf8'), 'new\n')
  assert.deepEqual(call('snapshot').changes!.files, ['a', 'renamed'])
  assert.equal(git('diff', '--cached'), '')
})

test('an environment veto at worktree creation or patch application preserves the checkout for restart', t => {
  const { dir, call, open, git } = scratch(t)
  const request = { run: 'run', phase: 'phase', task: 'one' }
  const veto = () => { throw Error('Ownership changed') }
  assert.throws(() => workspaceOperation(dir, { ...request, op: 'open' }, veto), /Ownership changed/)
  assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm)?.length, 1)
  writeFileSync(join(open('one'), 'a'), 'worker\n')
  const expectedResult = call('collect', 'one').workspace!.result!
  assert.throws(() => workspaceOperation(dir, { ...request, op: 'integrate', expectedResult }, veto), /Ownership changed/)
  assert.equal(git('status', '--porcelain'), '')
  call('integrate', 'one')
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'worker\n')
})

test('isolation refuses ambiguous integration and never drops a competing edit', t => {
  const { dir, git, call, open } = scratch(t)
  for (const id of ['one', 'two']) {
    writeFileSync(join(open(id), 'a'), id + '\n')
    call('collect', id)
  }
  assert.throws(() => call('integrate', 'one', ['b']), /outside/)
  writeFileSync(join(dir, 'a'), 'mine\n')
  assert.throws(() => call('preflight'), /Shared/)
  assert.throws(() => call('integrate', 'one'), /outside/)
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'mine\n')
  writeFileSync(join(dir, 'a'), 'start\n')
  call('integrate', 'one')
  assert.throws(() => call('integrate', 'two'), /overlap/)
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'one\n')
  const expectedResult = call('collect', 'two').workspace!.result
  const resolve = (acceptCurrent: string) => workspaceOperation(dir, { op: 'integrate', task: 'two', run: 'run', phase: 'phase', expectedResult, acceptCurrent })
  const stale = call('snapshot').changes!.current
  writeFileSync(join(dir, 'a'), 'combined\n')
  assert.throws(() => resolve(stale), /resolution changed/)
  const combined = call('snapshot').changes!.current
  resolve(combined)
  call('integrate', 'two')
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'combined\n')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qam', 'test: commit the integrated files')
  // Asked again after the lead committed exactly what was integrated: acknowledged, nothing is applied twice.
  call('integrate', 'two')
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'combined\n')
  git('checkout', '-q', '--orphan', 'elsewhere')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'test: another history')
  assert.throws(() => call('integrate', 'two'), /base changed/)
  assert.throws(() => open('../bad'), /identity/)
})

test('the bundled desktop workspace entrypoint reads a request on a disposable Git repository', t => {
  const { dir } = scratch(t)
  const input = readFileSync(new URL('../src-tauri/resources/coordinator.mjs', import.meta.url))
  const request = { op: 'snapshot', run: 'test', phase: 'phase' }
  const result = execFileSync(process.execPath, ['--input-type=module', '-', '--workspace'], {
    cwd: dir, input, env: { ...process.env, MANGO_WORKSPACE_REQUEST: JSON.stringify(request) }, windowsHide: true,
  })
  const { changes } = JSON.parse(result.toString())
  assert.equal(changes.base, changes.current)
  assert.deepEqual(changes.files, [])
})

test('early task worktrees keep their own HEAD and require an unchanged preceding checkout and inputs', t => {
  const { dir, git, call } = scratch(t)
  const task = (id: string, reads: string[]) => {
    const base = { run: 'run', phase: 'second', task: id, writes: [id] }
    const w = workspaceOperation(dir, { ...base, op: 'open', alongside: 'phase', reads }).workspace!
    writeFileSync(join(w.path, id), 'independent\n')
    const result = workspaceOperation(dir, { ...base, op: 'collect' }).workspace!.result
    return () => workspaceOperation(dir, { ...base, op: 'integrate', expectedResult: result })
  }
  call('snapshot')
  // Capture an older successful integration, which must not authorize reverting
  // the lead's final edits after the previous phase closes.
  const original = call('open', 'original').workspace!
  writeFileSync(join(original.path, 'a'), 'before lead\n')
  call('collect', 'original')
  call('integrate', 'original')
  const good = task('good', ['another'])
  const stale = task('stale', ['a'])
  writeFileSync(join(dir, 'a'), 'first phase\n')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qam', 'feat: complete the first phase')
  assert.throws(good, /checkout changed/)
  call('snapshot')
  assert.throws(stale, /changed an independent task input/)
  writeFileSync(join(dir, 'a'), 'before lead\n')
  assert.throws(good, /outside this run/)
  writeFileSync(join(dir, 'a'), 'first phase\n')
  writeFileSync(join(dir, 'unrelated'), 'local')
  assert.throws(good, /outside this run/)
  rmSync(join(dir, 'unrelated'))
  good()
  good()
  assert.equal(readFileSync(join(dir, 'good'), 'utf8'), 'independent\n')
  assert.equal(git('diff', '--cached'), '')
})

test('a worktree is not opened when approval is revoked or Stop arrives during the checkpoint before it (f-mxwxuda7qsq0)', async () => {
  for (const interfere of ['revoke', 'stop'] as const) {
    const model = { agent: 'codex' as const, model: 'default' }
    const o = newOrchestration('/app', model)
    o.goal = 'Goal'
    assert.ok(setWorkerGroups(o, [{ ...model, id: 'g', count: 2 }]))
    o.settings.planFirst = true
    o.settings.workspace = 'isolated'
    startRun(o)
    const plan = '```mango-plan\n' + JSON.stringify({ phases: [{ title: 'A', goal: 'a', tasks: [{ key: 'a', title: 'a', brief: 'a', writes: ['a.ts'], dependsOn: [] }] }] }) + '\n```'
    applyPlan(o, parsePlan(plan, o)!)
    const d = o.decisions![0]!
    assert.ok(answerDecision(o, d.id, d.revision, '', 'approve'))
    const job = nextJob(o)
    assert.equal(job.kind, 'work')
    beginJob(o, job)
    let stopped = false
    const ops: string[] = []
    const work = workspaceSession(o, async request => {
      ops.push(request.op)
      return { changes: { base: 'a', current: 'a', files: [], patch: '' } }
    }, async () => {
      if (interfere === 'stop') stopped = true
      else { o.phases[0]!.goal = 'changed'; propose(o, Date.now(), o.phases, true) }
    }, () => stopped)
    await assert.rejects(work.before(o.phases[0]!, o.phases[0]!.tasks![0]!), WorkspaceDeferred)
    assert.ok(!ops.includes('open'), interfere)
  }
})
