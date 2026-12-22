/**
 * Why approved independent work does not start while the current phase is in review (round 4, not built): the
 * workspace driver opens an early worktree only on a checkout that is clean or exactly the last integrated tree. During
 * review the checkout holds the lead's build, which is clean only when the lead committed it, and nothing in the record
 * says whether it did. An uncommitted build makes the open fail, and the engine pauses the run on that error.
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

test('an early worktree cannot open beside a review of an uncommitted build: the engine would pause the run', t => {
  const { op, early } = reviewed(t, false)
  assert.throws(() => op({ op: 'open', ...early }), /unrelated changes/)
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
