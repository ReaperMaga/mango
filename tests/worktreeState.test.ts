/**
 * What the Worktrees tool window says about a worktree, and which ones "Clean up finished…" offers.
 *
 *   node --test tests/worktreeState.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { GitWorktree, GitWorktreeState } from '../app/types/ipc.ts'
import { isFinished, markOf, worktreeBasesOf } from '../app/utils/worktreeState.ts'

const tree = (over: Partial<GitWorktree> = {}): GitWorktree =>
  ({ path: '/p.worktrees/x', branch: 'x', head: 'abc1234', isMain: false, isCurrent: false, locked: false, prunable: false, ...over })
const state = (over: Partial<GitWorktreeState> = {}): GitWorktreeState =>
  ({ path: '/p.worktrees/x', gone: false, changed: 0, conflicts: 0, base: 'main', ahead: 0, behind: 2, merged: true, ...over })

test('one word per row: gone, then conflicts, then merged, then locked', () => {
  assert.equal(markOf(tree({ prunable: true }), state({ conflicts: 2 })), 'gone')
  assert.equal(markOf(tree(), state({ gone: true })), 'gone')
  assert.equal(markOf(tree({ locked: true }), state({ conflicts: 1 })), 'conflicts')
  assert.equal(markOf(tree({ locked: true }), state()), 'merged')
  assert.equal(markOf(tree({ locked: true }), state({ merged: false })), 'locked')
  assert.equal(markOf(tree(), state({ merged: false })), null)
  // Not read yet: only what the list itself knows.
  assert.equal(markOf(tree(), null), null)
  assert.equal(markOf(tree({ locked: true }), undefined), 'locked')
})

test('finished: merged, clean, idle, a linked one that is there and not locked', () => {
  assert.equal(isFinished(tree(), state(), false), true)
  assert.equal(isFinished(tree(), state(), true), false, 'a chat works in it')
  assert.equal(isFinished(tree(), state({ changed: 1 }), false), false, 'uncommitted work')
  assert.equal(isFinished(tree(), state({ changed: null }), false), false, 'unknown changes')
  assert.equal(isFinished(tree(), state({ merged: false }), false), false)
  assert.equal(isFinished(tree(), state({ conflicts: 1 }), false), false)
  assert.equal(isFinished(tree(), state({ gone: true }), false), false, 'gone ones are pruned, not cleaned')
  assert.equal(isFinished(tree({ prunable: true }), state(), false), false)
  assert.equal(isFinished(tree({ locked: true }), state(), false), false)
  assert.equal(isFinished(tree({ isMain: true }), state(), false), false)
  assert.equal(isFinished(tree({ isCurrent: true }), state(), false), false)
  assert.equal(isFinished(tree(), null, false), false, 'not read yet')
})

test('kept bases tolerate what other builds wrote', () => {
  assert.deepEqual(worktreeBasesOf(undefined), {})
  assert.deepEqual(worktreeBasesOf([]), {})
  assert.deepEqual(worktreeBasesOf('main'), {})
  assert.deepEqual(worktreeBasesOf({ '/a': 'main', '/b': ' dev ', '/c': '', '/d': 3, '': 'x', '/e': 'x'.repeat(300) }), { '/a': 'main', '/b': 'dev' })
})
