import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFS, modeForProject, modeLabel, normalizePrefs } from './prefsModel'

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

  it('names the modes', () => {
    expect(modeLabel('edits')).toBe('Accept edits')
  })

  it('lets a project override the default mode', () => {
    const p = normalizePrefs({ defaultMode: 'ask', projectModes: { '/a': 'auto', '/b': 'yolo', '/c': 3 } })
    expect(p.projectModes).toEqual({ '/a': 'auto' })
    expect(modeForProject(p, '/a')).toBe('auto')
    expect(modeForProject(p, '/b')).toBe('ask')
    expect(normalizePrefs(null).projectModes).toEqual({})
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

describe('seenVersion', () => {
  it('is kept when it is a version, and null otherwise', () => {
    expect(normalizePrefs({ seenVersion: '0.3.0' }).seenVersion).toBe('0.3.0')
    expect(normalizePrefs({ seenVersion: 'latest' }).seenVersion).toBeNull()
    expect(normalizePrefs({ seenVersion: 3 }).seenVersion).toBeNull()
    expect(normalizePrefs({}).seenVersion).toBeNull()
  })
})
