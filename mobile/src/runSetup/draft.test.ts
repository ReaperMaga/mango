import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => new Map<string, string>())
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => { store.set(k, v) },
    removeItem: async (k: string) => { store.delete(k) },
  },
}))

import { patchRun } from '~/utils/runDraft'
import { newDraft, readDraft, useRunDrafts } from './draft'

const path = 'env://h/dev/home/agent/shop'
const D = { agent: 'claude' as const, model: 'opus', effort: 'high' }
const drafts = () => useRunDrafts.getState()

beforeEach(() => { store.clear(); useRunDrafts.setState({ drafts: {} }) })

describe('the setup draft', () => {
  it('starts as the desktop does: commits, goes on alone, driven in the environment in Full auto', () => {
    const { run, pulls } = newDraft(path, D)
    expect(run.settings).toMatchObject({ commit: true, unattended: true, where: 'environment', mode: 'auto' })
    expect(run.defaults).toEqual(D)
    expect(run.status).toBe('draft')
    expect(pulls).toBe(false)
  })

  it('follows the defaults until somebody writes in it', () => {
    drafts().ensure(path, { agent: 'claude', model: 'default' })
    drafts().ensure(path, D)
    expect(drafts().drafts[path]!.run.defaults).toEqual(D)
    drafts().edit(path, run => patchRun(run, { goal: 'Build it' }, Date.now() + 5))
    drafts().ensure(path, { agent: 'codex', model: 'default' })
    expect(drafts().drafts[path]!.run).toMatchObject({ goal: 'Build it', defaults: D })
  })

  it('keeps one per project, across a restart, and drops it when it started', async () => {
    drafts().ensure(path, D)
    drafts().ensure(path + '2', D)
    drafts().edit(path, run => patchRun(run, { goal: 'Build it' }))
    drafts().setPulls(path, true)
    await vi.waitFor(() => expect(store.get('run-drafts.v1')).toContain('"pulls":true'))
    const saved = store.get('run-drafts.v1')!
    useRunDrafts.setState({ drafts: {} })
    store.set('run-drafts.v1', saved)
    await useRunDrafts.persist.rehydrate()
    expect(drafts().ready).toBe(true)
    expect(drafts().drafts[path]).toMatchObject({ pulls: true, run: { goal: 'Build it' } })
    drafts().drop(path)
    expect(Object.keys(drafts().drafts)).toEqual([path + '2'])
  })

  it('starts from nothing when what was saved is broken', async () => {
    const good = newDraft(path, D)
    for (const bad of [null, 7, 'x', {}, { run: {} }, { run: { ...good.run, status: 'running' } }, { run: { ...good.run, personas: [] } },
      { run: { ...good.run, projectPath: '/other' } }]) expect(readDraft(path, bad)).toBeNull()
    expect(readDraft(path, good)?.run.id).toBe(good.run.id)
    for (const text of ['{', '[]', '{"state":7,"version":0}', '{"state":{"drafts":[1,null]},"version":0}']) {
      useRunDrafts.setState({ ready: false, drafts: {} })
      store.set('run-drafts.v1', text)
      await useRunDrafts.persist.rehydrate()
      expect(drafts().ready).toBe(true)
      expect(drafts().drafts).toEqual({})
    }
  })
})
