/** `scripts/version.ts` on a copy of the files it writes: every copy of the version moves together, and nothing else changes. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const FILES = [
  'package.json', 'docs/changelog.md', 'scripts/version.ts', 'scripts/changelog.ts',
  'src-tauri/tauri.conf.json', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', 'server/Cargo.toml', 'server/Cargo.lock',
]

test('a bump sets every copy of the version, Mango Server\'s included', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mango-version-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const file of FILES) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    cpSync(join(root, file), join(dir, file))
  }
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir })
  git('init', '-q')
  git('add', '-A')
  git('commit', '-qm', 'feat: something new')
  const run = (arg: string) => spawnSync(process.execPath, ['scripts/version.ts', arg], { cwd: dir, encoding: 'utf8' })
  const read = (file: string) => readFileSync(join(dir, file), 'utf8')

  assert.equal(run('--check').status, 0, 'the repository\'s own copies agree')
  const before = JSON.parse(read('package.json')).version as string
  const locks = ['src-tauri/Cargo.lock', 'server/Cargo.lock'].map(f => [f, read(f)] as const)

  assert.equal(run('987.6.5').status, 0)
  assert.equal(run('--check').status, 0)
  for (const [file, name] of [['src-tauri/Cargo.lock', 'mango'], ['server/Cargo.lock', 'mango-server']]) {
    assert.ok(read(file!).includes(`name = "${name}"\nversion = "987.6.5"`), file)
  }
  // One line of each lock file, so no dependency was taken for Mango.
  for (const [file, was] of locks) {
    const now = read(file).split('\n')
    assert.deepEqual(was.split('\n').filter((line, i) => line !== now[i]), [`version = "${before}"`], file)
  }

  writeFileSync(join(dir, 'server/Cargo.toml'), read('server/Cargo.toml').replace('987.6.5', '1.0.0'))
  const off = run('--check')
  assert.equal(off.status, 1)
  assert.match(off.stdout, /!! +server\/Cargo\.toml +1\.0\.0/)
})
