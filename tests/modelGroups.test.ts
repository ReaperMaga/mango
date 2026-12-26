/** The model picker's lists: grouped, with names to read, and searched. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findModels, manyModels, markWords, modelGroups } from '../app/utils/modelGroups.ts'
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
})

test('raw ids read as names', () => {
  assert.equal(readableModel('opencode-go/claude-haiku-5-5'), 'Claude Haiku 5.5')
  assert.equal(readableModel('opencode-go/deepseek-v4.1-flash-fast'), 'DeepSeek V4.1 Flash Fast')
  assert.equal(readableModel('opencode-go/qwen3.8-max'), 'Qwen3.8 Max')
  assert.equal(readableModel('big-pickle'), 'Big Pickle')
  assert.equal(readableModel('odd/'), 'odd/')
})

test('a search takes every word, over name, id, hint, provider and agent', () => {
  const groups = modelGroups('opencode', [m('opencode-go/kimi-k3.1-pro'), m('opencode-go/glm-5.4'), m('opencode/kimi-free')])
  const names = (q: string) => findModels('OpenCode', groups, q).map(x => x.model.id)
  assert.deepEqual(names('pro kimi'), ['opencode-go/kimi-k3.1-pro'])
  assert.deepEqual(names('ZEN'), ['opencode/kimi-free'])
  assert.equal(names('opencode').length, 3)
  assert.deepEqual(names('nothing'), [])
  assert.deepEqual(names('  '), [])
})

test('models named so come before those that only mention it', () => {
  const groups = modelGroups('codex', [m('a', 'A', 'As fast as mini'), m('mini', 'Mini')])
  assert.deepEqual(findModels('Codex', groups, 'mini').map(x => x.name), ['Mini', 'A'])
})

test('matches are marked, whatever is typed', () => {
  assert.deepEqual(markWords('Kimi K3', 'k3 KI'), [{ s: 'Ki', hit: true }, { s: 'mi ', hit: false }, { s: 'K3', hit: true }])
  assert.deepEqual(markWords('a+b', '+'), [{ s: 'a', hit: false }, { s: '+', hit: true }, { s: 'b', hit: false }])
  assert.deepEqual(markWords('GLM', ''), [{ s: 'GLM', hit: false }])
})

test('a long list is searched rather than read', () => {
  assert.equal(manyModels(5), false)
  assert.equal(manyModels(40), true)
})
