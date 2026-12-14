/**
 * Which files the editor reads as dotenv. Plain Node:
 *
 *   node --test tests/envFiles.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ENV_LANGUAGE, isEnvFile } from '../app/utils/envFiles.ts'

test('dotenv files by their name', () => {
  for (const name of ['.env', '.env.local', '.env.production.local', '.env.example', 'dev.env', 'LOCAL.ENV']) {
    assert.equal(isEnvFile(name), true, name)
  }
  assert.equal(ENV_LANGUAGE, 'dotenv')
})

test('names that only look like dotenv keep their own language', () => {
  for (const name of ['env', 'dotenv', 'environment', '.envrc', 'env.local', 'file.env.txt', '.environment']) {
    assert.equal(isEnvFile(name), false, name)
  }
})
