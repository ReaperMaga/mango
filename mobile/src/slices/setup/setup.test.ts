import { describe, expect, it, vi } from 'vitest'
import type { CoordinatorCheck } from '~/types/ipc'
import type { SliceRun } from '~/types/slices'
import type { AgentAuth } from '@/remote/auth'
import { sliceRuns } from '../../../../tests/fixtures/sliceRuns'
import { EMPTY_DRAFT, readDraft, runFrom, settingsOf, type DraftDefaults } from './draft'
import { obstacles, type GitFacts, type SetupFacts } from './obstacles'

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }))

const claude = { agent: 'claude' as const, model: 'opus', effort: null }
const codex = { agent: 'codex' as const, model: 'gpt', effort: 'high' }
const usual: DraftDefaults = { builder: claude, agents: ['claude', 'codex'], models: a => (a === 'codex' ? [{ id: 'gpt' }] : [{ id: 'opus' }, { id: 'sonnet' }]) }
const last = (): SliceRun => ({ ...sliceRuns(1000).done, settings: { builder: codex, reviewer: claude, planner: null, atOnce: 2, askFirst: false, newBranch: null, mode: 'auto' } })

describe('what a goal starts with', () => {
  it('has another model read what one builds, and shows the plan first', () => {
    expect(settingsOf(EMPTY_DRAFT, usual)).toMatchObject({ builder: claude, reviewer: { agent: 'codex', model: 'gpt' }, atOnce: 3, askFirst: true, newBranch: null, mode: 'auto' })
    expect(settingsOf(EMPTY_DRAFT, { ...usual, agents: ['claude'] }).reviewer).toMatchObject({ agent: 'claude', model: 'sonnet' })
  })

  it('goes on as the last run was set, until something is chosen here', () => {
    expect(settingsOf(EMPTY_DRAFT, { ...usual, last: last() })).toMatchObject({ builder: codex, reviewer: claude, atOnce: 2, askFirst: false })
    // The reviewer of that run was picked beside its builder.
    expect(settingsOf({ ...EMPTY_DRAFT, builder: claude }, { ...usual, last: last() }).reviewer.agent).toBe('codex')
    expect(settingsOf({ ...EMPTY_DRAFT, askFirst: true, atOnce: 5 }, { ...usual, last: last() })).toMatchObject({ askFirst: true, atOnce: 5 })
  })

  it('names a new branch by the goal while nobody typed one', () => {
    const goal = 'Export the orders'
    expect(settingsOf({ ...EMPTY_DRAFT, goal, branch: '' }, usual).newBranch).toBe('feat/export-orders')
    expect(settingsOf({ ...EMPTY_DRAFT, goal, branch: ' feat/csv ' }, usual).newBranch).toBe('feat/csv')
  })

  it('takes over the commands that worked', () => {
    const before = last()
    before.project = [{ command: 'pnpm test', state: 'works' }, { command: 'pnpm lint', state: 'broken' }]
    const run = runFrom('o-1', 'env://h/i/home/agent/x', { ...EMPTY_DRAFT, goal: '  Do it ' }, settingsOf(EMPTY_DRAFT, usual), before, 5)
    expect(run).toMatchObject({ id: 'o-1', goal: 'Do it', status: 'draft', format: 3 })
    expect(run.project.map(p => p.command)).toEqual(['pnpm test'])
  })

  it('reads any saved draft', () => {
    expect(readDraft(null)).toEqual(EMPTY_DRAFT)
    expect(readDraft({ goal: 7, attachments: 'x', builder: { agent: 'claude' }, atOnce: '3', branch: 1 })).toEqual(EMPTY_DRAFT)
    expect(readDraft({ goal: 'a', builder: { agent: 'codex', model: 'gpt', effort: 'high' }, branch: '' })).toMatchObject({ goal: 'a', builder: codex, branch: '' })
  })
})

describe('what stands in the way', () => {
  const settings = settingsOf(EMPTY_DRAFT, usual)
  const git: GitFacts = { repo: true, branch: 'main', commit: true, busy: false, dirty: 0 }
  const check: CoordinatorCheck = { node: 'v22.0.0', nodeOk: true, clis: { claude: true, codex: true, opencode: false }, gh: 'ready' }
  const auth = [{ agent: 'claude', installed: true, loggedIn: true }, { agent: 'codex', installed: true, loggedIn: true }] as AgentAuth[]
  const facts: SetupFacts = { git, check, auth }
  const kinds = (change: Partial<SetupFacts>, own = settings) => obstacles(own, { ...facts, ...change }).map(o => ('agent' in o ? `${o.kind} ${o.agent}` : o.kind))

  it('is nothing when all is there, nor what could not be read', () => {
    expect(kinds({})).toEqual([])
    expect(kinds({ git: null, check: null, auth: null })).toEqual([])
  })

  it('is each thing that is missing', () => {
    expect(kinds({ open: 'o-1' })).toEqual(['run'])
    expect(kinds({ git: { ...git, repo: false, branch: null, commit: false } })).toEqual(['no-git'])
    expect(kinds({ git: { ...git, commit: false } })).toEqual(['empty'])
    expect(kinds({ git: { ...git, busy: true } })).toEqual(['busy'])
    expect(kinds({ check: { ...check, nodeOk: false } })).toEqual(['node'])
    expect(kinds({ check: { ...check, clis: { ...check.clis, codex: false } } })).toEqual(['install codex'])
    expect(kinds({ auth: [auth[0]!, { ...auth[1]!, loggedIn: false }] })).toEqual(['signIn codex'])
  })

  it('lets a detached head pass with a branch of its own, and no branch with a bad name', () => {
    expect(kinds({ git: { ...git, branch: null } })).toEqual(['detached'])
    expect(kinds({ git: { ...git, branch: null } }, { ...settings, newBranch: 'feat/x' })).toEqual([])
    expect(kinds({}, { ...settings, newBranch: 'a..b' })).toEqual(['branch'])
  })

  it('keeps a provider on the computers that have its key', () => {
    expect(kinds({}, { ...settings, builder: { ...claude, agent: 'deepseek' } })).toEqual(['provider deepseek'])
  })
})
