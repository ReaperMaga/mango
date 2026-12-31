/**
 * The disk of a run in slices (`app/coordinator/sliceDisk.ts`) on real repositories in the system's temporary folder: every
 * operation, twice each, and `open`, `gather`, `land` and `close` cut off between Git calls and called again.
 *
 *   node --test tests/slicesDisk.test.ts
 *   MANGO_SLICES_EVERY_CUT=1 node --test tests/slicesDisk.test.ts     (after a change of the disk: cut off after every single call)
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { runGit, sliceOperation, type RunGit } from '../app/coordinator/sliceDisk.ts'
import { LIMITS, type DiskOps, type Gathered, type OpName, type OpRequest } from '../app/slices/contract.ts'
import type { Folder } from '../app/types/slices.ts'

// Nobody's own Git settings.
process.env.GIT_CONFIG_GLOBAL = join(tmpdir(), 'mango-no-git-config')
process.env.GIT_CONFIG_NOSYSTEM = '1'
const windows = process.platform === 'win32'
const side = { concurrency: 6, timeout: 60_000 }

type Ctx = { after(f: () => void): void }
const RUN = 'o-test'

function sh(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd()
}
function put(root: string, files: Record<string, string | Buffer>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}

/** A repository on `main` with a few files, in a folder whose path has a space and an umlaut. */
function repo(t: Ctx, files: Record<string, string | Buffer> = {}, sub = '') {
  const parent = realpathSync.native(mkdtempSync(join(tmpdir(), 'mango disk ü-')))
  t.after(() => rmSync(parent, { recursive: true, force: true, maxRetries: 5 }))
  const root = join(parent, 'app')
  mkdirSync(root)
  sh(root, 'init', '-q', '-b', 'main')
  for (const [k, v] of [['user.name', 'Ada'], ['user.email', 'ada@example.com'], ['core.autocrlf', 'false']]) sh(root, 'config', k!, v!)
  put(root, { 'a.txt': 'one\ntwo\nthree\n', 'gone.txt': 'bye\n', 'src/ä b.txt': 'deep\n', '.gitignore': 'ignored/\n*.log\n', ...files })
  sh(root, 'add', '-A')
  sh(root, 'commit', '-qm', 'start')
  return project(sub ? join(root, sub) : root, root, parent)
}
type Options = { git?: RunGit; signal?: AbortSignal; run?: string }
function project(dir: string, root: string, parent: string) {
  const op = <K extends OpName>(name: K, args: DiskOps[K]['args'], o: Options = {}) =>
    sliceOperation(dir, { op: name, run: o.run ?? RUN, ...args } as unknown as OpRequest, o.signal, { git: o.git, lockMs: 300 }) as Promise<DiskOps[K]['result']>
  return {
    dir, root, parent, op,
    git: (...args: string[]) => sh(root, ...args),
    read: (path: string) => readFileSync(join(root, path), 'utf8'),
    commit(files: Record<string, string>, message = 'more') {
      put(root, files)
      sh(root, 'add', '-A')
      sh(root, 'commit', '-qm', message)
      return sh(root, 'rev-parse', 'HEAD')
    },
    open: (place = 's', o: Options = {}) => op('open', { place, branch: 'main' }, o),
    gather: (place = 's', o: Options = {}) => op('gather', { place, branch: 'main', message: 'feat: work' }, o),
  }
}
type Project = ReturnType<typeof repo>

function change(g: Gathered) {
  assert.equal(g.how, 'change', JSON.stringify(g))
  return (g as Extract<Gathered, { how: 'change' }>).change
}
/** Gathers, seals and lands a copy. */
async function landed(p: Project, place = 's') {
  change(await p.gather(place))
  const sealed = await p.op('seal', { place, branch: 'main', message: 'feat: work' })
  assert.ok(sealed)
  assert.deepEqual(await p.op('land', { branch: 'main', ...sealed }), { how: 'landed' })
  return sealed
}
const twice = async <T>(f: () => Promise<T>) => {
  const first = await f()
  assert.deepEqual(await f(), first)
  return first
}
const data = (p: Project) => join(p.root, '.git', 'mango-slices', readdirSync(join(p.root, '.git', 'mango-slices'))[0]!)

/* ---------- the review rules ---------- */

describe('the review rules', side, () => {
  const rules = async (p: Project) => (await p.op('rules', {})).text

  test('as they are in the project folder now, committed or not', async (t) => {
    const p = repo(t)
    assert.equal(await rules(p), '')
    put(p.root, { 'REVIEW.md': '\ufeff# Rules\r\n\r\n- Größe zählt\r\n' })
    assert.equal(await twice(() => rules(p)), '# Rules\n\n- Größe zählt')
    assert.equal((await p.op('look', {})).dirty, 0, 'a run sees them')
    p.commit({ 'REVIEW.md': '- Two\n' })
    put(p.root, { 'REVIEW.md': '- Three\n', 'src/REVIEW.md': 'x' })
    assert.equal(await rules(p), '- Three')
    assert.equal((await p.op('look', {})).dirty, 1, 'only that one is meant')
    assert.ok(!existsSync(join(p.root, '.git', 'mango-slices')))
    // An agent's copy does not count.
    const f = await p.open()
    put(f.path, { 'REVIEW.md': '- Mine\n' })
    assert.equal(await rules(p), '- Three')
    rmSync(join(p.root, 'REVIEW.md'))
    assert.equal(await rules(p), '')
  })

  test('of a project in a subfolder', async (t) => {
    const p = repo(t, { 'web/a.txt': 'x\n' }, 'web')
    put(p.root, { 'REVIEW.md': 'outside', 'web/REVIEW.md': 'inside' })
    assert.equal(await rules(p), 'inside')
    assert.equal((await p.op('look', {})).dirty, 1)
  })

  test('cut at the end of a line', async (t) => {
    const p = repo(t)
    const row = `- ${'ü'.repeat(97)}\n`
    put(p.root, { 'REVIEW.md': row.repeat(3000) })
    const text = await rules(p)
    assert.equal(text, row.repeat(LIMITS.rules / 100).trimEnd())
    put(p.root, { 'REVIEW.md': '€'.repeat(100_000) })
    assert.equal(await rules(p), '€'.repeat(LIMITS.rules))
    put(p.root, { 'REVIEW.md': `x${'😀'.repeat(50_000)}` })
    assert.equal(await rules(p), `x${'😀'.repeat(LIMITS.rules / 2 - 1)}`, 'no half character')
    put(p.root, { 'REVIEW.md': 'x'.repeat(LIMITS.rules) })
    assert.equal((await rules(p)).length, LIMITS.rules)
    // A title above one endless line is not all there is.
    put(p.root, { 'REVIEW.md': `# Rules\n\n${'x'.repeat(LIMITS.rules)}` })
    assert.equal(await rules(p), `# Rules\n\n${'x'.repeat(LIMITS.rules - 9)}`)
  })

  test('what is no text, no file or none of the project is none', { skip: windows }, async (t) => {
    const p = repo(t)
    const file = join(p.root, 'REVIEW.md')
    for (const bytes of [Buffer.from([0x89, 0x50, 0xff, 0xfe]), Buffer.from('a\0b'), Buffer.from('- Rule\n', 'utf16le')]) {
      writeFileSync(file, bytes)
      assert.equal(await rules(p), '')
    }
    rmSync(file)
    mkdirSync(file)
    assert.equal(await rules(p), '')
    rmSync(file, { recursive: true })
    execFileSync('mkfifo', [file])
    assert.equal(await rules(p), '')
    rmSync(file)
    put(p.root, { 'docs/rules.md': 'linked', '.env': 'A=1' })
    writeFileSync(join(p.parent, 'secret.md'), 'secret')
    for (const [to, text] of [['docs/rules.md', 'linked'], ['../secret.md', ''], [join(p.parent, 'secret.md'), ''], ['.env', ''], ['.git/config', ''], ['nowhere', ''], ['REVIEW.md', '']] as const) {
      symlinkSync(to, file)
      assert.equal(await rules(p), text, to)
      unlinkSync(file)
    }
    await assert.rejects(sliceOperation(join(p.parent, 'gone'), { op: 'rules', run: RUN }), /does not exist any more/)
  })
})

/* ---------- look and begin ---------- */

