/**
 * Stage, unstage and discard as the Changes view shows them before git answers.
 *
 *   node --test tests/gitMarks.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { GitFile, GitStatus, VcsKind } from '../app/types/ipc.ts'
import { expectMark, expectMarks, type StagedFrom } from '../app/utils/gitMarks.ts'

const file = (path: string, index: string | null, worktree: string | null, more: Partial<GitFile> = {}): GitFile =>
  ({ path, origPath: null, index, worktree, conflicted: false, ...more })
const status = (files: GitFile[], vcs: VcsKind = 'git'): GitStatus => ({
  vcs, repository: null, isRepo: true, root: '/r', mainRoot: null, branch: 'main', head: 'abc', upstream: null,
  ahead: 0, behind: 0, files, operation: null,
})
const rows = (s: GitStatus) => s.files.map(f => `${f.index ?? '.'}${f.worktree ?? '.'}${f.conflicted ? '!' : ''} ${f.path}${f.origPath ? ` <- ${f.origPath}` : ''}`)

test('staging moves the named files to the staged side', () => {
  const before = status([file('a', null, 'M'), file('b', null, '?'), file('c', null, 'D'), file('d', 'M', 'M')])
  const after = expectMark(before, { kind: 'stage', files: ['a', 'b', 'c', 'd'] })
  assert.deepEqual(rows(after), ['M. a', 'A. b', 'D. c', 'M. d'])
  assert.deepEqual(rows(before), ['.M a', '.? b', '.D c', 'MM d'], 'the status read is never changed')
})

test('an empty list means every file; untouched files keep their objects', () => {
  const kept = file('s', 'M', null)
  const after = expectMark(status([kept, file('a', null, 'M')]), { kind: 'stage', files: [] })
  assert.deepEqual(rows(after), ['M. s', 'M. a'])
  assert.equal(after.files[0], kept)
})

test('nothing to do gives the same status back', () => {
  const s = status([file('a', 'M', null)])
  assert.equal(expectMark(s, { kind: 'stage', files: ['a'] }), s)
  assert.equal(expectMark(s, { kind: 'unstage', files: ['zzz'] }), s)
})

test('staging a conflict marks it resolved; added then deleted leaves nothing', () => {
  const after = expectMark(status([file('c', null, 'U', { conflicted: true }), file('x', 'A', 'D')]), { kind: 'stage', files: [] })
  assert.deepEqual(rows(after), ['M. c'])
})

test('unstaging gives back the unstaged side; a new file goes back to untracked', () => {
  const after = expectMark(status([file('a', 'M', null), file('b', 'A', null), file('c', 'A', 'M'), file('k', null, 'U', { conflicted: true })]), { kind: 'unstage', files: [] })
  assert.deepEqual(rows(after), ['.M a', '.? b', '.? c', '.U! k'])
})

test('git splits an unstaged rename into the new file and the old one deleted', () => {
  const after = expectMark(status([file('new', 'R', null, { origPath: 'old' })]), { kind: 'unstage', files: ['new'] })
  assert.deepEqual(rows(after), ['.? new', '.D old'])
})

test('Unity VCS: unstaging gives back what the file was before it was staged', () => {
  const from: StagedFrom = new Map()
  const before = status([file('Tex.png', null, '?'), file('Mat.mat', null, 'A'), file('Old.cs', 'A', null)], 'plastic')
  const staged = expectMark(before, { kind: 'stage', files: [] }, from)
  assert.deepEqual(rows(staged), ['A. Tex.png', 'A. Mat.mat', 'A. Old.cs'])
  const back = expectMark(staged, { kind: 'unstage', files: [] }, from)
  assert.deepEqual(rows(back), ['.? Tex.png', '.A Mat.mat', '.A Old.cs'])
  // A read that began before git unstaged them gets the same answer.
  assert.deepEqual(rows(expectMark(staged, { kind: 'unstage', files: [] }, from)), rows(back))
})

test('discarding one file: git keeps what is staged, the others drop the change whole', () => {
  const files = [file('a', null, 'M'), file('b', 'M', 'M'), file('c', null, '?'), file('d', 'M', null)]
  const git = expectMark(status(files), { kind: 'discard', files: ['a', 'b', 'c', 'd'] })
  assert.deepEqual(rows(git), ['M. b'])
  const lore = expectMark(status(files, 'lore'), { kind: 'discard', files: ['b'] })
  assert.deepEqual(rows(lore), ['.M a', '.? c', 'M. d'])
})

test('discard all takes only the unstaged side and never a conflict', () => {
  const after = expectMark(status([file('a', null, 'M'), file('b', 'M', 'M'), file('c', null, '?'), file('d', 'M', null), file('k', null, 'U', { conflicted: true })]), { kind: 'discard', files: [] })
  assert.deepEqual(rows(after), ['M. b', 'M. d', '.U! k'])
})

test('marks apply in the order they were made', () => {
  const s = status([file('a', null, 'M')])
  assert.deepEqual(rows(expectMarks(s, [{ kind: 'stage', files: ['a'] }, { kind: 'unstage', files: ['a'] }])), ['.M a'])
  assert.deepEqual(rows(expectMarks(s, [{ kind: 'unstage', files: ['a'] }, { kind: 'stage', files: ['a'] }])), ['M. a'])
})

test('a folder that is no repository is left alone', () => {
  const s = { ...status([]), isRepo: false }
  assert.equal(expectMark(s, { kind: 'stage', files: [] }), s)
})
