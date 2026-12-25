import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitFile } from '@/remote/git'
import type { Changes } from '@/remote/gitBatch/changes'
import type { GitCommand } from '@/remote/gitBatch'
import { runPreview, type PreviewRepo } from '@/remote/gitBatch/preview'
import { useCommitDrafts } from '@/state/commitDrafts'
import { usePrefs } from '@/state/prefs'
import { createChanges } from './folder'
import { discardable, sections } from './rows'

const file = (path: string, index: string | null, worktree: string | null, more: Partial<GitFile> = {}): GitFile => ({ path, origPath: null, index, worktree, conflicted: false, ...more })
const known = (files: GitFile[]): Changes => ({ oid: 'a', branch: 'main', upstream: null, ahead: 0, behind: 0, files, staged: new Map([['a.ts', { additions: 1, deletions: 0 }]]), unstaged: new Map([['a.ts', { additions: 0, deletions: 4 }]]) })

describe('the sections', () => {
  const c = known([
    file('new.ts', null, '?'), file('a.ts', 'M', 'M'), file('b.ts', null, 'D'), file('z.ts', null, 'U', { conflicted: true }),
    file('moved.ts', 'R', null, { origPath: 'old.ts' }), file('lib/', null, '?'),
  ])
  it('has a partly staged file in both, each with its own size, and conflicts apart', () => {
    const { conflicts, staged, changes } = sections(c)
    expect(conflicts.map(r => [r.path, r.kind, r.side])).toEqual([['z.ts', 'conflicted', 'changes']])
    expect(staged.map(r => [r.path, r.kind, r.additions, r.deletions, r.partly])).toEqual([['a.ts', 'modified', 1, 0, true], ['moved.ts', 'renamed', null, null, false]])
    expect(changes.map(r => [r.path, r.kind])).toEqual([['a.ts', 'modified'], ['b.ts', 'deleted'], ['new.ts', 'untracked'], ['lib/', 'untracked']])
    expect(changes[0]).toMatchObject({ additions: 0, deletions: 4 })
    expect(staged[1]!.from).toBe('old.ts')
  })
  it('says when the filter hides a file of the commit', () => {
    expect(sections(c, 'A.TS')).toMatchObject({ hiddenCommitFiles: true, staged: [{ path: 'a.ts' }], changes: [{ path: 'a.ts' }] })
    expect(sections(known([file('a.ts', 'M', null), file('b.ts', null, 'M')]), 'a.ts').hiddenCommitFiles).toBe(false)
    expect(sections(known([file('a.ts', null, 'M'), file('b.ts', null, 'M')]), 'a.ts').hiddenCommitFiles).toBe(true)
  })
  it('never counts a conflict or a nested repository among what is discarded', () => {
    expect(discardable(c.files).map(f => f.path)).toEqual(['new.ts', 'a.ts', 'b.ts'])
  })
})

