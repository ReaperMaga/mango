import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGENTS, type AgentId, type AgentModel } from '~/types/chat'
import { useNetwork } from '@/state/network'
import { simulatedSpawn } from './simulated'
import { adapters } from './adapters'
import { cachedCatalog, catalogAcross, forgetProjectAnswers, modelLabel, readModelList, refreshAgentModels } from './models'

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
    expect(cachedModels('claude', path)).toEqual(AGENTS.claude.models)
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

  it('asks OpenCode in the working directory and shares the list only within the same instance and agent', async () => {
    const path = 'env://host/work/home/agent/tree'
    const other = 'env://host/work/home/agent/other'
    const list = vi.spyOn(adapters.opencode!, 'listModels')
    const first = refreshAgentModels('opencode', path)
    expect(refreshAgentModels('opencode', path)).toBe(first)
    await first
    expect(spawnFor).toHaveBeenCalledWith('opencode', path)
    expect(list).toHaveBeenCalledWith(expect.any(Function), '/home/agent/tree')
    expect(cachedModels('opencode', other).some(m => m.id === 'opencode/simulated')).toBe(true)
    await refreshAgentModels('opencode', path)
    await readModelList('opencode', other)
    expect(list).toHaveBeenCalledTimes(1)
    for (const p of ['env://host/staging/shop', 'env://other/work/shop']) {
      expect(cachedModels('opencode', p)).toEqual(AGENTS.opencode.models)
    }
    expect(cachedModels('claude', path)).toEqual(AGENTS.claude.models)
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

  it('keeps the newest first, and says which provider of OpenCode\'s has a model', async () => {
    const path = 'env://host/order/home/agent/shop'
    vi.spyOn(adapters.opencode!, 'listModels').mockResolvedValueOnce([
      { id: 'default', label: 'Default' }, { id: 'opencode-go/glm-5.4', label: 'GLM-5.4' }, { id: 'openrouter/z-ai/glm-5.4', label: 'GLM-5.4' },
    ])
    await refreshAgentModels('opencode', path)
    expect(cachedModels('opencode', path).map(m => m.hint)).toEqual([undefined, 'OpenCode Go', 'openrouter'])
    vi.spyOn(adapters.codex!, 'listModels').mockResolvedValueOnce([
      { id: 'default', label: 'Default' }, { id: 'gpt-6.3-astra', label: 'GPT-6.3-Astra' }, { id: 'gpt-6-luna', label: 'GPT-6-Luna' },
    ])
    await refreshAgentModels('codex', path)
    expect(cachedModels('codex', path).map(m => m.id)).toEqual(['default', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-luna', 'gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini'])
  })

  it('never spawns for desktop providers, local paths or while offline', async () => {
    await refreshAgentModels('custom', 'env://server/dev/project')
    await refreshAgentModels('codex', '/tmp/project')
    useNetwork.setState({ online: false })
    await refreshAgentModels('claude', 'env://server/dev/project', true)
    expect(spawnFor).not.toHaveBeenCalled()
  })

  describe('where projects have settings of their own', () => {
    /** What Codex says in a project whose settings choose this model and effort. */
    const chosen = (model: string, effort: string): AgentModel[] => [
      { id: 'default', label: 'Default', hint: `Codex's choice: ${model}`, efforts: ['low', 'high', 'max'], defaultEffort: effort, runs: model },
      ...['gpt-7', 'gpt-6.3-astra'].map(id => ({ id, label: id, efforts: ['low', 'high', 'max'], defaultEffort: effort })),
    ]
    const facts = (path: string) => {
      const models = cachedModels('codex', path)
      return { hint: models[0]?.hint, runs: models[0]?.runs, own: models[0]?.defaultEffort, listed: models.find(m => m.id === 'gpt-7')?.defaultEffort }
    }
    const nothing = { hint: 'Whatever Codex is configured to use', runs: undefined, own: undefined, listed: undefined }
    /** Answers wait until they are let go, in the order they were asked for. */
    function held() {
      const asked: Array<{ dir: string; answer: (models: AgentModel[]) => void; fail: () => void }> = []
      vi.spyOn(adapters.codex!, 'listModels').mockImplementation((_spawn, dir) => new Promise((answer, reject) => {
        asked.push({ dir, answer, fail: () => reject(new Error('Disconnected')) })
      }))
      return asked
    }

    it('keeps each project\'s defaults to itself, and claims none where nobody asked', async () => {
      const [a, b, c] = ['a', 'b', 'c'].map(p => `env://host/defaults/home/agent/${p}`) as [string, string, string]
      const list = vi.spyOn(adapters.codex!, 'listModels').mockResolvedValueOnce(chosen('gpt-7', 'high')).mockResolvedValueOnce(chosen('gpt-6.3-astra', 'low'))
      await refreshAgentModels('codex', a)
      expect(facts(b)).toEqual(nothing)
      // The list is fresh, but nobody asked here.
      await refreshAgentModels('codex', b)
      expect(facts(a)).toEqual({ hint: 'Codex\'s choice: gpt-7', runs: 'gpt-7', own: 'high', listed: 'high' })
      expect(facts(b)).toEqual({ hint: 'Codex\'s choice: gpt-6.3-astra', runs: 'gpt-6.3-astra', own: 'low', listed: 'low' })

      expect(facts(c)).toEqual(nothing)
      expect(cachedModels('codex', c).every(m => m.defaultEffort === undefined)).toBe(true)
      expect(cachedModels('codex', c)[0]?.efforts).toEqual(['low', 'high', 'max'])
      expect(cachedModels('codex', c).map(m => m.id)).toEqual(cachedModels('codex', a).map(m => m.id))
      expect(cachedCatalog('codex', c).fetchedAt).toBeTruthy()

      await refreshAgentModels('codex', a)
      await refreshAgentModels('codex', b)
      expect(list).toHaveBeenCalledTimes(2)
    })

    it('speaks for several environments without any project\'s defaults', async () => {
      const [a, b] = ['env://host/many/home/agent/a', 'env://host/more/home/agent/b']
      vi.spyOn(adapters.codex!, 'listModels').mockResolvedValueOnce(chosen('gpt-7', 'high')).mockResolvedValueOnce(chosen('gpt-7', 'low'))
      await refreshAgentModels('codex', a)
      await refreshAgentModels('codex', b)
      for (const paths of [[a, b], ['env://host/many/home/agent', 'env://host/more/home/agent'], ['env://host/none/home/agent']]) {
        const { models } = catalogAcross('codex', paths)
        expect(models[0]).toMatchObject({ id: 'default', hint: nothing.hint })
        expect(models[0]?.runs).toBeUndefined()
        expect(models[0]?.efforts?.length).toBeGreaterThan(0)
        expect(models.filter(m => m.defaultEffort)).toEqual([])
      }
    })

    it('starts no CLI for a project looked at while the instance\'s list is fresh', async () => {
      const [a, b] = ['env://host/sight/home/agent/a', 'env://host/sight/home/agent/b']
      const asked = held()
      const first = readModelList('codex', a)
      const second = readModelList('codex', b)
      await vi.waitFor(() => expect(asked).toHaveLength(1))
      asked[0]!.fail()
      // The first got no answer: the second asks for itself.
      await vi.waitFor(() => expect(asked).toHaveLength(2))
      expect(asked.map(x => x.dir)).toEqual(['/home/agent/a', '/home/agent/b'])
      asked[1]!.answer(chosen('gpt-7', 'high'))
      await Promise.all([first, second])
      await readModelList('codex', 'env://host/sight/home/agent/c')
      expect(asked).toHaveLength(2)
      const later = Date.now() + 30 * 60 * 1000
      vi.spyOn(Date, 'now').mockReturnValue(later)
      const third = readModelList('codex', b)
      await vi.waitFor(() => expect(asked).toHaveLength(3))
      asked[2]!.answer(chosen('gpt-7', 'high'))
      await third
    })

    it('asks one project after the other, and each gets its own answer', async () => {
      const [a, b] = ['env://host/line/home/agent/a', 'env://host/line/home/agent/b']
      const asked = held()
      const first = refreshAgentModels('codex', a)
      const second = refreshAgentModels('codex', b)
      expect(second).not.toBe(first)
      expect(refreshAgentModels('codex', b, true)).toBe(second)
      await vi.waitFor(() => expect(asked).toHaveLength(1))
      asked[0]!.answer(chosen('gpt-7', 'high'))
      await first
      expect(facts(b)).toEqual(nothing)
      expect(cachedCatalog('codex', b).loading).toBe(true)
      await vi.waitFor(() => expect(asked).toHaveLength(2))
      asked[1]!.answer(chosen('gpt-7', 'low'))
      await second
      expect([facts(a).own, facts(b).own]).toEqual(['high', 'low'])
      expect(cachedCatalog('codex', b).loading).toBe(false)
    })

    it('keeps the last answer of a project whose lookup failed, and leaves the others alone', async () => {
      const [a, b] = ['env://host/broken/home/agent/a', 'env://host/broken/home/agent/b']
      const list = vi.spyOn(adapters.codex!, 'listModels')
        .mockResolvedValueOnce(chosen('gpt-7', 'high'))
        .mockRejectedValueOnce(new Error('Bad settings'))
        .mockRejectedValueOnce(new Error('Disconnected'))
        .mockResolvedValueOnce(chosen('gpt-7', 'low'))
      await refreshAgentModels('codex', a)
      await refreshAgentModels('codex', b)
      expect(cachedCatalog('codex', b)).toMatchObject({ failed: true, loading: false })
      expect(facts(b)).toEqual(nothing)
      expect(cachedCatalog('codex', a).failed).toBeFalsy()
      await refreshAgentModels('codex', a, true)
      expect(cachedCatalog('codex', a).failed).toBe(true)
      expect(facts(a).own).toBe('high')
      await refreshAgentModels('codex', b)
      expect(cachedCatalog('codex', b).failed).toBeFalsy()
      expect(facts(b).own).toBe('low')
      expect(list).toHaveBeenCalledTimes(4)
    })

    it('forgets what the projects of an instance were told once its CLI is signed in again', async () => {
      const [a, b] = ['env://host/account/home/agent/a', 'env://host/account2/home/agent/b']
      vi.spyOn(adapters.codex!, 'listModels').mockImplementation(async () => chosen('gpt-7', 'high'))
      await refreshAgentModels('codex', a)
      await refreshAgentModels('codex', b)
      forgetProjectAnswers('codex', 'env://host/account/home/agent')
      expect(facts(a)).toEqual(nothing)
      expect(facts(b).own).toBe('high')
    })
  })
})
