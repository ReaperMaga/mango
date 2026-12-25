import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { RunOptions, SshApi } from '@/ssh/types'
import { createSshBackend } from '../sshBackend'
import type { Env, RemoteBackend } from '../types'
import {
  checkoutBranch, checkoutCommit, checkoutRemote, createBranch, deleteBranch, describeFetch, describeSize, fetchRemote, listBranches, mergeBranch,
  parseRefs, pullBranch, rebaseOnto, renameBranch, switchAndPull, UnmergedError,
} from './branches'
import { parsePreviewGit, previewOperation, seedBranches, type PreviewGitState } from './branchesPreview'
import { readCommit, readGraph } from './graph'
import { abortOperation, conflictHistory, ConflictsError, continueOperation, skipOperation, takenWhole, takeSide } from './operation'
import { runPreview, type PreviewRepo } from './preview'
import { requestBlock } from './request'

const chats = vi.hoisted(() => ({ threads: {} as Record<string, object>, elsewhere: {} as Record<string, object> }))
vi.mock('@/state/threads', async () => ({
  isBusy: (await vi.importActual<typeof import('@/state/threadModel')>('@/state/threadModel')).isBusy,
  useThreads: { getState: () => chats },
}))
const { folderBusy } = await import('@/state/folderBusy')
const { clearBranches, leftToClear } = await import('@/screens/branches/work')

/* ---------- a scratch repository, reached by the real backend's own command lines ---------- */