describe('look and begin', side, () => {
  test('look reads the project and changes nothing', async (t) => {
    const p = repo(t)
    const head = p.git('rev-parse', 'HEAD')
    assert.deepEqual(await twice(() => p.op('look', {})), { branch: 'main', commit: head, dirty: 0 })
    put(p.root, { 'a.txt': 'x\n', 'neu/ü.txt': 'x', 'neu/b.txt': 'x', 'x.log': '' })
    assert.equal((await p.op('look', {})).dirty, 3)
    p.git('checkout', '-q', '--detach')
    assert.equal((await p.op('look', {})).branch, null)
    assert.ok(!existsSync(join(p.root, '.git', 'mango-slices')))
  })

  test('look says why no run can work here', async (t) => {
    const p = repo(t)
    const plain = join(p.parent, 'plain')
    mkdirSync(plain)
    const at = (dir: string, git?: RunGit) => sliceOperation(dir, { op: 'look', run: RUN }, undefined, { git })
    assert.equal((await at(plain) as { problem: string }).problem, 'no-git')
    sh(plain, 'init', '-q', '-b', 'trunk')
    assert.deepEqual(await at(plain), { problem: 'empty', branch: 'trunk', commit: null, dirty: 0 })
    mkdirSync(join(p.root, 'ignored'))
    assert.equal((await at(join(p.root, 'ignored')) as { problem: string }).problem, 'no-git')
    assert.equal((await at(p.root, async () => { throw new Error('ENOENT') }) as { problem: string }).problem, 'git')
    // Anything else Git says itself.
    const odd = repo(t)
    appendFileSync(join(odd.root, '.git/config'), '\n[broken\n')
    await assert.rejects(odd.op('look', {}), /bad config line/)
    const owned: RunGit = async (cwd, args, o) => args[0] === 'rev-parse' ? { code: 128, out: Buffer.alloc(0), err: "fatal: detected dubious ownership in repository at '/x'\n" } : runGit(cwd, args, o)
    await assert.rejects(p.op('look', {}, { git: owned }), /dubious ownership/)
    assert.equal((await at(p.root, async () => ({ code: 0, out: Buffer.from('git version 2.29.1\n'), err: '' })) as { problem: string }).problem, 'git')
    await assert.rejects(at(join(p.parent, 'nowhere')), /does not exist/)
    p.git('checkout', '-qb', 'other')
    p.commit({ 'a.txt': 'other\n' })
    p.git('checkout', '-q', 'main')
    p.commit({ 'a.txt': 'main\n' })
    assert.throws(() => p.git('merge', 'other'))
    assert.equal((await p.op('look', {})).problem, 'busy')
  })

  test('begin takes the branch there is, or makes one', async (t) => {
    const p = repo(t)
    const start = p.git('rev-parse', 'HEAD')
    assert.deepEqual(await twice(() => p.op('begin', { branch: null })), { branch: 'main', start })
    put(p.root, { 'a.txt': 'mine\n' })
    assert.deepEqual(await twice(() => p.op('begin', { branch: 'feat/x' })), { branch: 'feat/x', start })
    assert.equal(p.git('branch', '--show-current'), 'feat/x')
    assert.equal(p.read('a.txt'), 'mine\n')
    await assert.rejects(p.op('begin', { branch: 'main' }), /already exists/)
    for (const bad of ['-x', 'a..b', 'a b', 'mango', 'mango/x', 'x.lock', 'a\u0007']) await assert.rejects(p.op('begin', { branch: bad }), Error, bad)
    p.git('checkout', '-q', '--detach')
    await assert.rejects(p.op('begin', { branch: null }), /No branch is checked out/)
  })

  test('what is no name of a run, a place or a commit is refused', async (t) => {
    const p = repo(t)
    await assert.rejects(p.op('look', {}, { run: '../x' }), /no run/)
    for (const place of ['', '../x', 'A', '1a', 'x'.repeat(42)]) await assert.rejects(p.open(place), /no name/)
    await p.open()
    await assert.rejects(p.op('restore', { place: 's', commit: 'HEAD' }), /no Git commit/)
    await assert.rejects(p.op('restore', { place: 's', commit: 'a'.repeat(40) }), /not in the repository/)
    await assert.rejects(p.op('nothing' as 'look', {}), /cannot do/)
  })
})

/* ---------- copies ---------- */

describe('open, close and tidy', side, () => {
  test('a copy at the tip, with the env files, without the hooks', async (t) => {
    const p = repo(t, { '.gitignore': '.env\nignored/\n', 'web/x': '' })
    put(p.root, { '.env': 'A=1\n', 'web/.env.local': 'B=2\n', '.env.example': 'no\n', 'ignored/deep/.env': 'no\n', 'other.txt': 'mine' })
    put(p.root, { '.git/hooks/post-checkout': '#!/bin/sh\ntouch hooked\n' })
    if (!windows) {
      execFileSync('chmod', ['+x', join(p.root, '.git/hooks/post-checkout')])
      execFileSync('chmod', ['600', join(p.root, '.env')])
      symlinkSync('/etc/passwd', join(p.root, 'evil.env'))
    }
    const f = await twice(() => p.open())
    assert.match(f.path, /app-mango-[a-z0-9]{6}-s$/)
    assert.equal(dirname(f.path), p.parent)
    assert.match(f.branch, /^mango\/[a-z0-9]{6}\/s$/)
    assert.equal(f.from, p.git('rev-parse', 'HEAD'))
    assert.deepEqual(readdirSync(f.path).sort(), ['.env', '.git', '.gitignore', 'a.txt', 'gone.txt', 'src', 'web'])
    assert.deepEqual(readdirSync(join(f.path, 'web')).sort(), ['.env.local', 'x'])
    if (!windows) {
      assert.equal(statSync(join(f.path, '.env')).mode & 0o777, 0o600)
      assert.equal(statSync(data(p)).mode & 0o777, 0o700)
      assert.equal(statSync(join(data(p), 's.json')).mode & 0o777, 0o600)
    }
    // Env files are nobody's change, and stay when the copy is put back.
    assert.equal((await p.gather()).how, 'empty')
    await p.op('restore', { place: 's', commit: f.from })
    assert.ok(existsSync(join(f.path, 'web/.env.local')))
  })

  test('a folder that is gone is made again, with what was committed in it', async (t) => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'new.txt': 'work\n' })
    const { commit } = change(await p.gather())
    rmSync(f.path, { recursive: true })
    p.commit({ 'later.txt': 'x' })
    assert.deepEqual(await twice(() => p.open()), f)
    assert.equal(sh(f.path, 'rev-parse', 'HEAD'), commit)
    assert.equal(readFileSync(join(f.path, 'new.txt'), 'utf8'), 'work\n')
    // One without work of its own starts where the branch is now.
    const g = await p.open('t')
    rmSync(g.path, { recursive: true })
    const tip = p.commit({ 'even later.txt': 'x' })
    assert.equal((await p.open('t')).from, tip)
  })

  test('somebody else\'s folder in the place of a copy is left alone', async (t) => {
    const p = repo(t)
    const f = await p.open()
    await p.op('close', { place: 's' })
    put(f.path, { 'theirs.txt': 'x' })
    await assert.rejects(p.open(), /in the way/)
    await p.op('close', { place: 's' })
    assert.ok(existsSync(join(f.path, 'theirs.txt')))
    const g = await p.open('t')
    rmSync(join(g.path, '.git'))
    for (const again of [() => p.open('t'), () => p.gather('t')]) await assert.rejects(again(), /no worktree/)
    const record = join(data(p), 't.json')
    writeFileSync(record, readFileSync(record, 'utf8').replace(/"path":"[^"]+"/, `"path":${JSON.stringify(p.root)}`))
    await assert.rejects(p.op('close', { place: 't' }), /does not fit/)
    assert.ok(existsSync(join(p.root, 'a.txt')))
  })

  test('close and tidy take only this run\'s copies', async (t) => {
    const p = repo(t)
    const one = await p.open('one')
    const two = await p.open('two')
    const other = await p.open('one', { run: 'o-other' })
    const lost = await p.open('lost')
    const own = join(p.parent, 'app-own')
    p.git('worktree', 'add', '-q', '-b', 'own', own)
    // By its key: the other run has a folder of records too.
    unlinkSync(join(p.root, '.git/mango-slices', lost.branch.split('/')[1]!, 'lost.json'))
    if (!windows) {
      mkdirSync(join(one.path, 'cache'))
      put(one.path, { 'cache/x': '' })
      execFileSync('chmod', ['555', join(one.path, 'cache')])
    }
    await twice(() => p.op('close', { place: 'one' }))
    assert.ok(!existsSync(one.path))
    assert.deepEqual(await p.op('tidy', { keep: ['two'] }), { closed: ['lost'] })
    assert.ok(!existsSync(lost.path) && existsSync(two.path))
    assert.deepEqual(await p.op('tidy', { keep: [] }), { closed: ['two'] })
    assert.deepEqual(await p.op('tidy', { keep: [] }), { closed: [] })
    assert.ok(existsSync(other.path) && existsSync(own))
    assert.deepEqual(p.git('for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').sort(), ['main', other.branch, 'own'].sort())
  })

  test('a project in a subfolder, reached through a link', { skip: windows }, async (t) => {
    const p = repo(t, { 'packages/web/index.js': 'x\n' }, 'packages/web')
    const link = join(p.parent, 'link')
    symlinkSync(p.dir, link)
    const f = await p.open()
    assert.ok(f.path.endsWith('-s/packages/web'))
    assert.deepEqual(await project(link, p.root, p.parent).open(), f)
    const run = await p.op('run', { place: 's', commit: null, command: 'pwd', limitMs: 9000 })
    assert.equal(run.output, f.path)
    put(f.path, { 'index.js': 'y\n', '../../a.txt': 'also\n' })
    assert.deepEqual(change(await p.gather()).files.map(x => x.path), ['a.txt', 'packages/web/index.js'])
    await landed(p)
    assert.equal(p.read('packages/web/index.js'), 'y\n')
  })

  test('a project that is a linked worktree itself', async (t) => {
    const p = repo(t)
    const linked = join(p.parent, 'linked')
    p.git('worktree', 'add', '-q', '-b', 'feature', linked)
    const q = project(linked, linked, p.parent)
    const f = await q.op('open', { place: 's', branch: 'feature' })
    put(f.path, { 'a.txt': 'changed\n' })
    const g = change(await q.op('gather', { place: 's', branch: 'feature', message: 'm' }))
    assert.equal(g.files.length, 1)
    const sealed = await q.op('seal', { place: 's', branch: 'feature', message: 'm' })
    assert.deepEqual(await q.op('land', { branch: 'feature', ...sealed! }), { how: 'landed' })
    assert.equal(q.read('a.txt'), 'changed\n')
    assert.equal(p.read('a.txt'), 'one\ntwo\nthree\n')
    assert.deepEqual(await q.op('tidy', { keep: [] }), { closed: ['s'] })
  })

  test('submodules come from the project, and nothing inside them lands', async (t) => {
    const p = repo(t)
    const lib = repo(t, { 'lib.txt': 'lib\n' })
    p.git('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lib.root, 'libs/lib ü')
    p.git('commit', '-qm', 'submodule')
    // Its server is gone: the copy has to come from the project.
    renameSync(lib.root, `${lib.root}-moved`)
    const f = await p.open()
    const inside = join(f.path, 'libs/lib ü')
    assert.equal(readFileSync(join(inside, 'lib.txt'), 'utf8'), 'lib\n')
    assert.equal((await p.gather()).how, 'empty')
    put(inside, { 'lib.txt': 'changed\n' })
    await assert.rejects(p.gather(), /submodule/)
    await p.op('restore', { place: 's', commit: f.from })
    assert.equal(readFileSync(join(inside, 'lib.txt'), 'utf8'), 'lib\n')
    // A newer one on the branch comes in and is not taken for a change.
    const own = join(p.root, 'libs/lib ü')
    put(own, { 'lib.txt': 'newer\n' })
    sh(own, '-c', 'user.name=x', '-c', 'user.email=x@y', 'commit', '-qam', 'newer')
    p.git('commit', '-qam', 'bump')
    put(f.path, { 'a.txt': 'x\n' })
    assert.deepEqual(change(await p.gather()).files.map(x => x.path), ['a.txt'])
    assert.equal(readFileSync(join(inside, 'lib.txt'), 'utf8'), 'newer\n')
    assert.deepEqual(change(await p.gather()).files.map(x => x.path), ['a.txt'])
    await landed(p)
    await p.op('close', { place: 's' })
    assert.ok(!existsSync(f.path))
  })
})

