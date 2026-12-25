import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { utf8Encode } from '../bytes'
import { DIFF_CAP, finishDiff, GIT_ENV, UNTRACKED_DIFF } from '../git'
import type { RemoteBackend } from '../types'
import { readArgv, writeArgv, WRITE_ENV } from './argv'
import { ChangesRefusal, commit, diffOf, discard, readChanges, stage, stageAll, unstage } from './changes'
import { checkBatch, DEFAULT_CAP } from './check'
import { runPreview, type PreviewRepo } from './preview'
import type { GitCommand } from './types'

type Git = Pick<RemoteBackend, 'gitBatch' | 'gitDiff'>
const made: string[] = []
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }) })

/** A scratch folder, and `git` in it through the very command lines the SSH backend sends. */
function scratch(init = true) {
  const dir = mkdtempSync(join(tmpdir(), 'mango-changes-'))
  made.push(dir)
  const home = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', HOME: dir }
  const run = (argv: string[], env: Record<string, string> = {}, input = '') => {
    const r = spawnSync(argv[0]!, argv.slice(1), { cwd: dir, env: { ...home, ...env }, input, maxBuffer: 1 << 28 })
    return { code: r.status, out: r.stdout.toString(), err: r.stderr.toString() }
  }
  const sent: GitCommand[][] = []
  const git: Git = {
    async gitBatch(_path, commands, options = {}) {
      checkBatch(commands, options)
      sent.push([...commands])
      const results = []
      for (const c of commands) {
        const r = options.write ? run(writeArgv(c), Object.fromEntries(WRITE_ENV), c.stdin) : run(readArgv(c))
        const cap = options.write ? Infinity : c.cap ?? DEFAULT_CAP
        results.push({ ...r, out: r.out.slice(0, cap), truncated: r.out.length > cap })
        if (options.write && r.code !== 0) break
      }
      return results
    },
    async gitDiff(_path, file) {
      const r = run(['sh', '-c', UNTRACKED_DIFF, 'sh', file], Object.fromEntries(GIT_ENV))
      return finishDiff(utf8Encode(r.out.slice(0, DIFF_CAP)), r.out.length > DIFF_CAP)
    },
  }
  const plain = (...args: string[]) => run(['git', ...args])
  const put = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  const s = {
    dir, git, sent, plain, put,
    text: (file: string) => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : null),
    /** `XY path` of every change, as the screen reads it. */
    async codes() {
      const { files } = (await readChanges(git, 'p'))!
      return files.map(f => `${f.conflicted ? 'UU' : `${f.index ?? '.'}${f.worktree ?? '.'}`} ${f.path}`).sort()
    },
  }
  if (init) {
    plain('init', '-q', '-b', 'main')
    for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false']]) plain('config', k!, v!)
    // The home folder is this one: nothing of it may show as a change.
  }
  return s
}
type Scratch = ReturnType<typeof scratch>

