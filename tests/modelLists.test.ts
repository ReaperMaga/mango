import test from 'node:test'
import assert from 'node:assert/strict'
import { withKnownModels } from '../app/utils/modelLists.ts'
import type { AgentModel } from '../app/types/chat.ts'

const m = (id: string): AgentModel => ({ id, label: id })

test('known models missing from the CLI list go after Default', () => {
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
