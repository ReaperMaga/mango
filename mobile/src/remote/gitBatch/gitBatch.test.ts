import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { utf8Encode } from '../bytes'
import { parseStatus, toChanges } from '../git'
import { atRoot, readArgv, writeArgv } from './argv'
import { checkBatch, MAX_ARG_BYTES, MAX_COMMANDS } from './check'
import { previewGit, runPreview, type PreviewRepo } from './preview'
import { branchRef, refArg, revArg, shaArg } from './refs'

const read = (...args: string[]) => () => checkBatch([{ args }])
const write = (...args: string[]) => () => checkBatch([{ args }], { write: true })

describe('what a git batch may run', () => {
  it('takes the reads and writes the git screens need', () => {
    for (const ok of [
      read('status', '--porcelain=v2', '-z'), read('log', '--graph', '--format=%H%x00%s', '-n', '50', '--all'), read('diff', '--cached', '--text', '--', 'a b.ts'),
      read('for-each-ref', '--format=%(refname)', 'refs/heads'), read('rev-parse', '-q', '--verify', 'MERGE_HEAD'), read('merge-base', '--is-ancestor', 'a', 'HEAD'),
      read('remote'), read('remote', 'get-url', 'origin'), read('config', '--get', 'branch.main.remote'), read('symbolic-ref', '-q', '--short', 'HEAD'),
      read('stash', 'list'), read('worktree', 'list', '--porcelain'),
      write('add', '-A', '--', 'src/[id].vue'), write('restore', '--staged', '--', './-c'), write('commit', '--amend', '-F', '-'), write('switch', '--create', 'x'),
      write('branch', '-D', 'x'), write('merge', '--no-ff', 'x'), write('merge', '--abort'), write('rebase', '--abort'), write('push', '-u', 'origin', 'x'),
    ]) expect(ok).not.toThrow()
  })

  it('keeps writes out of reads, reads out of writes, and everything else out of both', () => {
    for (const bad of [
      read(), read(''), read('commit', '-m', 'x'), read('branch', '-D', 'x'), read('remote', 'add', 'x', 'y'), read('config', 'user.name', 'x'), read('config', '--get', '--file=x'),
      read('symbolic-ref', 'HEAD', 'refs/heads/x'), read('symbolic-ref', '--delete', 'HEAD'), read('stash', 'drop'), read('worktree', 'remove', 'x'), read('grep', '-Ovi', 'x'),
      read('!sh'), read('constructor'), read('--version'), write('status'), write('config', 'core.pager', 'x'), write('filter-branch'), write('submodule', 'foreach', 'x'),
      write('bisect', 'run', 'x'), write('update-ref', 'x'), write('clone', 'x'), write('--exec-path=/x', 'add'), write('-c', 'a=b', 'add'),
    ]) expect(bad).toThrow(/can't run/)
  })

  it('refuses options that move git, run a program or write a file, also with a value and shortened', () => {
    for (const opt of [
      '-c', '-ccore.pager=x', '-C', '-C/tmp', '--git-dir', '--git-dir=/x', '--git-d=/x', '--work-tree=/x', '--work-t', '--exec-path=/x', '--output=/x', '--output', '--outp=/x', '--out',
      '--ext-diff', '--ext-d', '--textconv', '--textc', '--upload-pack=x', '--upload-p=x', '--receive-pack=x', '--receive-p', '--exec=x', '--exec', '--exe=x',
      '--config-env=a=b', '--no-index', '--filters',
    ]) {
      expect(read('diff', opt), opt).toThrow(/can't take/)
      expect(write('push', opt), opt).toThrow(/can't take/)
      // `--` can be the value of the option before it, so what follows is looked at too.
      expect(write('commit', '-m', '--', opt), opt).toThrow(/can't take/)
    }
    for (const args of [['-x', 'make'], ['-xmake'], ['-ix', 'make'], ['--exec', 'make'], ['--ex=make']]) expect(write('rebase', ...args), args[0]).toThrow(/can't take/)
    expect(write('clean', '-fdx')).not.toThrow()
  })

  it('refuses NUL bytes, paths outside the repository and batches too large', () => {
    expect(read('log', 'a\0b')).toThrow(/NUL/)
    for (const path of ['../x', '/etc/passwd', 'a/../../x', '']) expect(write('add', '--', 'ok.ts', path), path).toThrow(/not a path inside/)
    const many = (n: number) => () => checkBatch(Array.from({ length: n }, () => ({ args: ['status'] })))
    expect(many(MAX_COMMANDS)).not.toThrow()
    expect(many(MAX_COMMANDS + 1)).toThrow(/At most/)
    expect(write('add', '--', 'ä'.repeat(MAX_ARG_BYTES / 2))).toThrow(/Pick fewer/)
    expect(() => checkBatch([{ args: ['status'], stdin: 'x' }])).toThrow(/no input/)
    expect(() => checkBatch([{ args: ['commit', '-F', '-'], stdin: 'x'.repeat(2_000_000) }], { write: true })).toThrow(/too much text/)
    for (const cap of [0, 1.5, Infinity, 2 ** 31]) expect(() => checkBatch([{ args: ['status'], cap }])).toThrow(/size/)
  })

  it('takes a branch name as a name only', () => {
    expect(refArg(' feat/orders ')).toBe('feat/orders')
    expect(branchRef('main')).toBe('refs/heads/main')
    // Odd, but git's own names. A plain `@` as a commit would be HEAD.
    expect(['+main', '@', '@x'].map(refArg)).toEqual(['+main', '@', '@x'])
    expect(['+main', '@', '@x'].map(revArg)).toEqual(['+main', 'heads/@', '@x'])
    for (const bad of ['', '-D', 'a b', 'a..b', 'a~1', 'a^', '@{u}', 'a:b', '/', 'a*', 'a?', '[a', 'a\\b', 'a//b', '/a', 'a/', 'a.', '.a', 'a/.b', 'a.lock', 'a\0b']) {
      expect(() => refArg(bad), bad).toThrow()
    }
    expect(shaArg('a'.repeat(40))).toBe('a'.repeat(40))
    for (const bad of ['a'.repeat(39), 'HEAD', `${'a'.repeat(40)}~1`]) expect(() => shaArg(bad)).toThrow(/not a commit/)
  })
})

describe('the command lines, with the real git', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mango-git-batch-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const run = (argv: string[], cwd: string) => execFileSync(argv[0]!, argv.slice(1), { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } })

  it('work from a folder below the root, and never run the repository\'s diff programs', () => {
    const sub = join(dir, 'sub folder')
    mkdirSync(sub)
    execFileSync('git', ['init', '-q', '-b', 'main', dir])
    for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false'], ['diff.external', 'false'], ['diff.shout.textconv', 'false']]) execFileSync('git', ['config', k!, v!], { cwd: dir })
    writeFileSync(join(dir, '.gitattributes'), '*.ts diff=shout\n')
    writeFileSync(join(dir, 'a.ts'), 'one\n')
    run(writeArgv({ args: ['add', '-A'] }), dir)
    run(writeArgv({ args: ['commit', '-q', '-m', 'one'] }), dir)
    writeFileSync(join(dir, 'a.ts'), 'two\n')
    for (const args of [['diff', '--', 'a.ts'], ['show', 'HEAD'], ['log', '-p', '-1']]) expect(run(atRoot(readArgv({ args })), sub), args[0]).toContain('+++ b/a.ts')
    run(writeArgv({ args: ['stash', 'push'] }), dir)
    expect(run(atRoot(readArgv({ args: ['stash', 'show', '-p'] })), sub)).toContain('+two')
  })
})

describe('the preview\'s git', () => {
  const repo = (): PreviewRepo => ({
    branch: 'main', branches: ['main'], ahead: 1, behind: 0, upstream: true, diffs: {}, empty: false,
    changes: [
      { path: 'a.ts', kind: 'modified', staged: false, additions: 1, deletions: 0 },
      { path: 'new name.ts', from: 'old.ts', kind: 'renamed', staged: true, additions: 0, deletions: 0 },
      { path: 'notes/todo.txt', kind: 'untracked', staged: false, additions: null, deletions: null },
      { path: 'c.ts', kind: 'conflicted', staged: false, additions: null, deletions: null },
    ],
  })
  const status = (r: PreviewRepo) => parseStatus(utf8Encode(runPreview(r, [{ args: ['status', '--porcelain=v2', '--branch', '-z'] }])[0]!.out))

  it('answers status as git does, and stages single files', () => {
    const r = repo()
    expect(status(r)).toMatchObject({ branch: 'main', upstream: 'origin/main', ahead: 1 })
    expect(toChanges(status(r).files, new Map()).map(c => [c.path, c.kind, c.staged])).toEqual(r.changes.map(c => [c.path, c.kind, c.staged]))
    runPreview(r, [{ args: ['add', '--', 'notes'] }, { args: ['restore', '--staged', '--', 'new name.ts'] }], { write: true })
    expect(r.changes.map(c => c.staged)).toEqual([false, false, true, false])
    expect(r.changes[2]!.kind).toBe('added')
  })

  it('stops writes at the first failure, answers every read, and keeps the real one\'s rules', () => {
    const r = repo()
    const writes = runPreview(r, [{ args: ['add', '--', 'nope'] }, { args: ['add', '-A'] }], { write: true })
    expect(writes).toHaveLength(1)
    expect(writes[0]!.code).toBe(1)
    expect(r.changes[0]!.staged).toBe(false)
    const reads = runPreview(r, [{ args: ['cat-file', '-p', 'HEAD'] }, { args: ['rev-parse', '--abbrev-ref', 'HEAD'] }])
    expect(reads.map(x => x.code)).toEqual([1, 0])
    expect(reads[0]!.err).toMatch(/^Simulated/)
    expect(() => runPreview(r, [{ args: ['add', '-A'] }])).toThrow(/can't run/)
  })

  it('asks a feature\'s own handler first, and the ones before it when that has no answer', () => {
    previewGit('rev-parse', (_repo, args) => (args.includes('MERGE_HEAD') ? 'merging\n' : null))
    expect(runPreview(repo(), [{ args: ['rev-parse', 'MERGE_HEAD'] }, { args: ['rev-parse', '--abbrev-ref', 'HEAD'] }]).map(x => x.out)).toEqual(['merging\n', 'main\n'])
  })
})
