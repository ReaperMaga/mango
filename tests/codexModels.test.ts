import test from 'node:test'
import assert from 'node:assert/strict'
import { codexModels } from '../app/agents/codex.ts'

/** One `model/list` entry, as Codex reports it. */
const entry = (model: string, extra: Record<string, unknown> = {}) => ({
  model,
  displayName: model.toUpperCase(),
  description: `${model} does things`,
  hidden: false,
  isDefault: false,
  supportedReasoningEfforts: [
    { reasoningEffort: 'low', description: 'Fast' },
    { reasoningEffort: 'high', description: 'Deep' },
  ],
  defaultReasoningEffort: 'low',
  ...extra,
})

test('codex models: hidden ones are offered too, default first', () => {
  const models = codexModels([
    entry('gpt-5.5', { isDefault: true, defaultReasoningEffort: 'medium' }),
    entry('gpt-6.3-astra', { hidden: true, displayName: 'GPT-6.3-Astra' }),
  ])

  assert.deepEqual(models.map(m => m.id), ['default', 'gpt-5.5', 'gpt-6.3-astra'])
  assert.equal(models[0]!.hint, "Codex's choice: GPT-5.5")
  assert.deepEqual(models[0]!.efforts, ['low', 'high'])
  assert.equal(models[0]!.defaultEffort, 'medium')

  const astra = models.find(m => m.id === 'gpt-6.3-astra')
  assert.equal(astra?.label, 'GPT-6.3-Astra')
  assert.equal(astra?.hint, 'gpt-6.3-astra does things')
  assert.deepEqual(astra?.efforts, ['low', 'high'])
})

test('codex models: an entry without a model id is left out', () => {
  const models = codexModels([entry('gpt-5.5'), { model: 42, displayName: 'Broken' }])
  assert.deepEqual(models.map(m => m.id), ['default', 'gpt-5.5'])
})

test('codex models: no models at all still gives a default', () => {
  const models = codexModels([])
  assert.deepEqual(models.map(m => m.id), ['default'])
  assert.equal(models[0]!.hint, 'Whatever Codex is configured to use')
  assert.deepEqual(models[0]!.efforts, [])
})