describe('the person\'s repository stays theirs', side, () => {
  for (const where of ['not fetched', 'config says none', '.gitmodules says none']) test(`a submodule: ${where}`, async (t) => {
    const p = repo(t)
    const lib = repo(t, { 'lib.txt': 'lib\n' })
    p.git('remote', 'add', 'origin', 'https://example.com/the-app.git')
    p.git('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lib.root, 'dep')
    if (where.startsWith('.git')) p.git('config', '-f', '.gitmodules', 'submodule.dep.update', 'none')
    p.git('commit', '-qam', 'submodule')
    if (where.startsWith('config')) p.git('config', 'submodule.dep.update', 'none')
    if (where.startsWith('not')) p.git('submodule', '--quiet', 'deinit', '-f', 'dep')
    else sh(join(p.root, 'dep'), 'config', 'remote.origin.url', 'https://example.com/the-library.git')
    const before = p.read('.git/config')
    const f = await p.open()
    assert.equal(p.read('.git/config'), before)
    if (where.startsWith('not')) return
    assert.equal(readFileSync(join(f.path, 'dep/lib.txt'), 'utf8'), 'lib\n')
    assert.equal(sh(join(f.path, 'dep'), 'config', 'remote.origin.url'), 'https://example.com/the-library.git')
  })

  test('a copy whose .git leads to the project, or to another copy, is none any more', async (t) => {
    const p = repo(t)
    const f = await p.open()
    const other = await p.open('other')
    put(p.root, { 'a.txt': 'staged by the person\n' })
    p.git('add', 'a.txt')
    const now = () => [p.git('branch', '--show-current'), p.git('status', '--porcelain'), p.git('log', '--all', '--oneline')]
    const before = now()
    for (const to of [join(p.root, '.git'), sh(other.path, 'rev-parse', '--absolute-git-dir')]) {
      put(f.path, { '.git': `gitdir: ${to}\n`, 'n.txt': 'n' })
      for (const act of [
        () => p.open(), () => p.gather(), () => p.op('restore', { place: 's', commit: f.from }), () => p.op('seal', { place: 's', branch: 'main', message: 'x' }),
        () => p.op('run', { place: 's', commit: null, command: 'true', limitMs: 9000 }), () => p.op('revert', { place: 's', branch: 'main', commit: f.from }),
      ]) await assert.rejects(act(), /no worktree of this project any more/)
      assert.deepEqual(now(), before)
    }
    await p.op('close', { place: 's' })
    assert.deepEqual([now()[0], now()[1], existsSync(f.path), existsSync(other.path)], [before[0], before[1], false, true])
  })
})

/* ---------- gathering ---------- */

describe('gather, restore, revert and seal', side, () => {
  test('everything becomes one change against the branch', async (t) => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'a.txt': 'one\n2\nthree\nfour\n', 'neu ü.txt': 'x\n', 'bin.dat': Buffer.from([0, 1, 2]), 'x.log': 'ignored' })
    unlinkSync(join(f.path, 'gone.txt'))
    const landedMeanwhile = p.commit({ 'later.txt': 'x\n' })
    const g = await p.gather()
    assert.deepEqual(g.how === 'change' && g.brought, ['later.txt'])
    const c = change(g)
    assert.deepEqual(c.files, [
      { path: 'a.txt', added: 2, removed: 1, kind: 'changed' },
      { path: 'bin.dat', added: 0, removed: 0, kind: 'added' },
      { path: 'gone.txt', added: 0, removed: 1, kind: 'deleted' },
      { path: 'neu ü.txt', added: 1, removed: 0, kind: 'added' },
    ])
    assert.equal(p.git('rev-parse', `${c.shown}^`), landedMeanwhile)
    assert.equal(p.git('rev-parse', `${c.shown}^{tree}`), c.tree)
    assert.equal(c.left, undefined)
    const again = await p.gather()
    assert.deepEqual(change(again), c)
    assert.deepEqual(again.how === 'change' && again.brought, ['later.txt'])
    assert.equal(sh(f.path, 'log', '--format=%an <%ae>', '-1', c.commit), 'Ada <ada@example.com>')
  })

  test('secrets are left out and named, also when the agent committed them', async (t) => {
    const p = repo(t, { 'config/app.pem': 'known\n' })
    const f = await p.open()
    put(f.path, { '.env.production': 'KEY=1\n', 'certs/server.key': 'k', 'config/app.pem': 'changed\n', 'src/credentials.ts': 'code\n', 'b.txt': 'b\n' })
    const c = change(await twice(() => p.gather()))
    assert.deepEqual(c.left, ['.env.production', 'certs/server.key'])
    assert.deepEqual(c.files.map(x => x.path), ['b.txt', 'config/app.pem', 'src/credentials.ts'])
    sh(f.path, 'add', '-A')
    sh(f.path, 'commit', '-qm', 'all of it')
    const d = change(await p.gather())
    assert.deepEqual(d.left, c.left)
    assert.equal(d.tree, c.tree)
    assert.ok(existsSync(join(f.path, '.env.production')))
  })

  test('the work of an agent that commits, switches branches or detaches comes along', async (t) => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'one.txt': '1\n' })
    sh(f.path, 'add', '-A')
    sh(f.path, 'commit', '-qm', 'own commit')
    put(f.path, { 'two.txt': '2\n' })
    assert.deepEqual(change(await p.gather()).files.map(x => x.path), ['one.txt', 'two.txt'])
    sh(f.path, 'switch', '-qc', 'elsewhere')
    put(f.path, { 'three.txt': '3\n' })
    sh(f.path, 'add', '-A')
    sh(f.path, 'commit', '-qm', 'there')
    put(f.path, { 'four.txt': '4\n' })
    assert.equal(change(await p.gather()).files.length, 4)
    assert.equal(sh(f.path, 'branch', '--show-current'), f.branch)
    sh(f.path, 'checkout', '-q', '--detach')
    put(f.path, { 'five.txt': '5\n' })
    assert.equal(change(await p.gather()).files.length, 5)
    // It looked at an old commit: back again. With changes there nobody can tell what they belong to.
    sh(f.path, 'checkout', '-q', f.from)
    assert.equal(change(await p.gather()).files.length, 5)
    sh(f.path, 'checkout', '-q', f.from)
    put(f.path, { 'six.txt': '6\n' })
    await assert.rejects(p.gather(), /Another branch is checked out/)
    assert.ok(existsSync(join(f.path, 'six.txt')))
  })

  test('a conflict waits in the copy until its markers are gone', async (t) => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'a.txt': 'one\nmine\nthree\n', 'b.txt': 'b\n' })
    p.commit({ 'a.txt': 'one\ntheirs\nthree\n', 'c.txt': 'c\n' })
    assert.deepEqual(await twice(() => p.gather()), { how: 'conflict', files: ['a.txt'] })
    assert.match(readFileSync(join(f.path, 'a.txt'), 'utf8'), /^<{7} /m)
    // Staged, but not resolved.
    sh(f.path, 'add', '-A')
    assert.deepEqual(await p.gather(), { how: 'conflict', files: ['a.txt'] })
    // Even committed.
    sh(f.path, 'commit', '-qm', 'done?')
    assert.deepEqual(await p.gather(), { how: 'conflict', files: ['a.txt'] })
    put(f.path, { 'a.txt': 'one\nboth\nthree\n' })
    const g = await p.gather()
    assert.deepEqual(change(g).files.map(x => x.path), ['a.txt', 'b.txt'])
    assert.deepEqual(g.how === 'change' && g.brought, ['a.txt', 'c.txt'])
  })

  test('the same content on a later commit of the branch is another change', async (t) => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'a.txt': 'one\nmine\nthree\n' })
    const first = change(await p.gather())
    assert.equal(first.onto, p.git('rev-parse', 'main'))
    const tip = p.commit({ 'a.txt': 'one\ntheirs\nthree\n' })
    assert.equal((await p.gather()).how, 'conflict')
    // Its builder keeps its own version.
    put(f.path, { 'a.txt': 'one\nmine\nthree\n' })
    const then = change(await p.gather())
    assert.deepEqual([then.tree, then.onto], [first.tree, tip])
    assert.match(p.git('show', then.shown), /^-theirs$/m)
  })

  test('a reviewer\'s copy can show what changed since the last review, and what landed in between', async (t) => {
    const p = repo(t, { 'web/x.txt': 'x\n' }, 'web')
    const f = await p.open()
    put(f.path, { 'x.txt': 'first\n', 'y.txt': 'y\n' })
    const first = change(await p.gather())
    put(f.path, { 'x.txt': 'second\n' })
    const second = change(await p.gather())
    p.commit({ 'other.txt': 'theirs\n' })
    const third = change(await p.gather())
    await p.op('restore', { place: 's', commit: third.commit })
    const shows = (a: string, b: string) => sh(f.path, 'diff', '--name-only', a, b).split('\n').filter(Boolean)
    assert.match(sh(f.path, 'diff', first.tree, second.tree), /^-first$[^]*^\+second$/m)
    assert.deepEqual(shows(first.tree, second.tree), ['web/x.txt'])
    assert.deepEqual([shows(second.tree, third.tree), second.onto === third.onto], [['other.txt'], false])
  })

  test('a conflict without markers is settled by staging or changing the file', async (t) => {
    const p = repo(t, { 'pic.dat': Buffer.from([0, 1]) })
    const f = await p.open()
    put(f.path, { 'pic.dat': Buffer.from([0, 2]), 'gone.txt': 'changed\n' })
    put(p.root, { 'pic.dat': Buffer.from([0, 3]) })
    unlinkSync(join(p.root, 'gone.txt'))
    p.git('commit', '-qam', 'other')
    const both = { how: 'conflict', files: ['gone.txt', 'pic.dat'] }
    assert.deepEqual(await twice(() => p.gather()), both)
    put(f.path, { 'pic.dat': Buffer.from([0, 4]) })
    assert.deepEqual(await p.gather(), { how: 'conflict', files: ['gone.txt'] })
    sh(f.path, 'add', 'gone.txt')
    assert.deepEqual(change(await p.gather()).files.map(x => [x.path, x.kind]), [['gone.txt', 'added'], ['pic.dat', 'changed']])
  })

  test('lines that only look like markers are no conflict', async (t) => {
    const p = repo(t, { 'fixture.txt': '<<<<<<< ours\nx\n=======\ny\n>>>>>>> theirs\nend\n' })
    const f = await p.open()
    put(f.path, { 'fixture.txt': `mine\n${p.read('fixture.txt')}` })
    p.commit({ 'fixture.txt': `theirs\n${p.read('fixture.txt')}` })
    assert.equal((await p.gather()).how, 'conflict')
    put(f.path, { 'fixture.txt': `both\n<<<<<<< ours\nx\n=======\ny\n>>>>>>> theirs\nend\n` })
    assert.equal(change(await p.gather()).files.length, 1)
  })

  test('markers of another length are a conflict too', async (t) => {
    const p = repo(t, { '.gitattributes': 'a.txt conflict-marker-size=12\ngone.txt conflict-marker-size=3\n' })
    const f = await p.open()
    put(f.path, { 'a.txt': 'mine\n', 'gone.txt': 'mine\n' })
    p.commit({ 'a.txt': 'theirs\n', 'gone.txt': 'theirs\n' })
    assert.deepEqual(await twice(() => p.gather()), { how: 'conflict', files: ['a.txt', 'gone.txt'] })
    sh(f.path, 'add', '-A')
    assert.equal((await p.gather()).how, 'conflict')
    put(f.path, { 'a.txt': 'both\n', 'gone.txt': 'both\n' })
    assert.equal(change(await p.gather()).files.length, 2)
  })

  test('settings of the person\'s that would get in the way', { skip: windows }, async (t) => {
    const p = repo(t)
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', join(p.parent, 'k')])
    for (const [k, v] of [['gpg.format', 'ssh'], ['user.signingkey', join(p.parent, 'k.pub')], ['log.showSignature', 'true'], ['core.autocrlf', 'true'], ['core.safecrlf', 'true'], ['branch.main.mergeOptions', '--squash']]) p.git('config', k!, v!)
    p.git('commit', '-q', '-S', '--allow-empty', '-m', 'signed')
    const f = await p.open()
    assert.equal((await p.gather()).how, 'empty')
    put(f.path, { 'n.txt': 'lf\n' })
    await landed(p)
  })

  test('files outside a sparse checkout become part of the change', async (t) => {
    const p = repo(t, { 'in/x': '1\n', 'out/y': '1\n', 'out/z': '1\n' })
    p.git('sparse-checkout', 'set', '--cone', 'in')
    const f = await p.open()
    sh(f.path, 'sparse-checkout', 'set', '--cone', 'in')
    put(f.path, { 'in/n': 'n', 'out/new': 'n', 'out/y': '2\n' })
    assert.deepEqual(change(await p.gather()).files.map(x => x.path), ['in/n', 'out/new', 'out/y'])
    await landed(p)
    assert.equal(p.git('status', '--porcelain'), '')
  })

  test('a merge the agent left is finished', async (t) => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'a.txt': 'one\nmine\nthree\n' })
    sh(f.path, 'commit', '-qam', 'mine')
    p.commit({ 'a.txt': 'one\ntheirs\nthree\n' })
    assert.throws(() => sh(f.path, 'merge', 'main'))
    assert.deepEqual(await p.gather(), { how: 'conflict', files: ['a.txt'] })
    put(f.path, { 'a.txt': 'one\nboth\nthree\n' })
    change(await p.gather())
    assert.ok(!existsSync(join(p.root, '.git/worktrees', f.path.split('/').at(-1)!, 'MERGE_HEAD')))
  })

  test('restore brings a commit back, whatever is there, but not what setup made', async (t) => {
    const p = repo(t)
    const f = await p.open()
    await p.op('run', { place: 's', commit: null, command: 'mkdir -p gen ignored && echo 1 > gen/made.txt && echo 1 > ignored/cache && echo x >> a.txt', limitMs: 9000, setup: true })
    assert.equal(readFileSync(join(f.path, 'a.txt'), 'utf8'), 'one\ntwo\nthree\n')
    put(f.path, { 'a.txt': 'work\n' })
    const { commit } = change(await p.gather())
    assert.equal(change(await p.gather()).files.length, 1)
    p.commit({ 'a.txt': 'theirs\n' })
    assert.equal((await p.gather()).how, 'conflict')
    put(f.path, { 'new/deep/x.txt': 'x', 'gen/other.txt': 'x' })
    await twice(() => p.op('restore', { place: 's', commit }))
    assert.equal(sh(f.path, 'rev-parse', 'HEAD'), commit)
    assert.equal(sh(f.path, 'status', '--porcelain'), '?? gen/')
    assert.deepEqual(readdirSync(join(f.path, 'gen')), ['made.txt'])
    assert.ok(existsSync(join(f.path, 'ignored/cache')) && !existsSync(join(f.path, 'new')))
    sh(f.path, 'checkout', '-q', '--detach', f.from)
    await p.op('restore', { place: 's', commit })
    assert.equal(sh(f.path, 'branch', '--show-current'), f.branch)
    assert.throws(() => sh(f.path, 'rebase', 'main'))
    await p.op('restore', { place: 's', commit })
    assert.equal(sh(f.path, 'rev-parse', 'HEAD'), commit)
    assert.match(sh(f.path, 'status'), /^On branch mango/)
  })

  test('a landed change is taken out again, or in conflict with later ones', async (t) => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'a.txt': 'one\nslice\nthree\n', 'added.txt': 'x\n' })
    const { commit } = await landed(p)
    p.commit({ 'later.txt': 'y\n' })
    await p.open('s-undo')
    const g = await p.op('revert', { place: 's-undo', branch: 'main', commit })
    assert.deepEqual(change(g).files.map(x => [x.path, x.kind]), [['a.txt', 'changed'], ['added.txt', 'deleted']])
    assert.equal(change(await p.op('revert', { place: 's-undo', branch: 'main', commit })).tree, change(g).tree)
    await landed(p, 's-undo')
    assert.equal(p.read('a.txt'), 'one\ntwo\nthree\n')
    // Out already: nothing to do.
    const again = await p.op('revert', { place: 's-undo', branch: 'main', commit })
    assert.equal(again.how, 'empty')
    p.commit({ 'a.txt': 'one\nsomething else\nthree\n' })
    assert.deepEqual(await twice(() => p.op('revert', { place: 's-undo', branch: 'main', commit })), { how: 'conflict', files: ['a.txt'] })
    const u = await p.open('s-undo')
    assert.equal(sh(u.path, 'status', '--porcelain'), '')
    await assert.rejects(p.op('revert', { place: 's-undo', branch: 'main', commit: change(g).shown }), /not on main/)
  })

  test('seal makes one commit of the person\'s, unless the branch went on', async (t) => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'a.txt': 'work\n' })
    const c = change(await p.gather())
    const tip = p.git('rev-parse', 'main')
    const sealed = await p.op('seal', { place: 's', branch: 'main', message: 'feat: pay\n\n# not a comment' })
    assert.equal(sealed!.onto, tip)
    assert.equal(p.git('log', '-1', '--format=%P|%T|%an|%ce|%B', sealed!.commit), `${tip}|${c.tree}|Ada|ada@example.com|feat: pay\n\n# not a comment`)
    p.commit({ 'x.txt': '' })
    assert.equal(await p.op('seal', { place: 's', branch: 'main', message: 'm' }), null)
  })

  test('without a name of the person\'s, Mango\'s', async (t) => {
    const p = repo(t)
    p.git('config', '--unset', 'user.name')
    p.git('config', '--unset', 'user.email')
    const f = await p.open()
    put(f.path, { 'a.txt': 'work\n' })
    assert.equal(sh(f.path, 'log', '-1', '--format=%an %ae', change(await p.gather()).commit), 'Mango mango@localhost')
  })
})

