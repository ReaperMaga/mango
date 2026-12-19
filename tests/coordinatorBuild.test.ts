/**
 * The built coordinator (src-tauri/resources/coordinator.mjs) matches its source, and stays self-contained.
 *
 *   node --test tests/coordinatorBuild.test.ts     (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { OUT, builtSources, sourceHash } from '../scripts/build-coordinator.ts'

test('the built coordinator is of the source as it is', () => {
  const built = builtSources()
  assert.ok(built, 'src-tauri/resources/coordinator.mjs is missing: run pnpm coordinator:build')
  assert.ok(built.files.includes('app/coordinator/main.ts') && built.files.includes('app/utils/orchestrationEngine.ts'))
  assert.equal(built.hash, sourceHash(built.files), 'src-tauri/resources/coordinator.mjs is not built from its source: run pnpm coordinator:build')
})

test('it imports nothing but Node\'s own modules', () => {
  const text = readFileSync(OUT, 'utf8')
  const imported = [...text.matchAll(/^import .* from "([^"]+)";?$/gm)].map(m => m[1]!)
  assert.ok(imported.length)
  for (const m of imported) assert.ok(m.startsWith('node:') || builtinModules.includes(m), m)
  assert.ok(!/\brequire\(/.test(text))
})
