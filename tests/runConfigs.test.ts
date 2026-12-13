/**
 * Run configurations detected from a project's manifests, and the port helpers. Plain Node:
 *
 *   node --test tests/runConfigs.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { RunManifest } from '../app/types/ipc.ts'
import type { RunConfig } from '../app/types/run.ts'
import {
  commandsOf, configTree, copyOf, detectRunConfigs, groupDir, guessPorts, isCompound, newConfigId, parsePorts, partTitle,
  pickerSections, portsFromFields, portsInOutput, portVars, remember, sameConfig, subprojectLabel, validEnvName, visibleConfigs, withCommands,
} from '../app/utils/runConfigs.ts'

const files = (map: Record<string, string | null>): RunManifest[] => Object.entries(map).map(([path, content]) => ({ path, content }))
const pkg = (scripts: Record<string, string>, extra: Record<string, unknown> = {}) => JSON.stringify({ name: 'x', ...extra, scripts })
const byName = (configs: RunConfig[], dir: string) => Object.fromEntries(configs.filter(c => c.dir === dir).map(c => [c.name, c]))

test('a monorepo: root scripts, a frontend and a cargo backend', () => {
  const configs = detectRunConfigs(files({
    'package.json': pkg({ build: 'pnpm -r build', dev: 'pnpm --filter frontend dev' }),
    'pnpm-workspace.yaml': 'packages:\n  - frontend\n',
    'frontend/package.json': pkg({ dev: 'nuxt dev', lint: 'eslint .', 'dev:alt': 'vite --port 4000', preview: 'nuxt preview' }),
    'backend/Cargo.toml': '[package]\nname = "api"\nversion = "0.1.0"\n\n[dependencies]\naxum = "0.7"\n',
    'backend/src/main.rs': null,
  }))
  // Root first, then sub-projects by path.
  assert.deepEqual(configs.map(c => `${c.dir}|${c.name}`), [
    '|dev', '|build',
    'backend|run', 'backend|test',
    'frontend|dev', 'frontend|dev:alt', 'frontend|preview', 'frontend|lint',
  ])
  const front = byName(configs, 'frontend')
  assert.equal(front.dev!.command, 'pnpm run dev')
  assert.deepEqual(front.dev!.ports, [3000])
  assert.deepEqual(front['dev:alt']!.ports, [4000])
  assert.deepEqual(front.preview!.ports, [3000])
  assert.deepEqual(front.lint!.ports, [])
  assert.deepEqual(byName(configs, '')['dev']!.ports, [])
  const back = byName(configs, 'backend')
  assert.equal(back.run!.command, 'cargo run')
  assert.equal(back.run!.kind, 'cargo')
  assert.equal(back.test!.command, 'cargo test')
  for (const c of configs) {
    assert.equal(c.id, `auto:${c.dir}:${c.kind}:${c.name}`)
    assert.equal(c.detected, true)
    assert.equal(c.autoPorts, true)
    assert.deepEqual(c.env, [])
  }
  assert.equal(subprojectLabel(''), '')
  assert.equal(subprojectLabel('apps/web'), 'apps/web')
})

test('the package manager: nearest lockfile, workspace file, packageManager, npm', () => {
  const cmd = (map: Record<string, string | null>, dir = '') =>
    detectRunConfigs(files(map)).find(c => c.dir === dir && c.name === 'dev')?.command
  const scripts = pkg({ dev: 'vite' })
  assert.equal(cmd({ 'package.json': scripts }), 'npm run dev')
  assert.equal(cmd({ 'package.json': scripts, 'yarn.lock': null }), 'yarn run dev')
  assert.equal(cmd({ 'package.json': scripts, 'bun.lockb': null }), 'bun run dev')
  assert.equal(cmd({ 'package.json': scripts, 'bun.lock': null }), 'bun run dev')
  assert.equal(cmd({ 'package.json': scripts, 'package-lock.json': null }), 'npm run dev')
  // A sub-project takes the root's lockfile, unless it has its own.
  assert.equal(cmd({ 'pnpm-lock.yaml': null, 'web/package.json': scripts }, 'web'), 'pnpm run dev')
  assert.equal(cmd({ 'pnpm-lock.yaml': null, 'web/yarn.lock': null, 'web/package.json': scripts }, 'web'), 'yarn run dev')
  assert.equal(cmd({ 'pnpm-workspace.yaml': 'packages: []', 'web/package.json': scripts }, 'web'), 'pnpm run dev')
  assert.equal(cmd({ 'package.json': pkg({}, { packageManager: 'yarn@4.1.0' }), 'web/package.json': scripts }, 'web'), 'yarn run dev')
  assert.equal(cmd({ 'package.json': pkg({ dev: 'vite' }, { packageManager: 'bun@1.1.0' }) }), 'bun run dev')
})

test('lifecycle scripts are skipped, the rest ordered and quoted', () => {
  const configs = detectRunConfigs(files({
    'package.json': pkg({
      postinstall: 'nuxt prepare', prepare: 'husky', format: 'prettier -w .', test: 'vitest', pretest: 'tsc',
      'build:web': 'vite build', build: 'vite build', prebuild: 'rm -rf dist', typecheck: 'tsc', release: 'node r.js',
      watch: 'tsc -w', start: 'node server.js', 'gen docs': 'typedoc', serve: 'vite preview', dev: 'vite', postdev: 'x',
      lint: 'eslint .', preview: 'vite preview', predeploy: 'x',
    }),
  }))
  assert.deepEqual(configs.map(c => c.name), [
    'dev', 'start', 'serve', 'watch', 'preview', 'release', 'gen docs', 'predeploy',
    'build:web', 'build', 'test', 'lint', 'typecheck', 'format',
  ])
  const all = byName(configs, '')
  assert.equal(all['gen docs']!.command, 'npm run "gen docs"')
  assert.equal(all['build:web']!.command, 'npm run build:web')
  assert.deepEqual(all.dev!.ports, [5173])
  assert.deepEqual(all.serve!.ports, [4173])
  assert.deepEqual(all.build!.ports, [])
  assert.deepEqual(all.start!.ports, [])
})

test('deno tasks, comments and trailing commas allowed', () => {
  const configs = detectRunConfigs(files({
    'deno.jsonc': `{
      // tasks
      "tasks": {
        "dev": "deno run --watch main.ts", /* inline */
        "serve": { "command": "deno serve main.ts", "description": "https://x.dev/a" },
        "url": "echo http://localhost:9000",
      },
    }`,
  }))
  assert.deepEqual(configs.map(c => [c.name, c.command, c.kind]), [
    ['dev', 'deno task dev', 'deno'],
    ['serve', 'deno task serve', 'deno'],
    ['url', 'deno task url', 'deno'],
  ])
  assert.deepEqual(configs[1]!.ports, [8000])
})

test('go: the module itself, cmd/ programs, tests', () => {
  const configs = detectRunConfigs(files({
    'go.mod': 'module example.com/x\n\ngo 1.22\n',
    'main.go': null,
    'cmd/api/main.go': null,
    'cmd/worker/main.go': null,
  }))
  assert.deepEqual(configs.map(c => [c.name, c.command]), [
    ['run', 'go run .'],
    ['run api', 'go run ./cmd/api'],
    ['run worker', 'go run ./cmd/worker'],
    ['test', 'go test ./...'],
  ])
})

test('cargo: several binaries, a workspace root, clashes with other kinds', () => {
  const configs = detectRunConfigs(files({
    'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
    'crates/tool/Cargo.toml': '[package]\nname = "tool"\n\n[[bin]]\nname = "a"\npath = "src/a.rs"\n\n[[bin]]\nname = "b"\n',
    'crates/tool/Makefile': 'test:\n\tcargo test\n',
  }))
  assert.deepEqual(configs.map(c => `${c.dir}|${c.name}|${c.command}`), [
    '|test|cargo test --workspace',
    'crates/tool|run a|cargo run --bin a',
    'crates/tool|run b|cargo run --bin b',
    'crates/tool|cargo test|cargo test',
    'crates/tool|make test|make test',
  ])
  // Ids keep the plain name, so they do not change when a clash comes or goes.
  assert.equal(configs[3]!.id, 'auto:crates/tool:cargo:test')
})

test('python: manage.py with uv, pyproject scripts, main.py', () => {
  const configs = detectRunConfigs(files({
    'uv.lock': null,
    'server/manage.py': null,
    'server/pyproject.toml': '[project]\nname = "s"\ndependencies = ["django"]\n\n[project.scripts]\nseed = "s.seed:main"\n',
    'api/main.py': null,
    'api/Pipfile': '[packages]\nfastapi = "*"\n',
  }))
  const server = byName(configs, 'server')
  assert.equal(server.runserver!.command, 'uv run python manage.py runserver')
  assert.deepEqual(server.runserver!.ports, [8000])
  assert.equal(server.seed!.command, 'uv run seed')
  // uv.lock at the root wins over the folder's Pipfile.
  const api = byName(configs, 'api')
  assert.equal(api['main.py']!.command, 'uv run main.py')
  assert.deepEqual(api['main.py']!.ports, [8000])
  const plain = detectRunConfigs(files({ 'app.py': null, 'pyproject.toml': 'dependencies = ["flask"]' }))
  assert.equal(plain[0]!.command, 'python app.py')
  assert.deepEqual(plain[0]!.ports, [5000])
  const pipenv = detectRunConfigs(files({ 'manage.py': null, Pipfile: null }))
  assert.equal(pipenv[0]!.command, 'pipenv run python manage.py runserver')
})

test('Makefile targets: no variables, pattern rules or dot targets', () => {
  const configs = detectRunConfigs(files({
    Makefile: [
      'CC := gcc', 'PORT ?= 8000', 'X = a:b', 'Y ::= z', '.PHONY: all dev', '.DEFAULT_GOAL := all',
      'all: build', '%.o: %.c', '\t$(CC) -c $<', 'build:', '\tgo build ./...', 'dev: build',
      '\tgo run . --port 9000', 'build: more', 'export FOO:=1', 'lib.a: x.o ; ar rcs $@ $^',
      'install:: all', 'ifeq ($(OS),Windows_NT)', 'endif', 'long: a \\', '  b',
    ].join('\n'),
  }))
  assert.deepEqual(configs.map(c => c.name), ['all', 'build', 'dev', 'lib.a', 'install', 'long'])
  assert.equal(configs[2]!.command, 'make dev')
  assert.deepEqual(configs[2]!.ports, [9000])
  assert.deepEqual(configs[1]!.ports, [])
  const many = Array.from({ length: 30 }, (_, i) => `t${i}:\n\techo ${i}`).join('\n')
  assert.equal(detectRunConfigs(files({ Makefile: many })).length, 20)
})

test('justfile recipes', () => {
  const configs = detectRunConfigs(files({
    justfile: [
      'set shell := ["bash", "-c"]', 'alias b := build', 'export RUST_LOG := "info"', 'version := "1.0"',
      'import "other.just"', 'mod tools', '# a comment', 'default:', '  just --list', '',
      'build target="all":', '  cargo build', '@serve port="8000": build', '  python -m http.server {{port}} --port 8000',
      '_helper:', '  echo hidden', '[private]', 'secret:', '  echo s', '[linux]', 'linux-only:', '  echo l',
    ].join('\n'),
  }))
  assert.deepEqual(configs.map(c => [c.name, c.command]), [
    ['default', 'just default'], ['build', 'just build'], ['serve', 'just serve'], ['linux-only', 'just linux-only'],
  ])
  assert.deepEqual(configs[2]!.ports, [8000])
})

test('Procfile entries', () => {
  const configs = detectRunConfigs(files({
    Procfile: 'web: bundle exec puma -p 5000\nworker: bundle exec sidekiq\n# nope\nrelease:   rails db:migrate\n',
  }))
  assert.deepEqual(configs.map(c => [c.name, c.command, c.kind]), [
    ['web', 'bundle exec puma -p 5000', 'shell'],
    ['worker', 'bundle exec sidekiq', 'shell'],
    ['release', 'rails db:migrate', 'shell'],
  ])
  assert.deepEqual(configs[0]!.ports, [5000])
  assert.deepEqual(detectRunConfigs(files({ Procfile: 'web: node server.js --port $PORT' }))[0]!.ports, [])
})

test('compose: the host side of published ports', () => {
  const configs = detectRunConfigs(files({
    'docker-compose.yml': `services:
  web:
    image: nginx
    ports:
      - "3000:3000"
      - 8080:80 # proxy
      - "127.0.0.1:5432:5432"
      - "9000"
      - "[::1]:6380:6379"
      - "\${API_PORT:-7000}:7000/tcp"
      - "8100-8102:8100-8102"
    environment:
      - "X=1:2"
  db:
    ports: ["27017:27017"]
  other:
    ports:
    - target: 80
      published: "8888"
      protocol: tcp