/* ---------- running ---------- */

describe('run and picture', { ...side, skip: windows }, () => {
  test('a command runs on exactly the commit and leaves nothing behind', async (t) => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'a.txt': 'work\n' })
    const c = change(await p.gather())
    put(f.path, { 'a.txt': 'not this\n', 'stray.txt': '' })
    const r = await p.op('run', { place: 's', commit: c.commit, command: 'cat a.txt; ls stray.txt 2>/dev/null; echo junk > junk.txt; echo x > a.txt; exit 4', limitMs: 9000 })
    assert.deepEqual([r.code, r.output, r.tree, r.stopped], [4, 'work', c.tree, undefined])
    assert.equal(sh(f.path, 'status', '--porcelain'), '')
    const long = await p.op('run', { place: 's', commit: null, command: 'seq 1 3000', limitMs: 9000 })
    assert.ok(long.output.length <= 600 && long.output.endsWith('3000'))
    assert.equal((await p.op('run', { place: 's', commit: null, command: 'sleep 9', limitMs: 100 })).stopped, 'time')
    for (const bad of ['', 'a\nb', 'x'.repeat(1001)]) await assert.rejects(p.op('run', { place: 's', commit: null, command: bad, limitMs: 1 }), /one line/)
  })

  test('what came in is said again until a setup command has ended', async (t) => {
    const p = repo(t)
    const f = await p.open()
    const setup = (command: string, commit: string | null = null, signal?: AbortSignal, limitMs = 9000) => p.op('run', { place: 's', commit, command, limitMs, setup: true }, { signal })
    const brought = async () => {
      const g = await p.gather()
      return g.how === 'conflict' ? null : g.brought
    }
    put(f.path, { 'a.txt': 'work\n' })
    const before = change(await p.gather()).commit
    assert.deepEqual(await brought(), [])
    p.commit({ 'pnpm-lock.yaml': '1\n' })
    // Mango is killed after each of these: the next one says it again.
    assert.deepEqual(await twice(brought), ['pnpm-lock.yaml'])
    // Neither a check, nor a setup that was cut off, ran out of time or had older content, made it ready.
    await p.op('run', { place: 's', commit: null, command: 'true', limitMs: 9000 })
    await assert.rejects(setup('sleep 9', null, AbortSignal.timeout(100)), { name: 'AbortError' })
    assert.equal((await setup('sleep 9', null, undefined, 100)).stopped, 'time')
    await setup('true', before)
    assert.deepEqual(await brought(), ['pnpm-lock.yaml'])
    p.commit({ 'later.txt': 'x\n' })
    assert.deepEqual(await brought(), ['later.txt', 'pnpm-lock.yaml'])
    assert.equal((await setup('exit 3')).code, 3)
    assert.deepEqual(await twice(brought), [])
    // A record of before counts as ready where it last gathered.
    const file = join(data(p), 's.json')
    const { readyAt: _, ...old } = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(file, JSON.stringify(old))
    p.commit({ 'last.txt': 'x\n' })
    assert.deepEqual(await brought(), ['last.txt'])
  })

  test('what will not land is not there while a command runs, is named, and is back afterwards', async (t) => {
    const p = repo(t, { '.gitignore': 'lib/\nnode_modules/\n*.log\n.env\nlocal.txt\n' })
    put(p.root, { '.env': 'A=project\n' })
    const f = await p.open()
    const run = async (command: string, setup = false) => (await p.op('run', { place: 's', commit: null, command, limitMs: 9000, setup })).output
    await run('mkdir -p lib node_modules/x; echo gen > schema.ts; echo gen > lib/made; echo x > node_modules/x/i; echo gen > deleted.ts', true)
    assert.equal((await p.gather()).how, 'empty')
    const mine = {
      'src/lib/x.js': 'x', 'src/lib/deep/y.js': 'y', 'lib/own': 'own', 'local.txt': 'l', 'k.pem': 'key', '.env': 'A=builder\n', 'schema.ts': 'builder\n',
    }
    // Known caches and outputs count for nothing.
    put(f.path, { ...mine, 'n.txt': 'n', 'node_modules/x/more': 'x', 'src/node_modules/y': 'y', 'x.log': 'x' })
    unlinkSync(join(f.path, 'deleted.ts'))
    chmodSync(join(f.path, 'schema.ts'), 0o755)
    const all = ['.env', 'k.pem', 'lib/own', 'local.txt', 'schema.ts', 'src/lib/']
    const there = () => { for (const [path, text] of Object.entries(mine)) assert.equal(readFileSync(join(f.path, path), 'utf8'), text, path) }
    const c = change(await twice(() => p.gather()))
    assert.deepEqual([c.files.map(x => x.path), c.left], [['n.txt'], all])
    const look = 'ls -A . lib src 2>/dev/null; cat .env schema.ts deleted.ts lib/made n.txt node_modules/x/more; ls -A ..'
    const seen = await run(look)
    assert.doesNotMatch(seen, /k\.pem|own|local\.txt|builder/)
    assert.match(seen, /A=project\ngen\ngen\ngen\nnx/)
    there()
    assert.ok(!existsSync(`${f.path}.aside`))
    // A command may make files at the same places: the builder's win, and stay named. What it makes elsewhere is no builder's.
    await run('mkdir -p src/lib made/lib; echo cmd > src/lib/x.js; echo cmd > src/lib/z.js; echo cmd > local.txt; echo cmd > made/lib/m; echo cmd > made/lib.pem')
    there()
    assert.deepEqual(change(await p.gather()).left, [...all.slice(0, 5), 'src/lib/deep/y.js', 'src/lib/x.js'])
    await p.op('restore', { place: 's', commit: c.commit })
    there()
    // A stopped one, and setup again.
    await assert.rejects(p.op('run', { place: 's', commit: null, command: 'sleep 9', limitMs: 9000 }, { signal: AbortSignal.timeout(300) }), { name: 'AbortError' })
    there()
    await run('echo again > schema.ts', true)
    there()
    assert.equal(await run('cat schema.ts'), 'again')
    await landed(p)
    assert.ok(!existsSync(join(p.root, 'schema.ts')))
    await p.op('close', { place: 's' })
    assert.deepEqual(readdirSync(p.parent), ['app'])
  })

  test('a change that Git was told not to look at lands', async (t) => {
    for (const flag of ['--assume-unchanged', '--skip-worktree']) {
      const p = repo(t)
      const f = await p.open()
      sh(f.path, 'update-index', flag, 'a.txt')
      put(f.path, { 'a.txt': 'fixed\n' })
      await landed(p)
      assert.equal(p.read('a.txt'), 'fixed\n')
      // What setup itself hides that way does not.
      await p.op('run', { place: 's', commit: null, command: `echo setup > a.txt; git update-index ${flag} a.txt`, limitMs: 9000, setup: true })
      assert.equal((await p.gather()).how, 'empty')
      assert.equal(readFileSync(join(f.path, 'a.txt'), 'utf8'), 'fixed\n')
    }
  })

  /** A process of its own that runs a command and is killed once `until` is there. */
  async function killedIn(p: Project, command: string, until: () => boolean) {
    const request = { op: 'run', run: RUN, place: 's', commit: null, command, limitMs: 30_000 }
    const code = `import { sliceOperation } from ${JSON.stringify(new URL('../app/coordinator/sliceDisk.ts', import.meta.url).href)}; await sliceOperation(${JSON.stringify(p.dir)}, ${JSON.stringify(request)})`
    const driver = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'ignore' })
    const gone = new Promise(resolve => driver.on('exit', resolve))
    while (!until()) await new Promise(r => setTimeout(r, 10))
    driver.kill('SIGKILL')
    await gone
    // As if some time had passed: nobody waits for the last sign of life.
    const mark = join(data(p), 's.running')
    const then = new Date(Date.now() - 5000)
    utimesSync(mark, then, then)
  }
  const pidIn = (file: string) => existsSync(file) && /^\d+\n/.test(readFileSync(file, 'utf8')) ? Number(readFileSync(file, 'utf8')) : 0
  const ended = (pid: number) => {
    try { return / Z /.test(readFileSync(`/proc/${pid}/stat`, 'latin1')) } catch { /* no /proc, or it is gone */ }
    try { process.kill(pid, 0); return false } catch { return true }
  }

  test('a command whose driver was killed ends before anything else, and the builder has its files back', async (t) => {
    for (const act of ['gather', 'tidy', 'close'] as const) {
      const p = repo(t, { '.gitignore': 'lib/\n' })
      const f = await p.open()
      put(f.path, { 'n.txt': 'n', 'lib/own': 'own' })
      change(await p.gather())
      const pid = join(p.parent, 'pid')
      // It goes on writing without its driver, also later than the last sign of life.
      await killedIn(p, `echo x > a.txt; mkdir lib; echo x > lib/cmd; echo $$ > '${pid}'; while sleep 0.05; do echo x >> late.txt; done`, () => pidIn(pid) > 0 && existsSync(join(f.path, 'late.txt')))
      assert.ok(!ended(pidIn(pid)))
      assert.ok(!existsSync(join(f.path, 'lib/own')))
      if (act === 'close') {
        await p.op('close', { place: 's' })
        assert.deepEqual([readdirSync(p.parent).sort(), ended(pidIn(pid))], [['app', 'pid'], true])
        continue
      }
      if (act === 'tidy') assert.deepEqual(await p.op('tidy', { keep: ['s'] }), { closed: [] })
      const c = change(await p.gather())
      assert.ok(ended(pidIn(pid)))
      assert.deepEqual([c.files.map(x => x.path), c.left], [['n.txt'], ['lib/own']])
      assert.equal(readFileSync(join(f.path, 'lib/own'), 'utf8'), 'own')
      assert.equal(sh(f.path, 'status', '--porcelain'), '')
    }
  })

  test('a process that only has the number of a command is left alone', async (t) => {
    const p = repo(t)
    const f = await p.open()
    const stranger = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' })
    t.after(() => { stranger.kill('SIGKILL') })
    const file = join(data(p), 's.running')
    writeFileSync(file, JSON.stringify({ v: 1, commit: f.from, aside: false, group: stranger.pid, start: 'another time' }))
    utimesSync(file, new Date(0), new Date(0))
    await p.gather()
    assert.ok(!ended(stranger.pid!) && !existsSync(file))
  })

  test('files that were out of the way when Mango was killed come back, whatever is there now', async (t) => {
    const p = repo(t, { '.gitignore': 'lib/\n' })
    const f = await p.open()
    put(f.path, { 'lib/a': 'a', 'lib/b': 'b' })
    // Cut off right after the move, before a command ran.
    writeFileSync(join(data(p), 's.aside.json'), JSON.stringify({ v: 1, at: Date.now(), files: ['lib/', '../out', 'never/moved'] }))
    mkdirSync(`${f.path}.aside`)
    renameSync(join(f.path, 'lib'), join(`${f.path}.aside`, '0'))
    writeFileSync(join(`${f.path}.aside`, '1'), 'x')
    put(f.path, { 'lib/b': 'newer' })
    const later = new Date(Date.now() + 5000)
    utimesSync(join(f.path, 'lib/b'), later, later)
    await p.gather()
    assert.deepEqual(['a', 'b'].map(n => readFileSync(join(f.path, 'lib', n), 'utf8')), ['a', 'newer'])
    assert.deepEqual(readdirSync(p.parent).filter(n => /out|aside/.test(n)), [])
  })

  test('killed while they were moved back, they are still the builder\'s', async (t) => {
    const p = repo(t, { '.gitignore': 'lib/\nown.txt\n' })
    const f = await p.open()
    put(f.path, { 'lib/a': 'a', 'k.pem': 'key', 'n.txt': 'n' })
    const { commit, left } = change(await p.gather())
    writeFileSync(join(data(p), 's.running'), JSON.stringify({ v: 1, commit, aside: true }))
    utimesSync(join(data(p), 's.running'), new Date(0), new Date(0))
    writeFileSync(join(data(p), 's.aside.json'), JSON.stringify({ v: 1, at: Date.now(), files: ['k.pem', 'lib/', 'own.txt'], back: true }))
    mkdirSync(`${f.path}.aside`)
    writeFileSync(join(`${f.path}.aside`, '2'), 'own')
    for (const path of ['lib/a', 'lib', 'k.pem']) utimesSync(join(f.path, path), new Date(0), new Date(0))
    assert.deepEqual(change(await p.gather()).left, [...left!, 'own.txt'])
    assert.deepEqual(['lib/a', 'k.pem', 'own.txt'].map(n => readFileSync(join(f.path, n), 'utf8')), ['a', 'key', 'own'])
  })

  test('Git comes back whatever a filter leaves running, and ends with all of it at its limit', async (t) => {
    const p = repo(t, { '.gitattributes': 'a.txt filter=x\n' })
    const pid = join(p.parent, 'pid')
    p.git('config', 'filter.x.smudge', `sleep 20 >/dev/null & echo $! > '${pid}'; cat`)
    const start = Date.now()
    await p.open()
    assert.ok(Date.now() - start < 15_000)
    process.kill(pidIn(pid))
    p.git('config', 'filter.x.smudge', `echo $$ > '${pid}'; exec sleep 20`)
    unlinkSync(pid)
    await assert.rejects(runGit(p.root, ['cat-file', '--filters', 'HEAD:a.txt'], { limitMs: 700 }), /too long/)
    for (let i = 0; i < 100 && !ended(pidIn(pid)); i++) await new Promise(r => setTimeout(r, 20))
    assert.ok(ended(pidIn(pid)))
  })

  test('a command that is stopped rejects, and the copy is put back', async (t) => {
    const p = repo(t)
    const f = await p.open()
    const stop = new AbortController()
    const running = p.op('run', { place: 's', commit: null, command: 'echo x > a.txt; sleep 9', limitMs: 9000 }, { signal: stop.signal })
    while (readFileSync(join(f.path, 'a.txt'), 'utf8') !== 'x\n') await new Promise(r => setTimeout(r, 10))
    stop.abort()
    await assert.rejects(running, { name: 'AbortError' })
    assert.equal(sh(f.path, 'status', '--porcelain'), '')
  })

  test('what a killed command left is no change, what somebody did since is one', async (t) => {
    const p = repo(t)
    const f = await p.open()
    const mark = () => {
      const file = join(data(p), 's.running')
      writeFileSync(file, JSON.stringify({ v: 1, commit: f.from }))
      const then = new Date(Date.now() - 60_000)
      utimesSync(file, then, then)
      return then
    }
    put(f.path, { 'junk.txt': 'x', 'a.txt': 'x' })
    const then = mark()
    for (const file of ['junk.txt', 'a.txt']) utimesSync(join(f.path, file), then, then)
    assert.equal((await p.gather()).how, 'empty')
    put(f.path, { 'work.txt': 'x' })
    mark()
    assert.equal(change(await p.gather()).files.length, 1)
  })

  test('pictures by their bytes', async (t) => {
    const p = repo(t)
    const f = await p.open()
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d', 'hex'), Buffer.from('IHDR'), Buffer.alloc(20)])
    put(f.path, { 'shots/ü.png': png, 'b.jpg': Buffer.from('ffd8ffe000104a46', 'hex'), 'fake.png': 'secret', 'big.png': Buffer.concat([png, Buffer.alloc(10 * 1024 * 1024)]) })
    symlinkSync('ü.png', join(f.path, 'shots/link.png'))
    execFileSync('mkfifo', [join(f.path, 'pipe.png')])
    const get = (path: string) => p.op('picture', { place: 's', path })
    assert.deepEqual(await twice(() => get('shots/ü.png')), { name: 'ü.png', mime: 'image/png', data: png.toString('base64') })
    assert.equal((await get(join(f.path, 'b.jpg'))).mime, 'image/jpeg')
    for (const bad of ['fake.png', 'big.png', 'shots/link.png', 'shots', 'pipe.png', 'none.png', '../app/a.txt', '']) await assert.rejects(get(bad), Error, bad)
  })
})

