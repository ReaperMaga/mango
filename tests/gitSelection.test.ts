/**
 * Picking several files in the Changes view: the run a Shift-click takes, what a menu over the pick can
 * do, and what stays picked as the lists change.
 *
 *   node --test tests/gitSelection.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ignoreExt, keepPicked, pickPlan, pickRange, type PickedRow } from '../app/utils/gitSelection.ts'

const row = (path: string, staged: boolean, index: string | null, worktree: string | null, conflicted = false): PickedRow => ({
  key: `${staged ? 'staged' : 'changes'}:${path}`,
  path,
  staged,
  index,
  worktree,
  conflicted,
})

test('a shift-click takes the run between the two rows, either way round', () => {
  const keys = ['staged:a', 'changes:b', 'changes:c', 'changes:d']
  assert.deepEqual(pickRange(keys, 'staged:a', 'changes:c'), ['staged:a', 'changes:b', 'changes:c'])
  assert.deepEqual(pickRange(keys, 'changes:d', 'changes:b'), ['changes:b', 'changes:c', 'changes:d'])
  assert.deepEqual(pickRange(keys, 'changes:b', 'changes:b'), ['changes:b'])
})

test('a lost anchor takes the clicked row alone', () => {
  const keys = ['changes:b', 'changes:c']
  assert.deepEqual(pickRange(keys, 'changes:gone', 'changes:c'), ['changes:c'])
  assert.deepEqual(pickRange(keys, 'changes:b', 'changes:gone'), [])
})

test('picked rows that left the lists are dropped', () => {
  assert.deepEqual(keepPicked(['changes:a', 'changes:b'], ['changes:b', 'staged:b']), ['changes:b'])
  assert.deepEqual(keepPicked([], ['changes:a']), [])
})

test('new files git does not track can be ignored by extension', () => {
  assert.equal(ignoreExt('logs/replay_pid1.log'), 'log')
  assert.equal(ignoreExt('a/.env.local'), 'local')
  assert.equal(ignoreExt('Makefile'), null)
  assert.equal(ignoreExt('.gitignore'), null)
  assert.equal(ignoreExt('a/b.we ird'), null)
})

test('four untracked logs: one action each for stage, discard, ignore and delete', () => {
  const logs = ['a.log', 'b.log', 'c.log', 'd.log'].map(p => row(p, false, '?', '?'))
  const plan = pickPlan(logs)
  assert.deepEqual(plan.stage, ['a.log', 'b.log', 'c.log', 'd.log'])
  assert.deepEqual(plan.discard, ['a.log', 'b.log', 'c.log', 'd.log'])
  assert.deepEqual(plan.untracked, ['a.log', 'b.log', 'c.log', 'd.log'])
  assert.equal(plan.sharedExt, 'log')
  assert.deepEqual(plan.onDisk, ['a.log', 'b.log', 'c.log', 'd.log'])
  assert.deepEqual(plan.unstage, [])
  assert.deepEqual(plan.lockable, [])
  assert.equal(plan.conflicts, 0)
})

test('extensions differ or are missing: no one extension is offered', () => {
  assert.equal(pickPlan([row('a.log', false, '?', '?'), row('b.txt', false, '?', '?')]).sharedExt, null)
  assert.equal(pickPlan([row('a.log', false, '?', '?'), row('Makefile', false, '?', '?')]).sharedExt, null)
  assert.equal(pickPlan([]).sharedExt, null)
})

test('the same file picked on both sides is asked about once', () => {
  const plan = pickPlan([row('src/a.ts', true, 'M', 'M'), row('src/a.ts', false, 'M', 'M')])
  assert.deepEqual(plan.unstage, ['src/a.ts'])
  assert.deepEqual(plan.stage, ['src/a.ts'])
  assert.deepEqual(plan.onDisk, ['src/a.ts'])
  assert.deepEqual(plan.lockable, ['src/a.ts'])
})

test('conflicts are counted and left out of stage, discard and delete', () => {
  const plan = pickPlan([row('src/a.ts', false, 'M', 'M', true), row('src/b.ts', false, 'M', 'M')])
  assert.equal(plan.conflicts, 1)
  assert.deepEqual(plan.stage, ['src/b.ts'])
  assert.deepEqual(plan.discard, ['src/b.ts'])
  assert.deepEqual(plan.onDisk, ['src/b.ts'])
})

test('a file deleted on either side is not on the disk, and nothing new can be locked', () => {
  assert.deepEqual(pickPlan([row('gone.ts', false, 'D', 'D')]).onDisk, [])
  assert.deepEqual(pickPlan([row('gone.ts', false, 'M', 'D')]).onDisk, [])
  assert.deepEqual(pickPlan([row('staged.ts', true, 'D', 'M')]).onDisk, [])
  // Deletions are staged and discarded all the same (discarding one brings the file back).
  assert.deepEqual(pickPlan([row('gone.ts', false, 'D', 'D')]).discard, ['gone.ts'])
  assert.deepEqual(pickPlan([row('new.ts', false, 'A', 'A')]).lockable, [])
  assert.deepEqual(pickPlan([row('old.ts', true, 'M', 'M')]).lockable, ['old.ts'])
})
