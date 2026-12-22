import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findFiles } from '../app/utils/fileFind.ts'

const paths = ['app/stores/git.ts', 'app/components/git/GitPanel.vue', 'app/utils/gitLog.ts', 'src-tauri/src/git.rs', 'README.md']

test('names that start with the text come first, then the shorter path', () => {
  assert.deepEqual(findFiles(paths, 'git'), ['app/stores/git.ts', 'app/utils/gitLog.ts', 'src-tauri/src/git.rs', 'app/components/git/GitPanel.vue'])
  assert.deepEqual(findFiles(paths, 'git.rs'), ['src-tauri/src/git.rs'])
})

test('every word must be somewhere in the path, with either slash', () => {
  assert.deepEqual(findFiles(paths, 'panel components'), ['app/components/git/GitPanel.vue'])
  assert.deepEqual(findFiles(paths, 'stores\\git'), ['app/stores/git.ts'])
  assert.deepEqual(findFiles(paths, 'nothing here'), [])
  assert.deepEqual(findFiles(paths, '  '), [])
})

test('it stops at the limit', () => {
  assert.equal(findFiles(Array.from({ length: 500 }, (_, i) => `a${i}.ts`), 'a', 200).length, 200)
})
