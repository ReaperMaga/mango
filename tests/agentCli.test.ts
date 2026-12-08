import test from 'node:test'
import assert from 'node:assert/strict'
import { goConnected, opencodeLogin } from '../app/utils/agentCli.ts'

test('opencode sign-in: the argv follows the version', () => {
  assert.deepEqual(opencodeLogin('1.19.6'), ['opencode', 'auth', 'login'])
  assert.deepEqual(opencodeLogin('1.19.6', 'opencode-go'), ['opencode', 'auth', 'login', '-p', 'opencode-go'])
  assert.deepEqual(opencodeLogin('opencode v2.4.6'), ['opencode', 'auth', 'login', '--standalone'])
  assert.deepEqual(opencodeLogin('opencode v2.4.6', 'opencode-go'), ['opencode', 'auth', 'login', 'opencode-go', '--standalone'])
  assert.deepEqual(opencodeLogin(null, 'opencode-go'), ['opencode', 'auth', 'login', '-p', 'opencode-go'])
})

test('opencode go is connected when the status says so', () => {
  assert.ok(goConnected({ opencodeGo: true }))
  assert.ok(!goConnected({ opencodeGo: false }))
  assert.ok(!goConnected({}))
  assert.ok(!goConnected(null))
})
