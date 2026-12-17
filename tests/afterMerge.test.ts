/**
 * What Mango does to the local checkout after a forge merge.
 *
 *   node --test tests/afterMerge.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { atMergedCommit, deleteMergedBranchOf, deletesMergedBranch, keptBecause, mergedWorktreeStep, removeMergedWorktreeOf, type MergedWorktreeFacts } from '../app/utils/afterMerge.ts'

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

test('an unknown stored worktree-removal preference asks first', () => {
  for (const v of [undefined, null, 1, 'always ', 'Never', 'yes', 'follow', 'toString']) assert.equal(removeMergedWorktreeOf(v), 'ask')
  assert.equal(removeMergedWorktreeOf('always'), 'always')
  assert.equal(removeMergedWorktreeOf('never'), 'never')
  assert.equal(removeMergedWorktreeOf('ask'), 'ask')
})

const safe: MergedWorktreeFacts = { linked: true, present: true, locked: false, changed: 0, conflicts: 0, busy: false, merged: true }

test('a merged, clean, idle worktree is removed, offered or left as the setting says', () => {
  for (const seen of ['pull-request', 'merged-here'] as const) {
    assert.deepEqual(mergedWorktreeStep('always', seen, safe), { action: 'remove' })
    assert.deepEqual(mergedWorktreeStep('ask', seen, safe), { action: 'offer' })
    assert.deepEqual(mergedWorktreeStep('never', seen, safe), { action: 'nothing' })
  }
  // Noticed later: removed when always; the offer for ask comes once its last chat is done, elsewhere.
  assert.deepEqual(mergedWorktreeStep('always', 'noticed', safe), { action: 'remove' })
  assert.deepEqual(mergedWorktreeStep('ask', 'noticed', safe), { action: 'nothing' })
  assert.deepEqual(mergedWorktreeStep('never', 'noticed', safe), { action: 'nothing' })
})

test('a worktree that is not safe to remove stays, and says why only for a merge Mango just did', () => {
  const cases: Array<[Partial<MergedWorktreeFacts>, string]> = [
    [{ linked: false }, 'not-linked'], [{ present: false }, 'gone'], [{ locked: true }, 'locked'],
    [{ conflicts: 2 }, 'conflicts'], [{ changed: 3 }, 'dirty'], [{ changed: null }, 'dirty'],
    [{ busy: true }, 'busy'], [{ merged: false }, 'not-merged'],
  ]
  for (const [over, because] of cases) {
    const facts = { ...safe, ...over }
    assert.equal(keptBecause(facts), because)
    for (const pref of ['always', 'ask'] as const) {
      assert.deepEqual(mergedWorktreeStep(pref, 'pull-request', facts), { action: 'keep', because })
      assert.deepEqual(mergedWorktreeStep(pref, 'merged-here', facts), { action: 'keep', because })
      assert.deepEqual(mergedWorktreeStep(pref, 'noticed', facts), { action: 'nothing' })
    }
    assert.deepEqual(mergedWorktreeStep('never', 'merged-here', facts), { action: 'nothing' })
  }
  assert.equal(keptBecause(safe), null)
})

test('a worktree is at the merged commit when its short head starts the full hash', () => {
  assert.equal(atMergedCommit('d013dd4', 'd013dd471daf6f6672ea035294ab4f01282f9c38'), true)
  assert.equal(atMergedCommit('D013DD4', 'd013dd471daf6f6672ea035294ab4f01282f9c38'), true)
  assert.equal(atMergedCommit('abc1234', 'd013dd471daf6f6672ea035294ab4f01282f9c38'), false)
  assert.equal(atMergedCommit(null, 'd013dd4'), false)
  assert.equal(atMergedCommit('d013dd4', null), false)
  assert.equal(atMergedCommit('d01', 'd013dd471daf'), false)
})
