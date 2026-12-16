/**
 * What Mango does to the local checkout after a forge merge.
 *
 *   node --test tests/afterMerge.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deleteMergedBranchOf, deletesMergedBranch } from '../app/utils/afterMerge.ts'

test('an unknown stored branch-deletion preference follows the repository', () => {
  for (const v of [undefined, null, 1, 'always ', 'never ', 'yes', 'toString']) {
    assert.equal(deleteMergedBranchOf(v), 'follow')
  }
  assert.equal(deleteMergedBranchOf('always'), 'always')
  assert.equal(deleteMergedBranchOf('never'), 'never')
  assert.equal(deleteMergedBranchOf('follow'), 'follow')
})

test('following the repository deletes only when its delete-head-branches setting is on', () => {
  assert.equal(deletesMergedBranch('follow', true), true)
  assert.equal(deletesMergedBranch('follow', false), false)
  assert.equal(deletesMergedBranch('always', false), true)
  assert.equal(deletesMergedBranch('always', true), true)
  assert.equal(deletesMergedBranch('never', true), false)
  assert.equal(deletesMergedBranch('never', false), false)
})