const base = async (s: Scratch, files: Record<string, string>) => {
  for (const [file, text] of Object.entries(files)) s.put(file, text)
  await stageAll(s.git, 'p')
  return commit(s.git, 'p', 'base')
}
const ODD = ['a file.txt', 'it\'s "quoted".txt', 'pages/[id].vue', 'Größe/über.md', '-x', '-c', '--output=x', '*.log', ':(top)y', 'tab\there.txt']
const body = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}\n`).join('')

describe('reading', () => {
  it('says there is no repository, and tells every other failure', async () => {
    const none: Git['gitBatch'] = async () => { throw new Error('/x in dev is not inside a git repository') }
    expect(await readChanges({ gitBatch: none }, 'p')).toBeNull()
    await expect(readChanges({ gitBatch: async () => { throw new Error('Could not reach forge') } }, 'p')).rejects.toThrow('Could not reach forge')
  })

  it('has both sides of every file with their sizes, in one round trip', async () => {
    const s = scratch()
    await base(s, { 'a.ts': body(9), 'old name.ts': body(20) })
    s.put('a.ts', `new\n${body(9)}`)
    await stage(s.git, 'p', ['a.ts'])
    s.put('a.ts', `new\n${body(7)}`)
    s.plain('mv', 'old name.ts', 'new "name".ts')
    s.put('Größe/über.md', 'x\n')
    s.sent.length = 0
    const c = (await readChanges(s.git, 'p'))!
    expect(s.sent).toHaveLength(1)
    expect(c).toMatchObject({ branch: 'main', upstream: null, ahead: 0 })
    expect(c.files).toEqual([
      { path: 'a.ts', origPath: null, index: 'M', worktree: 'M', conflicted: false },
      { path: 'new "name".ts', origPath: 'old name.ts', index: 'R', worktree: null, conflicted: false },
      { path: 'Größe/über.md', origPath: null, index: null, worktree: '?', conflicted: false },
    ])
    expect([c.staged.get('a.ts'), c.unstaged.get('a.ts'), c.staged.get('new "name".ts')])
      .toEqual([{ additions: 1, deletions: 0 }, { additions: 0, deletions: 2 }, { additions: 0, deletions: 0 }])
  })

  it('takes a cut off answer for no answer', async () => {
    const cut = (which: number): Pick<Git, 'gitBatch'> => ({ gitBatch: async (_p, cs) => cs.map((_, i) => ({ code: i === which ? null : 0, out: '', err: '', truncated: i === which })) })
    for (const which of [0, 1, 2]) await expect(readChanges(cut(which), 'p')).rejects.toThrow(/too many changes/)
    await expect(unstage(cut(0), 'p', 'all')).rejects.toThrow(/too many changes/)
    await expect(discard(cut(0), 'p', ['a'])).rejects.toThrow(/too many changes/)
  })
})

describe('staging', () => {
  it('stages and unstages single files whatever they are called', async () => {
    const s = scratch()
    await base(s, { 'i.vue': 'decoy\n', 'pages/i.vue': 'decoy\n', 'x.log': 'decoy\n' })
    for (const f of ODD) s.put(f, 'one\n')
    for (const f of ['i.vue', 'pages/i.vue', 'x.log']) s.put(f, 'edited\n')
    for (const f of ODD) {
      await stage(s.git, 'p', [f])
      expect((await s.codes()).filter(x => x.startsWith('A')), f).toEqual([`A. ${f}`])
      expect(await diffOf(s.git, 'p', f, true), f).toContain('+one')
      await unstage(s.git, 'p', [f])
      expect((await s.codes()).filter(x => !x.startsWith('.')), f).toEqual([])
    }
  })

  it('unstages both halves of a rename, and keeps a later edit of a partly staged file', async () => {
    const s = scratch()
    await base(s, { 'old.txt': body(30), 'b.txt': 'v1\n' })
    s.plain('mv', 'old.txt', 'new name.txt')
    s.put('b.txt', 'v2\n')
    await stage(s.git, 'p', ['b.txt'])
    s.put('b.txt', 'v3\n')
    expect(await s.codes()).toEqual(['MM b.txt', 'R. new name.txt'])
    await unstage(s.git, 'p', 'all')
    expect(await s.codes()).toEqual(['.? new name.txt', '.D old.txt', '.M b.txt'])
    expect(s.text('b.txt')).toBe('v3\n')
  })

  it('works before the first commit, a file edited after it was staged too', async () => {
    const s = scratch()
    s.put('a.txt', 'one\n')
    s.put('-b.txt', 'one\n')
    await stageAll(s.git, 'p')
    s.put('a.txt', 'two\n')
    expect(await s.codes()).toEqual(['A. -b.txt', 'AM a.txt'])
    expect((await readChanges(s.git, 'p'))!.oid).toBeNull()
    expect(await diffOf(s.git, 'p', 'a.txt', true)).toContain('+one')
    expect(await diffOf(s.git, 'p', 'a.txt', false)).toContain('+two')
    await unstage(s.git, 'p', ['a.txt'])
    expect(await s.codes()).toEqual(['.? a.txt', 'A. -b.txt'])
    expect(s.text('a.txt')).toBe('two\n')
    await discard(s.git, 'p', ['-b.txt'])
    expect(await s.codes()).toEqual(['.? a.txt'])
    expect(s.text('-b.txt')).toBeNull()
  })

  it('splits long lists into commands and batches git takes', async () => {
    const s = scratch()
    await base(s, { 'keep.txt': 'x\n' })
    const many = Array.from({ length: 900 }, (_, i) => `${'deep folder/'.repeat(9)}file ${i}.txt`)
    for (const f of many) s.put(f, 'x\n')
    s.sent.length = 0
    await stage(s.git, 'p', many)
    expect(s.sent.length).toBeGreaterThan(1)
    expect((await readChanges(s.git, 'p'))!.files.filter(f => f.index === 'A')).toHaveLength(900)
    await unstage(s.git, 'p', many)
    await discard(s.git, 'p', many)
    expect(await s.codes()).toEqual([])
    s.sent.length = 0
    await stage(s.git, 'p', [])
    expect(s.sent).toEqual([])
  })

  it('refuses paths outside the repository before git runs', async () => {
    const s = scratch()
    await expect(stage(s.git, 'p', ['../x'])).rejects.toThrow(/inside the repository/)
    await expect(unstage(s.git, 'p', ['/etc/passwd'])).rejects.toThrow(/inside the repository/)
    await expect(discard(s.git, 'p', ['a/../../x'])).rejects.toThrow(/inside the repository/)
    expect(s.sent).toEqual([])
  })
})

describe('diffs', () => {
  it('shows each side alone, a rename by its edits, a new file whole', async () => {
    const s = scratch()
    await base(s, { 'a.txt': 'v1\n', 'src/keep.rs': body(40) })
    s.put('a.txt', 'v2\n')
    await stage(s.git, 'p', ['a.txt'])
    s.put('a.txt', 'v3\n')
    expect(await diffOf(s.git, 'p', 'a.txt', true)).toMatch(/-v1\n\+v2/)
    expect(await diffOf(s.git, 'p', 'a.txt', false)).toMatch(/-v2\n\+v3/)
    s.plain('mv', 'src/keep.rs', 'src/-moved.rs')
    s.put('src/-moved.rs', body(40).replace('line 7\n', 'line seven\n'))
    await stage(s.git, 'p', ['src/-moved.rs'])
    const moved = await diffOf(s.git, 'p', 'src/-moved.rs', true)
    expect(moved).toContain('rename from src/keep.rs')
    expect(moved).toContain('+line seven')
    expect(moved).not.toContain('+line 1\n')
    expect(await diffOf(s.git, 'p', 'src/-moved.rs', false)).toBe('')
    s.put('notes/to do.md', '- first\n')
    expect(await diffOf(s.git, 'p', 'notes/to do.md', false)).toMatch(/new file mode[\s\S]*\+- first/)
    s.put('a.txt', Array.from({ length: 60_000 }, (_, i) => `row number ${i}\n`).join(''))
    expect(await diffOf(s.git, 'p', 'a.txt', false)).toMatch(/\n\\ Diff truncated at 400 KB\n$/)
  })
})

describe('discarding', () => {
  it('throws away only what was asked, and keeps what is staged', async () => {
    const s = scratch()
    await base(s, { 'tracked.txt': 'v1\n', 'both.txt': 'v1\n', 'gone.txt': 'v1\n', 'staged.txt': 'v1\n', 'pages/[id].vue': 'v1\n', 'pages/i.vue': 'v1\n', '.gitignore': 'x\n' })
    s.put('both.txt', 'staged\n')
    s.put('staged.txt', 'v2\n')
    s.put('fresh.txt', 'new\n')
    await stage(s.git, 'p', ['both.txt', 'staged.txt', 'fresh.txt'])
    s.put('both.txt', 'unstaged\n')
    s.put('tracked.txt', 'v2\n')
    rmSync(join(s.dir, 'gone.txt'))
    for (const f of ['pages/[id].vue', 'pages/i.vue']) s.put(f, 'v2\n')
    s.put('new dir/deep/-scratch file.txt', 'x\n')
    s.put('new dir/keep.txt', 'x\n')
    symlinkSync('pages', join(s.dir, 'link'))
    s.put('intent.txt', 'x\n')
    s.plain('add', '-N', 'intent.txt')
    await discard(s.git, 'p', ['both.txt', 'tracked.txt', 'gone.txt', 'pages/[id].vue', 'new dir/deep/-scratch file.txt', 'link', 'intent.txt', 'no/such/file'])
    expect(await s.codes()).toEqual(['.? new dir/keep.txt', '.M pages/i.vue', 'A. fresh.txt', 'M. both.txt', 'M. staged.txt'])
    expect(['both.txt', 'tracked.txt', 'gone.txt', 'pages/[id].vue', 'pages/i.vue', 'new dir/keep.txt', 'intent.txt'].map(s.text)).toEqual(['staged\n', 'v1\n', 'v1\n', 'v1\n', 'v2\n', 'x\n', null])
    // Only staged: back to the last commit, a new file gone.
    await discard(s.git, 'p', ['staged.txt', 'fresh.txt'])
    expect([s.text('staged.txt'), s.text('fresh.txt')]).toEqual(['v1\n', null])
  })

  it('deletes odd names and nothing beside them', async () => {
    const s = scratch()
    await base(s, { 'keep.txt': 'x\n' })
    for (const f of [...ODD, 'i.vue', 'x.log']) s.put(f, 'x\n')
    await discard(s.git, 'p', ODD)
    expect(await s.codes()).toEqual(['.? i.vue', '.? x.log'])
  })

  it('deletes a new file that the restored .gitignore would hide', async () => {
    const s = scratch()
    await base(s, { '.gitignore': '*.tmp\n' })
    s.put('.gitignore', '')
    s.put('a.tmp', 'x\n')
    await discard(s.git, 'p', ['.gitignore', 'a.tmp'])
    expect([s.text('.gitignore'), s.text('a.tmp')]).toEqual(['*.tmp\n', null])
  })

  it('puts a staged rename back, but never over a new file under the old name', async () => {
    const s = scratch()
    await base(s, { 'old.txt': body(30) })
    s.plain('mv', 'old.txt', 'new.txt')
    await discard(s.git, 'p', ['new.txt'])
    expect(await s.codes()).toEqual([])
    s.plain('mv', 'old.txt', 'new.txt')
    s.put('old.txt', 'mine\n')
    await discard(s.git, 'p', ['new.txt'])
    expect([s.text('old.txt'), s.text('new.txt')]).toEqual(['mine\n', null])
  })

  it('refuses a nested repository in the desktop\'s words, after the rest is done', async () => {
    const s = scratch()
    await base(s, { 'a.txt': 'v1\n' })
    mkdirSync(join(s.dir, 'vendor lib'))
    spawnSync('git', ['init', '-q'], { cwd: join(s.dir, 'vendor lib') })
    s.put('vendor lib/x', 'x\n')
    s.put('a.txt', 'v2\n')
    await expect(discard(s.git, 'p', ['vendor lib/', 'a.txt'])).rejects.toThrow('vendor lib is a folder with its own repository; delete it yourself if you mean to')
    expect([s.text('vendor lib/x'), s.text('a.txt')]).toEqual(['x\n', 'v1\n'])
  })
})

describe('committing', () => {
  it('takes only what is staged, and amends with and without a message', async () => {
    const s = scratch()
    await base(s, { 'a.txt': 'v1\n', 'b.txt': 'v1\n' })
    s.put('a.txt', 'v2\n')
    await stage(s.git, 'p', ['a.txt'])
    s.put('a.txt', 'v3\n')
    s.put('b.txt', 'v2\n')
    s.put('new.txt', 'x\n')
    const hash = await commit(s.git, 'p', '  Müsli "quoted" $HOME\n\n# kept: not a comment\n')
    expect(s.plain('rev-parse', '--short', 'HEAD').out.trim()).toBe(hash)
    expect(s.plain('log', '-1', '--format=%B').out).toBe('Müsli "quoted" $HOME\n\n# kept: not a comment\n\n')
    expect(s.plain('show', 'HEAD:a.txt').out).toBe('v2\n')
    expect(await s.codes()).toEqual(['.? new.txt', '.M a.txt', '.M b.txt'])

    await stage(s.git, 'p', ['b.txt'])
    const kept = await commit(s.git, 'p', '', true)
    expect(kept).not.toBe(hash)
    expect(s.plain('log', '--format=%s').out).toBe('Müsli "quoted" $HOME\nbase\n')
    expect(await s.codes()).toEqual(['.? new.txt', '.M a.txt'])
    await commit(s.git, 'p', 'reworded', true)
    expect(s.plain('log', '--format=%s').out).toBe('reworded\nbase\n')
    expect(s.plain('show', '--name-only', '--format=', 'HEAD').out).toBe('a.txt\nb.txt\n')
  })

  it('says why it could not, whatever git\'s language', async () => {
    const s = scratch()
    await expect(commit(s.git, 'p', '  ')).rejects.toThrow('Write a commit message first')
    await expect(commit(s.git, 'p', 'x')).rejects.toMatchObject({ key: 'nothingStaged' })
    await base(s, { 'a.txt': 'v1\n' })
    s.put('a.txt', 'v2\n')
    await expect(commit(s.git, 'p', 'x')).rejects.toThrow('Nothing is staged. Stage the changes you want in this commit first.')
    await stage(s.git, 'p', ['a.txt'])
    s.put('.git/hooks/pre-commit', '#!/bin/sh\necho "lint says no" >&2\nexit 1\n')
    spawnSync('chmod', ['+x', join(s.dir, '.git/hooks/pre-commit')])
    await expect(commit(s.git, 'p', 'x')).rejects.toThrow('lint says no')
    rmSync(join(s.dir, '.git/hooks/pre-commit'))
    s.plain('config', '--unset', 'user.name')
    s.plain('config', '--unset', 'user.email')
    s.plain('config', 'user.useConfigOnly', 'true')
    const who = commit(s.git, 'p', 'x')
    await expect(who).rejects.toBeInstanceOf(ChangesRefusal)
    await expect(who).rejects.toThrow('git config --global user.email you@example.com')
  })

  it('works on a detached HEAD', async () => {
    const s = scratch()
    await base(s, { 'a.txt': 'v1\n' })
    s.plain('checkout', '-q', '--detach')
    s.put('a.txt', 'v2\n')
    await stage(s.git, 'p', ['a.txt'])
    expect(await readChanges(s.git, 'p')).toMatchObject({ branch: null })
    await unstage(s.git, 'p', ['a.txt'])
    await stageAll(s.git, 'p')
    expect(await commit(s.git, 'p', 'detached')).toMatch(/^[0-9a-f]{7,}$/)
  })

  it('leaves a conflict alone until it is staged by itself, then finishes the merge', async () => {
    const s = scratch()
    await base(s, { 'a b.txt': 'base\n', 'c.txt': 'v1\n' })
    s.plain('switch', '-q', '-c', 'side')
    s.put('a b.txt', 'theirs\n')
    await stageAll(s.git, 'p')
    await commit(s.git, 'p', 'side')
    s.plain('switch', '-q', 'main')
    s.put('a b.txt', 'ours\n')
    await stageAll(s.git, 'p')
    await commit(s.git, 'p', 'main side')
    s.plain('merge', 'side')
    s.put('c.txt', 'v2\n')
    await stageAll(s.git, 'p')
    expect(await s.codes()).toEqual(['M. c.txt', 'UU a b.txt'])
    await unstage(s.git, 'p', 'all')
    await unstage(s.git, 'p', ['a b.txt'])
    expect(await s.codes()).toEqual(['.M c.txt', 'UU a b.txt'])
    await expect(discard(s.git, 'p', ['c.txt', 'a b.txt'])).rejects.toThrow('a b.txt has merge conflicts. Resolve them, or abort the merge, instead of discarding.')
    expect(s.text('c.txt')).toBe('v2\n')
    expect(await diffOf(s.git, 'p', 'a b.txt', false)).toContain('@@@')
    await expect(commit(s.git, 'p', 'merge')).rejects.toThrow('1 file still has merge conflicts. Resolve and stage it before committing.')
    await discard(s.git, 'p', ['c.txt'])
    // Resolved as it was here: nothing is staged, and the merge can be committed all the same.
    s.put('a b.txt', 'ours\n')
    await stage(s.git, 'p', ['a b.txt'])
    expect(await s.codes()).toEqual([])
    await commit(s.git, 'p', 'Merge side')
    expect(s.plain('log', '-1', '--format=%P').out.trim().split(' ')).toHaveLength(2)
  })
})

describe('the preview', () => {
  const repo = (): PreviewRepo => ({
    branch: 'main', branches: ['main'], ahead: 1, behind: 0, upstream: true, empty: false,
    diffs: { 'src/orders/checkout.ts': 'whole\n+a\n', 'n.ts': 'new\n+x\n', 'r.ts': 'moved\n+y\n' },
    changes: [
      { path: 'src/orders/checkout.ts', kind: 'modified', staged: false, additions: 14, deletions: 3 },
      { path: 'r.ts', from: 'old.ts', kind: 'renamed', staged: true, additions: 1, deletions: 0 },
      { path: 'n.ts', kind: 'untracked', staged: false, additions: null, deletions: null },
    ],
  })
  const on = (r: PreviewRepo): Git => ({ gitBatch: async (_p, cs, o) => runPreview(r, cs, o), gitDiff: async (_p, f) => r.diffs[f] ?? '' })
  const codes = async (g: Git) => (await readChanges(g, 'p'))!.files.map(f => `${f.index ?? '.'}${f.worktree ?? '.'} ${f.path}`)

  it('stages, discards, commits and amends as the real one', async () => {
    const r = repo()
    const g = on(r)
    expect(await codes(g)).toEqual(['MM src/orders/checkout.ts', 'R. r.ts', '.? n.ts'])
    const c = (await readChanges(g, 'p'))!
    expect(c.staged.get('src/orders/checkout.ts')).not.toEqual(c.unstaged.get('src/orders/checkout.ts'))
    expect(await diffOf(g, 'p', 'src/orders/checkout.ts', true)).not.toBe(await diffOf(g, 'p', 'src/orders/checkout.ts', false))
    expect(await diffOf(g, 'p', 'n.ts', false)).toBe('new\n+x\n')
    expect(await commit(g, 'p', 'one')).toMatch(/^[0-9a-f]{7}$/)
    expect(await codes(g)).toEqual(['.M src/orders/checkout.ts', '.? n.ts'])
    expect(r.ahead).toBe(2)
    await expect(commit(g, 'p', 'two')).rejects.toMatchObject({ key: 'nothingStaged' })
    await stage(g, 'p', ['n.ts'])
    await commit(g, 'p', '', true)
    expect(r.ahead).toBe(2)
    await discard(g, 'p', ['src/orders/checkout.ts'])
    expect(await codes(g)).toEqual([])
  })

  it('splits a rename that is unstaged', async () => {
    const g = on(repo())
    await unstage(g, 'p', 'all')
    expect(await codes(g)).toEqual(['.M src/orders/checkout.ts', '.? r.ts', '.? n.ts', '.D old.ts'])
    await discard(g, 'p', ['r.ts', 'old.ts'])
    expect(await codes(g)).toEqual(['.M src/orders/checkout.ts', '.? n.ts'])
  })
})
