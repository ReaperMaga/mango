import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { GitFile } from '../app/types/ipc.ts'
import { filterChanges } from '../app/utils/changeFilter.ts'

const file = (path: string): GitFile => ({ path, origPath: null, index: null, worktree: 'M', conflicted: false })
const page = file('app/views/Index.vue')
const util = file('app/utils/paths.ts')
const docs = file('README.md')

test('a blank file filter keeps the original lists, including both sides of a partial stage', () => {
  const staged = [page, util]
  const changes = [page, docs]
  const view = filterChanges(staged, changes, '  ')
  assert.equal(view.staged, staged)
  assert.equal(view.changes, changes)
  assert.equal(view.hiddenCommitFiles, false)
})

test('paths match without case and with either separator, preserving file order and identity', () => {
  const view = filterChanges([page, docs], [util, page], ' APP\\ ')
  assert.deepEqual(view.staged, [page])
  assert.deepEqual(view.changes, [util, page])
  assert.equal(view.staged[0], page)
  assert.equal(view.hiddenCommitFiles, true)
})

test('check the full next commit even when the filter hides all staged rows', () => {
  assert.equal(filterChanges([page], [docs], 'readme').hiddenCommitFiles, true)
  assert.equal(filterChanges([page], [docs], '.vue').hiddenCommitFiles, false)
  assert.equal(filterChanges([], [page, docs], '.vue').hiddenCommitFiles, true)
  assert.equal(filterChanges([], [page, util], 'app').hiddenCommitFiles, false)
  assert.equal(filterChanges([], [], 'app').hiddenCommitFiles, false)
})
