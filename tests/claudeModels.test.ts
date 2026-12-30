/** Claude Code's model list, from what the CLI answered (2.x, shortened), and against a fake CLI. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { claudeAdapter, claudeModels } from '../app/agents/claude.ts'
import type { SpawnFn } from '../app/agents/types.ts'

const LEVELS = ['low', 'medium', 'high']
const entry = (value: string, resolvedModel: string, displayName: string, description = 'Does things', extra = {}) =>
  ({ value, resolvedModel, displayName, description, supportsEffort: true, supportedEffortLevels: LEVELS, ...extra })
const LIST = [
  entry('default', 'claude-opus-5-6', 'Default (recommended)', 'Opus 5.6 · For complex work'),
  entry('opus', 'claude-opus-5-6', 'Opus 5.6', 'For complex work'),
  entry('claude-haiku-4-5-20251001', 'claude-haiku-4-5-20251001', 'Haiku 4.5', 'Fastest', { supportsEffort: undefined, supportedEffortLevels: undefined }),
  entry('sonnet', 'claude-sonnet-5-6', 'Sonnet 5.6', 'Efficient'),
  entry('claude-opus-4-8', 'claude-opus-4-8', 'Opus 4.8'),
  entry('claude-opus-5-6', 'claude-opus-5-6', 'Opus 5.6'),
  entry('claude-sonnet-5', 'claude-sonnet-5', 'Sonnet 5'),
]
const applied = (model: string, effort = 'medium') => ({ applied: { model, effort } })

test('the aliases first, then the pinned versions, newest first', () => {
  assert.deepEqual(claudeModels(LIST, null).map(m => m.id),
    ['default', 'opus', 'sonnet', 'claude-opus-5-6', 'claude-sonnet-5', 'claude-opus-4-8', 'claude-haiku-4-5-20251001'])
})

test('"Default" is the model the folder runs, by its alias', () => {
  const [own] = claudeModels(LIST, applied('claude-opus-5-6'))
  assert.deepEqual([own!.runs, own!.hint, own!.defaultEffort], ['opus', 'Claude Code\'s choice: Opus 5.6 · For complex work', 'medium'])
  // A project's settings name another one: the CLI's own "Default" entry does not know.
  const [project, opus, sonnet] = claudeModels(LIST, applied('claude-sonnet-5-6', 'high'))
  assert.deepEqual([project!.runs, project!.hint, project!.defaultEffort], ['sonnet', 'Claude Code\'s choice: Sonnet 5.6 · Efficient', 'high'])
  assert.deepEqual([opus!.defaultEffort, sonnet!.defaultEffort], [undefined, 'high'])
  assert.equal(claudeModels(LIST, applied('claude-opus-4-8'))[0]!.runs, 'claude-opus-4-8')
})

test('what runs is never guessed', () => {
  assert.equal('runs' in claudeModels(LIST, null)[0]!, false)
  const [own] = claudeModels(LIST, applied('claude-opus-4-1-20250805'))
  assert.equal('runs' in own!, false)
  assert.equal(own!.hint, 'Claude Code\'s choice: Opus 4.1')
})

/** A CLI that answers control requests with `answer` (undefined: not at all). */
function cli(answer: (request: any, model: string) => object | null | undefined) {
  const asked: string[] = []
  let model = 'claude-opus-5-6'
  let killed = false
  const spawn: SpawnFn = async (_args, handlers) => ({
    async write(line) {
      const { request_id, request } = JSON.parse(line)
      asked.push(request.subtype === 'set_model' ? `set ${request.model}` : request.subtype)
      if (request.subtype === 'set_model') model = LIST.find(m => m.value === request.model)!.resolvedModel
      const response = answer(request, model)
      if (response !== undefined) setTimeout(() => handlers.onLine(JSON.stringify({ type: 'control_response', response: response ? { subtype: 'success', request_id, response } : { subtype: 'error', request_id, error: 'Unsupported' } })), 0)
    },
    async closeStdin() {},
    async kill() { killed = true },
  })
  return { spawn, asked, killed: () => killed }
}
const efforts = (models: Awaited<ReturnType<NonNullable<typeof claudeAdapter.listModels>>>) => Object.fromEntries(models.map(m => [m.id, m.defaultEffort]))

test('each alias is asked for its default effort, never a pinned version', async () => {
  const c = cli((r, model) => r.subtype === 'initialize' ? { models: LIST } : r.subtype === 'set_model' ? { model } : applied(model, model.includes('sonnet') ? 'low' : 'medium'))
  const models = await claudeAdapter.listModels!(c.spawn, '/p')
  assert.deepEqual(c.asked, ['initialize', 'get_settings', 'set sonnet', 'get_settings'])
  assert.deepEqual([models[0]!.runs, efforts(models).opus, efforts(models).sonnet, efforts(models)['claude-sonnet-5']], ['opus', 'medium', 'low', undefined])
  assert.ok(c.killed())
})

test('settings that still tell of another model say nothing about this one', async () => {
  const c = cli(r => r.subtype === 'initialize' ? { models: LIST } : r.subtype === 'set_model' ? {} : applied('claude-opus-5-6', 'high'))
  assert.equal(efforts(await claudeAdapter.listModels!(c.spawn, '/p')).sonnet, undefined)
})

test('an older CLI gives the list as it is, without delay', async () => {
  const old = cli(r => r.subtype === 'initialize' ? { models: LIST } : null)
  assert.equal((await claudeAdapter.listModels!(old.spawn, '/p')).length, LIST.length)
  assert.deepEqual(old.asked, ['initialize', 'get_settings'], 'one that does not say what it runs is not asked for more')
  const refuses = cli((r, model) => r.subtype === 'initialize' ? { models: LIST } : r.subtype === 'set_model' ? null : applied(model))
  assert.equal(efforts(await claudeAdapter.listModels!(refuses.spawn, '/p')).opus, 'medium')
})

test('a CLI that stays silent about a switch does not hold up the list', async () => {
  const c = cli((r, model) => r.subtype === 'initialize' ? { models: LIST } : r.subtype === 'set_model' ? undefined : applied(model))
  const start = Date.now()
  assert.equal((await claudeAdapter.listModels!(c.spawn, '/p')).length, LIST.length)
  assert.ok(Date.now() - start < 2500)
})
