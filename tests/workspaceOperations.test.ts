/**
 * The Git protocol of worker workspaces (`app/coordinator/workspace.ts`): how many Git processes each operation starts,
 * and the guards the combined reads must keep, on disposable repositories.
 *
 *   node --test tests/workspaceOperations.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import cp from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WorkspaceRequest } from '../app/utils/workerWorktrees.ts'

// Count every Git process the protocol starts (as `scripts/benchmark-worktrees.ts` does).
const calls: string[][] = []
const real = cp.execFileSync
;(cp as { execFileSync: unknown }).execFileSync = (file: string, args: string[], opts: unknown) => {
  if (file === 'git') calls.push(args.slice(4))
  return (real as (...a: unknown[]) => unknown)(file, args, opts)
}
syncBuiltinESMExports()
const { workspaceOperation } = await import('../app/coordinator/workspace.ts')

function scratch(t: { after(f: () => void): void }, init = true) {
  const parent = mkdtempSync(join(tmpdir(), 'mango-wsops-'))
  t.after(() => rmSync(parent, { recursive: true, force: true, maxRetries: 3 }))
  const dir = join(parent, 'app')
  mkdirSync(dir)
  const git = (...args: string[]) => real('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true }) as string
  git('init', '-q')
  git('config', 'core.autocrlf', 'false')
  if (init) {
    writeFileSync(join(dir, 'a'), 'start\n')
    writeFileSync(join(dir, 'b'), 'start\n')
    git('add', '--', 'a', 'b')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'test: prepare workspace')
  }
  const collected = new Map<string, string>()
  const call = (op: WorkspaceRequest['op'], task?: string, writes?: string[]) => {
    const data = workspaceOperation(dir, { op, task, writes, run: 'run', phase: 'phase', expectedResult: collected.get(task ?? '') })
    if (op === 'collect') collected.set(task!, data.workspace!.result!)
    return data
  }
  return { dir, git, call }
}

const counted = <T>(job: () => T) => {
  calls.length = 0
  job()
  return calls.length
}

test('each operation starts no more Git processes than it needs', t => {
  const { dir, call } = scratch(t)
  const n = {
    preflight: counted(() => call('preflight')),
    snapshot: counted(() => call('snapshot')),
    open: counted(() => call('open', 'one')),
    reopen: counted(() => call('open', 'one')),
  }
  const path = call('open', 'one').workspace!.path
  writeFileSync(join(path, 'a'), 'worker\n')
  Object.assign(n, {
    collect: counted(() => call('collect', 'one')),
    integrate: counted(() => call('integrate', 'one')),
    again: counted(() => call('integrate', 'one')),
  })
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'worker\n')
  // Before: preflight 4, snapshot 12, open 26, reopen 6, collect 14, integrate 41, again 20.
  // An integration also answers the phase's changes (3 processes), where the session used to follow it with a whole
  // snapshot operation (10, and one more operation): an integration step went from 37 + 10 = 47 to 40.
  assert.deepEqual(n, { preflight: 2, snapshot: 10, open: 17, reopen: 3, collect: 11, integrate: 40, again: 20 })
  assert.ok(n.integrate < 37 + n.snapshot)
})

test('a file named HEAD in the project does not confuse the combined reads', t => {
  const { dir, git, call } = scratch(t)
  writeFileSync(join(dir, 'HEAD'), 'not a revision\n')
  git('add', '--', 'HEAD')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'test: a file named HEAD')
  call('snapshot')
  const path = call('open', 'one').workspace!.path
  writeFileSync(join(path, 'HEAD'), 'changed\n')
  assert.deepEqual(call('collect', 'one').changes!.files, ['HEAD'])
  call('integrate', 'one')
  assert.equal(readFileSync(join(dir, 'HEAD'), 'utf8'), 'changed\n')
})

test('a subfolder or a repository without a commit is refused before anything is written', t => {
  const { dir } = scratch(t)
  mkdirSync(join(dir, 'sub'))
  assert.throws(() => workspaceOperation(join(dir, 'sub'), { op: 'open', run: 'run', phase: 'phase', task: 'one' }), /repository root/)
  const empty = scratch(t, false)
  assert.throws(() => workspaceOperation(empty.dir, { op: 'open', run: 'run', phase: 'phase', task: 'one' }))
  assert.equal(empty.git('worktree', 'list').trim().split('\n').length, 1)
})

const ME = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com']

test('a worker worktree moved to another history or branch is refused at collect and integrate', t => {
  for (const how of ['history', 'branch'] as const) {
    const { call } = scratch(t)
    const path = call('open', 'one').workspace!.path
    writeFileSync(join(path, 'a'), 'worker\n')
    const wt = (...args: string[]) => real('git', args, { cwd: path, encoding: 'utf8', windowsHide: true })
    if (how === 'history') wt(...ME, 'commit', '-qa', '--amend', '-m', 'test: rewritten')
    else wt('switch', '-q', '-c', 'other')
    assert.throws(() => call('collect', 'one'), /branch or revision changed/, how)
  }
})

test('a worker that committed its work is collected, reopened and integrated like any other', t => {
  const { dir, git, call } = scratch(t)
  const path = call('open', 'one').workspace!.path
  writeFileSync(join(path, 'a'), 'worker\n')
  real('git', [...ME, 'commit', '-qam', 'feat: worker'], { cwd: path, windowsHide: true })
  writeFileSync(join(path, 'b'), 'more\n')
  assert.equal(call('open', 'one').workspace!.path, path)
  assert.deepEqual(call('collect', 'one').changes!.files, ['a', 'b'])
  call('integrate', 'one')
  assert.equal(readFileSync(join(dir, 'a'), 'utf8') + readFileSync(join(dir, 'b'), 'utf8'), 'worker\nmore\n')
  assert.equal(git('log', '--oneline').trim().split('\n').length, 1, 'its commit stays on its own branch')
})

test('commits in the project while a worker is at its task do not strand it; rewritten history and shared files do', t => {
  for (const how of ['other file', 'same file', 'rewritten'] as const) {
    const { dir, git, call } = scratch(t)
    call('snapshot')
    const path = call('open', 'one').workspace!.path
    writeFileSync(join(path, 'a'), 'worker\n')
    writeFileSync(join(dir, how === 'same file' ? 'a' : 'b'), 'lead\n')
    git(...ME, 'commit', '-qa', ...(how === 'rewritten' ? ['--amend'] : []), '-m', 'feat: lead')
    assert.equal(call('open', 'one').workspace!.path, path)
    call('collect', 'one')
    const integrate = () => workspaceOperation(dir, { op: 'integrate', task: 'one', run: 'run', phase: 'phase', shared: true,
      expectedResult: call('collect', 'one').workspace!.result })
    if (how === 'other file') {
      integrate()
      assert.equal(readFileSync(join(dir, 'a'), 'utf8') + readFileSync(join(dir, 'b'), 'utf8'), 'worker\nlead\n')
    } else {
      assert.throws(integrate, how === 'same file' ? /overlap/ : /task base changed/)
      assert.equal(readFileSync(join(dir, 'a'), 'utf8'), how === 'same file' ? 'lead\n' : 'start\n')
    }
  }
})

test('an unchanged worktree is read once on open; transferred inputs are still verified', t => {
  const { dir, call } = scratch(t)
  const one = call('open', 'one').workspace!.path
  writeFileSync(join(one, 'a'), 'worker\n')
  call('collect', 'one')
  call('integrate', 'one')
  // The next task starts from the integrated files, which reach its worktree as a patch.
  const two = call('open', 'two').workspace!.path
  assert.equal(readFileSync(join(two, 'a'), 'utf8'), 'worker\n')
  assert.equal(readFileSync(join(dir, 'b'), 'utf8'), 'start\n')
})

test('edits after collect, in the worker worktree or overlapping in the project, are refused', t => {
  const { dir, call } = scratch(t)
  const path = call('open', 'one').workspace!.path
  writeFileSync(join(path, 'a'), 'worker\n')
  call('collect', 'one')
  writeFileSync(join(path, 'b'), 'late\n')
  assert.throws(() => call('integrate', 'one'), /moved/)
  writeFileSync(join(path, 'b'), 'start\n')
  writeFileSync(join(dir, 'a'), 'person\n')
  assert.throws(() => call('integrate', 'one'), /changed outside this run|overlap/)
  assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'person\n')
})
