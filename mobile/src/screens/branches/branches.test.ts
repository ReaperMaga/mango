import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Thread } from '~/types/chat'
import type { GitOperation, GitOperationKind } from '~/types/ipc'
import type { Translate } from '@/i18n'
import { translate } from '@/i18n/translate'
import { DIFF_TRUNCATED } from '@/remote/git'
import { UnmergedError, type BranchList, type LocalBranch } from '@/remote/gitBatch'
import type { BranchRow } from './rows'

vi.mock('@/remote', () => ({ backend: {} }))
vi.mock('@/state/envs', () => ({ useEnvs: { getState: () => ({ byId: () => ({ id: 'h1' }) }) } }))
vi.mock('@/remote/chatSync', () => ({ attachRemoteChats: vi.fn(), noteSaved: vi.fn() }))
const removing = vi.hoisted(() => ({ deleteBranch: vi.fn(), listBranches: vi.fn() }))
vi.mock('@/remote/gitBatch', async original => ({ ...await original<object>(), ...removing }))

const { useThreads } = await import('@/state/threads')
const { usePrefs } = await import('@/state/prefs')
const { branchActions, branchLine, branchMeta, clearable, clearedText, hereActions, resultLines, typedName } = await import('./rows')
const { abortWords, headline, parts, progress, question, sideNames, sides, unready } = await import('./merging')
const { clearBranches, forgetWorktree, leftToClear, removeBranch } = await import('./work')
const { chatForConflicts, solveConflicts } = await import('./solve')

const tr: Translate = (key, params, count) => translate('en', key, params, count)
const SHOP = 'env://h1/dev/home/agent/shop'
const TREE = 'env://h1/dev/home/agent/shop.worktrees/fix'

const branch = (name: string, over: Partial<LocalBranch> = {}): LocalBranch =>
  ({ name, isCurrent: false, upstream: null, upstreamGone: false, ahead: 0, behind: 0, time: 1, subject: 'x', worktree: null, ...over })
const tree = (over: Partial<NonNullable<LocalBranch['worktree']>> = {}) => ({ path: TREE, isMain: false, locked: false, gone: false, ...over })
const listOf = (local: LocalBranch[], remotes = ['origin']): BranchList => ({ current: local.find(b => b.isCurrent)?.name ?? null, local, remote: [], remotes })
const here = (list: BranchList, operation: Parameters<typeof hereActions>[1] = null) =>
  Object.fromEntries(hereActions(list, operation).map(a => [a.id, [tr(...a.label), a.why ? tr(...a.why) : null]]))
const offered = (row: BranchRow, current: string | null, operation: GitOperationKind | null) => branchActions(row, current, operation, tr).flat().map(a => [a.id, a.why ? tr(...a.why) : null])

describe('the branch checked out', () => {
  it('updates from its upstream and pushes, with the counts', () => {
    const list = listOf([branch('main', { isCurrent: true, upstream: 'origin/main', ahead: 2, behind: 1 })])
    expect(here(list)).toEqual({ update: ['Update from origin/main', null], fetch: ['Fetch', null], push: ['Push', null], new: ['New branch…', null] })
    expect(hereActions(list, null).map(a => a.count && tr(...a.count))).toEqual(['1 commit', undefined, '2 commits', undefined])
  })
  it('says why something can\'t run', () => {
    expect(here(listOf([branch('main', { isCurrent: true })]))).toMatchObject({ update: ['Update', 'This branch tracks no remote branch yet'], push: ['Publish', null] })
    expect(here(listOf([branch('main', { isCurrent: true })], []))).toMatchObject({ update: ['Update', tr('m.git.noRemote')], fetch: ['Fetch', tr('m.git.noRemote')], push: ['Publish', tr('m.git.noRemote')] })
    expect(here(listOf([branch('main', { isCurrent: true, upstream: 'origin/x', upstreamGone: true })])).update![1]).toBe('origin/x deleted on remote')
  })
  it('knows a detached HEAD and a branch without a commit', () => {
    expect(here(listOf([branch('main')]))).toMatchObject({ update: ['Update', tr('m.git.noBranch')], fetch: ['Fetch', null], push: ['Push', tr('m.git.noBranch')], new: ['New branch…', null] })
    expect(here(listOf([branch('main', { isCurrent: true, time: 0, subject: '' })])).push).toEqual(['Publish', 'No commits yet'])
  })
  it('leaves the folder alone while something is in progress', () => {
    const list = listOf([branch('main', { isCurrent: true, upstream: 'origin/main' })])
    expect(here(list, 'merge')).toMatchObject({ update: [expect.anything(), tr('m.git.finishFirst')], fetch: ['Fetch', null], push: ['Push', null], new: [expect.anything(), tr('m.git.finishFirst')] })
    // A stopped rebase stands on no branch: that one can't be left before it is over.
    expect(here(listOf([branch('main')]), 'rebase')).toMatchObject({ update: [expect.anything(), tr('m.git.finishFirst')], push: ['Push', tr('m.git.finishFirst')] })
  })
})