describe('a folder', () => {
  let repo: PreviewRepo
  let working: boolean
  let sent: GitCommand[][]
  let gate: Promise<void> | null
  let broken: string | null
  const P = 'env://h/dev/p'
  const make = () => createChanges({
    working: () => working,
    git: {
      async gitBatch(_path, commands, options) {
        if (options?.write) {
          sent.push([...commands])
          await gate
          if (broken) return [{ code: 1, out: '', err: broken, truncated: false }]
        }
        return runPreview(repo, commands, options)
      },
      gitPush: async () => { repo.ahead = 0; return 'pushed' },
    },
  })
  beforeEach(() => {
    usePrefs.setState({ locale: 'en' })
    const change = (path: string) => ({ path, kind: 'modified' as const, staged: false, additions: 1, deletions: 0 })
    repo = { branch: 'main', branches: ['main'], ahead: 0, behind: 0, upstream: true, empty: false, diffs: {}, changes: ['a', 'b', 'c'].map(change) }
    working = false
    sent = []
    gate = null
    broken = null
  })
  const stagedOf = (c: ReturnType<typeof make>) => c.store.getState().folders[P]!.known!.files.filter(f => f.index).map(f => f.path)

  it('sends presses made while git works as one call, and a read from before never undoes them', async () => {
    const c = make()
    await c.refresh(P)
    let open = () => {}
    gate = new Promise((done) => { open = done })
    const early = c.refresh(P)
    const marks = [c.mark(P, 'stage', ['a']), c.mark(P, 'stage', ['b']), c.mark(P, 'stage', ['c']), c.mark(P, 'unstage', ['b'])]
    await early
    expect(c.store.getState().folders[P]!.pending).toHaveLength(4)
    open()
    expect(await Promise.all(marks)).toEqual([true, true, true, true])
    expect(sent.map(b => b[0]!.args.join(' '))).toEqual(['add -A -- a b c', 'restore --staged -- b'])
    await vi.waitFor(() => expect(stagedOf(c)).toEqual(['a', 'c']))
  })

  it('refuses while a chat works in the folder, before anything runs', async () => {
    const c = make()
    await c.refresh(P)
    working = true
    const done = vi.fn()
    expect(await c.mark(P, 'discard', ['a'])).toBe(false)
    expect(await c.commit(P, { message: 'x', all: true }, done)).toBe(false)
    expect(sent).toEqual([])
    expect(done).not.toHaveBeenCalled()
    expect(c.store.getState().folders[P]!.notice!.text()).toContain('A chat is still working in this folder')
  })

  it('does not commit when a file pressed just before could not be staged', async () => {
    const c = make()
    await c.refresh(P)
    broken = 'index.lock exists'
    const mark = c.mark(P, 'stage', ['a'])
    const done = vi.fn()
    expect(await c.commit(P, { message: 'x' }, done)).toBe(false)
    expect(await mark).toBe(false)
    expect(sent).toHaveLength(1)
    expect(c.store.getState().folders[P]!.notice!.text()).toBe('index.lock exists')
  })

  it('runs a step of a merge after what was pressed, with nothing beside it, and reads before it is over', async () => {
    const c = make()
    await c.refresh(P)
    const busy = () => c.store.getState().folders[P]!.busy
    const order: string[] = []
    const mark = c.mark(P, 'stage', ['a']).then(() => { order.push('staged') })
    const step = c.step(P, async () => {
      order.push('step')
      expect(busy()).toBe('step')
      expect(await c.mark(P, 'stage', ['b'])).toBe(false)
      expect(await c.commit(P, { message: 'x' }, () => {})).toBe(false)
      repo.changes = repo.changes.filter(x => x.path !== 'c')
      return 'done'
    })
    expect(await step).toBe('done')
    await mark
    expect(order).toEqual(['staged', 'step'])
    expect([busy(), c.store.getState().folders[P]!.known!.files.map(f => f.path)]).toEqual([null, ['a', 'b']])
    await expect(c.step(P, async () => { throw new Error('no') })).rejects.toThrow('no')
    working = true
    const run = vi.fn(async () => {})
    await expect(c.step(P, run)).rejects.toThrow('A chat is still working in this folder')
    expect([busy(), run.mock.calls.length]).toEqual([null, 0])
  })

  it('commits only what is staged, then pushes', async () => {
    const c = make()
    await c.refresh(P)
    await c.mark(P, 'stage', ['a'])
    const done = vi.fn()
    expect(await c.commit(P, { message: 'x', push: true }, done)).toBe(true)
    expect(done).toHaveBeenCalledOnce()
    expect(repo.changes.map(x => x.path)).toEqual(['b', 'c'])
    const { text } = c.store.getState().folders[P]!.notice!
    expect(text()).toMatch(/^Committed [0-9a-f]{7}\. Pushed 1 commit to origin\/main\.$/)
    // It is still there when the language changes.
    const { locale } = usePrefs.getState()
    usePrefs.setState({ locale: 'de' })
    try { expect(text()).toMatch(/[0-9a-f]{7}.*1 Commit nach origin\/main gepusht\.$/) } finally { usePrefs.setState({ locale }) }
  })
})

describe('commit messages', () => {
  const d = () => useCommitDrafts.getState()
  beforeEach(() => useCommitDrafts.setState({ drafts: {}, offered: {} }))

  it('are kept per folder until that text is committed', () => {
    d().set('a', 'one')
    d().set('b', 'two')
    d().committed('a', 'an older text')
    expect(d().drafts).toEqual({ a: 'one', b: 'two' })
    d().committed('a', ' one ')
    expect(d().drafts).toEqual({ b: 'two' })
  })

  it('take a merge\'s message once, never over one\'s own, and lose it with the merge', () => {
    d().offer('a', 'Merge x')
    expect(d().drafts.a).toBe('Merge x')
    d().set('a', '')
    d().offer('a', 'Merge x')
    expect(d().drafts.a).toBeUndefined()
    d().offer('b', 'Merge y')
    d().offer('b', null)
    expect(d().drafts.b).toBeUndefined()
    d().set('c', 'mine')
    d().offer('c', 'Merge z')
    d().offer('c', null)
    expect(d().drafts.c).toBe('mine')
  })
})