`,
  }))
  assert.equal(configs.length, 1)
  assert.equal(configs[0]!.name, 'compose up')
  assert.equal(configs[0]!.command, 'docker compose up')
  assert.equal(configs[0]!.kind, 'compose')
  assert.deepEqual(configs[0]!.ports, [3000, 8080, 5432, 6380, 7000, 8100, 8101, 8102, 27017, 8888])
})

test('gradle, maven, dotnet, ruby, composer', () => {
  const configs = detectRunConfigs(files({
    'gradlew': null,
    'build.gradle.kts': 'plugins {\n  id("org.springframework.boot") version "3.3.0"\n}\n',
    'tool/build.gradle': "plugins { id 'application' }\n",
    'android/build.gradle': "plugins { id 'com.android.application' }\n",
    'java/pom.xml': null,
    'java/mvnw': null,
    'net/Api/Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"></Project>',
    'net/Lib/Lib.csproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>',
    'net/Api.Tests/Api.Tests.csproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>',
    'rb/config.ru': null,
    'rb/Gemfile': null,
    'php/composer.json': JSON.stringify({ scripts: { 'post-install-cmd': 'x', dev: ['php artisan serve'], test: 'phpunit' } }),
  }))
  const root = byName(configs, '')
  assert.equal(root.bootRun!.command, './gradlew bootRun')
  assert.deepEqual(root.bootRun!.ports, [8080])
  assert.equal(byName(configs, 'tool').run!.command, '../gradlew run')
  assert.equal(byName(configs, 'android').run, undefined)
  assert.deepEqual(Object.keys(byName(configs, 'java')), ['package', 'test'])
  assert.equal(byName(configs, 'java').package!.command, './mvnw package')
  assert.equal(byName(configs, 'net/Api').run!.command, 'dotnet run --project Api.csproj')
  assert.deepEqual(byName(configs, 'net/Lib'), {})
  assert.equal(byName(configs, 'net/Api.Tests').test!.command, 'dotnet test Api.Tests.csproj')
  assert.equal(byName(configs, 'rb').rackup!.command, 'bundle exec rackup')
  assert.deepEqual(Object.keys(byName(configs, 'php')), ['dev', 'test'])
  assert.equal(byName(configs, 'php').dev!.command, 'composer run dev')
  assert.deepEqual(byName(configs, 'php').dev!.ports, [8000])
  const windows = detectRunConfigs(files({ gradlew: null, 'tool/build.gradle': '' }), { windows: true })
  assert.equal(windows.find(c => c.name === 'build')!.command, '..\\gradlew build')
})

test('malformed or missing content never throws', () => {
  const configs = detectRunConfigs(files({
    'package.json': '{ "scripts": { "dev": ',
    'a/package.json': null,
    'b/package.json': '[1, 2]',
    'c/package.json': JSON.stringify({ scripts: { dev: 42, ok: 'vite' } }),
    'deno.json': '{{{',
    'Cargo.toml': null,
    'go.mod': null,
    'pyproject.toml': '[[[',
    'Makefile': null,
    'justfile': '',
    'Procfile': ':::',
    'compose.yaml': 'ports:\n  - [',
    'composer.json': 'null',
    'x/Y.csproj': null,
  }))
  assert.deepEqual(configs.map(c => `${c.dir}|${c.name}`), ['|test', '|compose up', 'c|ok', 'x|run'])
  assert.deepEqual(detectRunConfigs([]), [])
  assert.deepEqual(detectRunConfigs([{ path: '', content: null }, null as unknown as RunManifest]), [])
})

test('guessPorts: named ports, then dev servers by default', () => {
  assert.deepEqual(guessPorts('next dev'), [3000])
  assert.deepEqual(guessPorts('next build'), [])
  assert.deepEqual(guessPorts('next dev -p 4000'), [4000])
  assert.deepEqual(guessPorts('vite --port=4001'), [4001])
  assert.deepEqual(guessPorts('cross-env PORT=4002 node server.js'), [4002])
  assert.deepEqual(guessPorts('VITE_PORT=1 vite dev'), [5173])
  assert.deepEqual(guessPorts('vite build'), [])
  assert.deepEqual(guessPorts('vite preview'), [4173])
  assert.deepEqual(guessPorts('astro dev'), [4321])
  assert.deepEqual(guessPorts('ng serve'), [4200])
  assert.deepEqual(guessPorts('gatsby develop'), [8000])
  assert.deepEqual(guessPorts('storybook dev'), [6006])
  assert.deepEqual(guessPorts('expo start'), [8081])
  assert.deepEqual(guessPorts('webpack serve --mode development'), [8080])
  assert.deepEqual(guessPorts('wrangler dev'), [8787])
  assert.deepEqual(guessPorts('react-scripts start'), [3000])
  assert.deepEqual(guessPorts('bin/rails server'), [3000])
  assert.deepEqual(guessPorts('tauri dev'), [])
  assert.deepEqual(guessPorts('concurrently "vite" "next dev"'), [5173, 3000])
  assert.deepEqual(guessPorts('node vite.config.ts && eslint src/next-thing'), [])
  assert.deepEqual(guessPorts('php -S localhost:8080 -t public'), [8080])
  assert.deepEqual(guessPorts('gunicorn -b 0.0.0.0:9000 app:app'), [9000])
  assert.deepEqual(guessPorts('uvicorn main:app --reload'), [8000])
  assert.deepEqual(guessPorts('docker run -p 5432:5432 postgres'), [5432])
  assert.deepEqual(guessPorts('tsc -p tsconfig.json'), [])
  assert.deepEqual(guessPorts(''), [])
})

test('portsInOutput: what dev servers print', () => {
  const vite = '\x1b[32m\x1b[1mVITE\x1b[22m v5.4.2\x1b[39m  \x1b[2mready in \x1b[0m\x1b[1m312\x1b[22m\x1b[2m\x1b[0m ms\n\n' +
    '  \x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m\n' +
    '  \x1b[32m➜\x1b[39m  \x1b[1mNetwork\x1b[22m: \x1b[36mhttp://192.168.1.20:\x1b[1m5173\x1b[22m/\x1b[39m\n'
  assert.deepEqual(portsInOutput(vite), [5173])
  assert.deepEqual(portsInOutput('   ▲ Next.js 14.2.3\n   - Local:        http://localhost:3000\n   - Environments: .env\n\n ✓ Ready in 2.1s'), [3000])
  assert.deepEqual(portsInOutput('Listening on 0.0.0.0:8080'), [8080])
  assert.deepEqual(portsInOutput('Server listening on port 4000.'), [4000])
  assert.deepEqual(portsInOutput('Listening on :9090'), [9090])
  assert.deepEqual(portsInOutput('App running on port 3001'), [3001])
  assert.deepEqual(portsInOutput('info: Now listening on: https://[::]:7001'), [7001])
  assert.deepEqual(portsInOutput('\x1b]8;;http://localhost:6006/\x07Storybook\x1b]8;;\x07 started'), [])
  assert.deepEqual(portsInOutput('open \x1b]8;;http://localhost:6006/\x1b\\http://localhost:6006/\x1b]8;;\x1b\\ now'), [6006])
  assert.deepEqual(portsInOutput('localhost:4321 and 127.0.0.1:4321, http://localhost:80/'), [4321])
  // Timestamps, versions, durations and small ports are not ports.
  assert.deepEqual(portsInOutput('[12:30:45] started at 12:30:45 with node v20.11.1 in 1234 ms, ready at 10:02'), [])
  assert.deepEqual(portsInOutput('build 2024-05-01T12:30:45Z sha 1a2b:3c4d'), [])
  assert.deepEqual(portsInOutput(''), [])
})

test('parsePorts', () => {
  assert.deepEqual(parsePorts(''), [])
  assert.deepEqual(parsePorts('   '), [])
  assert.deepEqual(parsePorts('3000'), [3000])
  assert.deepEqual(parsePorts('3000, 5173 3000,,8080 '), [3000, 5173, 8080])
  assert.deepEqual(parsePorts('1, 65535'), [1, 65535])
  for (const bad of ['0', '65536', 'abc', '3000;4000', '-1', '30.5', '3000-4000', '1e3', '123456']) {
    assert.equal(parsePorts(bad), null, bad)
  }
})

test('portsFromFields: the port fields of a command, once each', () => {
  assert.deepEqual(portsFromFields(['']), [])
  assert.deepEqual(portsFromFields(['3000']), [3000])
  assert.deepEqual(portsFromFields(['3000', '5173']), [3000, 5173])
  assert.deepEqual(portsFromFields(['3000, 5173', '']), [3000, 5173], 'a field may hold several')
  assert.deepEqual(portsFromFields(['3000', '3000']), [3000], 'once each')
  assert.deepEqual(portsFromFields(['1', '65535']), [1, 65535])
  assert.equal(portsFromFields(['3000', 'nope']), null)
  assert.equal(portsFromFields(['65536']), null)
})

test('env names, ids and copies', () => {
  for (const ok of ['PORT', '_x', 'a1_B']) assert.equal(validEnvName(ok), true, ok)
  for (const bad of ['', '1A', 'A-B', 'A B', 'A=B', 'é']) assert.equal(validEnvName(bad), false, bad)
  const a = newConfigId()
  assert.match(a, /^cfg-[0-9a-z]+$/)
  assert.notEqual(a, newConfigId())
  const detected = detectRunConfigs(files({ 'package.json': pkg({ dev: 'vite' }) }))[0]!
  detected.env.push({ name: 'A', value: '1' })
  const copy = copyOf(detected, 'dev (copy)')
  assert.equal(copy.name, 'dev (copy)')
  assert.match(copy.id, /^cfg-/)
  assert.equal('detected' in copy, false)
  assert.equal(copy.command, detected.command)
  copy.env[0]!.value = '2'
  copy.ports.push(1)
  assert.equal(detected.env[0]!.value, '1')
  assert.deepEqual(detected.ports, [5173])
})

const cfg = (over: Partial<RunConfig> & { id: string }): RunConfig =>
  ({ name: over.id, kind: 'npm', command: 'pnpm run dev', dir: '', env: [], ports: [], autoPorts: true, detected: true, ...over })

test('several commands: the first is the configuration own, the rest `also`', () => {
  const one = cfg({ id: 'a', command: 'pnpm run dev', dir: 'frontend', ports: [3000] })
  assert.equal(isCompound(one), false)
  assert.deepEqual(commandsOf(one), [{ command: 'pnpm run dev', dir: 'frontend', ports: [3000] }])
  assert.equal(groupDir(one), 'frontend')
  assert.equal(partTitle(one, 0), 'a')

  const both = withCommands({ ...one, name: 'stack' }, [
    { command: 'pnpm run dev', dir: 'frontend', ports: [3000] },
    { command: './gradlew bootRun', dir: 'backend/app', ports: [8080] },
  ])
  assert.equal(isCompound(both), true)
  assert.equal(both.command, 'pnpm run dev')
  assert.deepEqual(both.also, [{ command: './gradlew bootRun', dir: 'backend/app', ports: [8080] }])
  assert.equal(groupDir(both), '', 'listed under the project')
  assert.equal(partTitle(both, 0), 'stack · frontend')
  assert.equal(partTitle(both, 1), 'stack · backend/app')
  assert.equal(partTitle(both, 5), 'stack')
  // Two in one folder: told apart by their first words.
  const same = withCommands(both, [{ command: 'pnpm run dev', dir: 'web', ports: [] }, { command: 'pnpm run storybook --ci', dir: 'web', ports: [] }])
  assert.equal(partTitle(same, 1), 'stack · pnpm run storybook')
  // Back to one: no `also` left.
  assert.equal('also' in withCommands(both, [commandsOf(both)[1]!]), false)
  // Copies share nothing.
  const copy = copyOf(both, 'stack (copy)')
  copy.also![0]!.ports.push(9)
  assert.deepEqual(both.also![0]!.ports, [8080])
  // Field order and found-or-own do not matter; a command does.
  assert.equal(sameConfig(both, { ...withCommands({ ...both }, commandsOf(both)), detected: undefined }), true)
  assert.equal(sameConfig(both, withCommands(both, [commandsOf(both)[0]!])), false)
})

test('the variables that move a taken port', () => {
  assert.deepEqual(portVars('pnpm run dev', []), ['PORT'])
  assert.deepEqual(portVars('./gradlew bootRun', []), ['PORT', 'SERVER_PORT'])
  assert.deepEqual(portVars('mvn spring-boot:run', []), ['PORT', 'SERVER_PORT'])
  assert.deepEqual(portVars('pnpm run dev', [{ name: 'PORT', value: '4000' }]), [], 'the user chose one')
  assert.deepEqual(portVars('pnpm run dev', [{ name: 'NUXT_PORT', value: '4000' }]), [])
  assert.deepEqual(portVars('vite --port 3000', []), [], 'named on the command line')
  assert.deepEqual(portVars('python -m http.server -p 8000', []), [])
})

test('the picker: recent first, else a few to start with; the rest folded', () => {
  const list = [
    cfg({ id: 'lint', name: 'lint' }),
    cfg({ id: 'typecheck', name: 'typecheck' }),
    cfg({ id: 'mine', name: 'Mine', kind: 'shell', detected: undefined }),
    cfg({ id: 'api-build', name: 'build', dir: 'backend/api' }),
    cfg({ id: 'api-run', name: 'run', dir: 'backend/api' }),
    cfg({ id: 'web-dev', name: 'dev', dir: 'frontend', ports: [3000] }),
    cfg({ id: 'web-test', name: 'test', dir: 'frontend' }),
    cfg({ id: 'web-preview', name: 'preview', dir: 'frontend' }),
  ]
  // Nothing run yet: the user's own, then what serves something, in order.
  let s = pickerSections(list, [], null)
  assert.equal(s.recent, false)
  assert.deepEqual(s.top.map(c => c.id), ['mine', 'api-run', 'web-dev', 'web-preview'])
  assert.deepEqual(s.rest.map(c => c.id), ['lint', 'typecheck', 'api-build', 'web-test'])
  // The chosen one always shows.
  s = pickerSections(list, [], 'lint')
  assert.deepEqual(s.top.map(c => c.id), ['mine', 'api-run', 'web-dev', 'web-preview', 'lint'])
  assert.equal(s.rest.some(c => c.id === 'lint'), false)
  // Run lately: those, newest first, gone ones skipped, at most five.
  let recent: string[] = []
  for (const id of ['lint', 'web-dev', 'gone', 'lint']) recent = remember(recent, id)
  assert.deepEqual(recent, ['lint', 'gone', 'web-dev'])
  s = pickerSections(list, recent, 'web-dev')
  assert.equal(s.recent, true)
  assert.deepEqual(s.top.map(c => c.id), ['lint', 'web-dev'])
  assert.equal(s.top.length + s.rest.length, list.length)
  s = pickerSections(list, list.map(c => c.id), null)
  assert.equal(s.top.length, 5)
  for (let i = 0; i < 20; i++) recent = remember(recent, `x${i}`)
  assert.equal(recent.length, 10)
})

test('the dialog tree: several commands first, then kinds by name, folders inside', () => {
  const names: Record<string, string> = { compound: 'Compound', npm: 'npm', gradle: 'Gradle', shell: 'Shell commands', cargo: 'Cargo' }
  const tree = configTree([
    cfg({ id: 'g1', kind: 'gradle', dir: 'backend/b' }),
    cfg({ id: 'n1', kind: 'npm', dir: 'frontend' }),
    cfg({ id: 'g2', kind: 'gradle', dir: 'backend/a' }),
    cfg({ id: 's1', kind: 'shell', dir: '' }),
    cfg({ id: 'n2', kind: 'npm', dir: '' }),
    cfg({ id: 'g3', kind: 'gradle', dir: 'backend/a' }),
    cfg({ id: 'c1', kind: 'shell', dir: 'frontend', also: [{ command: 'x', dir: 'backend', ports: [] }] }),
  ], k => names[k]!)
  assert.deepEqual(tree.map(g => [g.kind, g.count]), [['compound', 1], ['gradle', 3], ['npm', 2], ['shell', 1]])
  assert.deepEqual(tree[1]!.folders.map(f => [f.dir, f.items.map(c => c.id)]), [['backend/a', ['g2', 'g3']], ['backend/b', ['g1']]])
  assert.deepEqual(tree[2]!.folders.map(f => f.dir), ['', 'frontend'], 'the project folder first')
  assert.deepEqual(tree[0]!.folders.map(f => f.dir), [''])
})

test('a worktree shows the project’s saved configurations and what it detects itself', () => {
  const own = cfg({ id: 'mine', name: 'mine', kind: 'shell', command: 'make dev', detected: undefined })
  const changed = cfg({ id: 'dev', command: 'pnpm run dev --host', detected: undefined })
  const found = [cfg({ id: 'dev' }), cfg({ id: 'lint' }), cfg({ id: 'build' })]
  assert.deepEqual(visibleConfigs([own, changed], found, ['lint']).map(c => c.id), ['mine', 'dev', 'build'])
  assert.deepEqual(visibleConfigs([], found).map(c => c.id), ['dev', 'lint', 'build'])
  assert.deepEqual(visibleConfigs([own], [], []).map(c => c.id), ['mine'], 'detection still running: the saved ones show')
})
