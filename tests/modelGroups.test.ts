/** The model picker's lists: grouped, with names to read, and searched. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { manyModels, modelGroups, modelMatches } from '../app/utils/modelGroups.ts'
import { readableModel } from '../app/utils/modelNames.ts'

const m = (id: string, label = id, hint?: string) => ({ id, label, ...(hint ? { hint } : {}) })
const shape = (groups: ReturnType<typeof modelGroups>) => groups.map(g => [g.head, g.models.map(x => x.name)])

test('OpenCode\'s models stand under their provider, OpenCode Go first', () => {
  const groups = modelGroups('opencode', [m('openrouter/z-ai/glm-5.4'), m('default', 'Default'), m('opencode-go/kimi-k3'), m('openrouter/x'), m('opencode-go/hy4'), m('opencode/big-pickle')])
  assert.deepEqual(shape(groups), [
    [undefined, ['Default']],
    ['OpenCode Go', ['Kimi K3', 'HY4']],
    ['openrouter', ['GLM 5.4', 'X']],
    ['OpenCode Zen', ['Big Pickle']],
  ])
  assert.equal(groups[2]!.models[0]!.vendor, 'z-ai')
})

test('a free model says so apart from its name', () => {
  const [group] = modelGroups('opencode', [m('opencode/hy4-flash-free'), m('openrouter/a/b:free'), m('opencode/freeform')])
  assert.deepEqual([group!.models[0]!.name, group!.models[0]!.free], ['HY4 Flash', true])
  assert.equal(modelGroups('opencode', [m('openrouter/a/b:free')])[0]!.models[0]!.name, 'B')
  assert.equal(group!.models[1]!.free, undefined)
  // OpenCode's own names say it as well: once is enough.
  const named = [m('opencode/hy4-flash-free', 'Hy4.1 flash Free'), m('opencode/x-free', 'X (free)'), m('opencode/free', 'Carefree'), m('opencode-go/free', 'Free')]
  assert.deepEqual(modelGroups('opencode', named).flatMap(g => g.models.map(x => [x.name, x.free])), [['Free', undefined], ['Hy4.1 flash', true], ['X', true], ['Carefree', undefined]])
})

test('the model the agent runs by itself stands before every provider\'s, the others keep their order', () => {
  const list = ['opencode-go/a', 'opencode-go/b', 'opencode/c', 'opencode/d', 'opencode/e'].map(id => m(id))
  const groups = modelGroups('opencode', list, 'opencode/e')
  assert.deepEqual(shape(groups), [[undefined, ['E']], ['OpenCode Go', ['A', 'B']], ['OpenCode Zen', ['C', 'D']]])
  assert.equal(groups[0]!.models[0]!.provider, 'OpenCode Zen', 'its row says whose it is')
  // Without providers there is nothing to look through: the list stays in order.
  assert.deepEqual(shape(modelGroups('codex', [m('gpt-7'), m('gpt-6')], 'gpt-6')), [[undefined, ['gpt-7', 'gpt-6']]])
})

test('the menu\'s search takes every word, over name, id, provider and maker', () => {
  const all = modelGroups('opencode', [m('opencode-go/kimi-k3.1-pro', 'Kimi K3.1 Pro'), m('openrouter/z-ai/glm-5.4', 'GLM-5.4'), m('opencode/kimi-free')]).flatMap(g => g.models)
  const found = (q: string) => all.filter(x => modelMatches(x, q)).map(x => x.model.id)
  assert.deepEqual(found('pro KIMI'), ['opencode-go/kimi-k3.1-pro'])
  assert.deepEqual(found('zen'), ['opencode/kimi-free'])
  assert.deepEqual(found('z-ai'), ['openrouter/z-ai/glm-5.4'])
  assert.equal(found(' ').length, 3)
  assert.deepEqual(found('kimi nothing'), [])
})

test('a name of its own is kept, and other agents\' ids are not taken apart', () => {
  assert.equal(modelGroups('opencode', [m('anthropic/claude-x', 'Claude X')])[0]!.models[0]!.name, 'Claude X')
  const custom = [m('vendor/a'), m('vendor/b')]
  assert.deepEqual(modelGroups('custom', custom), [{ models: custom.map(model => ({ model, name: model.label })) }])
})

test('Claude Code\'s pinned versions stand apart', () => {
  assert.deepEqual(shape(modelGroups('claude', [m('default', 'Default'), m('opus', 'Opus'), m('claude-opus-4-1', 'Opus 4.1')])), [
    [undefined, ['Default', 'Opus']], [undefined, ['Opus 4.1']],
  ])
  assert.deepEqual(modelGroups('claude', [m('opus'), m('claude-opus-4-1')]).map(g => g.older), [undefined, true])
})

test('raw ids read as names', () => {
  assert.equal(readableModel('opencode-go/claude-haiku-5-5'), 'Claude Haiku 5.5')
  assert.equal(readableModel('opencode-go/deepseek-v4.1-flash-fast'), 'DeepSeek V4.1 Flash Fast')
  assert.equal(readableModel('opencode-go/qwen3.8-max'), 'Qwen3.8 Max')
  assert.equal(readableModel('big-pickle'), 'Big Pickle')
  assert.equal(readableModel('odd/'), 'odd/')
})

test('a long list is searched rather than read', () => {
  assert.equal(manyModels(5), false)
  assert.equal(manyModels(40), true)
})
