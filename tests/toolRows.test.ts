/**
 * How a step row reads: the command without the `cd` into the chat's own folder, and an edit's line counts
 * (app/utils/toolRows.ts). Plain Node:
 *
 *   node --test tests/toolRows.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lineCounts, stripCd } from '../app/utils/toolRows.ts'

const here = '/home/you/work/mango'

test('a leading cd into the chat\'s folder goes', () => {
  assert.equal(stripCd(`cd ${here} && git status`, [here]), 'git status')
  assert.equal(stripCd(`cd ${here}/ && git status`, [here]), 'git status')
  assert.equal(stripCd(`cd "${here}" && pnpm test`, [here]), 'pnpm test')
  assert.equal(stripCd(`cd '${here}'; pnpm test`, [`${here}/`]), 'pnpm test')
  assert.equal(stripCd(`  cd ${here} &&   sleep 15; gh pr checks 178 --watch`, [here]), 'sleep 15; gh pr checks 178 --watch')
  assert.equal(stripCd('cd C:\\work\\mango && dir', ['C:\\work\\mango\\']), 'dir')
})

test('any other cd stays: it is part of what the command does', () => {
  assert.equal(stripCd(`cd ${here}/src-tauri && cargo test`, [here]), `cd ${here}/src-tauri && cargo test`)
  assert.equal(stripCd('cd /tmp && ls', [here]), 'cd /tmp && ls')
  assert.equal(stripCd(`cd ${here}`, [here]), `cd ${here}`)
  assert.equal(stripCd(`cd ${here} && `, [here]), `cd ${here} && `)
  assert.equal(stripCd(`echo cd ${here} && ls`, [here]), `echo cd ${here} && ls`)
  assert.equal(stripCd(`cd ${here} && ls`, [null, undefined]), `cd ${here} && ls`)
})

test('an edit\'s line counts', () => {
  assert.deepEqual(lineCounts('+9 −1'), { add: 9, del: 1 })
  assert.deepEqual(lineCounts('+142'), { add: 142, del: null })
  assert.deepEqual(lineCounts('+4 -0'), { add: 4, del: 0 })
  assert.equal(lineCounts('214 lines'), null)
  assert.equal(lineCounts('finished in 14.2s'), null)
  assert.equal(lineCounts(undefined), null)
})
