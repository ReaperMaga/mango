import test from 'node:test'
import assert from 'node:assert/strict'
import { listedModels, manyModels } from '../app/utils/modelGroups.ts'
import type { AgentModel } from '../app/types/chat.ts'

const m = (id: string, label = id): AgentModel => ({ id, label })

test('OpenCode models stand under their provider, without its name on each row', () => {
  const rows = listedModels('opencode', [m('default', 'Default'), m('opencode-go/glm-5.4'), m('opencode-go/kimi-k3'), m('opencode/big-pickle')])
  assert.deepEqual(rows.map(r => [r.head, r.name]), [
    [undefined, 'Default'], ['OpenCode Go', 'glm-5.4'], [undefined, 'kimi-k3'], ['OpenCode Zen', 'big-pickle'],
  ])
  assert.equal(rows[2]!.provider, 'OpenCode Go')
})

test('OpenCode Go comes first and a provider has one heading, however the CLI orders them', () => {
  const rows = listedModels('opencode', [m('openrouter/z-ai/glm-5.4'), m('default', 'Default'), m('opencode-go/a'), m('openrouter/x'), m('opencode-go/b')])
  assert.deepEqual(rows.map(r => r.model.id), ['default', 'opencode-go/a', 'opencode-go/b', 'openrouter/z-ai/glm-5.4', 'openrouter/x'])
  assert.deepEqual(rows.map(r => r.head).filter(Boolean), ['OpenCode Go', 'openrouter'])
  // Only the provider is taken off: what is left still tells two vendors apart.
  assert.equal(rows[3]!.name, 'z-ai/glm-5.4')
})

test('a model with a name of its own keeps it', () => {
  assert.equal(listedModels('opencode', [m('anthropic/claude-x', 'Claude X')])[0]!.name, 'Claude X')
})

test('other agents\' lists stay as they are, a slash in an id included', () => {
  const models = [m('default', 'Default'), m('vendor/model')]
  assert.deepEqual(listedModels('custom', models), models.map(model => ({ model, name: model.label })))
})

test('a search is offered for long lists only', () => {
  assert.equal(manyModels(5), false)
  assert.equal(manyModels(40), true)
})