describe('a branch', () => {
  it('offers the desktop\'s actions in its order', () => {
    expect(offered({ kind: 'local', b: branch('x') }, 'main', null)).toEqual([
      ['checkout', null], ['newFrom', null], ['merge', null], ['rebase', null], ['rename', null], ['delete', null],
    ])
    expect(offered({ kind: 'remote', b: { name: 'origin/x', remote: 'origin', time: 1, subject: '' } }, 'main', null).map(a => a[0])).toEqual(['checkout', 'newFrom', 'merge', 'rebase'])
  })
  it('keeps the one checked out', () => {
    expect(offered({ kind: 'local', b: branch('main', { isCurrent: true }) }, 'main', null)).toEqual([
      ['newFrom', null], ['rename', null], ['delete', 'Switch to another branch first'],
    ])
  })
  it('goes to the worktree that has it', () => {
    expect(offered({ kind: 'local', b: branch('x', { worktree: tree() }) }, 'main', null).map(a => a[0])).toEqual(['goToTree', 'newFrom', 'merge', 'rebase', 'rename', 'delete'])
    // The project's own folder never goes with a branch.
    expect(offered({ kind: 'local', b: branch('x', { worktree: tree({ path: SHOP, isMain: true }) }) }, 'main', null).at(-1)).toEqual(['delete', 'Checked out in Project folder'])
    // One whose folder is gone is no place to go to.
    expect(offered({ kind: 'local', b: branch('x', { worktree: tree({ gone: true }) }) }, 'main', null)[0]).toEqual(['checkout', null])
  })
  it('merges into nothing on a detached HEAD, and stops while something is in progress', () => {
    expect(offered({ kind: 'local', b: branch('x') }, null, null).map(a => a[0])).toEqual(['checkout', 'newFrom', 'rename', 'delete'])
    expect(offered({ kind: 'local', b: branch('x') }, 'main', 'rebase').filter(a => a[1]).map(a => a[0])).toEqual(['checkout', 'newFrom', 'merge', 'rebase'])
  })
  it('has a second line only when it matters', () => {
    const line = (over: Partial<LocalBranch>) => branchLine({ kind: 'local', b: branch('x', over) }, tr)
    expect(line({})).toBe('')
    expect(line({ upstream: 'origin/x' })).toBe('')
    expect(line({ upstream: 'origin/x', ahead: 2, behind: 1 })).toBe('2 ahead · 1 behind')
    expect(line({ upstream: 'origin/x', ahead: 2, isCurrent: true })).toBe('')
    expect(line({ worktree: tree(), upstream: 'origin/x', upstreamGone: true })).toBe('Checked out in fix · origin/x deleted on remote')
    expect(line({ worktree: tree({ path: SHOP, isMain: true }) })).toBe('Checked out in Project folder')
  })
  it('says where it stands in its sheet', () => {
    expect(branchMeta({ kind: 'local', b: branch('x', { isCurrent: true }) }, tr, () => '3 hours ago')).toBe('Current branch · not published · 3 hours ago')
    expect(branchMeta({ kind: 'local', b: branch('x', { upstream: 'origin/x', time: 0 }) }, tr, () => '3h')).toBe('tracks origin/x')
  })
  it('types spaces as dashes', () => expect(typedName('fix the  login')).toBe('fix-the-login'))
})

