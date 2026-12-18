import test from 'node:test'
import assert from 'node:assert/strict'
import type { Thread } from '../app/types/chat.ts'
import { projectLabel } from '../app/utils/paths.ts'
import { chatsByProject, sidebarActivity, sidebarFoldsOf, sidebarSections } from '../app/utils/sidebar.ts'

const local = 'C:\\work\\api'
const remote = 'env://host/dev/home/agent/api'
const chat = (id: string, fields: Partial<Thread> = {}) =>
  ({ id, projectPath: local, status: 'working', createdAt: 0, updatedAt: 0, ...fields }) as Thread
const ids = (rows: Thread[]) => rows.map(t => t.id)

test('equal project names show the nearest distinguishing folder, including aliases', () => {
  const peers = [local, 'D:\\work\\api', remote]
  assert.equal(projectLabel('api', local, [local]), 'api')
  assert.equal(projectLabel('api', local, peers), 'api · C:')
  assert.equal(projectLabel('api', remote, peers), 'api · agent')
  assert.equal(projectLabel('api', '/src/client', ['/src/client', '/src/server']), 'api · client')
})

test('sidebar uses project paths, keeping manual order and worktrees inside their project', () => {
  const all = [
    chat('last', { order: 2, updatedAt: 100 }),
    chat('other', { projectPath: remote }),
    chat('first', { order: 1, worktree: 'C:\\work\\feature' }),
    chat('older', { createdAt: 5 }),
    chat('new', { createdAt: 10 }),
  ]
  const lists = chatsByProject(all)
  assert.deepEqual(ids(lists.get(local)!.live), ['new', 'older', 'first', 'last'])
  assert.deepEqual(ids(lists.get(remote)!.live), ['other'])
  assert.deepEqual(ids(all), ['last', 'other', 'first', 'older', 'new'])
})

test('nested chats stay under their parent and archived forks follow the original list rules', () => {
  const lists = chatsByProject([
    chat('fork', { forkOf: 'root' }),
    chat('root'),
    chat('child', { parentId: 'root', status: 'running' }),
    chat('old', { archived: true, updatedAt: 4 }),
    chat('saved', { archived: true, forkOf: 'root', updatedAt: 5 }),
    chat('nested', { archived: true, forkOf: 'old' }),
  ]).get(local)!
  assert.deepEqual(ids(lists.live), ['root'])
  assert.deepEqual(ids(lists.archived), ['saved', 'old'])
})

test('status summaries count runs and decisions separately from finished chats and search results', () => {
  const live = [
    chat('finished'), chat('running', { status: 'running' }), chat('waiting', { status: 'waiting' }),
    chat('error', { status: 'error' }), chat('done', { status: 'done' }), chat('queued', { status: 'queued' }),
  ]
  const lists = sidebarSections(live, [chat('archive', { archived: true })], t => t.id !== 'error')
  assert.deepEqual(ids(lists.needs), ['waiting'])
  assert.deepEqual(ids(lists.active), ['finished', 'running', 'queued'])
  assert.deepEqual(ids(lists.settled), ['done'])
  assert.deepEqual(ids(lists.archived), ['archive'])
  assert.deepEqual(sidebarActivity(live), { waiting: 1, failed: 1, running: 2 })
})

test('workspace folds tolerate absent and malformed preferences and preserve explicit false', () => {
  for (const bad of [null, undefined, [], 42, 'workspace']) assert.equal(Object.keys(sidebarFoldsOf(bad)).length, 0)
  const folds = sidebarFoldsOf({
    [local]: { open: false, settled: true, archived: 'yes' },
    [remote]: { open: true, archived: false, unknown: true },
    old: null,
  })
  assert.deepEqual(folds[local], { open: false, settled: true })
  assert.deepEqual(folds[remote], { open: true, archived: false })
  assert.equal(folds.old, undefined)
})