const base = mkdtempSync(join(tmpdir(), 'mango-branches-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
const quiet = { ...process.env, HOME: base, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', LC_ALL: 'C', GIT_EDITOR: 'false' }
/** Every command that went over the "connection". The tests overlap: look for one's own repository in it. */
const sent: string[] = []
const sentTo = (r: Repo) => sent.filter(c => c.includes(basename(r.dir)))
/** What `git worktree remove` is refused with in a repository (its folder's name), instead of running. */
const refusals = new Map<string, string>()

const env: Env = {
  id: 'j', name: 'dev', addedAt: 0, endpoint: { host: 'h', port: 22, user: 'agent', keyId: 'k', hostKey: 'x' },
  joined: { instance: 'dev', sharedFrom: 'forge/dev', shareId: 's', expiresAt: null },
}
const real = createSshBackend({
  newId: () => 'run',
  ssh: {
    async run(_at: unknown, command: string, options?: RunOptions) {
      sent.push(command)
      const refusal = command.includes(' worktree remove ') && [...refusals].find(([name]) => command.includes(name))
      if (refusal) return { code: 128, stdout: '', stderr: refusal[1] }
      return new Promise((resolve) => {
        const child = execFile('bash', ['-c', command.replace('HOME=/home/agent', `HOME=${base}`)], { env: quiet, encoding: 'utf8', maxBuffer: 1 << 28 },
          (_failed, stdout, stderr) => resolve({ code: child.exitCode, stdout, stderr }))
        child.stdin!.on('error', () => {}).end(options?.stdin ?? '')
      })
    },
  } as unknown as SshApi,
})
real.setEnvLookup(() => env)

let made = 0
class Repo {
  readonly path: string
  constructor(readonly dir = join(base, `repo ${++made} [x]`), init = true) {
    this.path = `env://j/dev${dir}`
    if (!init) return
    mkdirSync(dir)
    this.git('init', '-q', '-b', 'main')
    this.identity()
  }
  identity() { for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false']]) this.git('config', k!, v!) }
  git(...args: string[]): string { return execFileSync('git', args, { cwd: this.dir, env: quiet, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
  write(file: string, text: string) { mkdirSync(dirname(join(this.dir, file)), { recursive: true }); writeFileSync(join(this.dir, file), text) }
  read(file: string): string { return readFileSync(join(this.dir, file), 'utf8') }
  has(file: string): boolean { return existsSync(join(this.dir, file)) }
  /** Writes the files, commits everything and gives the commit's id. */
  commit(message: string, files: Record<string, string> = {}): string {
    for (const [f, text] of Object.entries(files)) this.write(f, text)
    this.git('add', '-A')
    this.git('commit', '-q', '--allow-empty', '-m', message)
    return this.oid()
  }
  oid(rev = 'HEAD'): string { return this.git('rev-parse', rev).trim() }
  subjects(rev = 'HEAD'): string[] { return this.git('log', '--format=%s', rev).trim().split('\n') }
}

const refused = async (p: Promise<unknown>): Promise<Error> => {
  try { await p } catch (e) { return e as Error }
  throw new Error('It was not refused.')
}
const list = async (r: Repo) => (await listBranches(real, r.path)).local.map(b => b.name).toSorted()
/** `main` with one commit, `feat/x` one ahead of it. On `main`. */
function two(): Repo {
  const r = new Repo()
  r.commit('base', { 'a.txt': 'one\n' })
  r.git('switch', '-q', '-c', 'feat/x')
  r.commit('feature work', { 'b.txt': 'two\n' })
  r.git('switch', '-q', 'main')
  return r
}
/** A worktree of `r` on `branch`. */
function tree(r: Repo, branch: string): Repo {
  const dir = `${r.dir}.worktrees/${branch.replace('/', '-')}`
  r.git('worktree', 'add', '-q', dir, branch)
  return new Repo(dir, false)
}
/** A bare remote with `main`, a clone and somebody else's clone. */
function shared(): { r: Repo; other: Repo } {
  const seed = two()
  const bare = `${seed.dir} origin.git`
  execFileSync('git', ['clone', '-q', '--bare', seed.dir, bare], { env: quiet, stdio: 'ignore' })
  const clone = (name: string) => {
    execFileSync('git', ['clone', '-q', bare, `${seed.dir} ${name}`], { env: quiet, stdio: 'ignore' })
    const c = new Repo(`${seed.dir} ${name}`, false)
    c.identity()
    return c
  }
  return { r: clone('clone'), other: clone('other') }
}

it('knows a folder a chat is at work in, here or elsewhere', () => {
  const chat = (id: string, status: string, worktree?: string) => ({ id, status, projectPath: '/p', ...(worktree ? { worktree } : {}) })
  chats.threads = { a: chat('a', 'settled'), b: chat('b', 'waiting', '/w'), c: chat('c', 'settled', '/v') }
  expect(['/p', '/w', '/v'].map(folderBusy)).toEqual([false, true, false])
  chats.elsewhere = { a: {}, c: {} }
  expect(['/p', '/w', '/v', '/x'].map(folderBusy)).toEqual([true, true, true, false])
})

describe('what git prints', () => {
  it('reads the list\'s records', () => {
    const s = '\x1f'
    const { local, remote } = parseRefs([
      ['refs/heads/main', 'main', 'origin/main', 'ahead 2, behind 1', '1700000000', 'Fix the thing'], ['refs/heads/old', 'old', 'origin/old', 'gone', '1600000000', 'Old work'],
      ['refs/heads/solo', 'solo', '', '', '1500000000', ''], ['refs/remotes/origin/HEAD', 'origin/HEAD', '', '', '1700000000', 'x'],
      ['refs/remotes/origin/feature/a b', 'origin/feature/a b', '', '', '1650000000', 'Remote work'],
    ].map(f => f.join(s)).join('\n'), 'main')
    expect(local.map(b => [b.name, b.isCurrent, b.upstream, b.upstreamGone, b.ahead, b.behind, b.time])).toEqual([
      ['main', true, 'origin/main', false, 2, 1, 1_700_000_000_000], ['old', false, 'origin/old', true, 0, 0, 1_600_000_000_000], ['solo', false, null, false, 0, 0, 1_500_000_000_000],
    ])
    expect(remote).toEqual([{ name: 'origin/feature/a b', remote: 'origin', time: 1_650_000_000_000, subject: 'Remote work' }])
  })

  it('words sizes and fetches', () => {
    expect(describeSize('3\t1\tsrc/a.rs\n-\t-\timg.png\n10\t0\tdocs/{old => new}.md\n')).toBe('3 files changed, +13 \u22121')
    expect(describeSize('0\t0\ta\n')).toBe('1 file changed')
    const before = new Map([['refs/remotes/origin/main', 'a'], ['refs/remotes/origin/old', 'b']])
    expect(describeFetch(before, before)).toBe('Fetched. Nothing new on the remote.')
    expect(describeFetch(before, new Map([['refs/remotes/origin/main', 'c'], ['refs/remotes/origin/x', 'd'], ['refs/remotes/origin/y', 'e']])))
      .toBe('Fetched: 1 branch updated, 2 branches new, 1 branch removed.')
  })
})

// Every step starts a login shell and git: slow beside other tests, so they overlap, each in a repository of its own.
const SLOW = { timeout: 30_000, concurrent: true }

describe('branches of a real repository', SLOW, () => {
  it('lists them in one round trip, with the worktree that has one', async () => {
    const r = two()
    const w = tree(r, 'feat/x')
    r.git('worktree', 'lock', w.dir)
    const b = await listBranches(real, r.path)
    expect(sentTo(r)).toHaveLength(1)
    expect([b.current, b.remote, b.remotes]).toEqual(['main', [], []])
    expect(b.local.map(x => [x.name, x.isCurrent, x.subject, x.worktree])).toEqual(expect.arrayContaining([
      ['main', true, 'base', null], ['feat/x', false, 'feature work', { path: w.path, isMain: false, locked: true, gone: false }],
    ]))
    // From the worktree, the main folder has the other one.
    expect((await listBranches(real, w.path)).local.find(x => x.name === 'main')!.worktree).toMatchObject({ path: r.path, isMain: true })
  })

  it('shows the branch of a repository with no commit, and none on a detached HEAD', async () => {
    const r = new Repo()
    expect(await listBranches(real, r.path)).toMatchObject({ current: 'main', local: [{ name: 'main', isCurrent: true, time: 0 }] })
    await expect(mergeBranch(real, r.path, 'nope')).rejects.toThrow(/not something we can merge/)
    await createBranch(real, r.path, 'first', null, true)
    expect((await listBranches(real, r.path)).current).toBe('first')
    const at = r.commit('one')
    r.commit('two')
    await checkoutCommit(real, r.path, at)
    expect(r.oid()).toBe(at)
    expect(await listBranches(real, r.path)).toMatchObject({ current: null, local: [{ name: 'first', isCurrent: false }] })
    expect(await mergeBranch(real, r.path, 'first')).toBe('Merged 1 commit from first into HEAD.\n0 files changed')
    await expect(checkoutCommit(real, r.path, 'HEAD~1')).rejects.toThrow(/not a commit/)
  })

  it('makes them at a start point, with or without switching, odd names included', async () => {
    const r = two()
    await createBranch(real, r.path, 'spike', 'feat/x', false)
    expect([r.oid('spike'), (await listBranches(real, r.path)).current]).toEqual([r.oid('feat/x'), 'main'])
    const odd = "fix/ä's-$(id)-#1;x"
    await createBranch(real, r.path, odd, null, true)
    expect((await listBranches(real, r.path)).current).toBe(odd)
    await checkoutBranch(real, r.path, 'main')
    await renameBranch(real, r.path, odd, `${odd}&2`)
    expect(await deleteBranch(real, r.path, `${odd}&2`, false, false)).toBeNull()
    expect(await list(r)).toEqual(['feat/x', 'main', 'spike'])
    await expect(createBranch(real, r.path, 'spike', null, false)).rejects.toThrow(/already exists/)
    const before = sentTo(r).length
    for (const bad of ['', '-D', '--force', 'bad name', 'a..b', 'x~1', '@{u}', 'a.lock', 'HEAD:x', '/a']) {
      for (const act of [
        () => createBranch(real, r.path, bad, null, false), () => checkoutBranch(real, r.path, bad), () => checkoutRemote(real, r.path, bad), () => mergeBranch(real, r.path, bad),
        () => rebaseOnto(real, r.path, bad), () => renameBranch(real, r.path, 'spike', bad), () => deleteBranch(real, r.path, bad, true, true),
      ]) await expect(act(), bad).rejects.toThrow(/valid branch name|Enter a branch name/)
    }
    expect(sentTo(r)).toHaveLength(before)
    // Git's own rule, asked before anything changes.
    await expect(createBranch(real, r.path, 'HEAD', null, false)).rejects.toThrow('"HEAD" is not a valid branch name')
  })

  it('works with a branch called +main, and with one called @, which is not HEAD', async () => {
    const r = two()
    r.git('branch', '+main', 'feat/x')
    r.git('switch', '-q', '-c', 'at', 'main')
    r.commit('at work', { at: 'at' })
    r.git('switch', '-q', 'main')
    r.git('branch', '@', 'at')
    expect(await list(r)).toEqual(['+main', '@', 'at', 'feat/x', 'main'])
    expect((await readGraph(real, r.path, { limit: 9, refs: ['@'] })).commits.map(c => c.subject)).toEqual(['at work', 'base'])
    expect((await readGraph(real, r.path, { limit: 9, refs: ['+main'] })).commits.map(c => c.subject)).toEqual(['feature work', 'base'])
    expect(await mergeBranch(real, r.path, '@')).toMatch(/^Merged 1 commit from @ into main\./)
    expect(await mergeBranch(real, r.path, '+main')).toMatch(/^Merged 1 commit from \+main into main\./)
    await createBranch(real, r.path, 'late', '@', false)
    expect(r.oid('late')).toBe(r.oid('refs/heads/@'))
    await checkoutBranch(real, r.path, '+main')
    expect(r.git('branch', '--show-current').trim()).toBe('+main')
    await renameBranch(real, r.path, '@', '+late')
    await checkoutBranch(real, r.path, 'main')
    await deleteBranch(real, r.path, '+main', false, false)
    expect(await list(r)).toEqual(['+late', 'at', 'feat/x', 'late', 'main'])
  })

  it('takes the branch when a tag has its name', async () => {
    const r = two()
    r.git('tag', 'feat/x', 'main')
    expect(await mergeBranch(real, r.path, 'feat/x')).toMatch(/^Merged 1 commit from feat\/x into main\./)
    r.git('switch', '-q', '-c', 'late', 'main~1')
    r.commit('late work', { c: 'c' })
    r.git('tag', 'main', 'main~1')
    expect(await rebaseOnto(real, r.path, 'main')).toBe('Rebased late onto main.\nPicked up 1 commit from main.')
    await createBranch(real, r.path, 'from-main', 'main', false)
    expect(r.oid('from-main')).toBe(r.oid('refs/heads/main'))
    expect((await listBranches(real, r.path)).current).toBe('late')
  })

  it('leaves uncommitted changes to git when switching', async () => {
    const r = two()
    r.write('new.txt', 'mine\n')
    await checkoutBranch(real, r.path, 'feat/x')
    expect(r.read('new.txt')).toBe('mine\n')
    r.write('b.txt', 'mine\n')
    await expect(checkoutBranch(real, r.path, 'main')).rejects.toThrow(/overwritten by checkout|would be lost/)
    expect(r.read('b.txt')).toBe('mine\n')
  })

  it('merges: fast-forward, a merge commit, up to date, and a stop on conflicts', async () => {
    const r = two()
    expect(await mergeBranch(real, r.path, 'feat/x')).toBe('Merged 1 commit from feat/x into main.\n1 file changed, +1')
    expect(r.oid()).toBe(r.oid('feat/x'))
    expect(await mergeBranch(real, r.path, 'feat/x')).toBe('main already has every commit from feat/x.')
    r.git('switch', '-q', '-c', 'side', 'main~1')
    r.commit('side work', { 'a.txt': 'side\n', 'c d.txt': 'x\ny\n' })
    r.git('switch', '-q', 'main')
    expect(await mergeBranch(real, r.path, 'side')).toBe('Merged 1 commit from side into main.\n2 files changed, +3 \u22121')
    expect(r.subjects()[0]).toBe("Merge branch 'side'")

    r.git('switch', '-q', '-c', 'clash', 'main~1')
    r.commit('clash', { 'a.txt': 'clash\n' })
    r.git('switch', '-q', 'main')
    const e = await refused(mergeBranch(real, r.path, 'clash'))
    expect(e).toBeInstanceOf(ConflictsError)
    expect(e.message).toBe('Merge stopped: conflicts in 1 file.\n  a.txt\nResolve them in the Changes view, or abort from the bar at its top.')
    expect(await real.gitOperation(r.path)).toMatchObject({ kind: 'merge', incoming: 'clash', branch: 'main' })
    await abortOperation(real, r.path)
    r.write('a.txt', 'mine\n')
    await expect(mergeBranch(real, r.path, 'clash')).rejects.toThrow(/would be overwritten by merge/)
    expect([r.read('a.txt'), await real.gitOperation(r.path)]).toEqual(['mine\n', null])
  })

  it('rebases: moved, up to date, refused, and a stop on conflicts', async () => {
    const r = two()
    r.commit('main work', { 'a.txt': 'main\n' })
    r.git('switch', '-q', 'feat/x')
    expect(await rebaseOnto(real, r.path, 'main')).toBe('Rebased feat/x onto main.\nPicked up 1 commit from main.')
    expect(r.subjects()).toEqual(['feature work', 'main work', 'base'])
    expect(await rebaseOnto(real, r.path, 'main')).toBe('feat/x is already up to date with main.')
    r.git('switch', '-q', '-c', 'clash', 'main~1')
    r.commit('clash', { 'a.txt': 'clash\n' })
    r.write('a.txt', 'dirty\n')
    await expect(rebaseOnto(real, r.path, 'main')).rejects.toThrow(/unstaged changes/)
    r.git('restore', 'a.txt')
    const e = await refused(rebaseOnto(real, r.path, 'main'))
    expect([e instanceof ConflictsError, e.message.split('\n')[0]]).toEqual([true, 'Rebase stopped: conflicts in 1 file.'])
    expect(await real.gitOperation(r.path)).toMatchObject({ kind: 'rebase', branch: 'clash', incoming: 'main', step: 1, steps: 1 })
    // While it runs the branch is nobody's current one, and git keeps it.
    await expect(deleteBranch(real, r.path, 'clash', true, false)).rejects.toThrow(/clash/)
    await abortOperation(real, r.path)
    expect(await list(r)).toContain('clash')
  })

  it('renames, also the current one, never onto a name that is taken', async () => {
    const r = two()
    await expect(renameBranch(real, r.path, 'feat/x', 'main')).rejects.toThrow(/already exists/)
    await expect(renameBranch(real, r.path, 'nope', 'x')).rejects.toThrow(/nope/)
    expect(await list(r)).toEqual(['feat/x', 'main'])
    await renameBranch(real, r.path, 'main', 'trunk')
    expect((await listBranches(real, r.path)).current).toBe('trunk')
  })
})

describe('deleting a branch', SLOW, () => {
  it('refuses the current one, and tells an unmerged one apart until it is forced', async () => {
    const r = two()
    await expect(deleteBranch(real, r.path, 'main', true, true)).rejects.toThrow('main is checked out in this worktree; switch to another branch first')
    const e = await refused(deleteBranch(real, r.path, 'feat/x', false, false))
    expect(e).toBeInstanceOf(UnmergedError)
    expect([(e as UnmergedError).branch, e.message.includes('not fully merged')]).toEqual(['feat/x', true])
    const gone = await refused(deleteBranch(real, r.path, 'nope', false, false))
    expect([gone instanceof UnmergedError, gone.message.includes('nope')]).toEqual([false, true])
    expect(await list(r)).toEqual(['feat/x', 'main'])
    expect(await deleteBranch(real, r.path, 'feat/x', true, false)).toBeNull()
    expect(await list(r)).toEqual(['main'])
  })

  it('knows an unmerged one when git speaks another language', async () => {
    const r = two()
    const other: Pick<RemoteBackend, 'gitBatch' | 'gitWorktreeRemove'> = {
      gitWorktreeRemove: real.gitWorktreeRemove.bind(real),
      gitBatch: async (...args) => (await real.gitBatch(...args)).map(x => ({ ...x, err: x.err.replace(/not fully merged/, 'nicht vollständig zusammengeführt') })),
    }
    expect(await refused(deleteBranch(other, r.path, 'feat/x', false, false))).toBeInstanceOf(UnmergedError)
  })

  it('takes its worktree along only when asked, clean, and git agrees', async () => {
    const r = two()
    const w = tree(r, 'feat/x')
    await expect(deleteBranch(real, r.path, 'feat/x', true, false)).rejects.toThrow(/worktree|checked out/)
    w.write('odd name.txt', 'mine\n')
    await expect(deleteBranch(real, r.path, 'feat/x', true, true)).rejects.toThrow(`feat/x has uncommitted changes in its worktree ${w.dir}; commit or discard them first`)
    rmSync(join(w.dir, 'odd name.txt'))
    // Unmerged: refused, and the worktree has its branch back.
    expect(await refused(deleteBranch(real, r.path, 'feat/x', false, true))).toBeInstanceOf(UnmergedError)
    expect([w.git('branch', '--show-current').trim(), w.has('b.txt')]).toEqual(['feat/x', true])
    // The folder one looks at stays, the main one always.
    await expect(deleteBranch(real, w.path, 'feat/x', true, true)).rejects.toThrow(/checked out in this worktree/)
    await expect(deleteBranch(real, w.path, 'main', true, true)).rejects.toThrow(/main/)
    expect(r.git('branch', '--show-current').trim()).toBe('main')
    expect(await deleteBranch(real, r.path, 'feat/x', true, true)).toBe(w.path)
    expect([existsSync(w.dir), await list(r)]).toEqual([false, ['main']])
  })

  it('never calls a branch another folder holds unmerged: deleting it anyway would be refused too', async () => {
    const r = two()
    // An odd folder, which git's refusal names.
    const w = new Repo(`${r.dir} wt 'q' ä`, false)
    r.git('worktree', 'add', '-q', w.dir, 'feat/x')
    w.git('switch', '-q', '-c', 'held')
    w.commit('held work', { h: 'h' })
    expect((await listBranches(real, r.path)).local.find(b => b.name === 'held')!.worktree!.path).toBe(w.path)
    const german: Pick<RemoteBackend, 'gitBatch' | 'gitWorktreeRemove'> = {
      gitWorktreeRemove: real.gitWorktreeRemove.bind(real),
      gitBatch: async (...args) => (await real.gitBatch(...args)).map(x => ({ ...x, err: x.err.replace('cannot delete branch', 'kann Branch nicht löschen') })),
    }
    // In the worktree, in the main folder (asked from the worktree), and while the worktree rebases it.
    r.commit('main work', { h: 'main' })
    for (const git of [real, german]) {
      for (const [from, branch] of [[r, 'held'], [w, 'main']] as const) {
        const e = await refused(deleteBranch(git, from.path, branch, false, false))
        expect([e instanceof UnmergedError, e.message.includes(branch)], branch).toEqual([false, true])
      }
    }
    expect(await refused(rebaseOnto(real, w.path, 'main'))).toBeInstanceOf(ConflictsError)
    for (const git of [real, german]) expect(await refused(deleteBranch(git, r.path, 'held', false, true))).not.toBeInstanceOf(UnmergedError)
    await abortOperation(real, w.path)
    expect(await deleteBranch(real, r.path, 'held', true, true)).toBe(w.path)
    expect([w.has('a.txt'), await list(r)]).toEqual([false, ['feat/x', 'main']])
  })

  it('clears many, and then asks only about the one that could not go', async () => {
    const r = two()
    r.git('branch', 'done')
    r.git('merge', '-q', '--ff-only', 'feat/x')
    const w = tree(r, 'feat/x')
    w.write('b.txt', 'edited\n')
    const clear = async (branches: Awaited<ReturnType<typeof listBranches>>['local']) =>
      clearBranches(real, r.path, branches.filter(b => b.name !== 'main'), false, key => key, e => (e as Error).message)
    const { local } = await listBranches(real, r.path)
    const done = await clear(local)
    expect([done.deleted, done.failed.map(f => f.name), done.failed[0]!.why]).toEqual([['done'], ['feat/x'], expect.stringMatching(/uncommitted changes/)])
    const left = (await leftToClear(real, r.path, local, done))!
    expect([left.local.map(b => b.name).toSorted(), left.unmerged]).toEqual([['feat/x', 'main'], null])
    w.git('restore', '.')
    const again = await clear([...left.local])
    expect([again, await leftToClear(real, r.path, left.local, again)]).toEqual([{ deleted: ['feat/x'], unmerged: [], failed: [], trees: 1 }, null])
  })

  it('forgets a worktree whose folder is gone', async () => {
    const r = two()
    const w = tree(r, 'feat/x')
    rmSync(w.dir, { recursive: true })
    expect((await listBranches(real, r.path)).local.find(b => b.name === 'feat/x')!.worktree!.gone).toBe(true)
    expect(await deleteBranch(real, r.path, 'feat/x', true, true)).toBe(w.path)
    expect(await list(r)).toEqual(['main'])
  })
})

describe('removing a worktree', SLOW, () => {
  const remove = (r: Repo, path: string) => real.gitWorktreeRemove(r.path, path)

  it('keeps the branch, unlocks a locked one, and refuses the wrong ones', async () => {
    const r = two()
    const w = tree(r, 'feat/x')
    await expect(remove(r, r.path)).rejects.toThrow("The main worktree can't be removed; it is the repository itself")
    await expect(remove(w, w.path)).rejects.toThrow(/other than the current one/)
    for (const other of [`${r.path}/nope`, `env://other/dev${w.dir}`, `env://j/box${w.dir}`]) await expect(remove(r, other)).rejects.toThrow(`${other} is not a worktree of this repository`)
    await expect(remove(r, w.dir)).rejects.toThrow()
    w.write('a.txt', 'mine\n')
    r.git('worktree', 'lock', w.dir)
    await expect(remove(r, w.path)).rejects.toThrow('feat/x has uncommitted changes; commit or discard them first')
    expect(r.git('worktree', 'list', '--porcelain')).toContain('locked')
    w.git('restore', '.')
    await remove(r, w.path)
    expect([existsSync(w.dir), await list(r), r.git('worktree', 'list').trim().split('\n').length]).toEqual([false, ['feat/x', 'main'], 1])
  })

  it('sees untracked files that the settings hide', async () => {
    const r = two()
    const w = tree(r, 'feat/x')
    r.git('config', 'status.showUntrackedFiles', 'no')
    w.write('mine.txt', 'mine\n')
    await expect(remove(r, w.path)).rejects.toThrow(/uncommitted changes/)
    await expect(deleteBranch(real, r.path, 'feat/x', true, true)).rejects.toThrow(/uncommitted changes/)
    expect(w.read('mine.txt')).toBe('mine\n')
  })

  it('locks it again when git refuses, and words why', async () => {
    const r = two()
    const w = tree(r, 'feat/x')
    r.git('worktree', 'lock', w.dir)
    for (const [said, shown] of [
      ["fatal: '/x' contains modified or untracked files, use --force to delete it", 'feat/x has uncommitted changes; commit or discard them first'],
      ['fatal: cannot remove a locked working tree', 'feat/x is locked (`git worktree lock`); unlock it first with `git worktree unlock`'],
      ["error: failed to delete '/x': Directory not empty", `Git could not finish removing ${w.path}. Close terminals`],
      ['fatal: something else', 'fatal: something else'],
    ]) {
      refusals.set(basename(r.dir), said!)
      await expect(remove(r, w.path)).rejects.toThrow(shown!)
      expect([r.git('worktree', 'list', '--porcelain').includes('locked'), w.has('a.txt')]).toEqual([true, true])
    }
    // The branch is gone by then: the message says what stayed.
    await expect(deleteBranch(real, r.path, 'feat/x', true, true)).rejects.toThrow(`Deleted feat/x, but its worktree ${w.dir} stays: fatal: something else`)
  })

  it('prunes one whose folder is gone', async () => {
    const r = two()
    const w = tree(r, 'feat/x')
    rmSync(w.dir, { recursive: true })
    await remove(r, w.path)
    expect(r.git('worktree', 'list').trim().split('\n')).toHaveLength(1)
  })
})

describe('a remote', SLOW, () => {
  it('checks out a remote branch, fetches and pulls', async () => {
    const { r, other } = shared()
    const b = await listBranches(real, r.path)
    expect([b.remotes, b.remote.map(x => x.name).toSorted(), b.local.map(x => [x.name, x.upstream])]).toEqual([['origin'], ['origin/feat/x', 'origin/main'], [['main', 'origin/main']]])
    expect(await checkoutRemote(real, r.path, 'origin/feat/x')).toBe('feat/x')
    expect((await listBranches(real, r.path)).local.find(x => x.isCurrent)).toMatchObject({ name: 'feat/x', upstream: 'origin/feat/x' })
    // There already: just checked out.
    expect(await checkoutRemote(real, r.path, 'origin/main')).toBe('main')
    await expect(checkoutRemote(real, r.path, 'feat/x')).rejects.toThrow('"feat/x" is not a remote branch')

    other.commit('from elsewhere', { 'a.txt': 'one\nmore\n' })
    other.git('push', '-q')
    const behind = 'main is 1 commit behind origin/main. Update to bring them in.'
    expect(await fetchRemote(real, r.path)).toBe(`Fetched: 1 branch updated.\n${behind}`)
    expect(await fetchRemote(real, r.path)).toBe(`Fetched. Nothing new on the remote.\n${behind}`)
    expect((await listBranches(real, r.path)).local.find(x => x.isCurrent)).toMatchObject({ ahead: 0, behind: 1 })
    expect(await pullBranch(real, r.path)).toBe('Pulled 1 commit into main.\n1 file changed, +1')
    expect(await pullBranch(real, r.path)).toBe('main is already up to date with origin/main.')

    // After a merged pull request: from another branch to the base, with what was merged there.
    await checkoutBranch(real, r.path, 'feat/x')
    other.commit('merged on the forge', { 'b.txt': 'two\n' })
    other.git('push', '-q')
    expect(await switchAndPull(real, r.path, 'main')).toBe('Switched to main.\nPulled 1 commit into main.\n1 file changed, +1')
    expect(await switchAndPull(real, r.path, 'main')).toBe('main is already up to date with origin/main.')
    await expect(switchAndPull(real, r.path, 'nope')).rejects.toThrow(/^Couldn't switch to nope: /)
    await expect(switchAndPull(real, r.path, '-C')).rejects.toThrow()

    other.git('push', '-q', 'origin', '--delete', 'feat/x')
    expect(await fetchRemote(real, r.path)).toBe('Fetched: 1 branch removed.')
    const after = await listBranches(real, r.path)
    expect([after.remote.map(x => x.name), after.local.find(x => x.name === 'feat/x')!.upstreamGone]).toEqual([['origin/main'], true])
  })

  it('refuses to pull without a remote, an upstream or a branch, and names the conflicts of a pull', async () => {
    const lone = two()
    for (const act of [fetchRemote, pullBranch]) await expect(act(real, lone.path)).rejects.toThrow('This repository has no remote yet. Add one first:\n  git remote add origin <url>')
    const { r, other } = shared()
    await createBranch(real, r.path, 'local', null, true)
    await expect(pullBranch(real, r.path)).rejects.toThrow("local isn't tracking a remote branch yet. Publish it first, then pull.")
    await checkoutCommit(real, r.path, r.oid())
    await expect(pullBranch(real, r.path)).rejects.toThrow('HEAD is detached, so there is no branch to pull into. Switch to a branch first.')
    await checkoutBranch(real, r.path, 'main')
    r.git('config', 'pull.rebase', 'false')
    other.commit('theirs', { 'a.txt': 'theirs\n' })
    other.git('push', '-q')
    r.commit('mine', { 'a.txt': 'mine\n' })
    const e = await refused(pullBranch(real, r.path))
    expect([e instanceof ConflictsError, e.message]).toEqual([true, 'Pull stopped: merge conflicts in 1 file.\n  a.txt\nResolve them in the Changes view and commit, or abort from the bar at its top.'])
    expect(await real.gitOperation(r.path)).toMatchObject({ kind: 'merge', incoming: 'origin/main' })
    await abortOperation(real, r.path)
    r.git('remote', 'set-url', 'origin', join(base, 'nowhere'))
    await expect(fetchRemote(real, r.path)).rejects.toThrow(/^Couldn't reach the remote\./)
  })
})

describe('the preview\'s branches', () => {
  /** `shop-api` as `mockBackend.ts` makes it, with its worktree. */
  function shop(state: PreviewGitState | null = null) {
    const branches = ['feat/orders', 'main']
    const blank = { branches, ahead: 0, behind: 0, changes: [], diffs: {}, empty: false }
    const repo: PreviewRepo = { ...blank, branch: 'feat/orders', upstream: true, dir: '/w/shop' }
    const linked: PreviewRepo = { ...blank, branch: 'fix/rounding', upstream: false, dir: '/w/shop.worktrees/fix-rounding' }
    let trees = [repo, linked].map(x => ({ dir: x.dir!, repo: x }))
    for (const x of [repo, linked]) x.trees = () => trees
    seedBranches(repo, state)
    const at = (path: string) => trees.find(t => path.endsWith(t.dir))!.repo
    const git: Pick<RemoteBackend, 'gitBatch' | 'gitOperation' | 'gitWorktreeRemove'> = {
      gitBatch: async (path, commands, options) => runPreview(at(path), commands, options),
      gitOperation: async path => previewOperation(at(path)),
      gitWorktreeRemove: async (_path, tree) => { trees = trees.filter(t => !tree.endsWith(t.dir)) },
    }
    return { repo, linked, git, path: 'env://h/dev/w/shop' }
  }

  it('lists, makes, renames and deletes them', async () => {
    const { git, path, repo } = shop()
    const b = await listBranches(git, path)
    expect([b.current, b.local.length, b.remotes]).toEqual(['feat/orders', 7, ['origin']])
    expect(b.local.find(x => x.name === 'fix/rounding')!.worktree).toMatchObject({ path: `${path}.worktrees/fix-rounding`, isMain: false })
    expect(b.local.find(x => x.name === 'chore/node-24')).toMatchObject({ upstreamGone: true })
    await createBranch(git, path, 'x', 'main', true)
    await renameBranch(git, path, 'x', 'y')
    await expect(renameBranch(git, path, 'y', 'main')).rejects.toThrow(/already exists/)
    expect(repo.branch).toBe('y')
    await checkoutBranch(git, path, 'feat/orders')
    expect(await refused(deleteBranch(git, path, 'y', false, false))).toBeInstanceOf(UnmergedError)
    await deleteBranch(git, path, 'chore/node-24', false, false)
    await expect(deleteBranch(git, path, 'feat/orders', true, false)).rejects.toThrow(/checked out in this worktree/)
    expect(await refused(deleteBranch(git, path, 'fix/rounding', false, true))).toBeInstanceOf(UnmergedError)
    expect(await deleteBranch(git, path, 'fix/rounding', true, true)).toBe(`${path}.worktrees/fix-rounding`)
    expect(await checkoutRemote(git, path, 'origin/feat/export')).toBe('feat/export')
    expect((await listBranches(git, path)).local.find(x => x.isCurrent)).toMatchObject({ name: 'feat/export', upstream: 'origin/feat/export' })
  })

  it('merges one cleanly, stops the other on three conflicts and ends it with a commit', async () => {
    const { git, path, repo } = shop()
    expect(await mergeBranch(git, path, 'feat/receipts')).toBe('Merged 2 commits from feat/receipts into feat/orders.\n5 files changed, +137 \u22125')
    expect(await mergeBranch(git, path, 'feat/receipts')).toBe('feat/orders already has every commit from feat/receipts.')
    expect(await deleteBranch(git, path, 'feat/receipts', false, false)).toBeNull()
    const e = await refused(mergeBranch(git, path, 'feat/pricing'))
    expect((e as ConflictsError).files).toHaveLength(3)
    expect((await conflictHistory(git, path)).theirs).toEqual(['Give members 8 %', 'Read discounts from a table', 'Drop the legacy cart'])
    await takeSide(git, path, 'src/pricing/discounts.ts', 'theirs')
    await takeSide(git, path, 'src/legacy/cart.ts', 'theirs')
    const photo = 'assets/price-list.png'
    expect([await takenWhole(git, path, photo), await takenWhole(git, path, 'src/pricing/discounts.ts')]).toEqual([true, false])
    await expect(continueOperation(git, path)).rejects.toThrow('2 files still have conflicts.')
    await git.gitBatch(path, [{ args: ['add', '--', 'src/pricing/discounts.ts', photo] }], { write: true })
    expect(await takenWhole(git, path, photo)).toBe(false)
    const [amend] = await git.gitBatch(path, [{ args: ['commit', '--amend', '-F', '-'], stdin: 'x' }], { write: true })
    expect([amend!.code, await git.gitOperation(path)]).toEqual([128, expect.objectContaining({ kind: 'merge' })])
    await git.gitBatch(path, [{ args: ['commit', '-F', '-'], stdin: 'x' }], { write: true })
    expect([await git.gitOperation(path), repo.changes.every(c => c.staged)]).toEqual([null, true])
    expect(await mergeBranch(git, path, 'feat/pricing')).toMatch(/already has every commit/)
  })

  it('has something to open a pull request for on a branch with work, and nothing on main', async () => {
    const { git, path } = shop()
    expect(await requestBlock(git, path)).toBeNull()
    await createBranch(git, path, 'fresh', 'main', true)
    expect(await requestBlock(git, path)).toEqual({ why: 'nothingNew', base: 'main' })
    await checkoutBranch(git, path, 'main')
    expect(await requestBlock(git, path)).toEqual({ why: 'onBase', base: 'main' })
  })

  it('starts in the middle of a merge or a rebase', async () => {
    expect([undefined, '?git=merge', '?mock=slow&git=rebase', '?git=x'].map(parsePreviewGit)).toEqual([null, 'merge', 'rebase', null])
    const merge = shop('merge')
    expect(merge.repo.changes.map(c => c.kind)).toEqual(['added', 'conflicted', 'conflicted', 'conflicted'])
    await abortOperation(merge.git, merge.path)
    expect([merge.repo.changes, await merge.git.gitOperation(merge.path)]).toEqual([[], null])
    const rebase = shop('rebase')
    expect(await rebase.git.gitOperation(rebase.path)).toMatchObject({ kind: 'rebase', branch: 'feat/orders', incoming: 'feat/pricing', step: 2 })
    expect((await listBranches(rebase.git, rebase.path)).current).toBeNull()
    expect(await skipOperation(rebase.git, rebase.path)).toBe('Rebase finished: feat/orders is up to date with feat/pricing.')
    expect(rebase.repo.branch).toBe('feat/orders')
    const own = shop()
    expect(await refused(rebaseOnto(own.git, own.path, 'feat/pricing'))).toBeInstanceOf(ConflictsError)
    expect(await refused(skipOperation(own.git, own.path))).toBeInstanceOf(ConflictsError)
    expect(await own.git.gitOperation(own.path)).toMatchObject({ step: 2, steps: 2 })
    await abortOperation(own.git, own.path)
    expect(await rebaseOnto(own.git, own.path, 'main')).toBe('Rebased feat/orders onto main.\nPicked up 1 commit from main.')
  })

  it('tells the history the same story', async () => {
    const { git, path } = shop()
    const marked = async () => Object.fromEntries((await readGraph(git, path, { limit: 1000 })).commits.flatMap(c => c.refs.map(r => [r.name, c.subject])))
    const { commits } = await readGraph(git, path, { limit: 1000 })
    const at = new Map(commits.map((c, i) => [c.hash, i]))
    commits.forEach((c, i) => c.parents.forEach(p => expect(at.get(p)!, c.subject).toBeGreaterThan(i)))
    expect(await marked()).toMatchObject({ 'feat/orders': 'Reserve stock before charging', 'origin/feat/export': 'Export orders as CSV', 'v1.5.0': expect.any(String) })
    await mergeBranch(git, path, 'feat/receipts')
    const [top] = (await readGraph(git, path, { limit: 1 })).commits
    expect(top).toMatchObject({ subject: "Merge branch 'feat/receipts' into feat/orders", refs: [{ name: 'feat/orders', current: true }] })
    expect((await readCommit(git, path, top!.hash)).files.map(f => f.path)).toContain('src/receipts/mail.ts')
    await createBranch(git, path, 'fix/here', commits[3]!.hash, true)
    expect((await marked())['fix/here']).toBe(commits[3]!.subject)
  })

  it('fetches a commit somebody pushed, and pulls it', async () => {
    const { git, path } = shop()
    expect(await fetchRemote(git, path)).toBe('Fetched: 1 branch updated.\nfeat/orders is 1 commit behind origin/feat/orders. Update to bring them in.')
    expect(await pullBranch(git, path)).toBe('Pulled 1 commit into feat/orders.\n2 files changed, +15 \u22124')
    expect(await pullBranch(git, path)).toBe('feat/orders is already up to date with origin/feat/orders.')
  })
})

describe('whether a pull request can be opened', { timeout: 30_000, concurrent: true }, () => {
  it('needs a remote, a branch of its own and a commit the default branch lacks', async () => {
    const alone = two()
    expect(await requestBlock(real, alone.path)).toEqual({ why: 'noRemote' })
    const { r } = shared()
    expect(await requestBlock(real, r.path)).toEqual({ why: 'onBase', base: 'main' })
    // Also with a commit of its own: opening one would push it to `main` first.
    r.commit('mine')
    expect(await requestBlock(real, r.path)).toEqual({ why: 'onBase', base: 'main' })
    r.git('switch', '-q', '-c', 'fresh', 'origin/main')
    expect(await requestBlock(real, r.path)).toEqual({ why: 'nothingNew', base: 'main' })
    r.write('a.txt', 'not committed\n')
    expect(await requestBlock(real, r.path)).toEqual({ why: 'nothingNew', base: 'main' })
    r.commit('work')
    expect(await requestBlock(real, r.path)).toBeNull()
    r.git('switch', '-q', '--detach')
    expect(await requestBlock(real, r.path)).toEqual({ why: 'detached' })
  })

  it('knows the default branch by its name where the remote never said it, and lets the forge decide where it can\'t', async () => {
    const { r } = shared()
    r.git('remote', 'set-head', 'origin', '--delete')
    expect(await requestBlock(real, r.path)).toEqual({ why: 'onBase', base: 'main' })
    const never = two()
    never.git('remote', 'add', 'origin', 'https://github.com/acme/app.git')
    expect(await requestBlock(real, never.path)).toBeNull()
    // A default branch of another name, and a feature branch that is up to date with it.
    r.git('update-ref', 'refs/remotes/origin/trunk', 'refs/remotes/origin/feat/x')
    r.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk')
    expect(await requestBlock(real, r.path)).toEqual({ why: 'nothingNew', base: 'trunk' })
  })

  it('goes from a fork\'s main into the other repository\'s', async () => {
    const { r } = shared()
    r.git('remote', 'add', 'upstream', 'https://github.com/acme/app.git')
    r.git('update-ref', 'refs/remotes/upstream/main', 'refs/remotes/origin/main')
    expect(await requestBlock(real, r.path)).toEqual({ why: 'nothingNew', base: 'main' })
    r.commit('mine')
    expect(await requestBlock(real, r.path)).toBeNull()
    r.git('config', 'remote.pushDefault', 'upstream')
    expect(await requestBlock(real, r.path)).toEqual({ why: 'onBase', base: 'main' })
  })
})
