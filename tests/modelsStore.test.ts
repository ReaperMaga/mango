/** The store of models as it is (`app/stores/models.ts`), with CLIs that only pretend. */
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import type { AgentModel } from '../app/types/chat.ts'

/** What each project's CLI answers, and who was asked. */
const cli = { answers: {} as Record<string, AgentModel[] | null>, asked: [] as string[] }
const saved = new Map<string, string>()
Object.assign(globalThis, {
  modelCli: cli,
  localStorage: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v), removeItem: (k: string) => saved.delete(k) },
})

const app = new URL('../app/', import.meta.url)
const STUBS: Record<string, string> = {
  '~/agents': 'const c = globalThis.modelCli; export const listAgentModels = async (agent, cwd) => { c.asked.push(`${agent} ${cwd}`); return c.answers[cwd] ?? null }',
  '~/stores/providers': '',
  '~/i18n': 'export const t = (key, p) => (p ? `${key} ${Object.values(p).join(" ")}` : key)',
}
registerHooks({
  resolve(name, context, next) {
    if (name in STUBS) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(STUBS[name]!)}` }
    if (!name.startsWith('~/')) return next(name, context)
    const file = new URL(`${name.slice(2)}.ts`, app)
    return next(existsSync(file) ? file.href : name, context)
  },
})
const { createPinia, setActivePinia } = await import('pinia')
const { useModels } = await import('../app/stores/models.ts')
const { resolveChatDefaults } = await import('../app/utils/chatDefaults.ts')

const LEVELS = ['low', 'medium', 'high']
const FEWER = ['low', 'medium']
const claude = (runs: string, effort: string): AgentModel[] => [
  { id: 'default', label: 'Default', hint: 'Claude Code\'s choice: whatever', efforts: runs === 'sonnet' ? FEWER : LEVELS, defaultEffort: effort, runs },
  { id: 'opus', label: 'Opus 5.6', efforts: LEVELS, defaultEffort: runs === 'opus' ? effort : 'medium' },
  { id: 'sonnet', label: 'Sonnet 5.6', efforts: FEWER, defaultEffort: runs === 'sonnet' ? effort : 'medium' },
]
const open = () => { setActivePinia(createPinia()); return useModels() }
beforeEach(() => {
  for (const agent of ['claude', 'codex', 'opencode'] as const) open().forget(agent)
  saved.clear()
  cli.answers = {}
  cli.asked = []
})

test('"Default" is known per project, over one list for the place', async () => {
  const models = open()
  cli.answers = { '/a': claude('opus', 'medium'), '/b': claude('sonnet', 'low') }
  await models.refresh('claude', '/a')
  await models.refresh('claude', '/b')
  assert.deepEqual([models.real('claude', 'default', '/a'), models.name('claude', 'default', '/a')], ['opus', 'Opus 5.6'])
  assert.deepEqual([models.real('claude', 'default', '/b'), models.name('claude', 'default', '/b')], ['sonnet', 'Sonnet 5.6'])
  assert.deepEqual([models.efforts('claude', 'default', '/a'), models.efforts('claude', 'default', '/b')], [LEVELS, FEWER])
  // The list was read last in /b, where Sonnet starts lower: that is not what /a runs at.
  const effort = (id: string, at: string) => models.find('claude', id, at)?.defaultEffort
  assert.deepEqual([effort('default', '/a'), effort('opus', '/a'), effort('default', '/b'), effort('sonnet', '/b')], ['medium', 'medium', 'low', 'low'])
  assert.equal(models.find('claude', 'default', '/b')?.hint, 'chat.models.choice Claude Code Sonnet 5.6')
  // The same settings count for the models that are not the default.
  assert.deepEqual([effort('sonnet', '/a'), effort('opus', '/b')], ['medium', 'medium'])
  // What ran already keeps its word, and a project nobody asked about claims nothing.
  assert.equal(models.label('claude', 'default', '/a'), 'chat.models.default')
  assert.deepEqual([models.real('claude', 'default', '/c'), models.name('claude', 'default', '/c')], ['default', 'chat.models.default'])
  assert.equal(models.find('claude', 'default', '/c')?.hint, 'chat.models.configured Claude Code')
  assert.ok(models.list('claude', '/c').every(m => !m.defaultEffort))
})

test('an effort chosen for a project is not lost to the levels of another one\'s model', async () => {
  const models = open()
  cli.answers = { '/b': claude('sonnet', 'low') }
  await models.refresh('claude', '/b')
  const starts = (at: string) => resolveChatDefaults({ project: { agent: 'claude', effort: 'high' }, defaultAgent: 'claude', models: a => models.list(a, at) }).effort
  assert.deepEqual([starts('/b'), starts('/c')], [null, 'high'], 'Sonnet has no "high" here; what runs in /c nobody knows yet')
})

test('in a worktree the project\'s answer stands in until its own is there', async () => {
  const models = open()
  cli.answers = { '/a': claude('opus', 'medium'), '/a.worktrees/x': claude('sonnet', 'low') }
  await models.refresh('claude', '/a')
  models.inherit('/a', '/a')
  models.inherit('/a.worktrees/x', '/a')
  assert.equal(models.name('claude', 'default', '/a.worktrees/x'), 'Opus 5.6')
  await models.refresh('claude', '/a.worktrees/x')
  models.inherit('/a.worktrees/x', '/a')
  assert.deepEqual(['/a.worktrees/x', '/a'].map(at => models.name('claude', 'default', at)), ['Sonnet 5.6', 'Opus 5.6'])
  assert.deepEqual(cli.asked, ['claude /a', 'claude /a.worktrees/x'])
})

test('another account may have other models: they are asked for again, and the last ones stay until then', async () => {
  const models = open()
  cli.answers = { '/a': claude('opus', 'medium') }
  await models.refresh('claude', '/a')
  models.forget('claude')
  assert.deepEqual([models.changes, models.name('claude', 'default', '/a')], [1, 'Opus 5.6'])
  cli.answers = { '/a': claude('sonnet', 'low') }
  await models.refresh('claude', '/a')
  assert.deepEqual([models.name('claude', 'default', '/a'), cli.asked.length], ['Sonnet 5.6', 2])
})

test('whoever opens the models hears of a setting that changed a while ago', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const models = open()
  cli.answers = { '/a': claude('opus', 'medium'), '': claude('opus', 'medium') }
  await models.refresh('claude', '/a', true)
  await models.refresh('claude', '/a', true)
  assert.equal(cli.asked.length, 1)
  t.mock.timers.tick(6 * 60_000)
  await models.refresh('claude', '/a')
  assert.equal(cli.asked.length, 1, 'merely shown it is good for longer')
  await models.refresh('claude', '/a', true)
  await models.refreshHere('claude', true)
  assert.deepEqual(cli.asked, ['claude /a', 'claude /a', 'claude '])
})

test('without a project "Default" is what holds for all of them, over the list a project read', async () => {
  const models = open()
  const bare = claude('opus', 'medium').map(({ efforts: _, ...m }) => m)
  cli.answers = { '': bare, '/b': claude('sonnet', 'low') }
  await models.refresh('claude', '/b')
  assert.equal(models.real('claude', 'default', null), 'default', 'the project speaks for itself only')
  await models.refreshHere('claude')
  await models.refreshHere('claude')
  assert.deepEqual(cli.asked, ['claude /b', 'claude '])
  assert.deepEqual([models.name('claude', 'default', null), models.name('claude', 'default', '/b')], ['Opus 5.6', 'Sonnet 5.6'])
  assert.deepEqual(models.efforts('claude', 'opus', null), LEVELS, 'the project\'s list stays')
})

test('a list read without a project stands until a project is asked', async () => {
  const models = open()
  cli.answers = { '': claude('opus', 'medium').map(({ efforts: _, ...m }) => m), '/a': claude('opus', 'medium') }
  await models.refreshHere('claude')
  assert.equal(models.name('claude', 'default', null), 'Opus 5.6')
  assert.deepEqual(models.efforts('claude', 'opus', null), [])
  await models.refresh('claude', '/a')
  assert.deepEqual(models.efforts('claude', 'opus', null), LEVELS)
})

test('a question offers what Codex lists now, whether a project was asked lately or not', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const codex = (...ids: string[]): AgentModel[] => ['default', ...ids].map(id => ({ id, label: id }))
  const models = open()
  cli.answers = { '/a': codex('gpt-6.2-sol', 'gpt-6.1-terra') }
  await models.refresh('codex', '/a')
  // Codex was updated since, and only a question asks for its models.
  t.mock.timers.tick(60 * 60_000)
  cli.answers = { '': codex('gpt-6.3-astra', 'gpt-6.2-sol') }
  await models.refreshHere('codex', true)
  assert.deepEqual(models.listed('codex', null).map(m => m.id), ['default', 'gpt-6.3-astra', 'gpt-6.2-sol'])
  // Everywhere else the models Mango knows stand beside them.
  assert.ok(models.list('codex', null).length > 3)
})

test('a model it runs that is not listed is named in the CLI\'s words, in that project only', async () => {
  const models = open()
  cli.answers = { '/a': claude('', 'medium').map(m => (m.id === 'default' ? { id: 'default', label: 'Default', hint: 'Claude Code\'s choice: Mythos 1' } : m)), '/b': claude('opus', 'medium') }
  await models.refresh('claude', '/a')
  await models.refresh('claude', '/b')
  assert.deepEqual(['/a', '/b'].map(at => models.find('claude', 'default', at)?.hint), ['chat.models.choice Claude Code Mythos 1', 'chat.models.choice Claude Code Opus 5.6'])
})

test('a project asks once, and the next start of Mango still knows', async () => {
  cli.answers = { '/a': claude('opus', 'medium') }
  await open().refresh('claude', '/a')
  await open().refresh('claude', '/a')
  assert.deepEqual(cli.asked, ['claude /a'])
  assert.equal(open().real('claude', 'default', '/a'), 'opus')
  await open().refresh('claude', '/b')
  assert.deepEqual(cli.asked, ['claude /a', 'claude /b'], 'fresh here says nothing about another project')
})

test('a CLI that does not answer is not asked each time, until it was installed or updated', async () => {
  const models = open()
  for (let i = 0; i < 3; i++) await models.refresh('claude', '/a')
  for (let i = 0; i < 3; i++) await models.refreshHere('opencode')
  assert.deepEqual(cli.asked, ['claude /a', 'opencode '])
  models.forget('claude')
  await models.refresh('claude', '/a')
  assert.equal(cli.asked.length, 3)
})

test('a CLI that does not say what it runs is believed for a while', async () => {
  cli.answers = { '/a': claude('opus', 'medium').map(({ runs: _, ...m }) => m) }
  const models = open()
  await models.refresh('claude', '/a')
  await models.refresh('claude', '/a')
  assert.equal(cli.asked.length, 1)
  assert.equal(models.real('claude', 'default', '/a'), 'default')
})

test('a free model says so on a button', async () => {
  cli.answers = { '/a': [{ id: 'default', label: 'Default', runs: 'opencode/hy4-flash-free' }, { id: 'opencode/hy4-flash-free', label: 'Hy4.1 flash Free' }] }
  const models = open()
  await models.refresh('opencode', '/a')
  assert.equal(models.name('opencode', 'default', '/a'), 'Hy4.1 flash Free')
  assert.equal(models.label('opencode', 'opencode/gone-1.5-free', '/a'), 'Gone 1.5 Free')
})