/* ---------- landing ---------- */

/** A sealed change: a.txt changed, gone.txt deleted, dir/new.txt added. */
async function ready(t: Ctx) {
  const p = repo(t)
  const f = await p.open()
  put(f.path, { 'a.txt': 'one\nslice\nthree\n', 'dir/new.txt': 'new content\n' })
  unlinkSync(join(f.path, 'gone.txt'))
  change(await p.gather())
  const sealed = (await p.op('seal', { place: 's', branch: 'main', message: 'feat: s' }))!
  return { p, f, sealed, land: (o: Options = {}) => p.op('land', { branch: 'main', ...sealed }, o) }
}
/** Landed for good: the branch, and the files of the project folder with it. */
function isLanded(p: Project, commit: string, status = '') {
  assert.equal(p.git('rev-parse', 'main'), commit)
  assert.equal(p.git('status', '--porcelain'), status)
  assert.equal(p.read('dir/new.txt'), 'new content\n')
}

describe('land', side, () => {
  test('the files of the project folder move along, the person\'s others stay', async (t) => {
    const { p, sealed, land } = await ready(t)
    put(p.root, { 'src/ä b.txt': 'mine\n', 'mine.txt': 'mine\n' })
    p.git('add', 'mine.txt')
    assert.deepEqual(await twice(land), { how: 'landed' })
    isLanded(p, sealed.commit, 'A  mine.txt\n M "src/\\303\\244 b.txt"')
    p.commit({ 'z.txt': '' })
    assert.deepEqual(await land(), { how: 'landed' })
  })

  test('a landing that was cut off goes on in a sparse checkout', async (t) => {
    const p = repo(t, { 'in/x': '1\n', 'out/y': '1\n' })
    const f = await p.open()
    put(f.path, { 'in/x': '2\n', 'out/y': '2\n' })
    change(await p.gather())
    const sealed = (await p.op('seal', { place: 's', branch: 'main', message: 'w' }))!
    p.git('sparse-checkout', 'set', '--cone', 'in')
    const kill: RunGit = async (cwd, args, o) => {
      if (args[0] !== 'merge') return runGit(cwd, args, o)
      put(p.root, { 'in/x': '' })
      throw new Error('killed')
    }
    await assert.rejects(p.op('land', { branch: 'main', ...sealed }, { git: kill }), /killed/)
    assert.deepEqual(await twice(() => p.op('land', { branch: 'main', ...sealed })), { how: 'landed' })
    assert.deepEqual([p.read('in/x'), existsSync(join(p.root, 'out/y')), p.git('status', '--porcelain')], ['2\n', false, ''])
  })

  test('a branch that went on is left as it is', async (t) => {
    const { p, land } = await ready(t)
    const tip = p.commit({ 'z.txt': '' })
    assert.deepEqual(await twice(land), { how: 'moved' })
    assert.equal(p.git('rev-parse', 'main'), tip)
  })

  test('files of the person\'s in the way are named, and nothing changes', async (t) => {
    const { p, sealed, land } = await ready(t)
    put(p.root, { 'a.txt': 'mine\n', 'dir/new.txt': 'mine\n', 'other.txt': 'x' })
    const before = p.git('status', '--porcelain')
    assert.deepEqual(await twice(land), { how: 'yours', files: ['a.txt', 'dir/new.txt'] })
    assert.equal(p.git('status', '--porcelain'), before)
    assert.equal(p.git('rev-parse', 'main'), sealed.onto)
    // A file where the change has a folder.
    p.git('checkout', '-q', '--', 'a.txt')
    rmSync(join(p.root, 'dir'), { recursive: true })
    put(p.root, { dir: 'mine' })
    assert.deepEqual(await land(), { how: 'yours', files: ['dir'] })
    // Ignored ones count as well: Git would write over them without a word.
    rmSync(join(p.root, 'dir'))
    put(p.root, { 'dir/new.txt': 'mine\n', '.git/info/exclude': 'dir/\n' })
    assert.deepEqual(await land(), { how: 'yours', files: ['dir/new.txt'] })
    rmSync(join(p.root, 'dir'), { recursive: true })
    assert.deepEqual(await land(), { how: 'landed' })
    isLanded(p, sealed.commit, '?? other.txt')
  })

  test('a branch that is checked out elsewhere, or nowhere', async (t) => {
    const { p, sealed, land } = await ready(t)
    p.git('checkout', '-q', '--detach')
    const there = join(p.parent, 'their worktree')
    p.git('worktree', 'add', '-q', there, 'main')
    put(there, { 'a.txt': 'mine\n' })
    assert.deepEqual(await land(), { how: 'yours', files: ['a.txt'] })
    p.git('worktree', 'remove', '--force', there)
    assert.deepEqual(await twice(land), { how: 'landed' })
    assert.equal(p.git('rev-parse', 'main'), sealed.commit)
    assert.equal(p.read('a.txt'), 'one\ntwo\nthree\n')
    const other = await p.open('t')
    put(other.path, { 'dir/new.txt': 'more\n' })
    change(await p.gather('t'))
    const next = (await p.op('seal', { place: 't', branch: 'main', message: 'm' }))!
    p.git('worktree', 'add', '-q', there, 'main')
    assert.deepEqual(await p.op('land', { branch: 'main', ...next }), { how: 'landed' })
    assert.equal(readFileSync(join(there, 'dir/new.txt'), 'utf8'), 'more\n')
  })

  test('nothing lands in the middle of a merge or a rebase', async (t) => {
    const { p, land } = await ready(t)
    p.git('checkout', '-qb', 'other', 'main')
    p.commit({ 'src/ä b.txt': 'other\n' })
    p.git('checkout', '-q', 'main')
    writeFileSync(join(p.root, '.git/MERGE_HEAD'), `${p.git('rev-parse', 'other')}\n`)
    await assert.rejects(land(), /A merge is going on/)
    rmSync(join(p.root, '.git/MERGE_HEAD'))
    p.git('checkout', '-q', '--detach')
    put(p.root, { '.git/rebase-merge/head-name': 'refs/heads/main\n' })
    await assert.rejects(land(), /rebase of main/)
  })

  test('a lock is waited for, and only one of our own is removed', async (t) => {
    const { p, f, sealed, land } = await ready(t)
    const lock = join(p.root, '.git/index.lock')
    writeFileSync(lock, '')
    await assert.rejects(land(), /Another Git command/)
    assert.ok(existsSync(lock))
    const waiting = land()
    setTimeout(() => unlinkSync(lock), 100)
    assert.deepEqual(await waiting, { how: 'landed' })
    isLanded(p, sealed.commit)
    writeFileSync(sh(f.path, 'rev-parse', '--git-path', 'index.lock'), '')
    put(f.path, { 'more.txt': 'x' })
    change(await p.gather())
  })

  test('a Git that was killed while it wrote the person\'s files', async (t) => {
    /** Does what a killed merge leaves: some files done, one half written, the index still locked. */
    const killed = (root: string, leave: () => void): RunGit => async (cwd, args, options) => {
      if (args[0] === 'merge') {
        leave()
        writeFileSync(join(root, '.git/index.lock'), 'half')
        throw new Error('killed')
      }
      return runGit(cwd, args, options)
    }
    const { p, sealed, land } = await ready(t)
    put(p.root, { 'src/ä b.txt': 'mine\n' })
    await assert.rejects(land({ git: killed(p.root, () => { unlinkSync(join(p.root, 'gone.txt')); put(p.root, { 'a.txt': 'one\nsli', 'dir/new.txt': 'new content\n' }) }) }), /killed/)
    assert.deepEqual(await land(), { how: 'landed' })
    isLanded(p, sealed.commit, ' M "src/\\303\\244 b.txt"')

    // The person went on with one of the files before the run did: theirs.
    const q = await ready(t)
    await assert.rejects(q.land({ git: killed(q.p.root, () => put(q.p.root, { 'a.txt': 'one\nsli', 'dir/new.txt': '' })) }), /killed/)
    put(q.p.root, { 'a.txt': 'mine\n' })
    assert.deepEqual(await q.land(), { how: 'yours', files: ['a.txt'] })
    assert.equal(q.p.git('status', '--porcelain'), ' M a.txt')
    // A run that is deleted instead leaves the folder whole as well.
    const d = await ready(t)
    await assert.rejects(d.land({ git: killed(d.p.root, () => put(d.p.root, { 'a.txt': '' })) }), /killed/)
    await d.p.op('tidy', { keep: [] })
    assert.equal(d.p.git('status', '--porcelain'), '')
  })
})

