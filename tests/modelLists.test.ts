import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeModels, withKnownModels } from '../app/utils/modelLists.ts'
import type { AgentModel } from '../app/types/chat.ts'

const m = (id: string): AgentModel => ({ id, label: id })

test('known models newer than the CLI list go after Default', () => {
  const merged = withKnownModels(
    [m('default'), m('gpt-5.5'), m('codex-auto-review'), m('gpt-5.4')],
    [m('default'), m('gpt-6.3-astra'), m('gpt-6.2-sol'), m('gpt-5.5'), m('gpt-5.4')],
  )
  assert.deepEqual(merged.map(x => x.id), ['default', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-5.5', 'codex-auto-review', 'gpt-5.4'])
})

test('a CLI list that already has them is left as it is', () => {
  const live = [m('default'), m('gpt-6.3-astra'), m('gpt-5.5')]
  assert.deepEqual(withKnownModels(live, [m('default'), m('gpt-6.3-astra'), m('gpt-5.5')]), live)
})

test('without a CLI list, the known one is the list', () => {
  const known = [m('default'), m('gpt-6.3-astra')]
  assert.deepEqual(withKnownModels([], known), known)
})

test('without Default in the CLI list, the known models come first', () => {
  const merged = withKnownModels([m('gpt-5.5'), m('gpt-5.4')], [m('default'), m('gpt-6.3-astra'), m('gpt-5.5')])
  assert.deepEqual(merged.map(x => x.id), ['gpt-6.3-astra', 'gpt-5.5', 'gpt-5.4'])
})

test('an older known model goes where its version belongs, and the CLI\'s order stays', () => {
  const live = ['default', 'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-reserve', 'gpt-6-luna', 'gpt-5.6-luna', 'codex-auto-review']
  const known = ['default', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini']
  assert.deepEqual(withKnownModels(live.map(m), known.map(m)).map(x => x.id),
    ['default', 'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-reserve', 'gpt-6-luna', 'gpt-5.6-luna', 'gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini', 'codex-auto-review'])
})

test('known models without a version come first, in their order', () => {
  const live = [m('default'), { id: 'opus', label: 'Opus 4.8' }, { id: 'claude-opus-4-1', label: 'Opus 4.1' }]
  assert.deepEqual(withKnownModels(live, [m('default'), m('fable'), m('opus'), m('sonnet')]).map(x => x.id), ['default', 'fable', 'sonnet', 'opus', 'claude-opus-4-1'])
})

test('several places are one list, the newest first, each model as the first place has it', () => {
  const merged = mergeModels([
    [m('default'), { id: 'gpt-6.3', label: 'here' }, m('gpt-6.1')],
    [m('default'), m('gpt-6.4'), { id: 'gpt-6.3', label: 'there' }, m('gpt-6.2'), m('gpt-6.1'), m('gpt-6')],
  ])
  assert.deepEqual(merged.map(x => x.id), ['default', 'gpt-6.4', 'gpt-6.3', 'gpt-6.2', 'gpt-6.1', 'gpt-6'])
  assert.equal(merged[2]!.label, 'here')
  assert.deepEqual(mergeModels([]), [])
})