describe('deleting', () => {
  const chat = (id: string, over: Partial<Thread> = {}) => ({ id, projectPath: SHOP, title: id, agent: 'claude', model: '', mode: 'ask', status: 'done', messages: [], createdAt: 1, updatedAt: 1, seen: true, ...over }) as Thread
  const git = {} as Parameters<typeof removeBranch>[0]
  beforeEach(() => {
    removing.deleteBranch.mockReset().mockResolvedValue(null)
    useThreads.setState({ threads: {}, elsewhere: {}, queue: {} })
  })

  it('leaves the current branch, the long-lived ones and the project folder\'s', () => {
    const local = [branch('work', { isCurrent: true }), branch('main'), branch('trunk'), branch('develop'), branch('master'), branch('a'), branch('b', { worktree: tree() }), branch('c', { worktree: tree({ isMain: true }) })]
    expect(clearable(local).go.map(b => b.name)).toEqual(['a', 'b'])
    expect(clearable(local).stay.map(b => b.name)).toEqual(['work', 'main', 'trunk', 'develop', 'master', 'c'])
  })

  it('refuses while a chat works in the folder or in the worktree that would go', async () => {
    useThreads.setState({ threads: { a: chat('a', { worktree: TREE, status: 'running' }) } })
    await expect(removeBranch(git, SHOP, branch('fix', { worktree: tree() }), false, tr)).rejects.toThrow('A chat is still working in its worktree /home/agent/shop.worktrees/fix')
    await expect(removeBranch(git, SHOP, branch('other'), false, tr)).resolves.toBe(false)
    useThreads.setState({ threads: { a: chat('a', { status: 'waiting' }) } })
    await expect(removeBranch(git, SHOP, branch('other'), false, tr)).rejects.toThrow(tr('m.git.folderBusy'))
    expect(removing.deleteBranch).toHaveBeenCalledTimes(1)
  })

  it('takes a worktree along only when the question named it, and sends its chats home', async () => {
    useThreads.setState({ threads: { a: chat('a', { worktree: TREE }), b: chat('b') } })
    await removeBranch(git, SHOP, branch('other'), false, tr)
    expect(removing.deleteBranch).toHaveBeenLastCalledWith(git, SHOP, 'other', false, false)
    removing.deleteBranch.mockResolvedValue(TREE)
    await expect(removeBranch(git, SHOP, branch('fix', { worktree: tree() }), true, tr)).resolves.toBe(true)
    expect(removing.deleteBranch).toHaveBeenLastCalledWith(git, SHOP, 'fix', true, true)
    expect(useThreads.getState().threads.a!.worktree).toBeNull()
    forgetWorktree('env://h1/dev/none')
  })

  it('goes on past a branch that can\'t go, and says what is left', async () => {
    removing.deleteBranch.mockImplementation(async (_g, _p, name: string) => {
      if (name === 'b') throw new UnmergedError('not fully merged', 'b')
      if (name === 'c') throw new Error('locked')
      return name === 'd' ? TREE : null
    })
    const all = ['a', 'b', 'c', 'd'].map(n => branch(n))
    const done = await clearBranches(git, SHOP, all, false, tr, e => (e as Error).message)
    expect(done).toEqual({ deleted: ['a', 'd'], unmerged: ['b'], failed: [{ name: 'c', why: 'locked' }], trees: 1 })
    expect(clearedText(done, tr)).toBe('Deleted 2 branches and 1 worktree. 1 branch has commits not merged anywhere else.\nc: locked')
    expect(clearedText({ deleted: ['a'], unmerged: [], failed: [], trees: 0 }, tr)).toBe('Deleted 1 branch.')
    expect(clearedText({ deleted: [], unmerged: [], failed: [{ name: 'c', why: 'locked' }], trees: 0 }, tr)).toBe('1 branch could not be deleted.\nc: locked')
  })

  it('asks again only about what is still there', async () => {
    const [a, b, c, main] = ['a', 'b', 'c', 'main'].map(n => branch(n)) as [LocalBranch, LocalBranch, LocalBranch, LocalBranch]
    const names = (left: Awaited<ReturnType<typeof leftToClear>>) => left && [left.local, left.unmerged].map(l => l?.map(x => x.name) ?? null)
    const done = { deleted: ['a'], unmerged: [] as string[], failed: [{ name: 'c', why: 'locked' }], trees: 0 }
    removing.listBranches.mockResolvedValue(listOf([c, main]))
    expect(names(await leftToClear(git, SHOP, [a, c, main], done))).toEqual([['c', 'main'], null])
    // The branch went, only its worktree stayed.
    removing.listBranches.mockResolvedValue(listOf([main]))
    expect(await leftToClear(git, SHOP, [a, c, main], done)).toBeNull()
    removing.listBranches.mockResolvedValue(listOf([b, c, main]))
    expect(names(await leftToClear(git, SHOP, [a, b, c, main], { ...done, unmerged: ['b'] }))).toEqual([['b', 'c', 'main'], ['b']])
    removing.listBranches.mockRejectedValue(new Error('offline'))
    expect(names(await leftToClear(git, SHOP, [a, c, main], done))).toEqual([['c', 'main'], null])
  })

  it('parts a sentence from what is under it', () => {
    expect(resultLines('Pulled 3 commits into main.\n12 files changed')).toEqual({ title: 'Pulled 3 commits into main.', detail: '12 files changed' })
    expect(resultLines('Pushed.')).toEqual({ title: 'Pushed.', detail: '' })
  })
})