/* ---------- cut off anywhere ---------- */

/** Real Git that is gone after `n` calls, as in a process that is killed there. */
function cutAfter(n: number) {
  const cut = { calls: 0, git: undefined as unknown as RunGit }
  cut.git = (cwd, args, options) => {
    if (cut.calls >= n) return Promise.reject(new Error('cut'))
    cut.calls++
    return runGit(cwd, args, options)
  }
  return cut
}
/** All the points, not one in four: for a change of the disk. */
const EVERY = !!process.env.MANGO_SLICES_EVERY_CUT

/** `prepare`, the operation cut off after 0, 1, 2 … calls, then again to its end, then `check`. */
async function everywhere<S>(prepare: () => Promise<S>, act: (s: S, git?: RunGit) => Promise<unknown>, check: (s: S, result: unknown) => void) {
  const whole = cutAfter(Infinity)
  const s = await prepare()
  check(s, await act(s, whole.git))
  assert.ok(whole.calls > 3)
  const points = Array.from({ length: whole.calls }, (_, n) => n).filter(n => EVERY || n % 4 === whole.calls % 4)
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let n = points.shift(); n !== undefined; n = points.shift()) {
      const each = await prepare()
      await assert.rejects(act(each, cutAfter(n).git), Error, `call ${n}`)
      try { check(each, await act(each)) } catch (e) { throw new Error(`cut after ${n} of ${whole.calls} calls: ${(e as Error).message}`) }
    }
  }))
}

