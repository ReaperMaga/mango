import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGENTS, type AgentId } from '~/types/chat'
import { useNetwork } from '@/state/network'
import { simulatedSpawn } from './simulated'
import { adapters } from './adapters'
import { cachedCatalog, catalogAcross, modelLabel, refreshAgentModels } from './models'

const cachedModels = (agent: AgentId, path: string) => cachedCatalog(agent, path).models
const spawnFor = vi.fn((agent: AgentId, path: string) => simulatedSpawn(agent, path, { pace: 0 }))
vi.mock('@/remote', () => ({ backend: { spawnFor: (agent: AgentId, path: string) => spawnFor(agent, path) } }))

afterEach(() => {
  vi.restoreAllMocks()
  spawnFor.mockClear()
  useNetwork.setState({ online: null })
})

describe('models in an environment', () => {
  it('uses the CLI’s versioned name for an alias while keeping the id sent to the agent', async () => {
    const path = 'env://host/dev/home/agent/shop'
    expect(cachedModels('claude', path)).toBe(AGENTS.claude.models)
    await refreshAgentModels('claude', path)
    const opus = cachedModels('claude', path).filter(m => m.id === 'opus')
    expect(opus).toHaveLength(1)
    expect(opus[0]?.label).toBe('Opus 5.5')
    expect(modelLabel('claude-opus-4-1-20250805')).toBe('Opus 4.1')
    expect(modelLabel('gpt-reserve')).toBe('GPT-reserve')
  })

  it('merges known models and keeps the effort levels from Codex, including for built-ins', async () => {
    const path = 'env://host/dev/home/agent/shop'
    await refreshAgentModels('codex', path)
    const models = cachedModels('codex', path)
    expect(models[0]?.id).toBe('default')
    expect(models.filter(m => m.id === 'gpt-6.3-astra')).toMatchObject([
      { defaultEffort: 'medium', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
    ])
    expect(models.find(m => m.id === 'gpt-reserve')?.efforts).toEqual(['low', 'medium'])
    expect(models.some(m => m.id === 'gpt-5.5')).toBe(true)
  })

  it('asks OpenCode in the working directory and shares a lookup only within the same instance and agent', async () => {
    const path = 'env://host/work/home/agent/tree'
    const other = 'env://host/work/home/agent/other'
    const list = vi.spyOn(adapters.opencode!, 'listModels')
    const first = refreshAgentModels('opencode', path)
    expect(refreshAgentModels('opencode', other)).toBe(first)
    await first
    expect(spawnFor).toHaveBeenCalledWith('opencode', path)
    expect(list).toHaveBeenCalledWith(expect.any(Function), '/home/agent/tree')
    expect(cachedModels('opencode', other).some(m => m.id === 'opencode/simulated')).toBe(true)
    await refreshAgentModels('opencode', other)
    expect(list).toHaveBeenCalledTimes(1)
    for (const p of ['env://host/staging/shop', 'env://other/work/shop']) {
      expect(cachedModels('opencode', p)).toBe(AGENTS.opencode.models)
    }
    expect(cachedModels('claude', path)).toBe(AGENTS.claude.models)
  })

  it('refreshes stale answers, keeps the last list on failure and retries even after a forced refresh', async () => {
    const path = 'env://host/retry/shop'
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    const list = vi.spyOn(adapters.claude!, 'listModels')
      .mockResolvedValueOnce([{ id: 'opus', label: 'Opus A' }])
      .mockRejectedValueOnce(new Error('Disconnected'))
      .mockResolvedValueOnce([{ id: 'opus', label: 'Opus B' }])
      .mockResolvedValueOnce([])
    const opus = () => cachedModels('claude', path).find(m => m.id === 'opus')?.label
    await refreshAgentModels('claude', path)
    await refreshAgentModels('claude', path, true)
    expect(opus()).toBe('Opus A')
    expect(cachedCatalog('claude', path).failed).toBe(true)
    await refreshAgentModels('claude', path)
    expect(opus()).toBe('Opus B')
    expect(cachedModels('claude', path)[0]?.id).toBe('default')
    expect(cachedCatalog('claude', path).failed).toBeFalsy()
    clock.mockReturnValue(now + 30 * 60 * 1000)
    await refreshAgentModels('claude', path)
    expect(list).toHaveBeenCalledTimes(4)
    expect(opus()).toBe('Opus B')
  })

  it('puts what several environments answered together for the model of new chats', async () => {
    const [a, b] = ['env://across/one/home/agent', 'env://across/two/home/agent']
    expect(catalogAcross('opencode', [a, b])).toEqual({ models: AGENTS.opencode.models, loading: false, failed: false })
    const list = vi.spyOn(adapters.opencode!, 'listModels').mockRejectedValueOnce(new Error('Not installed'))
    const first = refreshAgentModels('opencode', a)
    expect(catalogAcross('opencode', [a, b]).loading).toBe(true)
    await first
    expect(catalogAcross('opencode', [a, b])).toMatchObject({ loading: false, failed: true })
    // One that answers is enough: its models and their levels can be picked.
    list.mockResolvedValueOnce([{ id: 'zen/grok', label: 'Grok', efforts: ['low', 'high'] }])
    await refreshAgentModels('opencode', b)
    const both = catalogAcross('opencode', [a, b])
    expect(both).toMatchObject({ loading: false, failed: false })
    expect(both.models.find(m => m.id === 'zen/grok')?.efforts).toEqual(['low', 'high'])
    expect(catalogAcross('opencode', [])).toMatchObject({ models: AGENTS.opencode.models, failed: false })
  })

  it('never spawns for desktop providers, local paths or while offline', async () => {
    await refreshAgentModels('custom', 'env://server/dev/project')
    await refreshAgentModels('codex', '/tmp/project')
    useNetwork.setState({ online: false })
    await refreshAgentModels('claude', 'env://server/dev/project', true)
    expect(spawnFor).not.toHaveBeenCalled()
  })
})
