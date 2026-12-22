/**
 * The verification identity (`app/coordinator/verificationContext.ts`) on disposable repositories: every input it covers
 * changes it, and anything it cannot prove gives none. Toolchain versions are injected; no package manager runs.
 *
 *   node --test tests/verificationContext.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { toolVersion, verificationIdentity } from '../app/coordinator/verificationContext.ts'
import { workspaceOperation } from '../app/coordinator/workspace.ts'

function repo(t: { after(f: () => void): void }) {
  const parent = mkdtempSync(join(tmpdir(), 'mango-verify-'))
  t.after(() => rmSync(parent, { recursive: true, force: true, maxRetries: 3 }))
  const dir = realpathSync.native(join(parent, '.')) + '/app'
  mkdirSync(dir)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true })
  git('init', '-q')
  git('config', 'core.autocrlf', 'false')
  writeFileSync(join(dir, 'package.json'), '{"name":"app"}\n')
  writeFileSync(join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n')
  writeFileSync(join(dir, 'index.test.js'), 'test\n')
  writeFileSync(join(dir, '.gitignore'), 'node_modules/\n.env\ndist/\n')
  git('add', '-A')
  git('-c', 'user.name=T', '-c', 'user.email=t@e', 'commit', '-qm', 'test: start')
  return { dir, git }
}

/** The tree of the folder as the workspace protocol computes it (tracked, modified and untracked files). */
function treeOf(dir: string) {
  return workspaceOperation(dir, { op: 'snapshot', run: 'r', phase: 'p' }).changes!.current
}

function identity(dir: string, over: { command?: string; env?: Record<string, string>; versions?: Record<string, string>; at?: string } = {}) {
  return verificationIdentity({
    dir: over.at ?? dir, tree: treeOf(dir), command: over.command ?? 'pnpm test', env: { PATH: '/bin', ...over.env },
    git: args => execFileSync('git', args, { cwd: over.at ?? dir, encoding: 'utf8', windowsHide: true }),
    version: (bin) => {
      const v = (over.versions ?? {})[bin] ?? '1.0.0'
      if (v === 'fail') throw new Error('not installed')
      return v
    },
  })
}

test('the identity is stable for the same inputs and a 64-digit hash', t => {
  const { dir } = repo(t)
  const a = identity(dir)
  assert.match(a!, /^[a-f0-9]{64}$/)
  assert.equal(identity(dir), a)
})

