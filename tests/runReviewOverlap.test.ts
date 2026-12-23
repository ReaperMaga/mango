/**
 * What approved independent work would meet if it started while the current phase is in review (round 4, not built): the
 * workspace driver opens an early worktree only on a checkout that is clean or exactly as the run last left it. An
 * uncommitted build counts as such only once the end of its turn was recorded (`turn`); before that the open fails.
 * When the build is committed, the existing checks hold: a fix that changes a declared input is refused at integration,
 * and one that does not integrates in order, once. Real Git in a scratch folder, no model.
 *
 *   node --test tests/runReviewOverlap.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspaceOperation } from '../app/coordinator/workspace.ts'
import type { WorkspaceRequest } from '../app/utils/workerWorktrees.ts'

/** Phase p1 is built by the lead and under review; `committed`: whether the lead committed its build. */
function reviewed(t: { after(f: () => void): void }, committed: boolean) {
  const parent = mkdtempSync(join(tmpdir(), 'mango-review-overlap-'))
  t.after(() => rmSync(parent, { recursive: true, force: true, maxRetries: 3 }))
  const dir = join(parent, 'app')
  mkdirSync(dir)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true })
  const commit = (m: string) => git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qam', m)
  git('init', '-q')
  git('config', 'core.autocrlf', 'false')
  writeFileSync(join(dir, 'a'), 'start\n')
  writeFileSync(join(dir, 'input'), 'input\n')
  git('add', '-A')
  commit('test: prepare workspace')
  const op = (r: Omit<WorkspaceRequest, 'run'>) => workspaceOperation(dir, { run: 'run', ...r })
  op({ op: 'snapshot', phase: 'p1' })
  writeFileSync(join(dir, 'a'), 'built\n')
  if (committed) commit('feat: build the first phase')
  // The driver's snapshot after the lead's build: what the reviewers see.
  op({ op: 'snapshot', phase: 'p1' })
  const early = { phase: 'p2', task: 'e', writes: ['e'], reads: ['input'], alongside: 'p1' }
  return { dir, op, commit, early }
}

test('an early worktree opens on an uncommitted build only once the run recorded it as its own', t => {
  const { dir, op, early } = reviewed(t, false)
  assert.throws(() => op({ op: 'open', ...early }), /unrelated changes/)
  op({ op: 'snapshot', phase: 'p1', turn: true })
  writeFileSync(join(dir, 'mine'), 'edited since\n')
  assert.throws(() => op({ op: 'open', ...early }), /unrelated changes/)
  rmSync(join(dir, 'mine'))
  assert.equal(readFileSync(join(op({ op: 'open', ...early }).workspace!.path, 'a'), 'utf8'), 'built\n')
})

test('beside a committed build, a fix that changes a declared input is refused at integration; an unrelated fix integrates once', t => {
  for (const [fixed, refused] of [['input', true], ['a', false]] as const) {
    const { dir, op, commit, early } = reviewed(t, true)
    const w = op({ op: 'open', ...early }).workspace!
    assert.equal(readFileSync(join(w.path, 'a'), 'utf8'), 'built\n', 'the base includes the reviewed phase')
    writeFileSync(join(w.path, 'e'), 'early\n')
    const expectedResult = op({ op: 'collect', phase: 'p2', task: 'e' }).workspace!.result
    writeFileSync(join(dir, fixed), 'fixed\n')
    commit('fix: answer the review')
    op({ op: 'snapshot', phase: 'p1' })
    const integrate = () => op({ op: 'integrate', phase: 'p2', task: 'e', writes: ['e'], expectedResult })
    if (refused) {
      assert.throws(integrate, /changed an independent task input/)
      continue
    }
    integrate()
    integrate()
    assert.equal(readFileSync(join(dir, 'e'), 'utf8'), 'early\n')
    assert.equal(readFileSync(join(dir, 'a'), 'utf8'), 'fixed\n')
  }
})
