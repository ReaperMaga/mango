/**
 * The words about plan limits the desktop and the phone share, from any `t`.
 *
 *   node --test tests/usageWords.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { usageWords } from '../app/utils/usageWords.ts'

test('says times and limits through the messages it is given', () => {
  const asked: unknown[][] = []
  const { shortIn, limitLabel } = usageWords(((key: string, params?: object) => { asked.push([key, params]); return key }) as never)
  assert.equal(shortIn(90 * 60_000), 'common.time.hm')
  assert.equal(limitLabel({ id: 'weekly:opus', label: 'Weekly · Opus' }), 'shell.usage.weeklyModel')
  assert.deepEqual(asked, [['common.time.hm', { h: 1, m: 30 }], ['shell.usage.weeklyModel', { model: 'Opus' }]])
  // A limit Mango does not know keeps the name its CLI gave it.
  assert.equal(limitLabel({ id: 'something-new', label: 'Something new' }), 'Something new')
})

test('brings no Vue, Pinia or Tauri with it, so the phone can import it', () => {
  const source = readFileSync(new URL('../app/utils/usageWords.ts', import.meta.url), 'utf8')
  for (const [, from] of source.matchAll(/^import (?!type)[^\n]* from '([^']+)'/gm)) assert.fail(`imports ${from}`)
})
