import { describe, expect, it } from 'vitest'
import { AGENTS } from '~/types/chat'
import { DEFAULT_PREFS, missingModel, modeForProject, modelsAcross, newChatDefaults, normalizePrefs, PHONE_AGENTS, withChatDefaults } from './prefsModel'

describe('normalizePrefs', () => {
  it('gives the defaults for nothing, junk or a first run', () => {
    expect(normalizePrefs(null)).toEqual(DEFAULT_PREFS)
    expect(normalizePrefs('x')).toEqual(DEFAULT_PREFS)
    expect(normalizePrefs({})).toEqual(DEFAULT_PREFS)
  })

  it('enables only known phone plugins explicitly selected once', () => {
    expect(normalizePrefs({}).plugins).toEqual([])
    expect(normalizePrefs({ plugins: 'mission-control' }).plugins).toEqual([])
    expect(normalizePrefs({ plugins: ['unknown', 'mission-control', 'mission-control'] }).plugins).toEqual(['mission-control'])
  })

  it('keeps notifications off until the person turns them on, but the rest of them on', () => {
    const n = normalizePrefs({}).notify
    expect(n.enabled).toBe(false)
    expect([n.needsYou, n.done, n.failed, n.preview]).toEqual([true, true, true, true])
    expect(normalizePrefs({ notify: { enabled: true, sound: true } }).notify).toMatchObject({ enabled: true, sound: true })
  })

  it('keeps valid choices and drops invalid ones', () => {
    const p = normalizePrefs({ homeView: 'status', toolCalls: 'zen', defaultMode: 'auto', defaultAgent: 'codex', followUp: 'steer', confirmArchive: true, confirmDelete: false })
    expect(p).toMatchObject({ homeView: 'status', toolCalls: 'zen', defaultMode: 'auto', defaultAgent: 'codex', followUp: 'steer', confirmArchive: true, confirmDelete: false })
    const bad = normalizePrefs({ homeView: 'grid', toolCalls: 'loud', defaultMode: 'yolo', defaultAgent: 'gpt', followUp: 3, confirmDelete: 'no' })
    expect(bad).toEqual(DEFAULT_PREFS)
  })

  it('lets a project override the default mode', () => {
    const p = normalizePrefs({ defaultMode: 'ask', projectModes: { '/a': 'auto', '/b': 'yolo', '/c': 3 } })
    expect(p.projectModes).toEqual({ '/a': 'auto' })
    expect(modeForProject(p, '/a')).toBe('auto')
    expect(modeForProject(p, '/b')).toBe('ask')
    expect(normalizePrefs(null).projectModes).toEqual({})
  })
})

describe('chatDefaults', () => {
  const own = (raw: unknown) => normalizePrefs({ chatDefaults: raw }).chatDefaults

  it('is empty for settings saved before it, and for junk', () => {
    expect(own(undefined)).toEqual({})
    for (const junk of [null, 'x', 3, [], [{ model: 'opus' }], { claude: 'opus' }, { claude: null }, { codex: { model: 3, effort: {} } }]) expect(own(junk)).toEqual({})
  })

  it('keeps each agent\'s in the desktop\'s shape, and drops providers and unknown agents', () => {
    expect(own({
      claude: { model: ' opus ', effort: 'high', extra: 1 },
      codex: { effort: 'low' },
      opencode: { model: 'default', effort: '' },
      deepseek: { model: 'deepseek-flash[1m]' },
      custom: { model: 'x' },
      gemini: { model: 'pro' },
    })).toEqual({ claude: { model: 'opus', effort: 'high' }, codex: { effort: 'low' } })
    expect(PHONE_AGENTS).toEqual(['claude', 'codex', 'opencode'])
  })

  it('leaves an agent out once nothing is chosen for it', () => {
    const all = withChatDefaults(withChatDefaults({}, 'claude', 'opus', ''), 'codex', 'gpt-5.5', 'high')
    expect(all).toEqual({ claude: { model: 'opus' }, codex: { model: 'gpt-5.5', effort: 'high' } })
    expect(withChatDefaults(all, 'codex', '', '')).toEqual({ claude: { model: 'opus' } })
  })
})

