import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => new Map<string, string>())
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => { store.set(k, v) },
    removeItem: async (k: string) => { store.delete(k) },
  },
}))

import { newOrchestration } from '~/utils/orchestration'
import { readDraft, useRunDrafts } from './draft'

const path = 'env://h/dev/home/agent/shop'
const old = (projectPath = path) => ({ run: { ...newOrchestration(projectPath, { agent: 'claude', model: 'opus' }), goal: 'Build it' }, pulls: true })
const drafts = () => useRunDrafts.getState()
async function read(text: string) {
  useRunDrafts.setState({ ready: false, drafts: {} })
  store.set('run-drafts.v1', text)
  await useRunDrafts.persist.rehydrate()
  expect(drafts().ready).toBe(true)
}

beforeEach(() => { store.clear(); useRunDrafts.setState({ drafts: {} }) })

describe('a draft of the earlier kind left on the phone', () => {
  it('is read, and dropped once its goal was taken over', async () => {
    await read(JSON.stringify({ state: { drafts: { [path]: old(), [path + '2']: old(path + '2') } }, version: 0 }))
    expect(drafts().drafts[path]!.run.goal).toBe('Build it')
    drafts().drop(path)
    expect(Object.keys(drafts().drafts)).toEqual([path + '2'])
    await vi.waitFor(() => expect(Object.keys(JSON.parse(store.get('run-drafts.v1')!).state.drafts)).toEqual([path + '2']))
  })

  it('is none when what was saved is broken', async () => {
    const { run } = old()
    for (const bad of [null, 7, 'x', {}, { run: {} }, { run: { ...run, status: 'running' } }, { run: { ...run, projectPath: '/other' } }]) expect(readDraft(path, bad)).toBeNull()
    expect(readDraft(path, { run })?.run.id).toBe(run.id)
    for (const text of ['{', '[]', '{"state":7,"version":0}', '{"state":{"drafts":[1,null]},"version":0}']) {
      await read(text)
      expect(drafts().drafts).toEqual({})
    }
  })
})
