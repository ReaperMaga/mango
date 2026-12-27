import test from 'node:test'
import assert from 'node:assert/strict'
import type { Thread } from '../app/types/chat.ts'
import { projectLabel } from '../app/utils/paths.ts'
import { demoDraft } from '../app/utils/orchestration.ts'
import { orchestratorTabId } from '../app/utils/orchestratorTabs.ts'
import { chatsByProject, sidebarActivity, sidebarFoldsOf, sidebarRun, sidebarSections, sidebarShown, sidebarSubsOf, sidebarTeam } from '../app/utils/sidebar.ts'

const local = 'C:\\work\\api'
const remote = 'env://host/dev/home/agent/api'
const chat = (id: string, fields: Partial<Thread> = {}) =>
  ({ id, projectPath: local, status: 'working', createdAt: 0, updatedAt: 0, ...fields }) as Thread
const ids = (rows: Thread[]) => rows.map(t => t.id)

test('closing a setup tab hides only its own draft and reopening shows it again', () => {
  const draft = demoDraft(local)
  const other = demoDraft(remote)
  const tabs = [orchestratorTabId(remote), orchestratorTabId(local), 'chat']
  assert.equal(sidebarRun(draft, tabs), draft)
  tabs.splice(1, 1)
  assert.equal(sidebarRun(draft, tabs), null)
  assert.equal(sidebarRun(other, tabs), other)
  tabs.push(orchestratorTabId(local))
  assert.equal(sidebarRun(draft, tabs), draft)
})

test('started runs stay in the sidebar without an open tab', () => {
  for (const status of ['running', 'paused', 'failed', 'done'] as const) {
    const run = { ...demoDraft(local), status }
    assert.equal(sidebarRun(run, []), run)
  }
})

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

test('called chats are listed under the chat that called them, and on their own once it is gone or archived apart', () => {
  const lists = chatsByProject([
    chat('root'),
    chat('called', { callOf: 'root', agent: 'codex' }),
    chat('orphan', { callOf: 'deleted' }),
    chat('kept', { callOf: 'root', archived: true }),
  ]).get(local)!
  assert.deepEqual(ids(lists.live), ['root', 'orphan'])
  assert.deepEqual(ids(lists.archived), ['kept'])
})

test('a run\'s team chats are listed under the run, and become ordinary chats once it is gone', () => {
  const all = [
    chat('root'),
    chat('lead', { team: { run: 'o-1', persona: 'p-lead' }, status: 'running' }),
    chat('old-lead', { team: { run: 'o-gone', persona: 'p-lead' } }),
    chat('reviewer', { team: { run: 'o-1', persona: 'p-sec' }, archived: true }),
  ]
  const lists = chatsByProject(all, new Set(['o-1'])).get(local)!
  assert.deepEqual(ids(lists.live).sort(), ['old-lead', 'root'])
  assert.deepEqual(ids(lists.archived), [])
  // Without the runs (or with none) every chat is listed, as before.
  assert.deepEqual(ids(chatsByProject(all).get(local)!.live).sort(), ['lead', 'old-lead', 'root'])
  assert.deepEqual(sidebarActivity(lists.live), { waiting: 0, failed: 0, running: 0 })
})

test('settled and archived team chats leave the active block without leaving the run', () => {
  const chats = [chat('lead', { status: 'done' }), chat('worker'), chat('review', { archived: true, status: 'done' })]
  const team = sidebarTeam(chats, 'paused')
  assert.deepEqual(ids(team.members), ['worker'])
  assert.deepEqual(ids(team.settled), ['lead'])
  assert.deepEqual(ids(team.archived), ['review'])
  assert.equal(team.groupSettled, false)
  assert.deepEqual(ids(chats), ['lead', 'worker', 'review'])
  assert.equal(sidebarTeam(chats, 'done').groupSettled, false)
})

test('settling the last chat moves the whole team once, until a resume or a new turn', () => {
  const chats = [chat('lead', { status: 'done' }), chat('worker', { status: 'done' })]
  for (const status of ['paused', 'failed', 'done'] as const) {
    const team = sidebarTeam(JSON.parse(JSON.stringify(chats)), status)
    assert.equal(team.groupSettled, true)
    assert.deepEqual(ids(team.members), ['lead', 'worker'])
    assert.deepEqual(team.settled, [])
  }
  assert.equal(sidebarTeam([], 'paused').groupSettled, false)
  assert.equal(sidebarTeam(chats, 'draft').groupSettled, false)
  assert.equal(sidebarTeam(chats, 'running').groupSettled, false)
  chats[0]!.status = 'working'
  assert.deepEqual(ids(sidebarTeam(chats, 'paused').members), ['lead'])
  assert.deepEqual(ids(sidebarTeam(chats, 'paused').settled), ['worker'])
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

test('what is under a chat keeps the choice to fold or open it, and tolerates malformed preferences', () => {
  for (const bad of [null, undefined, [], 42, 'chat']) assert.equal(Object.keys(sidebarSubsOf(bad)).length, 0)
  assert.deepEqual({ ...sidebarSubsOf({ a: false, b: true, c: 'yes', d: null }) }, { a: false, b: true })
})

test('a project shows its first chats and every one with something going on, and never hides a single one', () => {
  const chats = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(id => chat(id))
  chats[7]!.status = 'running'
  const alive = (c: Thread) => c.status === 'running'
  const first = sidebarShown(chats, alive)
  assert.deepEqual(ids(first.shown), ['a', 'b', 'c', 'd', 'e', 'h'])
  assert.equal(first.rest, 2)
  assert.deepEqual(sidebarShown(chats.slice(0, 6), alive), { shown: chats.slice(0, 6), rest: 0 })
  assert.deepEqual(sidebarShown([], alive), { shown: [], rest: 0 })
})
