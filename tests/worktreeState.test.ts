/**
 * What the Worktrees popup says about a worktree, and which ones "Clean up finished…" offers.
 *
 *   node --test tests/worktreeState.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { GitWorktree, GitWorktreeState } from '../app/types/ipc.ts'
import { isFinished, markOf, normalizeWorktreeEnv, openChatsByWorktree, worktreeBasesOf, worktreeRemovalError, worktreesJustDone } from '../app/utils/worktreeState.ts'

test('only a partial removal can offer cleanup, separate from discarding uncommitted changes', () => {
  const reason = 'Git left files in the worktree folder'
  assert.deepEqual(worktreeRemovalError(`WORKTREE_CLEANUP: ${reason}`), { error: reason, cleanup: true, force: false })
  assert.deepEqual(worktreeRemovalError(new Error('WORKTREE_CLEANUP: File still open')), {
    error: 'File still open', cleanup: true, force: false,
  })
  for (const error of ['branch has uncommitted changes', 'workspace has pending changes', 'contains modified or untracked files']) {
    assert.deepEqual(worktreeRemovalError(error), { error, cleanup: false, force: true })
  }
  const error = 'Cannot remove WORKTREE_CLEANUP: unknown folder'
  assert.deepEqual(worktreeRemovalError(error), { error, cleanup: false, force: false })
})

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

test('a worktree is done once its last open chat is settled, archived or deleted', () => {
  const chat = (worktree: string | null, status = 'working', over: Record<string, unknown> = {}) => ({ projectPath: '/p', worktree, status, ...over })
  const before = openChatsByWorktree([chat('/a'), chat('/a', 'done'), chat('/b'), chat('/c'), chat(null), chat('/d', 'working', { parentId: 'x' })])
  assert.deepEqual([...before].map(([k, v]) => [k, v.open]), [['/a', 1], ['/b', 1], ['/c', 1]])
  // /a settled, /b archived, /c deleted; a new one in /e that was never open before.
  const now = openChatsByWorktree([chat('/a', 'done'), chat('/a', 'done'), chat('/b', 'working', { archived: true }), chat('/e')])
  assert.deepEqual(worktreesJustDone(before, now), [
    { folder: '/a', project: '/p' },
    { folder: '/b', project: '/p' },
    { folder: '/c', project: '/p' },
  ])
  // Already done before: nothing new to say.
  assert.deepEqual(worktreesJustDone(now, now), [])
  // A failed turn is not done.
  assert.deepEqual(worktreesJustDone(before, openChatsByWorktree([chat('/a', 'error'), chat('/b'), chat('/c')])), [])
})

test('kept bases tolerate what other builds wrote', () => {
  assert.deepEqual(worktreeBasesOf(undefined), {})
  assert.deepEqual(worktreeBasesOf([]), {})
  assert.deepEqual(worktreeBasesOf('main'), {})
  assert.deepEqual(worktreeBasesOf({ '/a': 'main', '/b': ' dev ', '/c': '', '/d': 3, '': 'x', '/e': 'x'.repeat(300) }), { '/a': 'main', '/b': 'dev' })
})

test('a chat keeps the names of the env files copied into its worktree, and nothing else', () => {
  assert.deepEqual(normalizeWorktreeEnv({ copied: ['.env', 'apps/web/.env', 3, ''], notCopied: [], unread: false }), { copied: ['.env', 'apps/web/.env'] })
  assert.deepEqual(normalizeWorktreeEnv({ copied: [], notCopied: ['prod.env'] }), { copied: [], notCopied: ['prod.env'] })
  assert.deepEqual(normalizeWorktreeEnv({ unread: true }), { copied: [], unread: true })
  // Older builds saved nothing; anything unreadable is nothing.
  assert.equal(normalizeWorktreeEnv(undefined), undefined)
  assert.equal(normalizeWorktreeEnv({ copied: [] }), undefined)
  assert.equal(normalizeWorktreeEnv('x'), undefined)
})