describe('cut off after any Git call, and called again', { concurrency: 3, timeout: 90_000 }, () => {
  test('open', t => everywhere(async () => { const p = repo(t); put(p.root, { '.env': 'A=1' }); return p }, (p, git) => p.open('s', { git }), (p, f) => {
    const { path, branch, from } = f as Folder
    assert.deepEqual([from, readFileSync(join(path, '.env'), 'utf8'), sh(path, 'branch', '--show-current')], [p.git('rev-parse', 'main'), 'A=1', branch])
    assert.equal(readdirSync(join(p.root, '.git/worktrees')).length, 1)
  }))

  test('gather, which merges', t => everywhere(async () => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'a.txt': 'work\n', 'n.txt': 'n\n', 'x.pem': 'secret' })
    p.commit({ 'later.txt': 'x\n' })
    return p
  }, (p, git) => p.gather('s', { git }), (p, g) => {
    const c = change(g as Gathered)
    assert.deepEqual([c.files.map(x => x.path), c.left], [['a.txt', 'n.txt'], ['x.pem']])
    assert.equal(p.git('merge-base', c.commit, 'main'), p.git('rev-parse', 'main'))
  }))

  test('gather, which ends in a conflict', t => everywhere(async () => {
    const p = repo(t, { 'pic.dat': Buffer.from([0, 1]) })
    const f = await p.open()
    put(f.path, { 'a.txt': 'work\n', 'pic.dat': Buffer.from([0, 2]) })
    put(p.root, { 'pic.dat': Buffer.from([0, 3]) })
    p.commit({ 'a.txt': 'theirs\n' })
    return p
  }, (p, git) => p.gather('s', { git }), (_p, g) => assert.deepEqual(g, { how: 'conflict', files: ['a.txt', 'pic.dat'] })))

  test('run, with files out of the way', { skip: windows }, t => everywhere(async () => {
    const p = repo(t)
    const f = await p.open()
    put(f.path, { 'n.txt': 'n', 'ignored/own': 'own', 'x.pem': 'key' })
    change(await p.gather())
    return { p, f }
  }, ({ p }, git) => p.op('run', { place: 's', commit: null, command: 'ls ignored x.pem 2>/dev/null; echo x > a.txt; mkdir ignored; echo x > ignored/cmd', limitMs: 9000 }, { git }), ({ f }, r) => {
    assert.equal((r as { output: string }).output, '')
    assert.deepEqual(['ignored/own', 'x.pem'].map(x => readFileSync(join(f.path, x), 'utf8')), ['own', 'key'])
    assert.equal(sh(f.path, 'status', '--porcelain'), '?? x.pem')
    assert.ok(!existsSync(`${f.path}.aside`))
  }))

  test('land, where the branch is checked out', t => everywhere(() => ready(t), ({ land }, git) => land({ git }), ({ p, sealed }, r) => {
    assert.deepEqual(r, { how: 'landed' })
    isLanded(p, sealed.commit)
  }))

  test('close', t => everywhere(async () => { const p = repo(t); return { p, f: await p.open() } }, ({ p }, git) => p.op('close', { place: 's' }, { git }), ({ p, f }) => {
    assert.ok(!existsSync(f.path))
    assert.equal(p.git('for-each-ref', 'refs/heads/mango'), '')
    assert.deepEqual(readdirSync(data(p)), [])
  }))
})
