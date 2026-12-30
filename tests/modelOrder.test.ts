/** The order of model lists: the newest first, by release date or by the version in a name. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { byFamily, byRelease, byVersion, compareVersions, versionOf } from '../app/utils/modelOrder.ts'

const version = (id: string, label = id) => versionOf({ id, label })?.join('.') ?? null

test('a version is read from the id, else from the name', () => {
  assert.equal(version('gpt-6.1-sol'), '6.1')
  assert.equal(version('gpt-6-astra'), '6')
  assert.equal(version('claude-opus-4-8'), '4.8')
  assert.equal(version('claude-3-5-sonnet-20241022'), '3.5')
  assert.equal(version('opus', 'Opus 5.6'), '5.6')
  assert.equal(version('kimi-k3.1-pro'), '3.1')
})

test('a date, a size and a context window are no version', () => {
  assert.equal(version('claude-haiku-4-5-20251001'), '4.5')
  assert.equal(version('gpt-oss-120b'), null)
  assert.equal(version('flint-40b'), null)
  assert.equal(version('sonnet[1m]', 'Sonnet (1M context)'), null)
  assert.equal(version('gpt-reserve', 'GPT-Reserve'), null)
})

test('versions compare number by number', () => {
  assert.ok(compareVersions([5, 10], [5, 9]) > 0)
  assert.ok(compareVersions([5, 1], [5]) > 0)
  assert.equal(compareVersions([4, 5], [4, 5]), 0)
})

test('by version: the highest first, equal ones and those without keep their order', () => {
  const sorted = ['claude-opus-4-8', 'claude-x', 'claude-sonnet-5', 'claude-haiku-4-5-20251001', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-y']
    .map(id => ({ id, label: id })).sort(byVersion).map(m => m.id)
  assert.deepEqual(sorted, ['claude-sonnet-5-5', 'claude-sonnet-5', 'claude-opus-5', 'claude-opus-4-8', 'claude-haiku-4-5-20251001', 'claude-x', 'claude-y'])
})

test('by family: together, the highest version first, however the name is joined', () => {
  const names = ['Kimi K3', 'GLM-5.3-Flash', 'SubQ 5.9', 'GLM 5.3', 'Kimi K3.1 Pro', 'SubQ 5.10', 'GLM-5.4', 'Kimi K3.1']
  assert.deepEqual(names.sort(byFamily), ['GLM-5.4', 'GLM 5.3', 'GLM-5.3-Flash', 'Kimi K3.1', 'Kimi K3.1 Pro', 'Kimi K3', 'SubQ 5.10', 'SubQ 5.9'])
})

test('by release: the latest first, one day by family, without a date last', () => {
  const day = (d: string, hour = 0) => Date.parse(`${d}T00:00:00Z`) + hour * 3_600_000
  const list = [
    { label: 'Old 9', released: day('2025-10-17') },
    { label: 'B 2' },
    { label: 'SubQ Savant 1.4', released: day('2026-12-22', 9) },
    { label: 'B 3', released: 0 },
    { label: 'SubQ Savant 1.5', released: day('2026-12-22') },
    { label: 'Newest', released: day('2026-12-23') },
  ]
  assert.deepEqual(list.sort(byRelease).map(m => m.label), ['Newest', 'SubQ Savant 1.5', 'SubQ Savant 1.4', 'Old 9', 'B 3', 'B 2'])
})
