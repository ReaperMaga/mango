/**
 * The effort levels as the buttons and menus show them.
 *
 *   node --test tests/effort.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effortRows, effortText, effortWord, type EffortChoice } from '../app/utils/effort.ts'

const choice = (patch: Partial<EffortChoice> = {}): EffortChoice => ({ agentName: 'Claude Code', levels: ['low', 'medium', 'high'], preset: 'medium', effort: null, ...patch })
const checked = (c: EffortChoice) => effortRows(c, () => {}).filter(r => r.checked).map(r => r.label)

test('the level the CLI uses by itself is marked, and a level picked is that level', () => {
  const set: Array<string | null> = []
  const rows = effortRows(choice(), e => set.push(e))
  assert.deepEqual(rows.map(r => [r.label, r.aside]), [['Low', undefined], ['Medium', 'Default'], ['High', undefined]])
  assert.deepEqual(checked(choice()), ['Medium'])
  assert.deepEqual(checked(choice({ effort: 'high' })), ['High'])
  rows.forEach(r => r.onSelect!())
  assert.deepEqual(set, ['low', 'medium', 'high'])
})

test('where leaving it to the CLI is a choice it has a row, which says what that is now', () => {
  const set: Array<string | null> = []
  const own = choice({ ownDefault: true })
  const rows = effortRows(own, e => set.push(e))
  assert.deepEqual(rows.map(r => [r.label, r.aside]), [['Default', undefined], ['Low', undefined], ['Medium', undefined], ['High', undefined]])
  assert.equal(rows[0]!.hint, 'Now Medium')
  rows.forEach(r => r.onSelect!())
  assert.deepEqual(set, [null, 'low', 'medium', 'high'])
  assert.deepEqual([checked(own), checked({ ...own, effort: 'medium' })], [['Default'], ['Medium']])
  assert.deepEqual([effortText(own), effortText({ ...own, effort: 'medium' }), effortText({ ...own, preset: null })], ['Default (Medium effort)', 'Medium effort', 'Default effort'])
  assert.equal(effortText({ ...own, preset: 'none' }), 'Default (No effort)')
})

test('a CLI that does not say its level has a row for it', () => {
  const unknown = choice({ preset: null })
  const rows = effortRows(unknown, () => {})
  assert.deepEqual(rows.map(r => r.label), ['Default', 'Low', 'Medium', 'High'])
  assert.equal(rows[0]!.hint, 'Whatever Claude Code is set to')
  assert.ok(rows.every(r => !r.aside))
  assert.deepEqual(checked(unknown), ['Default'])
  assert.deepEqual(checked({ ...unknown, effort: 'low' }), ['Low'])
  assert.equal(effortText(unknown), 'Default effort')
})

test('the button names the level that runs, chosen or not', () => {
  assert.equal(effortText(choice()), 'Medium effort')
  assert.equal(effortText(choice({ effort: 'xhigh' })), 'Extra high effort')
  assert.equal(effortText(choice({ effort: 'none' })), 'No effort')
  assert.equal(effortText(choice({ effort: 'none' }), true), 'No effort')
  assert.equal(effortText(choice({ effort: 'high' }), true), 'High')
  assert.equal(effortWord(choice({ effort: 'none' })), 'None')
})

test('a level without words of its own shows as its CLI calls it', () => {
  const c = choice({ levels: ['none', 'thinking'], preset: null, effort: 'thinking' })
  assert.equal(effortText(c), 'Thinking effort')
  assert.equal(effortRows(c, () => {}).at(-1)!.hint, undefined)
})

test('a model without levels has nothing to choose', () => {
  assert.deepEqual(effortRows(choice({ levels: [], preset: null }), () => {}), [])
})