describe('something in progress', () => {
  const op = (over: Partial<GitOperation>): GitOperation => ({ kind: 'merge', branch: 'main', incoming: 'x', commit: null, subject: null, step: null, steps: null, message: null, ...over })
  const title = (over: Partial<GitOperation>) => tr(...headline(op(over)))

  it('says what it is', () => {
    expect(title({})).toBe('Merging x into main')
    expect(title({ incoming: null })).toBe('Merging into main')
    expect(title({ branch: null })).toBe('Merge in progress')
    expect(title({ kind: 'rebase' })).toBe('Rebasing main onto x')
    expect(title({ kind: 'rebase', branch: null })).toBe('Rebase in progress')
    expect(title({ kind: 'cherry-pick', commit: 'abc1234' })).toBe('Cherry-picking abc1234 onto main')
    expect(title({ kind: 'revert', commit: 'abc1234', branch: null })).toBe('Reverting abc1234')
    expect(progress(op({ kind: 'rebase', step: 2, steps: 3, subject: 'Fix it' }), tr)).toBe('Step 2 of 3 · Fix it')
    expect(progress(op({ subject: 'x' }), tr)).toBe('')
  })
  it('sets the names apart from the words', () => {
    expect(parts(tr, headline(op({})))).toEqual([{ text: 'Merging ', value: false }, { text: 'x', value: true }, { text: ' into ', value: false }, { text: 'main', value: true }])
  })
  it('names a rebase\'s sides as the desktop does', () => {
    expect(Object.values(sides('merge')).map(k => tr(k))).toEqual(['Use yours', 'Use theirs'])
    expect(Object.values(sides('rebase')).map(k => tr(k))).toEqual(['Use base', 'Use commit'])
  })
  it('says what stands behind each side: the branches, or the commit being applied', () => {
    const o = { branch: 'feat/orders', incoming: 'feat/pricing', commit: '1a2b3c4', subject: 'Reserve stock' }
    expect(sideNames({ ...o, kind: 'merge' })).toEqual({ ours: 'feat/orders', theirs: 'feat/pricing' })
    expect(sideNames({ ...o, kind: 'rebase' })).toEqual({ ours: 'feat/pricing', theirs: '1a2b3c4 Reserve stock' })
    expect(sideNames({ ...o, kind: 'cherry-pick' })).toEqual({ ours: 'feat/orders', theirs: '1a2b3c4 Reserve stock' })
    expect(sideNames({ kind: 'merge', branch: null, incoming: null, commit: null, subject: null })).toEqual({ ours: '', theirs: '' })
  })
  it('asks before it aborts, in every language and for every kind', () => {
    for (const locale of ['en', 'de', 'ru'] as const) {
      for (const kind of ['merge', 'rebase', 'cherry-pick', 'revert'] as const) {
        const asked = question(translate(locale, abortWords(kind).ask))
        expect(asked.title).toMatch(/\?$/)
        expect(asked.message).toBeTruthy()
      }
    }
  })
})

