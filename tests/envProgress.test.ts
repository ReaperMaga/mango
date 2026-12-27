import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SERVER_STEPS, componentOfSection, newProgress, readProgress, sectionOf, serverStepOfSection, stepState } from '../app/utils/envProgress.ts'

const rust = (file: string) => readFileSync(new URL(`../crates/mango-envs/src/${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')

test('every recipe is known by the first section line its script prints', () => {
  const source = rust('recipes.rs')
  const table = source.slice(source.indexOf('const RECIPES'), source.indexOf('\n];', source.indexOf('const RECIPES')))
  const recipes = [...table.matchAll(/id: "([^"]+)",[\s\S]*?script: (\w+),/g)].map(m => [m[1]!, m[2]!] as const)
  assert.ok(recipes.length >= 16, String(recipes.length))
  for (const [id, script] of recipes) {
    const said = new RegExp(`const ${script}: &str = r##"say "([^"]+)"`).exec(source)?.[1]
    assert.ok(said, `${id} starts with a section line`)
    assert.equal(componentOfSection(said), id)
  }
})

test("the parts of a server's setup are known by theirs", () => {
  const source = rust('server.rs')
  const said = [...source.matchAll(/\bsay "([^"]+)"/g)].map(m => m[1]!)
  const seen = new Set(said.map(s => serverStepOfSection(s.replace('$TARGET', 'you'))).filter(Boolean))
  assert.deepEqual([...seen].sort(), [...SERVER_STEPS].sort())
})

test('progress follows the sections, whatever the chunks and colours', () => {
  const p = newProgress(['base', 'claude', 'codex'] as const)
  const read = (s: string) => readProgress(p, s, s2 => componentOfSection(s2) as 'base' | 'claude' | 'codex' | null)
  read('\x1b[2m$ incus exec\x1b[0m\r\n')
  assert.equal(p.at, -1)
  read('\r\n\x1b[1m==> Base system: the agent user, git, curl and build tools\x1b[0m\r\nSetting up git\r\n\x1b[')
  assert.equal(p.at, 0)
  assert.equal(p.line, 'Setting up git')
  read('1m==> Cla')
  assert.equal(p.at, 0)
  read('ude Code (install or update)\x1b[0m\r\n 10%\r 55%\r\n')
  assert.equal(p.at, 1)
  assert.equal(p.line, '55%')
  assert.deepEqual([stepState(p, 'base', true, false), stepState(p, 'claude', true, false), stepState(p, 'codex', true, false)], ['done', 'now', 'waiting'])
  assert.equal(stepState(p, 'claude', false, false), 'failed')
  assert.equal(stepState(p, 'codex', false, true), 'done')
  // A terminal repainting itself prints an old section again; other sections are only output.
  read('==> Base system: again\r\n==> Checking something else\r\n')
  assert.equal(p.at, 1)
  assert.equal(p.line, '55%')
})

test('only `==>` lines are sections', () => {
  assert.equal(sectionOf('==> Tailscale'), 'Tailscale')
  assert.equal(sectionOf('echo ==> Tailscale'), null)
})
