/**
 * Anthropic-compatible providers: which agents a project offers, the custom provider's models, a balance as
 * text, and Claude Code's errors when it runs against a provider. Plain Node, no dependencies:
 *
 *   node --test tests/providers.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AGENTS, PROVIDER_IDS, cliOf, isProvider, setCustomProvider } from '../app/types/chat.ts'
import { balanceText, localOnly, runsRemotely, customDraft, customFromDraft, money, offeredAgents, parseModels, providerReady, providerUsage, siteOf } from '../app/utils/providers.ts'
import { friendlyError } from '../app/agents/claude.ts'

test('providers are agents of their own that run Claude Code', () => {
  for (const id of PROVIDER_IDS) {
    assert.ok(isProvider(id), id)
    assert.equal(cliOf(id), 'claude', id)
    assert.ok(AGENTS[id].models.length > 0, id)
  }
  assert.ok(!isProvider('claude'))
  assert.ok(!isProvider('codex'))
  assert.equal(cliOf('claude'), 'claude')
  assert.equal(cliOf('codex'), 'codex')
})

test('a fixed provider lists its own models, the default first, and no Claude alias or effort', () => {
  for (const id of ['deepseek', 'zai', 'kimi', 'minimax'] as const) {
    const models = AGENTS[id].models
    assert.ok(!models.some(m => m.id === 'default' || m.efforts?.length), id)
  }
  assert.equal(AGENTS.deepseek.models[0]!.id, 'deepseek-flash[1m]')
})

test('the custom provider takes the models the user set up, and goes back to its placeholder', () => {
  setCustomProvider({ name: '  Local vLLM ', models: [' qwen3-coder ', '', 'glm-local'] })
  assert.equal(AGENTS.custom.name, 'Local vLLM')
  assert.deepEqual(AGENTS.custom.models.map(m => m.id), ['qwen3-coder', 'glm-local'])
  setCustomProvider(null)
  assert.equal(AGENTS.custom.name, 'Custom provider')
  assert.equal(AGENTS.custom.models.length, 1)
  assert.equal(AGENTS.custom.models[0]!.id, 'default')
})

test('a provider is ready with its key, and a custom one with its endpoint and a model too', () => {
  assert.ok(providerReady({ id: 'deepseek', keySet: true, custom: null }))
  assert.ok(!providerReady({ id: 'deepseek', keySet: false, custom: null }))
  assert.ok(!providerReady(null))
  const custom = { name: '', baseUrl: 'https://x.example/anthropic', models: ['m'], fastModel: '', apiKeyHeader: false }
  assert.ok(providerReady({ id: 'custom', keySet: true, custom }))
  assert.ok(!providerReady({ id: 'custom', keySet: true, custom: null }))
  assert.ok(!providerReady({ id: 'custom', keySet: false, custom }))
  assert.ok(!providerReady({ id: 'custom', keySet: true, custom: { ...custom, models: [] } }))
})

test('a project offers the CLIs, and the ready providers only on this computer', () => {
  assert.deepEqual(offeredAgents(['kimi', 'deepseek'], false), ['claude', 'codex', 'opencode', 'deepseek', 'kimi'])
  // Remote environments do not run providers (their key stays here), but they run OpenCode.
  assert.deepEqual(offeredAgents(['deepseek'], true), ['claude', 'codex', 'opencode'])
  assert.ok(!localOnly('opencode') && localOnly('deepseek'))
  // The chat's own agent stays listed, so the picker shows what it runs.
  assert.deepEqual(offeredAgents([], true, 'deepseek'), ['claude', 'codex', 'opencode', 'deepseek'])
  assert.deepEqual(offeredAgents(['deepseek'], false, 'deepseek'), ['claude', 'codex', 'opencode', 'deepseek'])
})

test('a provider runs in a remote project only when the user allows it there', () => {
  // The CLIs always; a provider only when allowed ("Use in remote environments").
  assert.ok(runsRemotely('codex', []) && runsRemotely('opencode', []))
  assert.ok(!runsRemotely('deepseek', []) && !runsRemotely('kimi', ['deepseek']))
  assert.ok(runsRemotely('deepseek', ['deepseek', 'zai']))
  // Offered there: ready and allowed. Allowed without a key is still not ready; here, the choice does not matter.
  assert.deepEqual(offeredAgents(['deepseek', 'kimi'], true, null, ['deepseek']), ['claude', 'codex', 'opencode', 'deepseek'])
  assert.deepEqual(offeredAgents([], true, null, ['deepseek']), ['claude', 'codex', 'opencode'])
  assert.deepEqual(offeredAgents(['deepseek', 'kimi'], false, null, []), ['claude', 'codex', 'opencode', 'deepseek', 'kimi'])
})

test('models as typed: lines or commas, trimmed, each once', () => {
  assert.deepEqual(parseModels('a, b\n\n c ,a\n'), ['a', 'b', 'c'])
  assert.deepEqual(parseModels('   '), [])
  const draft = customDraft({ name: 'X', baseUrl: 'https://x', models: ['m1', 'm2'], fastModel: 'm2', apiKeyHeader: true })
  assert.equal(draft.models, 'm1\nm2')
  assert.deepEqual(customFromDraft({ ...draft, baseUrl: ' https://y ', models: 'm3, m4' }), { name: 'X', baseUrl: 'https://y', models: ['m3', 'm4'], fastModel: 'm2', apiKeyHeader: true })
  assert.equal(customDraft(null).baseUrl, '')
})

test('a balance as one line, with the currency sign', () => {
  assert.equal(money('110.00', 'CNY'), '¥110.00')
  assert.equal(money('5', 'USD'), '$5')
  assert.equal(money('7.5', 'GBP'), '7.5 GBP')
  assert.equal(balanceText({ available: true, balances: [{ currency: 'CNY', total: '110.00', granted: '10.00', toppedUp: '100.00' }] }), '¥110.00 left')
  assert.equal(balanceText({ available: true, balances: [] }), null)
  assert.equal(balanceText(null), null)
  assert.equal(siteOf('https://www.kimi.com/membership'), 'kimi.com')
  assert.equal(siteOf('not a link'), '')
})

test('what the usage views show for a provider', () => {
  const ok = providerUsage({ billing: 'tokens', manageUrl: 'https://platform.deepseek.com/top_up' }, { available: true, balances: [{ currency: 'CNY', total: '110.00', granted: '0', toppedUp: '110.00' }] })
  assert.deepEqual(ok, { plan: 'Pay as you go', windows: [], balance: { text: '¥110.00 left', low: false } })
  const low = providerUsage({ billing: 'tokens', manageUrl: '' }, { available: false, balances: [{ currency: 'USD', total: '0.00', granted: '0', toppedUp: '0' }] })
  assert.equal(low.balance?.low, true)
  assert.ok(low.note)
  assert.equal(providerUsage({ billing: 'tokens', manageUrl: '' }, null).note, 'Billed per token.')
  const plan = providerUsage({ billing: 'plan', manageUrl: 'https://z.ai/subscribe' }, null)
  assert.equal(plan.plan, 'Coding plan')
  assert.deepEqual(plan.windows, [])
  assert.match(plan.note ?? '', /z\.ai/)
})

test('against a provider, errors name it and its key, never Claude\'s sign-in', () => {
  assert.equal(friendlyError('Invalid API key · Fix external API key', 'DeepSeek'), 'DeepSeek did not accept the key. Check it in Settings > Agents.')
  assert.equal(friendlyError('API Error: 401 {"error":"Authentication Fails"}', 'DeepSeek'), 'DeepSeek did not accept the key. Check it in Settings > Agents.')
  assert.match(friendlyError('API Error: 402 Insufficient Balance', 'DeepSeek'), /^DeepSeek says the balance is used up/)
  assert.match(friendlyError('API Error: 429 rate limit', 'Kimi Code'), /^Kimi Code hit a usage limit/)
  assert.equal(friendlyError('Invalid API key'), 'Claude Code is not signed in. Open Settings > Agents and sign in.')
})