test('every covered input changes it: content, untracked and dirty files, lockfile, ignored config, environment, toolchain, command', t => {
  const { dir } = repo(t)
  const seen = new Set([identity(dir)])
  const differs = (what: string, id: string | null) => {
    assert.ok(id, what + ': an identity')
    assert.ok(!seen.has(id), what + ': a different identity')
    seen.add(id)
  }
  writeFileSync(join(dir, 'index.test.js'), 'changed\n')
  differs('modified file', identity(dir))
  writeFileSync(join(dir, 'new.js'), 'untracked\n')
  differs('untracked file', identity(dir))
  writeFileSync(join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\npackages: {}\n')
  differs('lockfile', identity(dir))
  writeFileSync(join(dir, '.env'), 'TOKEN=one\n')
  differs('ignored local configuration', identity(dir))
  writeFileSync(join(dir, '.env'), 'TOKEN=two\n')
  differs('its content', identity(dir))
  differs('NODE_ENV', identity(dir, { env: { NODE_ENV: 'test' } }))
  differs('PATH', identity(dir, { env: { PATH: '/usr/bin' } }))
  differs('the package manager version', identity(dir, { versions: { pnpm: '9.1.0' } }))
  differs('the Node version', identity(dir, { versions: { node: 'v24.0.0' } }))
  differs('the command', identity(dir, { command: 'pnpm test --reporter=dot' }))
})

test('the working directory is part of it', t => {
  const { dir } = repo(t)
  mkdirSync(join(dir, 'pkg'))
  writeFileSync(join(dir, 'pkg', 'a.js'), 'x\n')
  const root = identity(dir)
  const sub = identity(dir, { at: join(dir, 'pkg') })
  assert.ok(root && sub && root !== sub)
})

test('installed dependencies count only through their marker', t => {
  const { dir } = repo(t)
  mkdirSync(join(dir, 'node_modules'))
  assert.equal(identity(dir), null, 'installed without a marker: unknown')
  writeFileSync(join(dir, 'node_modules', '.modules.yaml'), 'layoutVersion: 5\n')
  const one = identity(dir)
  assert.ok(one)
  writeFileSync(join(dir, 'node_modules', '.modules.yaml'), 'layoutVersion: 5\nincluded: {}\n')
  assert.notEqual(identity(dir), one, 'a reinstall changes it')
})

test('what it cannot prove gives no identity', t => {
  const { dir } = repo(t)
  assert.equal(identity(dir, { command: 'pytest' }), null, 'Python: its environment is not visible')
  assert.equal(identity(dir, { command: 'echo pass' }), null, 'not a check command')
  assert.equal(identity(dir, { versions: { pnpm: 'fail' } }), null, 'a toolchain that does not answer')
  mkdirSync(join(dir, 'dist'))
  writeFileSync(join(dir, 'dist', 'bundle.js'), 'built\n')
  assert.equal(identity(dir), null, 'ignored build output a test may read')
  rmSync(join(dir, 'dist'), { recursive: true })
  assert.ok(identity(dir))
  writeFileSync(join(dir, '.env'), Buffer.alloc(2 * 1024 * 1024, 1))
  assert.equal(identity(dir), null, 'a large ignored file')
})

test('the workspace protocol answers identities for snapshot and collect, and nothing unasked', t => {
  const { dir } = repo(t)
  const plain = workspaceOperation(dir, { op: 'snapshot', run: 'r', phase: 'p' })
  assert.equal(plain.identities, undefined)
  // pnpm cannot run without a shell on Windows, and may be missing elsewhere: then it is simply not proven.
  const asked = workspaceOperation(dir, { op: 'snapshot', run: 'r', phase: 'p', verify: ['node --test', 'pnpm test'] })
  assert.match(asked.identities!['node --test']!, /^[a-f0-9]{64}$/)
  assert.throws(() => workspaceOperation(dir, { op: 'snapshot', run: 'r', phase: 'p', verify: ['rm -rf /'] }), /Invalid verification/)
  const path = workspaceOperation(dir, { op: 'open', run: 'r', phase: 'p', task: 't', writes: ['a.js'] }, () => {}).workspace!.path
  writeFileSync(join(path, 'a.js'), 'worker\n')
  const collected = workspaceOperation(dir, { op: 'collect', run: 'r', phase: 'p', task: 't', verify: ['node --test'] })
  assert.match(collected.identities!['node --test']!, /^[a-f0-9]{64}$/)
  assert.notEqual(collected.identities!['node --test'], asked.identities!['node --test'], 'the worker content differs')
})

test('the search path counts under the name Windows gives it', t => {
  const { dir } = repo(t)
  const base = { dir, tree: treeOf(dir), command: 'pnpm test', version: () => '1',
    git: (args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true }) }
  const a = verificationIdentity({ ...base, env: { Path: 'C:/a' } })
  assert.ok(a)
  assert.notEqual(a, verificationIdentity({ ...base, env: { Path: 'C:/b' } }))
})

test('a package manager answers on this platform, and a file of that name in the project is never run', t => {
  const { dir } = repo(t)
  writeFileSync(join(dir, 'npm.cmd'), '@echo planted\r\n')
  writeFileSync(join(dir, 'npm.exe'), 'not a program')
  assert.match(toolVersion('npm', ['--version'], dir, { ...process.env }).trim(), /^\d+\.\d+/)
  assert.throws(() => toolVersion('mango-no-such-tool', ['--version'], dir, { ...process.env }))
})

test('a repository with a submodule gets no identity: edits inside it are not in the tree', t => {
  const { dir, git } = repo(t)
  assert.ok(identity(dir))
  git('update-index', '--add', '--cacheinfo', '160000,' + 'a'.repeat(40) + ',lib')
  git('-c', 'user.name=T', '-c', 'user.email=t@e', 'commit', '-qm', 'test: submodule')
  const tree = git('rev-parse', 'HEAD^{tree}').trim()
  assert.equal(verificationIdentity({ dir, tree, command: 'pnpm test', env: {}, version: () => '1',
    git: args => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true }) }), null)
})
