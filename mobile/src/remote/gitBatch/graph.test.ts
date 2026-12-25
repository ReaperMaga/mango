import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { GitGraph } from '~/types/ipc'
import { createLaneLayout } from '~/utils/gitLog'
import { atRoot, readArgv } from './argv'
import { checkBatch, DEFAULT_CAP } from './check'
import { parseCommitFiles, parseCommitMeta, parseDecorations, parseGraph, readCommit, readCommitDiff, readGraph, safeHash } from './graph'
import { runPreview, type PreviewRepo } from './preview'
import type { GitBatchOptions, GitCommand, GitResult } from './types'

const base = mkdtempSync(join(tmpdir(), 'mango-history-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
let made = 0

/** A scratch repository, read through the checked command lines the phone sends. */
function scratch() {
  const dir = join(base, String(made++))
  mkdirSync(dir)
  let clock = 1_700_000_000
  const env = () => ({
    ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: `${clock} +0000`, GIT_COMMITTER_DATE: `${clock} +0000`,
    GIT_AUTHOR_NAME: 'Ada Öz', GIT_AUTHOR_EMAIL: 'ada@example.com', GIT_COMMITTER_NAME: 'Ada Öz', GIT_COMMITTER_EMAIL: 'ada@example.com',
  })
  const run = (...args: string[]) => {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: env() })
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
    return r.stdout.trim()
  }
  run('init', '-q', '-b', 'main')
  run('config', 'commit.gpgsign', 'false')
  run('config', 'core.precomposeunicode', 'false')
  const s = {
    dir, run, trips: 0,
    write: (file: string, text: string | Uint8Array) => {
      mkdirSync(join(dir, file, '..'), { recursive: true })
      writeFileSync(join(dir, file), text)
    },
    commit: (message: string, ...options: string[]) => {
      clock += 60
      run('add', '-A')
      run('commit', '-q', '--allow-empty', '-m', message, ...options)
      return run('rev-parse', 'HEAD')
    },
    merge: (branch: string, message: string) => {
      clock += 60
      run('merge', '-q', '--no-ff', '-m', message, branch)
      return run('rev-parse', 'HEAD')
    },
    async gitBatch(path: string, commands: readonly GitCommand[], options?: GitBatchOptions): Promise<GitResult[]> {
      checkBatch(commands, options)
      s.trips++
      return commands.map((c) => {
        const [bin, ...argv] = atRoot(readArgv(c))
        const r = spawnSync(bin!, argv, { cwd: path, env: env(), maxBuffer: 64 * 1024 * 1024 })
        const cap = c.cap ?? DEFAULT_CAP
        return { code: r.status, out: r.stdout.subarray(0, cap).toString('utf8'), err: r.stderr.toString('utf8'), truncated: r.stdout.length > cap }
      })
    },
  }
  return s
}

const subjects = (g: GitGraph) => g.commits.map(c => c.subject)

