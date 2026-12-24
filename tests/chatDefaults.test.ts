/**
 * What new chats start with: the project's choice, else its environment's, else Mango's default.
 *
 *   node --test tests/chatDefaults.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveChatDefaults } from '../app/utils/chatDefaults.ts'
import type { AgentId } from '../app/types/chat.ts'

const models: Record<string, { id: string; efforts?: string[] }[]> = {
  claude: [
    { id: 'default', efforts: ['low', 'medium', 'high', 'max'] },
    { id: 'opus', efforts: ['low', 'medium', 'high', 'max'] },
    { id: 'sonnet', efforts: ['low', 'medium', 'high'] },
  ],
  codex: [
    { id: 'default', efforts: ['low', 'medium', 'high'] },
    { id: 'gpt-5.5', efforts: ['low', 'medium', 'high'] },
  ],
  opencode: [
    { id: 'default' },
    { id: 'opencode-go/glm-5', efforts: ['low', 'high'] },
  ],
}
const list = (agent: AgentId) => models[agent] ?? []

test('with nothing set, a chat starts like the local default did', () => {
  assert.deepEqual(resolveChatDefaults({ defaultAgent: 'claude', models: list }), { agent: 'claude', model: 'default', effort: null })
})

test("an environment's choice wins over the local default, and the project's wins over both", () => {
  const environment = { agent: 'codex' as const, model: 'gpt-5.5', effort: 'high' }
  assert.deepEqual(
    resolveChatDefaults({ environment, defaultAgent: 'claude', models: list }),
    { agent: 'codex', model: 'gpt-5.5', effort: 'high' },
  )
  const project = { agent: 'opencode' as const, model: 'opencode-go/glm-5', effort: 'high' }
  assert.deepEqual(
    resolveChatDefaults({ project, environment, defaultAgent: 'claude', models: list }),
    { agent: 'opencode', model: 'opencode-go/glm-5', effort: 'high' },
  )
})

test('a layer that changes the agent does not carry the model below it', () => {
  const environment = { agent: 'codex' as const, model: 'gpt-5.5', effort: 'high' }
  const project = { agent: 'claude' as const }
  assert.deepEqual(
    resolveChatDefaults({ project, environment, defaultAgent: 'claude', models: list }),
    { agent: 'claude', model: 'default', effort: null },
  )
})

test('a model named alone is used only while the agent offers it', () => {
  assert.equal(resolveChatDefaults({ environment: { model: 'opus' }, defaultAgent: 'claude', models: list }).model, 'opus')
  assert.equal(resolveChatDefaults({ environment: { model: 'gpt-5.5' }, defaultAgent: 'claude', models: list }).model, 'default')
})

test('a model and effort chosen with their agent are trusted, even before the CLI lists them', () => {
  const environment = { agent: 'opencode' as const, model: 'opencode-go/glm-5', effort: 'high' }
  const before = resolveChatDefaults({ environment, defaultAgent: 'claude', models: () => [{ id: 'default' }] })
  assert.deepEqual(before, { agent: 'opencode', model: 'opencode-go/glm-5', effort: 'high' })
})

test('an effort the model does not take falls back to the CLI', () => {
  const environment = { agent: 'claude' as const, model: 'sonnet', effort: 'max' }
  assert.equal(resolveChatDefaults({ environment, defaultAgent: 'claude', models: list }).effort, null)
})

test('a picked agent keeps that place’s model for it, and `only` overrides a provider that cannot run there', () => {
  const environment = { agent: 'codex' as const, model: 'gpt-5.5' }
  assert.deepEqual(
    resolveChatDefaults({ environment, defaultAgent: 'claude', pick: 'codex', models: list }),
    { agent: 'codex', model: 'gpt-5.5', effort: null },
  )
  assert.deepEqual(
    resolveChatDefaults({ environment: { agent: 'deepseek' as const, model: 'deepseek-flash[1m]' }, defaultAgent: 'claude', only: 'claude', models: list }),
    { agent: 'claude', model: 'default', effort: null },
  )
})

test("Mango's own model and effort apply per agent, below the project's and the environment's", () => {
  const own = { claude: { model: 'opus', effort: 'high' }, codex: { effort: 'low' } }
  const base = { own, defaultAgent: 'claude' as const, models: list }
  assert.deepEqual(resolveChatDefaults(base), { agent: 'claude', model: 'opus', effort: 'high' })
  assert.deepEqual(resolveChatDefaults({ ...base, pick: 'codex' }), { agent: 'codex', model: 'default', effort: 'low' })
  assert.deepEqual(resolveChatDefaults({ ...base, project: { agent: 'claude' } }), { agent: 'claude', model: 'opus', effort: 'high' })
  assert.deepEqual(resolveChatDefaults({ ...base, project: { effort: 'low' } }), { agent: 'claude', model: 'opus', effort: 'low' })
  // Another model does not take the effort chosen for this one.
  assert.deepEqual(resolveChatDefaults({ ...base, project: { model: 'sonnet' } }), { agent: 'claude', model: 'sonnet', effort: null })
  // An environment that names the agent alone means the agent's own default there.
  assert.deepEqual(resolveChatDefaults({ ...base, remote: true, environment: { agent: 'claude' } }), { agent: 'claude', model: 'default', effort: null })
})

test("Mango's own model is used in an environment only when the CLI there offers it", () => {
  const own = { claude: { model: 'new-model', effort: 'high' } }
  const base = { own, defaultAgent: 'claude' as const, models: list }
  assert.deepEqual(resolveChatDefaults(base), { agent: 'claude', model: 'new-model', effort: 'high' })
  assert.deepEqual(resolveChatDefaults({ ...base, remote: true }), { agent: 'claude', model: 'default', effort: null })
})