describe('newChatDefaults', () => {
  const models = [{ id: 'default' }, { id: 'a', efforts: ['low', 'high'] }, { id: 'b', efforts: ['low'] }]
  const start = (codex: { model?: string; effort?: string }) => newChatDefaults({ chatDefaults: { codex, claude: { model: 'opus', effort: 'max' } } }, 'codex', models)

  it('takes the agent\'s own model and effort, never another agent\'s', () => {
    expect(start({ model: 'a', effort: 'high' })).toEqual({ agent: 'codex', model: 'a', effort: 'high' })
    expect(start({})).toEqual({ agent: 'codex', model: 'default', effort: null })
    expect(start({ effort: 'low' })).toEqual({ agent: 'codex', model: 'default', effort: 'low' })
  })

  it('drops an effort the model does not take', () => {
    expect(start({ model: 'b', effort: 'high' })).toEqual({ agent: 'codex', model: 'b', effort: null })
  })

  it('starts with the agent\'s model where the chosen one is not offered, without its effort', () => {
    expect(start({ model: 'gone', effort: 'low' })).toEqual({ agent: 'codex', model: 'default', effort: null })
    expect(missingModel({ chatDefaults: { codex: { model: 'gone' } } }, 'codex', models)).toBe('gone')
    expect(missingModel({ chatDefaults: { codex: { model: 'a' } } }, 'codex', models)).toBeNull()
    expect(missingModel({ chatDefaults: {} }, 'codex', models)).toBeNull()
  })
})

describe('modelsAcross', () => {
  it('offers each model of every environment once, with the ones Mango knows', () => {
    const known = AGENTS.codex.models
    expect(modelsAcross([], known)).toBe(known)
    const list = modelsAcross([
      [{ id: 'default', label: 'Default' }, { id: 'gpt-5.5', label: 'GPT-5.5 here' }],
      [{ id: 'default', label: 'Default' }, { id: 'gpt-5.5', label: 'GPT-5.5 there' }, { id: 'x', label: 'X' }],
    ], known)
    expect(list.filter(m => m.id === 'gpt-5.5')).toEqual([{ id: 'gpt-5.5', label: 'GPT-5.5 here' }])
    expect(list.map(m => m.id)).toEqual(expect.arrayContaining(['x', 'gpt-6.3-astra']))
    expect(list[0]!.id).toBe('default')
  })

  it('keeps the newest first over several environments', () => {
    const ids = (...all: string[]) => all.map(id => ({ id, label: id }))
    expect(modelsAcross([ids('default', 'gpt-6.3', 'gpt-6'), ids('default', 'gpt-6.4', 'gpt-6.3', 'gpt-6.1')], ids('default', 'gpt-5.5')).map(m => m.id))
      .toEqual(['default', 'gpt-6.4', 'gpt-6.3', 'gpt-6.1', 'gpt-6', 'gpt-5.5'])
  })
})

describe('foldedSections', () => {
  it('starts with settled folded', () => {
    expect(normalizePrefs({}).foldedSections).toEqual({ settled: true })
    expect(normalizePrefs({ foldedSections: 'x' }).foldedSections).toEqual({ settled: true })
  })

  it('keeps what was chosen, and drops the groups older builds folded', () => {
    expect(normalizePrefs({ foldedSections: { settled: false, working: true, needs: 'yes' } }).foldedSections).toEqual({ settled: false })
    expect(normalizePrefs({ foldedSections: { settled: 'no' } }).foldedSections).toEqual({ settled: true })
  })
})

describe('Home', () => {
  it('shows the projects, also to someone who had the older list of every chat', () => {
    expect(normalizePrefs({}).homeView).toBe('projects')
    expect(normalizePrefs({ homeView: 'latest' }).homeView).toBe('projects')
    expect(normalizePrefs({ homeView: 'status' }).homeView).toBe('status')
  })

  it('keeps which projects are folded, and only that', () => {
    const path = 'env://h1/dev/home/agent/work/mango'
    expect(normalizePrefs({ folds: { [path]: { open: false, settled: true, archived: 'yes', other: true }, x: 3 } }).folds).toEqual({ [path]: { open: false, settled: true } })
    expect(normalizePrefs({ folds: 'x' }).folds).toEqual({})
    // As saved and read again.
    const folds = normalizePrefs({ folds: { [path]: { open: false } } }).folds
    expect(normalizePrefs(JSON.parse(JSON.stringify({ folds }))).folds).toEqual(folds)
  })
})

describe('closedProjects', () => {
  it('keeps when each was closed, and only that', () => {
    const path = 'env://h1/dev/home/agent/work/mango'
    expect(normalizePrefs({}).closedProjects).toEqual({})
    expect(normalizePrefs({ closedProjects: [path] }).closedProjects).toEqual({})
    expect(normalizePrefs({ closedProjects: { [path]: 5, 'env://h1/dev/a': true, 'env://h1/dev/b': '5', '/local': 5 } }).closedProjects).toEqual({ [path]: 5 })
  })
})

describe('seenVersion', () => {
  it('is kept when it is a version, and null otherwise', () => {
    expect(normalizePrefs({ seenVersion: '0.3.0' }).seenVersion).toBe('0.3.0')
    expect(normalizePrefs({ seenVersion: 'latest' }).seenVersion).toBeNull()
    expect(normalizePrefs({ seenVersion: 3 }).seenVersion).toBeNull()
    expect(normalizePrefs({}).seenVersion).toBeNull()
  })
})