describe('the history of a real repository', () => {
  it('is empty before the first commit, and knows the branch', async () => {
    const s = scratch()
    expect(await readGraph(s, s.dir, { limit: 50 })).toEqual({ head: null, branch: 'main', commits: [], more: false })
    expect(await readGraph(s, s.dir, { refs: ['HEAD'], limit: 50 })).toEqual({ head: null, branch: 'main', commits: [], more: false })
    // Another branch may have commits while the one checked out has none.
    s.commit('one')
    s.run('switch', '-q', '--orphan', 'fresh')
    const g = await readGraph(s, s.dir, { limit: 50 })
    expect(g).toMatchObject({ head: null, branch: 'fresh', more: false })
    expect(subjects(g)).toEqual(['one'])
  })

  it('has merges, tags, remotes and a detached HEAD, and leaves stashes out', async () => {
    const s = scratch()
    s.write('a.txt', 'one\n')
    const root = s.commit('root')
    s.run('switch', '-q', '-c', 'feat/side')
    s.write('b.txt', 'bee\n')
    const side = s.commit('side work\n\nBody text')
    s.run('switch', '-q', 'main')
    s.write('m.txt', 'em\n')
    const work = s.commit('main work')
    const merge = s.merge('feat/side', 'merge side')
    s.run('tag', 'v1.0')
    s.run('tag', '-a', 'v1.0-annotated', '-m', 'x')
    s.run('update-ref', 'refs/remotes/origin/main', work)
    s.run('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
    s.write('m.txt', 'dirty\n')
    s.run('stash')
    s.trips = 0
    const g = await readGraph(s, s.dir, { limit: 50 })
    expect(s.trips).toBe(1)
    expect(g).toMatchObject({ head: merge, branch: 'main', more: false })
    expect(subjects(g)).toEqual(['merge side', 'main work', 'side work', 'root'])
    expect(g.commits[0]).toMatchObject({ parents: [work, side], author: 'Ada Öz', authorEmail: 'ada@example.com' })
    expect(g.commits[0]!.refs).toEqual(expect.arrayContaining([
      { name: 'main', kind: 'branch', current: true }, { name: 'v1.0', kind: 'tag', current: false }, { name: 'v1.0-annotated', kind: 'tag', current: false },
    ]))
    expect(g.commits[0]!.refs).toHaveLength(3)
    expect(g.commits[1]!.refs).toEqual([{ name: 'origin/main', kind: 'remote', current: false }])
    expect(g.commits[2]!.refs).toEqual([{ name: 'feat/side', kind: 'branch', current: false }])
    expect(g.commits[3]!.parents).toEqual([])
    expect(subjects(await readGraph(s, s.dir, { refs: ['feat/side'], limit: 50 }))).toEqual(['side work', 'root'])
    expect(subjects(await readGraph(s, s.dir, { refs: [root.slice(0, 8)], limit: 1 }))).toEqual(['root'])

    s.run('checkout', '-q', '--detach', work)
    const detached = await readGraph(s, s.dir, { limit: 50 })
    expect(detached).toMatchObject({ head: work, branch: null })
    expect(detached.commits.find(c => c.hash === work)!.refs).toContainEqual({ name: 'HEAD', kind: 'head', current: true })
    expect(detached.commits.flatMap(c => c.refs).filter(r => r.current)).toHaveLength(1)
  })

  it('joins two pages into the layout of one', async () => {
    const s = scratch()
    s.commit('start')
    for (let i = 0; i < 6; i++) {
      s.run('switch', '-q', '-c', `b${i}`)
      s.commit(`branch ${i}`)
      s.run('switch', '-q', 'main')
      s.commit(`main ${i}`)
      if (i % 2) s.merge(`b${i}`, `merge ${i}`)
    }
    const all = await readGraph(s, s.dir, { limit: 100 })
    expect(all.commits).toHaveLength(16)
    const first = await readGraph(s, s.dir, { limit: 7 })
    const rest = await readGraph(s, s.dir, { skip: 7, limit: 9 })
    expect([first.more, rest.more]).toEqual([true, false])
    expect([...first.commits, ...rest.commits]).toEqual(all.commits)
    const whole = createLaneLayout()
    const paged = createLaneLayout()
    expect([...first.commits.map(paged.place), ...rest.commits.map(paged.place)]).toEqual(all.commits.map(whole.place))
  })

  it('searches for text as it is written, in any case, and for an author', async () => {
    const s = scratch()
    s.commit('Fix [id].vue $(touch pwned) `x` "q" \'s\' 100%')
    s.commit('plain Größe\n\nthe body says needle')
    s.commit('other hand', '--author', 'Bob B <bob@example.org>')
    const find = async (text: string | null, author?: string) => subjects(await readGraph(s, s.dir, { limit: 50, text, author }))
    for (const text of ['[ID].vue', '$(touch pwned)', '`x`', '"q" \'s\'', '100%']) expect(await find(text), text).toHaveLength(1)
    for (const text of ['.*', '^Fix', '--all', '; ls', '-x']) expect(await find(text), text).toEqual([])
    expect(await find('größe')).toEqual(['plain Größe'])
    expect(await find('needle')).toEqual(['plain Größe'])
    expect(await find('  ')).toHaveLength(3)
    expect(await find(null, 'bob b')).toEqual(['other hand'])
    expect(await find(null, '@example.com')).toHaveLength(2)
    expect(await find('hand', 'Ada')).toEqual([])
    expect(s.run('status', '--porcelain')).toBe('')
  })

  it('refuses names and hashes that are more than that, and says when a commit is not there', async () => {
    const s = scratch()
    s.commit('one')
    for (const ref of ['a..b', '--all', 'main~1', '@{u}', 'a b', ':/x']) await expect(readGraph(s, s.dir, { refs: [ref], limit: 5 }), ref).rejects.toThrow(/not a valid branch name/)
    for (const hash of ['HEAD', 'abc', '', '-abcd', 'abcg', 'a'.repeat(65), 'abcd^']) {
      expect(() => safeHash(hash), hash).toThrow(/not a commit hash/)
      await expect(readCommit(s, s.dir, hash), hash).rejects.toThrow(/not a commit hash/)
    }
    expect(safeHash(' 0123ABCD ')).toBe('0123ABCD')
    await expect(readGraph(s, s.dir, { refs: ['no-such'], limit: 5 })).rejects.toThrow(/no-such/)
    await expect(readCommit(s, s.dir, 'deadbeef')).rejects.toThrow('There is no commit deadbeef in this repository')
    await expect(readCommitDiff(s, s.dir, 'deadbeef', 'a')).rejects.toThrow('There is no commit deadbeef in this repository')
    for (const file of ['../a', '/etc/passwd', '']) await expect(readCommitDiff(s, s.dir, 'deadbeef', file), file).rejects.toThrow(/not a path inside/)
  })
})

describe('one commit of a real repository', () => {
  const long = Array.from({ length: 30 }, (_, i) => `line ${i}\n`).join('')

  it('has its message, parents, marks and files against the first parent', async () => {
    const s = scratch()
    s.write('a.txt', long)
    s.write('bin.dat', new Uint8Array([0, 1, 2, 0]))
    const root = s.commit('root')
    s.run('switch', '-q', '-c', 'side')
    s.run('mv', 'a.txt', 'c d.txt')
    s.write('b.txt', 'bee\n')
    const side = s.commit('side work\n\nBody text\n\n- with \x1f in it', '--author', 'Bob <b@example.org>')
    s.run('switch', '-q', 'main')
    s.commit('main work')
    const merge = s.merge('side', 'merge side')

    s.trips = 0
    const d = await readCommit(s, s.dir, merge)
    expect(s.trips).toBe(1)
    expect(d).toMatchObject({ hash: merge, subject: 'merge side', body: '', refs: [{ name: 'main', kind: 'branch', current: true }] })
    expect(d.parents).toHaveLength(2)
    expect(d.files).toEqual([
      { path: 'b.txt', oldPath: null, status: 'A', additions: 1, deletions: 0 },
      { path: 'c d.txt', oldPath: 'a.txt', status: 'R', additions: 0, deletions: 0 },
    ])
    expect(await readCommit(s, s.dir, side.slice(0, 7).toUpperCase())).toMatchObject({ hash: side, author: 'Bob', committer: 'Ada Öz', body: 'Body text\n\n- with \x1f in it' })
    const first = await readCommit(s, s.dir, root)
    expect(first.parents).toEqual([])
    expect(first.files).toEqual([
      { path: 'a.txt', oldPath: null, status: 'A', additions: 30, deletions: 0 },
      { path: 'bin.dat', oldPath: null, status: 'A', additions: null, deletions: null },
    ])

    const renamed = await readCommitDiff(s, s.dir, merge, 'c d.txt')
    expect(renamed).toContain('rename from a.txt')
    expect(renamed).not.toContain('new file mode')
    expect(await readCommitDiff(s, s.dir, merge, 'b.txt')).toContain('+bee')
    expect(await readCommitDiff(s, s.dir, root, 'a.txt')).toContain('+line 29')
    expect(await readCommitDiff(s, s.dir, root, 'bin.dat')).toMatch(/^Binary files .* differ$/m)
  })

  it('takes file names as they are', async () => {
    const s = scratch()
    const names = ['-c', '--output=x', 'pages/[id].vue', 'tab\there.txt', 'new\nline.txt', 'größe "q" \'s\'.txt', '日本語/ファイル.md', ' lead', ':(top)x', 'back\\slash', '$(id)']
    s.commit('empty')
    for (const n of names) s.write(n, 'one\n')
    const added = s.commit('add')
    expect((await readCommit(s, s.dir, added)).files.map(f => [f.path, f.status, f.additions]).sort()).toEqual(names.map(n => [n, 'A', 1]).sort())
    for (const n of names) {
      const diff = await readCommitDiff(s, s.dir, added, n)
      expect(diff.match(/^diff --git/gm), n).toHaveLength(1)
      expect(diff, n).toContain('+one')
    }
    s.write('-old', long)
    s.commit('before')
    s.run('mv', '--', '-old', '-new name\n2')
    const moved = s.commit('move')
    expect((await readCommit(s, s.dir, moved)).files).toEqual([{ path: '-new name\n2', oldPath: '-old', status: 'R', additions: 0, deletions: 0 }])
    expect(await readCommitDiff(s, s.dir, moved, '-new name\n2')).toContain('rename from -old')
  })

  it('has no files when it changed none, and cuts a huge diff at a line', async () => {
    const s = scratch()
    const empty = await readCommit(s, s.dir, s.commit('nothing'))
    expect(empty.files).toEqual([])
    s.write('big.txt', 'a line of the big file\n'.repeat(40_000))
    const diff = await readCommitDiff(s, s.dir, s.commit('big'), 'big.txt')
    expect(diff.length).toBeLessThan(410 * 1024)
    expect(diff.trimEnd().split('\n').slice(-2)).toEqual(['+a line of the big file', expect.stringMatching(/^\\ Diff truncated/)])
  })
})

describe('what git prints', () => {
  it('is read field by field, and what is not a record is left out', () => {
    expect(parseGraph('')).toEqual([])
    expect(parseGraph('short\x1frecord\x1e')).toEqual([])
    expect(parseGraph('h\x1fs\x1f\x1fA\x1fe\x1fsoon\x1f\x1fsubject\x1e')).toEqual([])
    expect(parseGraph('h\x1fs\x1fp q\x1fA\x1fe\x1f5\x1f\x1fsub\x1fject\x1e\n')).toEqual([
      { hash: 'h', shortHash: 's', parents: ['p', 'q'], author: 'A', authorEmail: 'e', time: 5000, refs: [], subject: 'sub\x1fject' },
    ])
    expect(parseCommitMeta('h\x1fs')).toBeNull()
    expect(parseCommitFiles('R100\0only-old', '')).toEqual([])
    expect(parseDecorations('HEAD -> refs/heads/a, refs/remotes/origin/HEAD, refs/stash, tag: refs/tags/v1, refs/notes/x')).toEqual([
      { name: 'a', kind: 'branch', current: true }, { name: 'v1', kind: 'tag', current: false },
    ])
  })

  it('goes on after an answer that was cut off', async () => {
    const record = (n: number) => `${n}\x1f${n}\x1f\x1fA\x1fe\x1f5\x1f\x1fs${n}\x1e`
    const ok = (out: string, truncated = false): GitResult => ({ code: truncated ? 141 : 0, out, err: '', truncated })
    const g = await readGraph({ gitBatch: async () => [ok('1\n'), ok('main\n'), ok(`${record(1)}\n${record(2)}\n3\x1f3\x1f\x1fA\x1fe\x1f5\x1f\x1fcut`, true)] }, '/x', { limit: 50 })
    expect(subjects(g)).toEqual(['s1', 's2'])
    expect(g.more).toBe(true)
  })
})

describe('the preview\'s history', () => {
  const repo = (more: Partial<PreviewRepo> = {}): PreviewRepo => ({
    branch: 'feat/orders', branches: ['feat/orders', 'main'], ahead: 2, behind: 0, upstream: true, changes: [], diffs: {}, empty: false, ...more,
  })
  const git = (r: PreviewRepo) => ({ gitBatch: async (_: string, commands: readonly GitCommand[], options?: GitBatchOptions) => runPreview(r, commands, options) })

  it('is long, has every kind of mark, and reads like git\'s', async () => {
    const g = git(repo())
    const all = await readGraph(g, '', { limit: 1000 })
    expect(all.commits.length).toBeGreaterThanOrEqual(250)
    expect(new Set(all.commits.map(c => c.hash)).size).toBe(all.commits.length)
    const at = new Map(all.commits.map((c, i) => [c.hash, i]))
    all.commits.forEach((c, i) => c.parents.forEach(p => expect(at.get(p)!, c.subject).toBeGreaterThan(i)))
    expect(all.commits.some(c => c.parents.length > 1)).toBe(true)
    const refs = all.commits.flatMap(c => c.refs)
    expect(new Set(refs.map(r => r.kind))).toEqual(new Set(['branch', 'remote', 'tag']))
    expect(refs.filter(r => r.current)).toEqual([{ name: 'feat/orders', kind: 'branch', current: true }])
    const layout = createLaneLayout()
    expect(Math.max(...all.commits.map(c => layout.place(c).width))).toBeGreaterThan(2)
    expect((await readGraph(g, '', { limit: 100, skip: 100 })).commits).toEqual(all.commits.slice(100, 200))
    expect((await readGraph(g, '', { limit: 50, text: 'invoice', author: 'mara' })).commits.length).toBeGreaterThan(0)
    expect((await readGraph(g, '', { limit: 1, refs: [all.commits[40]!.hash.slice(0, 8)] })).commits[0]!.hash).toBe(all.commits[40]!.hash)
  })

  it('opens every commit and every file as the list says it', async () => {
    const g = git(repo())
    const { commits } = await readGraph(g, '', { limit: 1000 })
    const seen = new Set<string>()
    for (const c of commits) {
      const d = await readCommit(g, '', c.hash)
      expect(d).toMatchObject({ subject: c.subject, parents: c.parents, refs: c.refs })
      for (const f of d.files) {
        seen.add(f.additions === null ? 'binary' : f.status)
        const diff = await readCommitDiff(g, '', c.hash, f.path)
        if (f.additions === null) expect(diff).toContain('Binary files')
        else expect(diff.match(/^\+(?!\+)/gm)?.length ?? 0, f.path).toBe(f.additions)
        if (f.oldPath) expect(diff).toContain(`rename from ${f.oldPath}`)
      }
    }
    expect([...seen].sort()).toEqual(['A', 'D', 'M', 'R', 'binary'])
    await expect(readCommit(g, '', 'deadbeef')).rejects.toThrow(/There is no commit/)
  })

  it('is empty in an empty repository, and follows its branches', async () => {
    expect(await readGraph(git(repo({ empty: true })), '', { limit: 50 })).toMatchObject({ head: null, commits: [], more: false })
    const r = repo()
    const g = git(r)
    const before = await readGraph(g, '', { limit: 1000 })
    r.branches.push('fix/new')
    r.branch = 'fix/new'
    const after = await readGraph(g, '', { limit: 1000 })
    expect(after).toMatchObject({ head: before.head, branch: 'fix/new' })
    r.branch = null
    expect((await readGraph(g, '', { limit: 1000 })).commits.flatMap(c => c.refs).filter(x => x.current)).toEqual([{ name: 'HEAD', kind: 'head', current: true }])
  })
})
