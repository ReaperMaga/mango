/**
 * The built chat runner (src-tauri/resources/chat-runner.mjs) matches its source, and stays self-contained.
 *
 *   node --test tests/chatRunnerBuild.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { builtSources, sourceHash } from '../scripts/build-coordinator.ts'
import { OUT } from '../scripts/build-chat-runner.ts'

test('the built chat runner is of the source as it is', () => {
  const built = builtSources(OUT)
  assert.ok(built, 'src-tauri/resources/chat-runner.mjs is missing: run pnpm runner:build')
  assert.ok(built.files.includes('app/chatRunner/main.ts') && built.files.includes('app/agents/claude.ts'))
  assert.equal(built.hash, sourceHash(built.files), 'src-tauri/resources/chat-runner.mjs is not built from its source: run pnpm runner:build')
})

test('it imports nothing but Node\'s own modules', () => {
  const text = readFileSync(OUT, 'utf8')
  const imported = [...text.matchAll(/^import .* from "([^"]+)";?$/gm)].map(m => m[1]!)
  assert.ok(imported.length)
  for (const m of imported) assert.ok(m.startsWith('node:') || builtinModules.includes(m), m)
  assert.ok(!/\brequire\(/.test(text))
})
