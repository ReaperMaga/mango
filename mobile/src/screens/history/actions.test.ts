import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import type { RunOptions, SshApi } from '@/ssh/types'
import type { GitGraphCommit } from '~/types/ipc'
import { listBranches } from '@/remote/gitBatch/branches'
import { readGraph } from '@/remote/gitBatch/graph'
import { createSshBackend } from '@/remote/sshBackend'
import type { Env } from '@/remote/types'

const chats = vi.hoisted(() => ({ threads: {} as Record<string, object>, elsewhere: {} as Record<string, object> }))
vi.mock('@/state/threads', async () => ({
  isBusy: (await vi.importActual<typeof import('@/state/threadModel')>('@/state/threadModel')).isBusy,
  useThreads: { getState: () => chats },
}))
const { branchAt, goToBranch, goToCommit, onHistoryChanged, readCommitPage } = await import('./actions')
const { createLog } = await import('./log')
const { checkoutsOf, CURRENT_BRANCH } = await import('./menu')

/* A real repository, reached by the real backend's own command lines. */

const base = mkdtempSync(join(tmpdir(), 'mango-history-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
const quiet = { ...process.env, HOME: base, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', LC_ALL: 'C', GIT_EDITOR: 'false' }
let sent = 0
const env: Env = {
  id: 'j', name: 'dev', addedAt: 0, endpoint: { host: 'h', port: 22, user: 'agent', keyId: 'k', hostKey: 'x' },
  joined: { instance: 'dev', sharedFrom: 'forge/dev', shareId: 's', expiresAt: null },
}
const backend = createSshBackend({
  newId: () => 'run',
  ssh: {
    async run(_at: unknown, command: string, options?: RunOptions) {
      sent++
      return new Promise((resolve) => {
        const child = execFile('bash', ['-c', command.replace('HOME=/home/agent', `HOME=${base}`)], { env: quiet, encoding: 'utf8' },
          (_failed, stdout, stderr) => resolve({ code: child.exitCode, stdout, stderr }))
        child.stdin!.on('error', () => {}).end(options?.stdin ?? '')
      })
    },
  } as unknown as SshApi,
})
backend.setEnvLookup(() => env)

let made = 0
/** A clone on `main` (three commits) whose remote also has `feat/pay`, one ahead of the second commit. */
function repository() {
  const dir = join(base, `shop ${++made}`)
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env: quiet, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const seed = `${dir} seed`
  mkdirSync(seed)
  const commit = (cwd: string, text: string) => {
    writeFileSync(join(cwd, 'a.txt'), `${text}\n`)
    git(cwd, 'add', '-A')
    git(cwd, '-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', text)
  }
  git(seed, 'init', '-q', '-b', 'main')
  commit(seed, 'one')
  commit(seed, 'two')
  git(seed, 'switch', '-q', '-c', 'feat/pay')
  commit(seed, 'pay')
  git(seed, 'switch', '-q', 'main')
  commit(seed, 'three')
  git(base, 'clone', '-q', seed, dir)
  const path = `env://j/dev${dir}`
  const log = createLog(q => readGraph(backend, path, q))
  const the = (subject: string): GitGraphCommit => log.store.getState().commits.find(c => c.subject === subject)!
  return {
    dir, path, log, the,
    git: (...args: string[]) => git(dir, ...args),
    write: (text: string) => writeFileSync(join(dir, 'a.txt'), text),
    read: () => readFileSync(join(dir, 'a.txt'), 'utf8'),
    can: (subject: string) => checkoutsOf(the(subject), log.store.getState()),
  }
}
const refused = (p: Promise<unknown>): Promise<Error> => p.then(() => { throw new Error('It was not refused.') }, e => e as Error)

beforeEach(() => { chats.threads = {}; chats.elsewhere = {} })

it('checks out a revision, makes a branch there, and reads the marks again', async () => {
  const r = repository()
  const off = onHistoryChanged((p) => { if (p === r.path) void r.log.refresh() })
  await r.log.load()
  expect(r.log.store.getState().branch).toBe('main')
  expect(r.can('three')).toEqual({ revision: true, branches: [] })
  await goToCommit(backend, r.path, r.the('two'))
  await vi.waitFor(() => expect(r.log.store.getState()).toMatchObject({ branch: null, head: r.the('two').hash, refreshing: false }))
  expect(r.git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD')
  expect(r.read()).toBe('two\n')
  expect(r.can('two').revision).toBe(false)
  expect(r.can('three').branches).toEqual([{ name: 'main', remote: false }])
  // Offered after a detached HEAD: the branch is switched to.
  await branchAt(backend, r.path, 'fix/from-two', r.the('two'), true)
  await vi.waitFor(() => expect(r.log.store.getState().branch).toBe('fix/from-two'))
  expect(r.git('rev-parse', 'fix/from-two')).toBe(r.the('two').hash)
  off()
})

it('makes a branch at an older commit without switching, then checks it out', async () => {
  const r = repository()
  await r.log.load()
  await branchAt(backend, r.path, 'old', r.the('one'), false)
  expect(r.git('branch', '--show-current')).toBe('main')
  expect(r.git('rev-parse', 'old')).toBe(r.the('one').hash)
  await r.log.refresh()
  expect(r.can('one').branches).toEqual([{ name: 'old', remote: false }])
  expect(await goToBranch(backend, r.path, { name: 'old', remote: false })).toBe('old')
  expect(r.git('branch', '--show-current')).toBe('old')
  expect(r.read()).toBe('one\n')
  const taken = await refused(branchAt(backend, r.path, 'old', r.the('two'), false))
  expect(taken.message).toContain('already exists')
  expect((await refused(branchAt(backend, r.path, 'a..b', r.the('two'), false))).message).toContain('not a valid branch name')
})

it('checks out a remote branch as a local one that tracks it', async () => {
  const r = repository()
  await r.log.load()
  const [target] = r.can('pay').branches
  expect(target).toEqual({ name: 'origin/feat/pay', remote: true })
  expect(await goToBranch(backend, r.path, target!)).toBe('feat/pay')
  expect(r.git('rev-parse', '--abbrev-ref', 'feat/pay@{u}')).toBe('origin/feat/pay')
  await r.log.refresh()
  expect(r.can('pay').branches).toEqual([])
})

it('shows git\'s refusal over uncommitted changes and leaves them alone', async () => {
  const r = repository()
  await r.log.load()
  r.write('mine\n')
  const tries = [
    goToCommit(backend, r.path, r.the('one')),
    goToBranch(backend, r.path, { name: 'origin/feat/pay', remote: true }),
  ]
  for (const attempt of tries) {
    const e = await refused(attempt)
    expect(e.message).toMatch(/local changes to the following files would be overwritten[\s\S]*a\.txt/)
  }
  expect(r.read()).toBe('mine\n')
  expect(r.git('branch', '--show-current')).toBe('main')
  expect(r.git('branch', '--list', 'feat/pay')).toBe('')
  // A branch that is only made moves nothing.
  await branchAt(backend, r.path, 'old', r.the('one'), false)
  expect(r.read()).toBe('mine\n')
})

it('does nothing while a chat works in the folder', async () => {
  const r = repository()
  await r.log.load()
  chats.threads = { a: { id: 'a', status: 'running', projectPath: r.path } }
  const heard = vi.fn()
  const off = onHistoryChanged(heard)
  const before = sent
  for (const attempt of [
    goToCommit(backend, r.path, r.the('one')), goToBranch(backend, r.path, { name: 'main', remote: false }), branchAt(backend, r.path, 'x', r.the('one'), false),
  ]) expect((await refused(attempt)).message).toBe('A chat is still working in this folder. Try again when it is done.')
  expect(sent).toBe(before)
  expect(heard).not.toHaveBeenCalled()
  off()
})

it('holds the history to the current, a local or a remote branch', async () => {
  const r = repository()
  await r.log.load()
  r.git('branch', 'old', r.the('one').hash)
  const list = await listBranches(backend, r.path)
  expect([list.local.map(b => b.name).toSorted(), list.remote.map(b => b.name).toSorted()]).toEqual([['main', 'old'], ['origin/feat/pay', 'origin/main']])
  const subjects = async (ref: string | null) => { await r.log.show(ref); return r.log.store.getState().commits.map(c => c.subject).toSorted() }
  expect(await subjects('old')).toEqual(['one'])
  expect(await subjects('origin/feat/pay')).toEqual(['one', 'pay', 'two'])
  expect(await subjects(CURRENT_BRANCH)).toEqual(['one', 'three', 'two'])
  await r.log.search('pay')
  expect(r.log.store.getState()).toMatchObject({ phase: 'ready', commits: [] })
  expect(await subjects(null)).toEqual(['pay'])
})

it('reads a commit\'s page with where the folder is', async () => {
  const r = repository()
  await r.log.load()
  const two = r.the('two')
  expect(await readCommitPage(backend, r.path, two.hash)).toMatchObject({ detail: { subject: 'two' }, at: { head: r.the('three').hash, branch: 'main' } })
  expect((await refused(readCommitPage(backend, r.path, 'dead'.repeat(10)))).message).toContain('There is no commit')
})