describe('marking a file resolved', () => {
  it('asks while markers are left, and for a side where the file is taken whole', () => {
    const marked = 'diff --cc a\n++<<<<<<< HEAD\n +a\n++=======\n+ b\n++>>>>>>> side\n'
    expect([unready(marked, false, false), unready(marked, true, true), unready('+a\n', false, false)]).toEqual([{ markers: 1 }, { markers: 1 }, null])
    expect([unready('', true, false), unready('', true, true)]).toEqual(['noSide', null])
    // What a cut off diff holds further down nobody knows.
    expect([unready(`+a\n${DIFF_TRUNCATED}\n`, false, false), unready(`+a\n${DIFF_TRUNCATED}\n`, false, true)]).toEqual(['noSide', null])
  })
})

describe('asking an agent', () => {
  const chat = (id: string, over: Partial<Thread> = {}) => ({ id, projectPath: SHOP, title: id, agent: 'claude', model: '', mode: 'ask', status: 'done', messages: [], createdAt: 1, updatedAt: 1, seen: true, ...over }) as Thread
  const none = { threads: {}, elsewhere: {} }
  const operation = { kind: 'merge', branch: 'fix', incoming: 'side', commit: null, subject: null, step: null, steps: null, message: null, revs: null } as const
  const ok = (out: string) => ({ code: 0, out, err: '', truncated: false })
  const git = {
    gitBatch: vi.fn(async () => [ok('/home/agent\n')]),
    gitOperation: vi.fn(async () => ({ ...operation })),
    gitWorktrees: vi.fn(async () => ({ worktrees: [{ path: SHOP, branch: 'main', isMain: true }, { path: TREE, branch: 'fix', isMain: false }], branches: [] })),
    agentsInstalled: vi.fn(async () => ['codex' as const]),
  }
  const send = vi.fn(async () => {})
  beforeEach(() => {
    send.mockClear()
    useThreads.setState({ ...none, queue: {}, send })
  })

  it('goes to the latest chat in the folder that can be written in', () => {
    const threads = Object.fromEntries([
      chat('old'), chat('new', { updatedAt: 5 }), chat('tree', { updatedAt: 9, worktree: TREE }), chat('put-away', { updatedAt: 9, archived: true }),
      chat('sub', { updatedAt: 9, parentId: 'old' }), chat('waits', { updatedAt: 9, awaitingWorktree: true }), chat('away', { updatedAt: 9 }),
    ].map(t => [t.id, t]))
    const elsewhere = { away: {} as never }
    expect(chatForConflicts({ threads, elsewhere }, SHOP)?.id).toBe('new')
    expect(chatForConflicts({ threads, elsewhere }, TREE)?.id).toBe('tree')
    expect(chatForConflicts(none, SHOP)).toBeNull()
  })

  it('starts a chat of the project in the worktree when there is none', async () => {
    const id = await solveConflicts(git, TREE, operation, ['shop.worktrees/fix/a.ts'], tr)
    expect(useThreads.getState().threads[id]).toMatchObject({ projectPath: SHOP, worktree: TREE, agent: 'codex', branch: 'fix' })
    const [to, text] = send.mock.calls[0] as unknown as [string, string]
    expect(to).toBe(id)
    // The path as the agent sees it from its folder.
    expect(text).toContain('I\'m merging `side` into `fix`')
    expect(text).toContain('the conflict in `a.ts`')
  })

  it('asks about one file, also when nothing is in progress', async () => {
    useThreads.setState({ threads: { here: chat('here') } })
    expect(await solveConflicts(git, SHOP, null, ['a.ts', 'b.ts'], tr, ['b.ts'])).toBe('here')
    const [, text] = send.mock.calls[0] as unknown as [string, string]
    expect(text).toContain('My git merge stopped on conflicts')
    expect(text).toContain('the conflict in `b.ts`')
  })

  it('makes no chat where no agent is installed', async () => {
    git.agentsInstalled.mockResolvedValueOnce([])
    usePrefs.setState({ defaultAgent: 'claude' })
    await expect(solveConflicts(git, SHOP, operation, ['a'], tr)).rejects.toThrow(tr('m.tools.noAgents'))
    expect(useThreads.getState().threads).toEqual({})
    expect(send).not.toHaveBeenCalled()
  })
})
